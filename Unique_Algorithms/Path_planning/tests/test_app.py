"""Drive the Streamlit app headlessly; skipped when Streamlit is not installed."""

import re

import pytest
from conftest import PROJECT

pytest.importorskip("streamlit")
from streamlit.testing.v1 import AppTest

APF = "Artificial potential field"


@pytest.fixture
def app(project_untouched):
    at = AppTest.from_file(str(PROJECT / "app.py"), default_timeout=60).run()
    assert not at.exception
    return at


def test_birrt_default_finds_path(app):
    assert app.success and "Path found" in app.success[0].value


def test_zero_iterations_shows_warning_not_error(app):
    app.slider(key="iterations").set_value(0).run()
    assert not app.exception and not app.error
    assert app.warning and "No path found" in app.warning[0].value


def test_bad_obstacle_text_shows_error(app):
    app.text_area(key="obstacles-scattered").set_value("1, 2").run()
    assert not app.exception
    assert app.error and "bad obstacle" in app.error[0].value


def apf_summary(at):
    at.run()
    assert not at.exception
    message = (at.success or at.warning)[0].value
    return message, int(re.search(r"(\d+) moves", message).group(1))


def test_apf_options_are_used(app):
    app.radio(key="planner").set_value(APF)
    conical = apf_summary(app)
    app.radio(key="shape").set_value("Paraboloid")
    paraboloid = apf_summary(app)
    assert conical[0] != paraboloid[0]  # issue #220: the choice reaches the planner
    app.slider(key="grid_size").set_value(1.0)
    coarse = apf_summary(app)
    assert coarse[1] < paraboloid[1]


def test_apf_trap_is_reported(app):
    app.radio(key="planner").set_value(APF)
    app.selectbox(key="scenario").set_value("cup")
    message, _ = apf_summary(app)
    assert app.warning and "local minimum" in message


def test_3d_scenario_in_the_app(app):
    app.selectbox(key="scenario").set_value("scattered3d").run()
    assert not app.exception and app.success and "Path found" in app.success[0].value
    app.text_area(key="obstacles-scattered3d").set_value("1, 2, 3").run()
    assert app.error and "bad obstacle" in app.error[0].value


def test_3d_apf_and_trap_in_the_app(app):
    app.radio(key="planner").set_value(APF)
    app.selectbox(key="scenario").set_value("scattered3d").run()
    assert not app.exception and app.success and "Reached the goal" in app.success[0].value
    app.selectbox(key="scenario").set_value("cup3d").run()
    assert app.warning and "local minimum" in app.warning[0].value
    app.slider(key="azim").set_value(40).run()
    assert not app.exception
