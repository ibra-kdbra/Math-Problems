"""The statistics script, the command line (Main.py and demo.py) and the plots."""

import csv
import pathlib
import subprocess
import sys

import numpy as np
import pytest

from Objective import get_problem
from stats import PRESETS, compare, format_table, parse_variant, rank_sum_test, run_variant, signed_rank_test
from stats import main as stats_main

PROJECT = pathlib.Path(__file__).resolve().parents[1]


# --- Wilcoxon tests against reference values (computed with scipy.stats, asymptotic with continuity correction) ----

def test_rank_sum_matches_reference_values_with_ties():
    u, z, p = rank_sum_test([1.1, 2.2, 2.2, 3.3, 4.4], [2.2, 3.3, 5.5, 6.6, 7.7, 8.8])
    assert u == 4.5 and p == pytest.approx(0.06476896969888761, rel=1e-9) and z < 0


def test_rank_sum_complete_separation():
    u, z, p = rank_sum_test(np.arange(0.1, 0.9, 0.1), np.arange(0.9, 1.7, 0.1))
    assert u == 0.0 and p == pytest.approx(0.0009391056991171899, rel=1e-9) and z < 0
    u2, z2, p2 = rank_sum_test(np.arange(0.9, 1.7, 0.1), np.arange(0.1, 0.9, 0.1))
    assert u2 == 64.0 and z2 > 0 and p2 == pytest.approx(p)   # symmetric


def test_rank_sum_degenerate_inputs():
    assert rank_sum_test([1, 1, 1], [1, 1])[2] == 1.0       # every value equal
    assert rank_sum_test([1.0], [2.0])[2] > 0.05            # one value each: nothing to conclude
    with pytest.raises(ValueError):
        rank_sum_test([], [1.0])


def test_signed_rank_matches_reference_values():
    x = [1.83, 0.50, 1.62, 2.48, 1.68, 1.88, 1.55, 3.06, 1.30]
    y = [0.878, 0.647, 0.598, 2.05, 1.06, 1.29, 1.06, 3.14, 1.29]
    w, z, p = signed_rank_test(x, y)
    assert w == 5.0 and p == pytest.approx(0.04401098401295143, rel=1e-9) and z < 0
    assert signed_rank_test([1, 2], [1, 2]) == (0.0, 0.0, 1.0)  # no differences
    with pytest.raises(ValueError):
        signed_rank_test([1, 2, 3], [1, 2])


# --- variants and comparisons ---------------------------------------------------------------------------------------

def test_parse_variant():
    assert parse_variant("bfe") == ("bfe", PRESETS["bfe"]) and parse_variant("bfe")[1] is not PRESETS["bfe"]
    label, options = parse_variant("x4:selection=bfe,n_swarms=4,niche=2.5,balance=0.3")
    assert label == "x4" and options == {"selection": "bfe", "n_swarms": 4, "niche": 2.5, "balance": 0.3}
    assert parse_variant("plain:")[1] == {}
    for bad in ("nope", ":n_swarms=2", "a:n_swarms", "a:seed=3", "a:n_swarms=two", "a:__class__=1"):
        with pytest.raises(ValueError):
            parse_variant(bad)


def test_run_variant_and_compare_small():
    p = get_problem("dtlz2", n_obj=4)
    scores = compare(p, [parse_variant("crowding"), parse_variant("bfe")], runs=3, iterations=25, seed=0)
    assert set(scores) == {"crowding", "bfe"}
    for s in scores.values():
        assert s.igd.shape == s.gd.shape == s.hv.shape == (3,)
        assert np.all(s.igd > 0) and np.all((s.hv >= 0) & (s.hv <= 1.05))
    again = run_variant(p, PRESETS["bfe"], 3, 25, seed=0)
    np.testing.assert_array_equal(again.igd, scores["bfe"].igd)       # same seeds, same numbers
    assert scores["bfe"].gd.mean() < scores["crowding"].gd.mean()
    text = format_table(p, scores, 3, 25)
    assert "baseline: crowding" in text and "bfe" in text and "IGD" in text
    with pytest.raises(ValueError):
        run_variant(get_problem("fitness"), {}, 1, 1)                  # no known front


def test_stats_cli_writes_csv_and_plot(tmp_path, capsys):
    csv_path, png = tmp_path / "out" / "runs.csv", tmp_path / "box.png"
    status = stats_main(["--problem", "zdt1", "--n-var", "5", "--runs", "3", "--iterations", "8",
                         "--variants", "crowding", "b:selection=bfe,n_swarms=2", "--csv", str(csv_path), "--plot", str(png)])
    assert status == 0
    out = capsys.readouterr().out
    assert "ZDT1" in out and "table written" in out
    rows = list(csv.reader(csv_path.open()))
    assert rows[0] == ["variant", "seed", "igd", "gd", "hv_relative"] and len(rows) == 1 + 2 * 3
    assert png.read_bytes()[:4] == b"\x89PNG"


def test_stats_cli_rejects_bad_input():
    for args in (["--problem", "nope"], ["--variants", "bogus"], ["--runs", "0"], ["--variants", "a", "a"],
                 ["--problem", "zdt1", "--objectives", "3"], ["--problem", "fitness"]):
        with pytest.raises(SystemExit) as exc:
            stats_main(args)
        assert exc.value.code == 2


