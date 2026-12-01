"""The kernel, the FFT convolution and the update rule."""
import numpy as np
import pytest

from lenia.model import (Automaton, Rule, convolve_direct, convolve_fft, kernel_on_torus, kernel_patch,
                         kernel_spectrum)

RULES = [
    Rule(),
    Rule(radius=9, peaks=(0.5, 1.0, 0.25), mu=0.26, sigma=0.04, kernel="exponential", growth="gaussian"),
    Rule(radius=6, kernel="rectangle", growth="rectangle", mu=0.3, sigma=0.05, dt=0.5),
]


@pytest.mark.parametrize("rule", RULES)
def test_kernel_is_normalised_and_radially_symmetric(rule):
    patch = kernel_patch(rule)
    assert patch.shape == (2 * rule.radius + 1,) * 2
    assert patch.sum() == pytest.approx(1.0)
    assert patch.min() >= 0
    np.testing.assert_allclose(patch, patch.T, atol=1e-15)
    np.testing.assert_allclose(patch, patch[::-1, :], atol=1e-15)
    assert patch[rule.radius, rule.radius] == 0  # the centre cell is not its own neighbour
    spectrum = kernel_spectrum(rule, (64, 48))
    assert spectrum[0, 0].real == pytest.approx(1.0)  # the zero frequency is the kernel's sum
    # A kernel symmetric under d -> -d has a real Fourier transform.
    assert np.abs(spectrum.imag).max() < 1e-12


def test_kernel_on_torus_wraps_round_cell_zero():
    rule = Rule(radius=5)
    grid = kernel_on_torus(rule, (32, 32))
    patch = kernel_patch(rule)
    np.testing.assert_allclose(np.roll(grid, (5, 5), axis=(0, 1))[:11, :11], patch)
    with pytest.raises(ValueError):
        kernel_on_torus(Rule(radius=20), (32, 32))


@pytest.mark.parametrize("rule", RULES)
def test_fft_convolution_equals_direct_sum_and_scipy(rule):
    rng = np.random.default_rng(3)
    world = rng.random((40, 56))
    fast = convolve_fft(world, kernel_spectrum(rule, world.shape))
    patch = kernel_patch(rule)
    np.testing.assert_allclose(fast, convolve_direct(world, patch), atol=1e-12)
    ndimage = pytest.importorskip("scipy.ndimage")
    np.testing.assert_allclose(fast, ndimage.convolve(world, patch, mode="wrap"), atol=1e-12)


def test_convolution_conserves_total_mass():
    # The kernel sums to 1, so the potential has the same total as the world.
    world = np.random.default_rng(5).random((64, 64)) ** 3
    potential = convolve_fft(world, kernel_spectrum(Rule(radius=11, peaks=(1, 0.3)), world.shape))
    assert potential.sum() == pytest.approx(world.sum(), rel=1e-12)


def test_uniform_world_has_uniform_potential():
    world = Automaton(Rule(mu=0.15, sigma=0.015), (64, 64))
    world.state[:] = 0.15
    np.testing.assert_allclose(world.potential(), 0.15, atol=1e-12)
    np.testing.assert_allclose(world.growth(), 1.0, atol=1e-9)


def test_empty_world_stays_empty_and_full_world_decays():
    world = Automaton(Rule(dt=0.25), (32, 32))
    world.step(3)
    assert world.state.max() == 0  # G(0) = -1, and clipping keeps cells at 0
    world.state[:] = 1.0
    world.step()  # U = 1 is far above mu, so G = -1 everywhere
    np.testing.assert_allclose(world.state, 0.75)
    assert world.steps == 4 and world.time == pytest.approx(1.0)


def test_steps_stay_in_the_unit_interval():
    world = Automaton(Rule(mu=0.5, sigma=0.01, dt=0.5), (48, 48))
    world.state[:] = np.random.default_rng(0).random((48, 48))
    for _ in range(5):
        world.step()
        assert world.state.min() >= 0 and world.state.max() <= 1


def test_update_commutes_with_translations_and_quarter_turns():
    # The torus has no preferred position and the kernel no preferred direction.
    rule = Rule(radius=7, peaks=(1, 0.5), mu=0.2, sigma=0.03)
    start = np.random.default_rng(8).random((40, 40)) * 0.5

    def evolve(state):
        world = Automaton(rule, state.shape, state=state)
        world.step(4)
        return world.state

    reference = evolve(start)
    np.testing.assert_allclose(evolve(np.roll(start, (5, -9), axis=(0, 1))), np.roll(reference, (5, -9), axis=(0, 1)),
                               atol=1e-12)
    np.testing.assert_allclose(evolve(np.rot90(start)), np.rot90(reference), atol=1e-12)
    np.testing.assert_allclose(evolve(start.T), reference.T, atol=1e-12)


