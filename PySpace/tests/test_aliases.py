"""Alternative names: American spellings, the module names, ``Object.NP`` and ``Object.DE``."""

import importlib

import numpy as np
import pytest

import pyspace
from pyspace import (Box, Fold, FoldAbs, FoldBox, FoldInversion, FoldRotateX, FoldScaleOrigin, FoldScaleTranslate,
                     InfCross, InfLine, Object, OrbitMin, Sphere, Tetrahedron, XHalfSpace, ZPlane)
from pyspace.shapes import Shape


def test_color_and_center_mean_colour_and_centre():
    a = Sphere(0.5, centre=(1.0, 0.0, 0.0), colour=(0.2, 0.4, 0.6))
    b = Sphere(0.5, center=(1.0, 0.0, 0.0), color=(0.2, 0.4, 0.6))
    assert repr(a) == repr(b)
    assert b.color == b.colour == (0.2, 0.4, 0.6)
    assert Box(2.0, color="orbit").colour == "orbit"
    assert Box((1.0, 2.0, 3.0), center=(0, 1, 0)).centre == (0.0, 1.0, 0.0)
    assert Tetrahedron(2.0, color=(1, 0, 0)).colour == (1.0, 0.0, 0.0)
    assert InfCross(0.3, color=(0, 1, 0)).colour == (0.0, 1.0, 0.0)
    assert InfLine(0.1, center=(1, 2, 3), color=(0, 0, 1)).centre == (1.0, 2.0, 3.0)
    assert XHalfSpace(1.0, color=(0.5, 0.5, 0.5)).colour == (0.5, 0.5, 0.5)
    assert ZPlane(0.0, color="orbit").colour == "orbit"


def test_every_shape_class_accepts_color():
    classes = [c for c in vars(pyspace).values() if isinstance(c, type) and issubclass(c, Shape) and c is not Shape]
    assert len(classes) >= 12
    for cls in classes:
        shape = cls(color=(0.1, 0.2, 0.3))
        assert shape.colour == (0.1, 0.2, 0.3), cls.__name__


def test_both_spellings_at_once_is_an_error():
    with pytest.raises(TypeError, match="not both"):
        Sphere(1.0, color=(1, 0, 0), colour=(0, 1, 0))
    with pytest.raises(TypeError, match="not both"):
        Box(1.0, center=(0, 0, 0), centre=(1, 1, 1))


def test_misspelt_keywords_still_fail():
    with pytest.raises(TypeError):
        Sphere(1.0, colr=(1, 0, 0))


def test_center_works_in_folds():
    assert FoldAbs(center=(1.0, 2.0, 3.0)).centre == (1.0, 2.0, 3.0)
    assert repr(FoldAbs(center=(1, 0, 0))) == repr(FoldAbs(centre=(1, 0, 0)))
    # folds without a centre keep their signatures
    assert FoldBox(1.5).live_names() == set()
    FoldInversion()
    FoldRotateX(0.5)
    FoldScaleOrigin(2.0)
    FoldScaleTranslate(3.0, (1, 0, 0))


def test_the_american_spelling_gives_the_same_scene():
    def scene(**names):
        c, m = names["colour"], names["centre"]
        o = Object()
        o.add(FoldAbs(**{m: (0.5, 0.0, 0.0)}))
        o.add(OrbitMin())
        o.add(Sphere(0.4, **{m: (1.0, 0.5, 0.0)}, **{c: "orbit"}))
        return o

    uk = scene(colour="colour", centre="centre")
    us = scene(colour="color", centre="center")
    for x in [(0.1, 0.2, 3.0), (1.0, 1.0, 1.0), (-2.0, 0.5, 0.25)]:
        assert uk.distance(x) == us.distance(x)
        assert np.array_equal(uk.colour(x), us.colour(x))


def test_nearest_point_and_distance_short_names():
    obj = Object(Sphere(1.0, centre=(0.0, 0.0, 0.0)))
    point = (0.0, 0.0, 3.0)
    assert obj.DE(point) == obj.distance(point) == pytest.approx(2.0)
    assert np.allclose(obj.NP(point), obj.nearest_point(point))
    assert np.allclose(obj.NP(point), (0.0, 0.0, 1.0))
    live = Object(Sphere("0"))
    assert live.DE((0, 0, 5), {"0": 2.0}) == pytest.approx(3.0)
    assert np.allclose(live.NP((0, 0, 5), {"0": 2.0}), (0, 0, 2))


@pytest.mark.parametrize("module, names", [
    ("pyspace.fold", ["Fold", "FoldAbs", "FoldPlane", "FoldBox", "FoldSphere", "FoldMenger", "FoldSierpinski",
                      "FoldScaleTranslate", "FoldScaleOrigin", "FoldInversion", "FoldRotateX", "FoldRotateY",
                      "FoldRotateZ", "FoldRepeatX", "FoldRepeatY", "FoldRepeatZ", "FoldRepeatXYZ"]),
    ("pyspace.geo", ["Sphere", "Box", "Tetrahedron", "InfCross", "InfCrossXY", "InfLine", "XPlane", "YPlane",
                     "ZPlane", "XHalfSpace", "YHalfSpace", "ZHalfSpace"]),
    ("pyspace.coloring", ["OrbitInitZero", "OrbitInitInf", "OrbitInitNegInf", "OrbitMin", "OrbitMinAbs",
                          "OrbitMax", "OrbitMaxAbs", "OrbitSum", "OrbitSumAbs"]),
    ("pyspace.object", ["Object"]),
    ("pyspace.camera", ["Camera"]),
    ("pyspace.util", ["look_at", "FlyCamera"]),
])
def test_module_names_give_the_same_classes(module, names):
    legacy = importlib.import_module(module)
    for name in names:
        assert hasattr(legacy, name), name
        if module != "pyspace.util":
            assert getattr(legacy, name) is getattr(pyspace, name), name
        assert name in legacy.__all__


def test_star_imports_of_the_module_names():
    namespace: dict = {}
    exec("from pyspace.fold import *\nfrom pyspace.geo import *\nfrom pyspace.coloring import *\n"
         "from pyspace.object import *", namespace)
    sponge = namespace["Object"]()
    for _ in range(3):
        sponge.add(namespace["FoldAbs"]()).add(namespace["FoldMenger"]())
        sponge.add(namespace["FoldScaleTranslate"](3.0, (-2, -2, 0))).add(namespace["FoldPlane"]((0, 0, -1), -1))
    sponge.add(namespace["Box"](2.0, color=(0.2, 0.5, 1)))
    assert sponge.DE((0.0, 0.0, 12.0)) > 5.0
    assert issubclass(namespace["FoldAbs"], Fold)


def test_shader_names():
    from pyspace.shader import Shader

    assert pyspace.Shader is Shader
    camera = pyspace.Camera(ANTIALIASING_SAMPLES=2, FOG_STRENGTH=0.1)
    shader = Shader(Object(Sphere("0", colour=(1, 0, 0))), camera)
    assert shader.options.samples == 2 and shader.options.fog == 0.1
    assert shader.live_names == ["0"]
    assert "#define SAMPLES 2" in shader.source()
    assert "uniform float live_0;" in shader.source()
    shader.set("0", 2.5)
    assert shader.values == {"0": 2.5}
    with pytest.raises(KeyError, match="no live parameter 'x'"):
        shader.set("x", 1.0)
    assert Shader(Object(Sphere(1.0))).options == pyspace.RenderOptions()
    with pytest.raises(AttributeError):
        pyspace.NoSuchName  # noqa: B018
