"""The flying camera and keyframe recordings.

A camera pose is a 4x4 matrix whose rows are the camera's right, up and back axes in world
coordinates followed by its position: ``[[rx, ry, rz, 0], [ux, uy, uz, 0], [bx, by, bz, 0],
[px, py, pz, 1]]``.  The camera looks along ``-back``.  This is the matrix the shader
receives (uploaded as is, GLSL sees the rows as columns).

Recordings are two NumPy files written with ``np.save``:

* ``recording.npy``: float32 array (N, 4, 4), one camera pose per recorded frame;
* ``rec_vars.npy``:  float32 array (N, K), the live parameters '0'... '{K-1}' per frame.
"""

from __future__ import annotations

import math
from pathlib import Path

import numpy as np


def look_at(position, target, up=(0.0, 1.0, 0.0)) -> np.ndarray:
    """Pose of a camera at ``position`` looking towards ``target``."""
    position = np.asarray(position, dtype=np.float64)
    back = position - np.asarray(target, dtype=np.float64)
    back /= np.linalg.norm(back)
    right = np.cross(up, back)
    if np.linalg.norm(right) < 1e-9:  # looking straight up or down
        right = np.cross((0.0, 0.0, 1.0), back)
    right /= np.linalg.norm(right)
    pose = np.identity(4)
    pose[0, :3], pose[1, :3], pose[2, :3], pose[3, :3] = right, np.cross(back, right), back, position
    return pose


def orthonormalise(axes: np.ndarray) -> np.ndarray:
    """Gram-Schmidt on the rows (right, up, back), keeping ``back`` and a right-handed frame."""
    back = axes[2] / np.linalg.norm(axes[2])
    right = axes[0] - (axes[0] @ back) * back
    right /= np.linalg.norm(right)
    return np.array([right, np.cross(back, right), back])


def _rotation(axis: int, angle: float) -> np.ndarray:
    """Right-handed rotation about a coordinate axis (acting on column vectors)."""
    c, s = math.cos(angle), math.sin(angle)
    i, j = [(1, 2), (2, 0), (0, 1)][axis]
    m = np.identity(3)
    m[i, i], m[i, j], m[j, i], m[j, j] = c, -s, s, c
    return m


class FlyCamera:
    """A free-flying camera with smoothed velocity."""

    def __init__(self, pose: np.ndarray):
        self.pose = np.array(pose, dtype=np.float64)
        self.velocity = np.zeros(3)

    @property
    def position(self) -> np.ndarray:
        return self.pose[3, :3]

    def turn(self, yaw: float, pitch: float) -> None:
        """Turn right by ``yaw`` and up by ``pitch`` radians, about the camera's own axes."""
        # a rotation q in camera coordinates moves the axis rows to q^T @ axes
        q = _rotation(1, -yaw) @ _rotation(0, pitch)
        self.pose[:3, :3] = orthonormalise(q.T @ self.pose[:3, :3])

    def fly(self, direction: np.ndarray, speed: float, dt: float, response: float = 8.0) -> None:
        """Steer towards ``direction`` (camera coordinates: x right, y up, -z forward) at
        ``speed`` world units per second.  The velocity follows the steering with time
        constant ``1 / response``, which makes starts and stops smooth."""
        direction = np.asarray(direction, dtype=np.float64)
        norm = np.linalg.norm(direction)
        wanted = (direction / norm) @ self.pose[:3, :3] * speed if norm > 0 else np.zeros(3)
        self.velocity += (wanted - self.velocity) * (1.0 - math.exp(-response * dt))
        if np.linalg.norm(self.velocity) > speed:  # never faster than the current limit
            self.velocity *= speed / np.linalg.norm(self.velocity)
        self.pose[3, :3] += self.velocity * dt


# --------------------------------------------------------------------------- rotations

