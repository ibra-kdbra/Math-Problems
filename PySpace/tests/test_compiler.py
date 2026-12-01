"""GLSL generation, checked as text (the GPU tests in test_gl.py compile it)."""

import re

import pytest

from pyspace import Box, FoldRotateX, FoldScaleTranslate, Object, OrbitInitInf, OrbitMinAbs, Sphere
from pyspace.compiler import compile_scene, fragment_shader, probe_shader
from pyspace.examples import EXAMPLES
from pyspace.glsl import literal
from pyspace.options import RenderOptions


@pytest.mark.parametrize("value, text", [
    (1.0, "1.0"), (2, "2.0"), (-0.5, "(-0.5)"), (1e-5, "1e-05"), (0.1, "0.1"),
    (float("inf"), "1e+20"), (float("-inf"), "(-1e+20)"), (1 / 3, "0.333333333"),
])
def test_float_literals_are_valid_glsl(value, text):
    assert literal(value) == text
    assert re.fullmatch(r"\(?-?(\d+\.\d*|\d+(\.\d*)?e[+-]?\d+)\)?", literal(value))


def test_nan_is_rejected():
    with pytest.raises(ValueError):
        literal(float("nan"))


def test_each_item_becomes_one_statement_in_order():
    obj = Object(OrbitInitInf(), FoldRotateX("0"), FoldScaleTranslate(2.0, (1, 0, -1)), OrbitMinAbs(),
                 Sphere(0.5, colour="orbit"), Object(Box(1.0, colour=(1, 0, 0))))
    scene = compile_scene(obj)
    assert scene.live_names == ["0"]
    code = scene.code
    # the child object is compiled before its parent and called from it
    assert code.index("float sdf_1(") < code.index("float sdf_3(")
    assert "d = min(d, sdf_1(p, origin));" in code
    assert "vec4 c = paint_2(p, origin);" in code
    parent_paint = code[code.index("vec4 paint_4("):]
    order = [parent_paint.index(s) for s in ("orbit = vec3(1e+20);", "cos(live_0)", "p.xyz *= 2.0;",
                                             "orbit = min(orbit, abs(p.xyz));", "length(p.xyz) - 0.5",
                                             "paint_2(p, origin)")]
    assert order == sorted(order)
    parent_sdf = code[code.index("float sdf_3("):code.index("vec4 paint_4(")]
    assert "orbit" not in parent_sdf  # the distance function skips the colouring
    assert "float scene_distance(vec3 x) { return sdf_3(vec4(x, 1.0), x); }" in code


@pytest.mark.parametrize("name", sorted(EXAMPLES))
def test_every_example_produces_a_complete_shader(name):
    obj = EXAMPLES[name].build()
    source, live = fragment_shader(obj, RenderOptions(samples=2, shadows=8.0))
    assert source.startswith("#version 120\n")
    assert "// @" not in source  # every marker was replaced
    assert source.count("float scene_distance(vec3 x)") == 1
    assert source.count("vec3 scene_colour(vec3 x)") == 1
    assert "#define SAMPLES 2" in source and "#define SHADOWS 8.0" in source
    assert sorted(re.findall(r"uniform float live_(\w+);", source)) == sorted(obj.live_names()) == live
    # braces balance, so no statement was cut in half
    assert source.count("{") == source.count("}")
    probe, _ = probe_shader(obj)
    assert probe.count("{") == probe.count("}") and "gl_FragColor" in probe


def test_options_become_defines():
    defines = RenderOptions(projection="ods", diffuse=False, light_colour=(1, 0.5, 0)).defines()
    assert "#define PROJECTION 2" in defines
    assert "#define DIFFUSE 0" in defines
    assert "#define LIGHT_COLOUR vec3(1.0, 0.5, 0.0)" in defines
    assert "#define MAX_STEPS 300" in defines
    with pytest.raises(ValueError, match="projection"):
        RenderOptions(projection="fisheye").defines()
    with pytest.raises(ValueError):
        RenderOptions(samples=0).defines()


def test_bad_scene_descriptions_are_refused():
    with pytest.raises(ValueError, match="no shape"):
        compile_scene(Object(FoldRotateX(1.0)))
    with pytest.raises(TypeError):
        Object().add("Sphere")
    with pytest.raises(ValueError, match="names"):
        Sphere("radius-1")
    with pytest.raises(ValueError, match="3 components"):
        Box((1, 2))
