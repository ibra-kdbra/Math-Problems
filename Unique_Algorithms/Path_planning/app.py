"""Streamlit front end for the two planners.

Run with:  streamlit run app.py

Every widget change reruns the script and replans.  The app never writes files: the
plot is offered through a download button that the browser saves wherever the user
chooses.
"""

from __future__ import annotations

import io

import streamlit as st

from pathplan import SCENARIOS, PotentialField, World, plan_birrt
from pathplan.apf import descend_continuous, descend_grid
from pathplan.geometry import parse_circles
from pathplan.plotting import plot_apf, plot_birrt

RRT = "Bi-RRT (RRT-Connect)"
APF = "Artificial potential field"


def obstacles_to_text(world: World) -> str:
    return "\n".join(f"{c.x:g}, {c.y:g}, {c.r:g}" for c in world.obstacles)


def world_controls() -> tuple[World, tuple[float, float], tuple[float, float]]:
    """Sidebar widgets for the world; editing a scenario's values replaces them."""
    st.sidebar.header("World")
    name = st.sidebar.selectbox("Scenario", list(SCENARIOS), key="scenario",
                                format_func=lambda n: f"{n}: {SCENARIOS[n].description}")
    scenario = SCENARIOS[name]
    base = scenario.world
    # Keys include the scenario name so that switching scenarios resets these fields.
    text = st.sidebar.text_area("Obstacles, one 'x, y, r' per line", obstacles_to_text(base),
                                height=180, key=f"obstacles-{name}")
    try:
        obstacles = parse_circles(text)
    except ValueError as err:
        st.error(str(err))
        st.stop()
    world = World(base.xmin, base.ymin, base.xmax, base.ymax, obstacles)
    st.sidebar.caption(f"World: [{base.xmin:g}, {base.xmax:g}] x [{base.ymin:g}, {base.ymax:g}]")
    left, right = st.sidebar.columns(2)
    sx = left.number_input("start x", base.xmin, base.xmax, scenario.start[0], key=f"sx-{name}")
    sy = right.number_input("start y", base.ymin, base.ymax, scenario.start[1], key=f"sy-{name}")
    gx = left.number_input("goal x", base.xmin, base.xmax, scenario.goal[0], key=f"gx-{name}")
    gy = right.number_input("goal y", base.ymin, base.ymax, scenario.goal[1], key=f"gy-{name}")
    return world, (sx, sy), (gx, gy)


def run_birrt(world: World, start, goal):
    st.sidebar.header("Bi-RRT")
    iterations = st.sidebar.slider("Iterations", 0, 3000, 1000, step=50, key="iterations")
    step = st.sidebar.slider("Step size", 0.2, 5.0, 1.0, step=0.1, key="step")
    goal_bias = st.sidebar.slider("Goal bias", 0.0, 0.5, 0.05, step=0.01, key="goal_bias")
    seed = int(st.sidebar.number_input("Random seed", 0, 2**31 - 1, 1, key="seed"))
    smooth = st.sidebar.checkbox("Shortcut smoothing", True, key="smooth")

    result = plan_birrt(world, start, goal, step=step, max_iter=iterations, goal_bias=goal_bias,
                        seed=seed, smooth=smooth)
    (st.success if result.success else st.warning)(result.message)
    cols = st.columns(3)
    cols[0].metric("Iterations used", result.iterations)
    cols[1].metric("Tree nodes", len(result.start_tree) + len(result.goal_tree))
    cols[2].metric("Path length", f"{result.length:.2f}" if result.success else "none")
    return plot_birrt(world, result)


def run_apf(world: World, start, goal):
    st.sidebar.header("Potential field")
    mode = st.sidebar.radio("Descent", ["grid", "continuous"], horizontal=True, key="mode")
    if mode == "grid":
        spacing = st.sidebar.slider("Grid size", 0.1, 2.0, 0.5, step=0.1, key="grid_size")
    else:
        spacing = st.sidebar.slider("Step length", 0.05, 1.0, 0.25, step=0.05, key="step_length")
    shape = st.sidebar.radio("Attractive potential", ["Conical", "Paraboloid", "Combined"], key="shape")
    k_att = st.sidebar.number_input("Attractive gain k_att", 0.01, 100.0, 1.0, key="k_att")
    k_rep = st.sidebar.number_input("Repulsive gain k_rep", 0.0, 10000.0, 10.0, key="k_rep")
    influence = st.sidebar.slider("Influence radius rho_0", 0.1, 10.0, 2.0, step=0.1, key="influence")
    switch = 5.0
    if shape == "Combined":
        switch = st.sidebar.slider("Switch distance d*", 0.5, 20.0, 5.0, step=0.5, key="switch")
    max_steps = st.sidebar.slider("Maximum moves", 10, 5000, 1000, step=10, key="max_steps")

    field = PotentialField(world, goal, shape, k_att, k_rep, influence, switch)
    if mode == "grid":
        result = descend_grid(field, start, spacing, max_steps)
    else:
        result = descend_continuous(field, start, spacing, max_steps)
    (st.success if result.success else st.warning)(result.message)
    cols = st.columns(3)
    cols[0].metric("Moves", result.steps)
    cols[1].metric("Path length", f"{result.length:.2f}")
    cols[2].metric("Distance to goal", f"{result.final_distance:.2f}")
    return plot_apf(field, start, result)


def main() -> None:
    st.set_page_config(page_title="Path planning", layout="wide")
    st.title("Path planning among circular obstacles")
    planner = st.sidebar.radio("Planner", [RRT, APF], key="planner")
    world, start, goal = world_controls()
    try:
        fig = run_birrt(world, start, goal) if planner == RRT else run_apf(world, start, goal)
    except ValueError as err:  # e.g. start inside an obstacle
        st.error(str(err))
        return
    st.pyplot(fig)
    png = io.BytesIO()
    fig.savefig(png, format="png", dpi=150)
    st.download_button("Download plot (PNG)", png.getvalue(), file_name="path_planning.png",
                       mime="image/png", key="download")


main()