# --- Main.py, demo.py, images ------------------------------------------------------------------------------------

def run(script, *args, cwd=PROJECT):
    env = {"MPLBACKEND": "Agg", "PATH": "", "PYTHONDONTWRITEBYTECODE": "1", "HOME": str(cwd)}
    return subprocess.run([sys.executable, str(PROJECT / script), *args], cwd=cwd, env=env, capture_output=True,
                          text=True, timeout=180)


@pytest.mark.parametrize("script", ["Main.py", "demo.py"])
def test_both_entry_scripts_run(script, tmp_path):
    proc = run(script, "--problem", "sch", "--iterations", "20", "--report-every", "0", cwd=tmp_path)
    assert proc.returncode == 0, proc.stderr
    assert "mutually non-dominated: True" in proc.stdout and "IGD" in proc.stdout and "HV" in proc.stdout
    assert list(tmp_path.iterdir()) == []


def test_help_lists_every_option(tmp_path):
    out = run("Main.py", "--help", cwd=tmp_path).stdout
    for option in ("--problem", "--objectives", "--n-var", "--position-vars", "--distance-vars", "--bats", "--swarms",
                   "--archive", "--selection", "--balance", "--convergence", "--niche", "--migration-interval",
                   "--offspring", "--iterations", "--seed", "--report-every", "--plot", "--images", "--list"):
        assert option in out
    assert "Main.py" in out and "demo.py" in run("demo.py", "--help", cwd=tmp_path).stdout


def test_list_names_every_problem(tmp_path):
    names = run("Main.py", "--list", cwd=tmp_path).stdout.split()
    for name in ("Power2_X2", "Power2_X2_reverse", "Fitness", "SCH", "ZDT1", "ZDT6", "DTLZ1", "DTLZ4", "WFG1", "WFG9"):
        assert name in names


def test_many_objective_run_reports_convergence(tmp_path):
    proc = run("Main.py", "--problem", "dtlz2", "--objectives", "5", "--iterations", "60", "--swarms", "4",
               "--report-every", "30", cwd=tmp_path)
    assert proc.returncode == 0, proc.stderr
    assert "5 objectives" in proc.stdout and "bfe archive selection" in proc.stdout
    assert proc.stdout.count("iteration") == 2


def test_wfg_options_reach_the_problem(tmp_path):
    proc = run("Main.py", "--problem", "WFG4", "--objectives", "4", "-k", "6", "-l", "8", "--iterations", "5",
               "--report-every", "0", cwd=tmp_path)
    assert proc.returncode == 0 and "WFG4-4 (14 variables, 4 objectives)" in proc.stdout


def test_power2_images_are_named_after_the_problem_and_plotted(tmp_path):
    proc = run("Main.py", "--problem", "Power2_X2_reverse", "--iterations", "15", "--report-every", "0",
               "--images", "out/images", "--plot", "out/front.png", cwd=tmp_path)
    assert proc.returncode == 0, proc.stderr
    names = sorted(p.name for p in (tmp_path / "out" / "images").iterdir())
    assert names == ["Power2_X2_reverse_AVG.png", "Power2_X2_reverse_Best.png", "Power2_X2_reverse_front.png"]
    for path in (tmp_path / "out").rglob("*.png"):
        assert path.read_bytes()[:4] == b"\x89PNG"


def test_problem_without_a_known_front_reports_the_best_values(tmp_path):
    proc = run("Main.py", "--problem", "fitness", "--iterations", "10", "--report-every", "0", cwd=tmp_path)
    assert proc.returncode == 0 and "no known front" in proc.stdout and "X2_reverse" in proc.stdout


@pytest.mark.parametrize("args", [
    ["--problem", "nope"], ["--problem", "zdt1", "--objectives", "3"], ["--iterations", "0"], ["--bats", "1"],
    ["--swarms", "99"], ["--balance", "2"], ["--balance", "0.1", "0.2", "0.3"], ["--niche", "-1"],
    ["--problem", "wfg2", "--objectives", "3", "-l", "5"], ["--selection", "x"],
])
def test_bad_arguments_exit_2_without_traceback(args, tmp_path):
    proc = run("Main.py", *args, cwd=tmp_path)
    assert proc.returncode == 2 and "error:" in proc.stderr and "Traceback" not in proc.stderr


def test_plot_functions(tmp_path):
    from mobat import MultiObjectiveBatSearch
    from plotting import plot_front, plot_history, plot_summary, save_problem_images

    for name, n_obj in (("zdt1", None), ("dtlz2", 3), ("dtlz2", 5), ("power2_x2", None)):
        p = get_problem(name, n_obj=n_obj)
        result = MultiObjectiveBatSearch(p.evaluate, p.lower, p.upper, seed=0).run(6)
        ref = p.reference_front(200) if p.reference_front else None
        assert len(plot_history(p, result, "best").axes) == p.n_obj
        assert len(plot_history(p, result, "avg").axes) == p.n_obj
        assert plot_front(p, result, ref).axes and plot_summary(p, result, ref, None).axes
        files = save_problem_images(p, result, tmp_path / name, ref, np.ones(6))
        assert all(f.exists() and f.stat().st_size > 0 for f in files)
    with pytest.raises(ValueError):
        plot_history(p, result, "median")