def test_place_wraps_round_the_edges():
    world = Automaton(Rule(radius=3), (16, 16))
    pattern = np.arange(1, 10, dtype=float).reshape(3, 3) / 10
    world.place(pattern, centre=(0, 15))
    assert world.state[15, 14] == pattern[0, 0]
    assert world.state[1, 0] == pattern[2, 2]
    assert world.state.sum() == pytest.approx(pattern.sum())
    world.place(pattern, centre=(0, 15), add=True)
    assert world.state.max() == 1.0


def test_rule_validation():
    with pytest.raises(ValueError):
        Rule(sigma=0)
    with pytest.raises(ValueError):
        Rule(peaks=(0, 0))
    with pytest.raises(ValueError):
        Rule(kernel="triangle")
    with pytest.raises(ValueError):
        Rule(dt=1.5)
    assert Rule.from_dict(Rule(peaks=[0.5, 1]).to_dict()) == Rule(peaks=(0.5, 1.0))


def test_changing_the_rule_rebuilds_the_kernel():
    world = Automaton(Rule(radius=5), (32, 32))
    world.state[16, 16] = 1.0
    small = world.potential()
    world.set_rule(Rule(radius=9))
    large = world.potential()
    assert np.count_nonzero(large > 1e-12) > np.count_nonzero(small > 1e-12)


# --- the windowed step --------------------------------------------------------------------------

@pytest.mark.parametrize("centre", [(20, 20), (1, 62), (60, 2), (0, 0)])
def test_windowed_step_equals_full_step(centre):
    """Convolving only a window around a small pattern gives the full result, also across the world's edge."""
    rule = Rule(radius=6, peaks=(1.0, 0.5), mu=0.26, sigma=0.04, dt=0.1, kernel="exponential", growth="gaussian")
    rng = np.random.default_rng(5)
    pattern = rng.random((19, 15)) * 0.7
    fast = Automaton(rule, (96, 64))
    full = Automaton(rule, (96, 64))
    full.sparse = False
    fast.place(pattern, centre)
    full.place(pattern, centre)
    for _ in range(25):
        fast.step()
        full.step()
        np.testing.assert_allclose(fast.state, full.state, atol=1e-12)
        np.testing.assert_allclose(fast.last_potential, full.last_potential, atol=1e-12)
        np.testing.assert_allclose(fast.last_growth, full.last_growth, atol=1e-12)
    assert fast.windowed == 25 and full.windowed == 0


def test_windowing_is_skipped_when_it_cannot_apply():
    rule = Rule(radius=6, mu=0.26, sigma=0.04)
    full = Automaton(rule, (32, 32), state=np.full((32, 32), 0.3))
    full.step(2)
    assert full.windowed == 0                       # the pattern fills the world
    empty = Automaton(rule, (32, 32))
    empty.step(3)
    assert empty.state.sum() == 0 and empty.steps == 3
    lively = Automaton(Rule(radius=4, mu=0.01, sigma=0.05), (64, 64))   # G(0) > 0: empty space grows
    lively.state[10, 10] = 0.5
    lively.step(2)
    assert lively.windowed == 0


def test_occupied_arc_and_fast_length():
    from lenia.model import fast_length, occupied_arc

    assert occupied_arc(np.array([0, 0, 1, 1, 0, 0, 0, 0, 1, 0], bool)) == (8, 6)
    assert occupied_arc(np.array([1, 1, 0, 0, 0, 0, 0, 1], bool)) == (7, 3)
    assert occupied_arc(np.zeros(4, bool)) is None
    assert occupied_arc(np.ones(4, bool)) == (0, 4)
    assert [fast_length(n) for n in (1, 7, 11, 13, 17, 31, 97)] == [1, 8, 12, 15, 18, 32, 100]


# --- Game of Life -------------------------------------------------------------------------------

def test_life_rule_is_conways_rule():
    from lenia.life import life_automaton, life_step

    rng = np.random.default_rng(2)
    grid = (rng.random((32, 32)) < 0.35).astype(float)
    world = life_automaton((32, 32))
    world.state[...] = grid
    for generation in range(60):
        grid = life_step(grid)
        world.step()
        np.testing.assert_array_equal(world.state, grid, err_msg=f"generation {generation + 1}")


def test_life_kernel_and_rule_constraints():
    from lenia.model import LIFE_RULE, kernel_patch

    patch = kernel_patch(LIFE_RULE)
    assert patch.shape == (3, 3) and patch.sum() == pytest.approx(1.0)
    assert patch[1, 1] == pytest.approx(0.5 / 8.5) and patch[0, 0] == pytest.approx(1 / 8.5)
    assert Rule(kernel="life", radius=9).radius == 1


def test_life_glider_moves_a_cell_every_four_generations():
    from lenia.life import LIFE_PATTERNS, life_automaton, life_pattern

    world = life_automaton((16, 16))
    world.place(life_pattern(LIFE_PATTERNS["life-glider"][2]), (8, 8))
    before = np.argwhere(world.state > 0).mean(axis=0)
    world.step(40)
    after = np.argwhere(world.state > 0).mean(axis=0)
    shift = (after - before + 8) % 16 - 8   # on a torus of side 16: 10 cells is -6
    np.testing.assert_allclose(shift, (-6, -6), atol=1e-9)