def to_quaternion(axes: np.ndarray) -> np.ndarray:
    """Unit quaternion (w, x, y, z) of the rotation taking the coordinate axes to the rows of
    ``axes`` (its matrix, acting on column vectors, is ``axes.T``)."""
    m = axes.T
    trace = m[0, 0] + m[1, 1] + m[2, 2]
    # pick the largest of 4w^2, 4x^2, 4y^2, 4z^2 to divide by, for accuracy
    candidates = [trace, m[0, 0] - m[1, 1] - m[2, 2], m[1, 1] - m[0, 0] - m[2, 2],
                  m[2, 2] - m[0, 0] - m[1, 1]]
    k = int(np.argmax(candidates))
    root = 2.0 * math.sqrt(max(1.0 + candidates[k], 1e-300))
    if k == 0:
        q = [root / 4, (m[2, 1] - m[1, 2]) / root, (m[0, 2] - m[2, 0]) / root, (m[1, 0] - m[0, 1]) / root]
    elif k == 1:
        q = [(m[2, 1] - m[1, 2]) / root, root / 4, (m[0, 1] + m[1, 0]) / root, (m[0, 2] + m[2, 0]) / root]
    elif k == 2:
        q = [(m[0, 2] - m[2, 0]) / root, (m[0, 1] + m[1, 0]) / root, root / 4, (m[1, 2] + m[2, 1]) / root]
    else:
        q = [(m[1, 0] - m[0, 1]) / root, (m[0, 2] + m[2, 0]) / root, (m[1, 2] + m[2, 1]) / root, root / 4]
    q = np.array(q)
    return q / np.linalg.norm(q)


def from_quaternion(q: np.ndarray) -> np.ndarray:
    """Inverse of ``to_quaternion``: the axis rows (right, up, back)."""
    w, x, y, z = q / np.linalg.norm(q)
    m = np.array([
        [1 - 2 * (y * y + z * z), 2 * (x * y - w * z), 2 * (x * z + w * y)],
        [2 * (x * y + w * z), 1 - 2 * (x * x + z * z), 2 * (y * z - w * x)],
        [2 * (x * z - w * y), 2 * (y * z + w * x), 1 - 2 * (x * x + y * y)],
    ])
    return m.T


def slerp(q0: np.ndarray, q1: np.ndarray, a: float) -> np.ndarray:
    """Spherical linear interpolation along the shorter arc."""
    dot = float(q0 @ q1)
    if dot < 0.0:
        q1, dot = -q1, -dot
    if dot > 0.9995:  # nearly equal: linear interpolation is accurate and stable
        q = q0 + (q1 - q0) * a
        return q / np.linalg.norm(q)
    theta = math.acos(dot)
    return (math.sin((1 - a) * theta) * q0 + math.sin(a * theta) * q1) / math.sin(theta)


def blend_poses(p0: np.ndarray, p1: np.ndarray, a: float) -> np.ndarray:
    """Pose a fraction ``a`` of the way from ``p0`` to ``p1``: position interpolated linearly,
    orientation by slerp."""
    pose = np.identity(4)
    q = slerp(to_quaternion(p0[:3, :3]), to_quaternion(p1[:3, :3]), a)
    pose[:3, :3] = from_quaternion(q)
    pose[3, :3] = (1 - a) * p0[3, :3] + a * p1[3, :3]
    return pose


# --------------------------------------------------------------------------- recordings

RECORDING = "recording.npy"
RECORDING_VARS = "rec_vars.npy"


def save_recording(folder: str | Path, poses: list[np.ndarray], live: list[list[float]]) -> None:
    folder = Path(folder)
    np.save(folder / RECORDING, np.asarray(poses, dtype=np.float32).reshape(-1, 4, 4))
    np.save(folder / RECORDING_VARS, np.asarray(live, dtype=np.float32).reshape(len(poses), -1))


def load_recording(folder: str | Path) -> tuple[np.ndarray, np.ndarray] | None:
    """The poses and live values saved in ``folder``, or None when there is no recording."""
    folder = Path(folder)
    if not (folder / RECORDING).is_file():
        return None
    poses = np.load(folder / RECORDING).astype(np.float64)
    if (folder / RECORDING_VARS).is_file():
        live = np.load(folder / RECORDING_VARS).astype(np.float64).reshape(len(poses), -1)
    else:
        live = np.zeros((len(poses), 0))
    if len(poses) == 0:
        return None
    return poses, live


def resample(poses: np.ndarray, live: np.ndarray, factor: int = 2
             ) -> list[tuple[np.ndarray, np.ndarray]]:
    """``factor`` frames per recorded frame: frame k sits at time k / factor (in recorded
    frames), between the two neighbouring keyframes (holding the last one at the end)."""
    frames = []
    last = len(poses) - 1
    for k in range(factor * len(poses)):
        i, a = divmod(k, factor)
        j = min(i + 1, last)
        a /= factor
        frames.append((blend_poses(poses[i], poses[j], a), (1 - a) * live[i] + a * live[j]))
    return frames
