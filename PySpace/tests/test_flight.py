"""Camera poses, rotations and recordings (no GPU needed)."""

import math

import numpy as np
import pytest

from pyspace.flight import (FlyCamera, blend_poses, from_quaternion, load_recording, look_at,
                            resample, save_recording, slerp, to_quaternion)


def random_rotation(rng):
    q = rng.normal(size=4)
    return from_quaternion(q / np.linalg.norm(q))


def assert_rotation(axes):
    np.testing.assert_allclose(axes @ axes.T, np.identity(3), atol=1e-9)
    assert np.linalg.det(axes) == pytest.approx(1.0)


def test_look_at_points_the_camera_at_the_target():
    pose = look_at((1, 2, 3), (4, 6, 3))
    assert_rotation(pose[:3, :3])
    np.testing.assert_allclose(-pose[2, :3], [0.6, 0.8, 0.0])  # forward is -back
    np.testing.assert_allclose(pose[3], [1, 2, 3, 1])
    assert pose[1, 1] > 0  # up stays up
    np.testing.assert_allclose(look_at((0, 0, 12), (0, 0, 0))[:3, :3], np.identity(3), atol=1e-12)
    assert_rotation(look_at((0, 5, 0), (0, 0, 0))[:3, :3])  # straight down still works


def test_turning_and_flying():
    camera = FlyCamera(look_at((0, 0, 0), (0, 0, -1)))
    camera.turn(math.pi / 2, 0.0)  # a quarter turn to the right: now looking along +x
    np.testing.assert_allclose(-camera.pose[2, :3], [1, 0, 0], atol=1e-12)
    camera.turn(0.0, math.pi / 4)  # then 45 degrees up
    np.testing.assert_allclose(-camera.pose[2, :3], [math.sqrt(0.5), math.sqrt(0.5), 0], atol=1e-12)
    rng = np.random.default_rng(0)
    for _ in range(1000):
        camera.turn(*rng.normal(size=2) * 0.1)
    assert_rotation(camera.pose[:3, :3])

    camera = FlyCamera(look_at((0, 0, 0), (0, 0, -1)))
    for _ in range(200):  # hold W: the velocity converges to the speed limit, forward
        camera.fly(np.array([0.0, 0.0, -1.0]), speed=2.0, dt=0.05)
    np.testing.assert_allclose(camera.velocity, [0, 0, -2.0], atol=1e-6)
    camera.fly(np.zeros(3), speed=0.5, dt=0.05)  # near a surface the cap applies at once
    assert np.linalg.norm(camera.velocity) <= 0.5 + 1e-12


def test_quaternions_round_trip_and_slerp():
    rng = np.random.default_rng(1)
    for _ in range(200):
        axes = random_rotation(rng)
        assert_rotation(axes)
        np.testing.assert_allclose(from_quaternion(to_quaternion(axes)), axes, atol=1e-9)
    q0, q1 = to_quaternion(np.identity(3)), to_quaternion(look_at((0, 0, 0), (1, 0, 0))[:3, :3])
    np.testing.assert_allclose(slerp(q0, q1, 0.0), q0, atol=1e-12)
    np.testing.assert_allclose(abs(slerp(q0, q1, 1.0) @ q1), 1.0)
    half = from_quaternion(slerp(q0, q1, 0.5))  # halfway through a 90 degree turn: 45 degrees
    np.testing.assert_allclose(-half[2], [math.sqrt(0.5), 0, -math.sqrt(0.5)], atol=1e-12)


def test_resampling_doubles_the_frames_between_keyframes():
    poses = np.array([look_at((0, 0, 0), (0, 0, -1)), look_at((2, 0, 0), (3, 0, 0)),
                      look_at((4, 2, 0), (5, 2, -1))])
    live = np.array([[0.0, 1.0], [1.0, 3.0], [2.0, 5.0]])
    frames = resample(poses, live, factor=2)
    assert len(frames) == 6
    np.testing.assert_allclose(frames[0][0], poses[0], atol=1e-12)
    np.testing.assert_allclose(frames[2][0], poses[1], atol=1e-12)
    np.testing.assert_allclose(frames[1][0][3, :3], [1, 0, 0])
    np.testing.assert_allclose(frames[1][1], [0.5, 2.0])
    np.testing.assert_allclose(frames[5][0], poses[2], atol=1e-12)  # holds the last keyframe
    for pose, _ in frames:
        assert_rotation(pose[:3, :3])
    np.testing.assert_allclose(blend_poses(poses[0], poses[1], 0.5)[:3, :3],
                               look_at((0, 0, 0), (1, 0, -1))[:3, :3], atol=1e-12)
    assert len(resample(poses[:1], live[:1], factor=2)) == 2


def test_recording_files(tmp_path):
    assert load_recording(tmp_path) is None
    poses = [look_at((i, 0, 5), (0, 0, 0)) for i in range(3)]
    values = [[0.1 * i] * 6 for i in range(3)]
    save_recording(tmp_path, poses, values)
    stored = np.load(tmp_path / "recording.npy")
    assert stored.shape == (3, 4, 4) and stored.dtype == np.float32
    assert np.load(tmp_path / "rec_vars.npy").shape == (3, 6)
    loaded_poses, loaded_values = load_recording(tmp_path)
    np.testing.assert_allclose(loaded_poses, poses, atol=1e-6)
    np.testing.assert_allclose(loaded_values, values, atol=1e-6)
