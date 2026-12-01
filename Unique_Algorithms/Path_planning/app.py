"""Streamlit front end for the two planners, in 2-D and 3-D.

Run with:  streamlit run app.py

Every widget change reruns the script and replans.  The app never writes files: the
plot is offered through a download button that the browser saves wherever the user
chooses.
"""

from __future__ import annotations

import io

import streamlit as st

from pathplan import SCENARIOS, AnyWorld, PotentialField, parse_obstacles, plan_birrt
from pathplan.apf import descend_continuous, descend_grid
from pathplan.plotting import figure_size, new_figure, plot_apf, plot_birrt

RRT = "Bi-RRT (RRT-Connect)"
APF = "Artificial potential field"


def obstacles_to_text(world: AnyWorld) -> str:
    return "\n".join(", ".join(f"{v:g}" for v in (*o.centre, o.r)) for o in world.obstacles)


def world_controls() -> tuple[AnyWorld, tuple[float, ...], tuple[float, ...]]:
    """Sidebar widgets for the world; editing a scenario's values replaces them."""
    st.sidebar.header("World")
    name = st.sidebar.selectbox("Scenario", list(SCENARIOS), key="scenario",
                                format_func=lambda n: f"{n} ({SCENARIOS[n].dim}-D): {SCENARIOS[n].description}")
    scenario = SCENARIOS[name]
    base = scenario.world
    dim = base.dim
    labels = "xyz"[:dim]
    # Keys include the scenario name so that switching scenarios resets these fields.
    text = st.sidebar.text_area(f"Obstacles, one '{', '.join(labels)}, r' per line", obstacles_to_text(base),
                                height=180, key=f"obstacles-{name}")
    try:
        obstacles = parse_obstacles(text, dim)
    except ValueError as err:
        st.error(str(err))
        st.stop()
    world = base.with_obstacles(obstacles)
    box = " x ".join(f"[{lo:g}, {hi:g}]" for lo, hi in zip(base.lower, base.upper, strict=True))
    st.sidebar.caption(f"World: {box}")
    start, goal = [], []
    columns = st.sidebar.columns(dim)
    for axis in range(dim):
        lo, hi = float(base.lower[axis]), float(base.upper[axis])
        start.append(columns[axis].number_input(f"start {labels[axis]}", lo, hi, float(scenario.start[axis]),
                                                key=f"s{labels[axis]}-{name}"))
    for axis in range(dim):
        lo, hi = float(base.lower[axis]), float(base.upper[axis])
        goal.append(columns[axis].number_input(f"goal {labels[axis]}", lo, hi, float(scenario.goal[axis]),
                                               key=f"g{labels[axis]}-{name}"))
    return world, tuple(start), tuple(goal)


def view_controls(dim: int) -> tuple[float, float]:
    """Camera sliders (3-D only)."""
    if dim != 3:
        return (24.0, -58.0)
    st.sidebar.header("View")
    elev = st.sidebar.slider("Elevation", 0, 90, 24, key="elev")
    azim = st.sidebar.slider("Azimuth", -180, 180, -58, key="azim")
    return (float(elev), float(azim))


def replay_slider(total: int, label: str) -> int | None:
    """Replay slider: show the run as it was after this many steps (None = the complete run)."""
    if total < 1:
        return None
    shown = st.slider(label, 0, total, total)  # no key: the widget resets when the run length changes
    return None if shown >= total else shown


def run_birrt(world: AnyWorld, start, goal, view):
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
    upto = replay_slider(result.iterations, "Replay: iteration")
    return plot_birrt(world, result, new_figure(figure_size(world)), upto=upto, view=view)


def run_apf(world: AnyWorld, start, goal, view):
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
    upto = replay_slider(result.steps, "Replay: move")
    return plot_apf(field, start, result, new_figure(figure_size(world, 9.0 if world.dim == 2 else 8.0,
                                                                   profile=True)), upto=upto, view=view)


def main() -> None:
    st.set_page_config(page_title="Path planning", layout="wide")
    st.title("Path planning among round obstacles (2-D and 3-D)")
    planner = st.sidebar.radio("Planner", [RRT, APF], key="planner")
    world, start, goal = world_controls()
    view = view_controls(world.dim)
    try:
        fig = run_birrt(world, start, goal, view) if planner == RRT else run_apf(world, start, goal, view)
    except ValueError as err:  # e.g. start inside an obstacle
        st.error(str(err))
        return
    st.pyplot(fig)
    png = io.BytesIO()
    fig.savefig(png, format="png", dpi=150)
    st.download_button("Download plot (PNG)", png.getvalue(), file_name="path_planning.png",
                       mime="image/png", key="download")


main()
