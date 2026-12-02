"""Compile an ``Object`` into GLSL and assemble the ray marching fragment shader.

Each ``Object`` becomes two functions of the folded point ``p`` and the world point
``origin``::

    float sdf_N(vec4 p, vec3 origin)    // distance estimate
    vec4 paint_N(vec4 p, vec3 origin)   // rgb colour of the closest shape, and its distance

with one statement per fold, orbit trap and shape, in the order they were added.  Nested
objects are compiled first and called with the current ``p`` (GLSL passes arguments by value,
which gives them their own copy).  The root object's pair is wrapped as ``scene_distance``
and ``scene_colour``, which the marcher in ``shaders/raymarch.frag`` calls.
"""

from __future__ import annotations

from dataclasses import dataclass
from pathlib import Path

from .folds import Fold
from .glsl import Emitter, uniform_name
from .options import RenderOptions
from .orbits import OrbitTrap
from .scene import Object
from .shapes import Shape

SHADER_DIR = Path(__file__).resolve().parent / "shaders"
FRAGMENT_TEMPLATE = SHADER_DIR / "raymarch.frag"
SHAPE_HELPERS = SHADER_DIR / "shapes.glsl"
VERTEX_SHADER = SHADER_DIR / "fullscreen.vert"


@dataclass
class CompiledScene:
    code: str               # GLSL defining scene_distance and scene_colour (needs shapes.glsl)
    live_names: list[str]   # live parameters, in sorted order; each is a float uniform

    def uniforms(self) -> str:
        """Declarations of the live-parameter uniforms."""
        return "".join(f"uniform float {uniform_name(n)};\n" for n in self.live_names)


def _indent(statements: list[str]) -> str:
    return "".join(f"    {s}\n" for s in statements)


def _compile_object(obj: Object, em: Emitter, functions: list[str]) -> tuple[str, str]:
    """Append the GLSL functions of ``obj`` (and its children) to ``functions``; return the
    names of its distance and colour functions."""
    sdf_body: list[str] = ["float d = 1e20;"]
    paint_body: list[str] = ["vec3 orbit = vec3(0.0);", "vec4 best = vec4(0.0, 0.0, 0.0, 1e20);"]
    for item in obj.items:
        if isinstance(item, Fold):
            statement = item.glsl(em)
            sdf_body.append(statement)
            paint_body.append(statement)
        elif isinstance(item, OrbitTrap):
            paint_body.append(item.glsl(em))
        elif isinstance(item, Shape):
            estimate = f"({item.glsl_sd(em)}) / p.w"
            sdf_body.append(f"d = min(d, {estimate});")
            paint_body.append(f"{{ float s = {estimate}; "
                              f"if (s < best.w) best = vec4({item.glsl_colour(em)}, s); }}")
        else:
            child_sdf, child_paint = _compile_object(item, em, functions)
            sdf_body.append(f"d = min(d, {child_sdf}(p, origin));")
            paint_body.append(f"{{ vec4 c = {child_paint}(p, origin); if (c.w < best.w) best = c; }}")
    sdf_name, paint_name = em.fresh("sdf_"), em.fresh("paint_")
    functions.append(f"float {sdf_name}(vec4 p, vec3 origin) {{\n{_indent(sdf_body)}"
                     f"    return d;\n}}\n")
    functions.append(f"vec4 {paint_name}(vec4 p, vec3 origin) {{\n{_indent(paint_body)}"
                     f"    return best;\n}}\n")
    return sdf_name, paint_name


def compile_scene(obj: Object) -> CompiledScene:
    """GLSL for the distance estimator and colouring of ``obj``."""
    if next(obj.shapes(), None) is None:
        raise ValueError("the Object contains no shape")
    em = Emitter()
    functions: list[str] = []
    sdf, paint = _compile_object(obj, em, functions)
    functions.append(f"float scene_distance(vec3 x) {{ return {sdf}(vec4(x, 1.0), x); }}\n")
    functions.append(f"vec3 scene_colour(vec3 x) {{ return {paint}(vec4(x, 1.0), x).rgb; }}\n")
    return CompiledScene("\n".join(functions), sorted(em.uniforms))


def fragment_shader(obj: Object, options: RenderOptions | None = None) -> tuple[str, list[str]]:
    """The complete fragment shader for ``obj`` and the live-parameter names it reads."""
    options = options or RenderOptions()
    scene = compile_scene(obj)
    source = FRAGMENT_TEMPLATE.read_text(encoding="utf-8")
    for marker, text in (("// @OPTIONS", "\n".join(options.defines())),
                         ("// @UNIFORMS", scene.uniforms() or "// (no live parameters)"),
                         ("// @SCENE", SHAPE_HELPERS.read_text(encoding="utf-8") + "\n" + scene.code)):
        if source.count(marker + "\n") != 1:
            raise RuntimeError(f"{FRAGMENT_TEMPLATE.name}: marker {marker!r} must appear once")
        source = source.replace(marker + "\n", text + "\n")
    return source, scene.live_names


def probe_shader(obj: Object) -> tuple[str, list[str]]:
    """A fragment shader that writes ``(scene_distance(x), scene_colour(x))`` at the point
    ``x = u_low + (u_high - u_low) * (fx, fy, fract(7 fx + 3 fy))``, where ``(fx, fy)`` is the
    fragment's position in the viewport divided by ``u_size``.  Used by the tests to compare
    the GPU with ``Object.distance`` and ``Object.colour``."""
    scene = compile_scene(obj)
    main = """
uniform vec3 u_low;
uniform vec3 u_high;
uniform vec2 u_size;

void main() {
    vec2 f = gl_FragCoord.xy / u_size;
    vec3 x = u_low + (u_high - u_low) * vec3(f, fract(7.0 * f.x + 3.0 * f.y));
    gl_FragColor = vec4(scene_distance(x), scene_colour(x));
}
"""
    source = ("#version 120\n" + scene.uniforms() + SHAPE_HELPERS.read_text(encoding="utf-8") + "\n"
              + scene.code + main)
    return source, scene.live_names


def vertex_shader() -> str:
    return VERTEX_SHADER.read_text(encoding="utf-8")
