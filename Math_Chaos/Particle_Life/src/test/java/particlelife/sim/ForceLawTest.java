package particlelife.sim;

import org.junit.jupiter.api.Test;
import java.util.EnumSet;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.EnumSource;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

class ForceLawTest {

    private static final double BETA = 0.3;

    /** The laws with the plain hard core. */
    private static final EnumSet<ForceLaw> PLAIN = EnumSet.of(ForceLaw.CLASSIC, ForceLaw.SMOOTH, ForceLaw.SWIRL,
            ForceLaw.ROTATOR);

    /** The laws whose force is continuous in r, with a bounded slope. */
    private static final EnumSet<ForceLaw> CONTINUOUS = EnumSet.of(ForceLaw.CLASSIC, ForceLaw.SMOOTH, ForceLaw.SWIRL,
            ForceLaw.ROTATOR, ForceLaw.ROTATOR_ATTRACT);

    @ParameterizedTest
    @EnumSource(value = ForceLaw.class, names = {"CLASSIC", "SMOOTH", "SWIRL", "ROTATOR"})
    void coreRepelsWhateverTheMatrixSays(ForceLaw law) {
        for (double a : new double[]{-1, -0.4, 0, 0.5, 1}) {
            assertEquals(-1, law.radial(0, a, BETA), 1e-15, "full repulsion at contact");
            assertEquals(-0.5, law.radial(0.15, a, BETA), 1e-15, "linear core: r/beta - 1");
            assertEquals(0, law.radial(BETA, a, BETA), 1e-15, "core ends at beta");
            for (double r = 0; r < BETA; r += 0.01) {
                assertTrue(law.radial(r, a, BETA) <= 0, "core never attracts");
            }
        }
    }

    @ParameterizedTest
    @EnumSource(ForceLaw.class)
    void nothingActsAtOrBeyondTheInteractionRadius(ForceLaw law) {
        for (double r : new double[]{1, 1.2, 5}) {
            assertEquals(0, law.radial(r, 0.7, BETA), 0);
            assertEquals(0, law.tangential(r, 0.7, BETA), 0);
        }
    }

    @ParameterizedTest
    @EnumSource(value = ForceLaw.class, names = {"CLASSIC", "SMOOTH", "SWIRL", "ROTATOR", "ROTATOR_ATTRACT"})
    void forcesAreContinuousInR(ForceLaw law) {
        double h = 1e-7;
        for (double r = h; r < 1 - h; r += 0.001) {
            assertEquals(law.radial(r - h, 0.8, BETA), law.radial(r + h, 0.8, BETA), 1e-5, "radial at r = " + r);
            assertEquals(law.tangential(r - h, 0.8, BETA), law.tangential(r + h, 0.8, BETA), 1e-5,
                    "tangential at r = " + r);
        }
        assertEquals(0, law.radial(1 - 1e-12, 0.8, BETA), 1e-9, "goes to zero at r = 1");
    }

    @Test
    void classicIsATentPeakingHalfwayBetweenBetaAndOne() {
        double peak = (1 + BETA) / 2;
        assertEquals(0.6, ForceLaw.CLASSIC.radial(peak, 0.6, BETA), 1e-15);
        assertEquals(-0.9, ForceLaw.CLASSIC.radial(peak, -0.9, BETA), 1e-15);
        // linear on each side: half way up the rising edge gives half the peak
        assertEquals(0.3, ForceLaw.CLASSIC.radial((BETA + peak) / 2, 0.6, BETA), 1e-12);
        assertEquals(0.3, ForceLaw.CLASSIC.radial((peak + 1) / 2, 0.6, BETA), 1e-12);
        // and proportional to the matrix entry
        assertEquals(2 * ForceLaw.CLASSIC.radial(0.5, 0.2, BETA), ForceLaw.CLASSIC.radial(0.5, 0.4, BETA), 1e-15);
    }

    @Test
    void smoothIsAHalfSineWithTheSamePeak() {
        double peak = (1 + BETA) / 2;
        assertEquals(0.6, ForceLaw.SMOOTH.radial(peak, 0.6, BETA), 1e-15);
        double r = BETA + (1 - BETA) / 6; // a sixth of the way: sin(pi/6) = 1/2
        assertEquals(0.3, ForceLaw.SMOOTH.radial(r, 0.6, BETA), 1e-12);
        // the sine bump lies above the tent everywhere inside (beta, 1)
        for (double x = BETA + 0.01; x < 0.99; x += 0.01) {
            assertTrue(ForceLaw.SMOOTH.radial(x, 1, BETA) >= ForceLaw.CLASSIC.radial(x, 1, BETA) - 1e-12);
        }
    }

    @Test
    void swirlPushesSidewaysOutsideTheCore() {
        double peak = (1 + BETA) / 2;
        assertEquals(0, ForceLaw.SWIRL.radial(peak, 0.7, BETA), 0);
        assertEquals(0.7, ForceLaw.SWIRL.tangential(peak, 0.7, BETA), 1e-15);
        assertEquals(0, ForceLaw.SWIRL.tangential(0.1, 0.7, BETA), 0, "no swirl inside the core");
        assertTrue(ForceLaw.SWIRL.hasTangential());
        assertTrue(!ForceLaw.CLASSIC.hasTangential() && !ForceLaw.SMOOTH.hasTangential());
    }

    @Test
    void labelsRoundTrip() {
        for (ForceLaw law : ForceLaw.values()) {
            assertEquals(law, ForceLaw.byLabel(law.label().toUpperCase()));
        }
    }

    @Test
    void lawSetsAreConsistentWithTheFlags() {
        for (ForceLaw law : ForceLaw.values()) {
            assertEquals(PLAIN.contains(law), law.hasPlainCore(), law.label());
        }
        assertTrue(CONTINUOUS.containsAll(PLAIN));
    }

    @Test
    void inverseLawsDivideTheClassicForce() {
        double a = 0.7;
        for (double r : new double[]{0.05, 0.1, 0.25, 0.5, 0.65, 0.9}) {
            double classic = ForceLaw.CLASSIC.radial(r, a, BETA);
            assertEquals(classic / r, ForceLaw.INVERSE.radial(r, a, BETA), 1e-12 * (1 + Math.abs(classic / r)));
            assertEquals(classic / (r * r), ForceLaw.INVERSE_SQUARE.radial(r, a, BETA),
                    1e-12 * (1 + Math.abs(classic / (r * r))));
        }
        // finite at contact: r is not allowed below R_MIN
        assertEquals(-1 / ForceLaw.R_MIN, ForceLaw.INVERSE.radial(0, a, BETA), 1e-12);
        assertEquals(-1 / (ForceLaw.R_MIN * ForceLaw.R_MIN), ForceLaw.INVERSE_SQUARE.radial(0, a, BETA), 1e-9);
        assertTrue(!ForceLaw.INVERSE.hasTangential() && !ForceLaw.INVERSE_SQUARE.hasTangential());
    }

    @Test
    void rotatorPushesSidewaysWithStrengthAOneMinusR() {
        for (double r : new double[]{0.0, 0.1, 0.5, 0.9}) {
            assertEquals(0.6 * (1 - r), ForceLaw.ROTATOR.tangential(r, 0.6, BETA), 1e-15);
            assertEquals(-0.6 * (1 - r), ForceLaw.ROTATOR.tangential(r, -0.6, BETA), 1e-15);
        }
        assertEquals(0, ForceLaw.ROTATOR.radial(0.5, 0.6, BETA), 0, "no radial force outside the core");
        assertTrue(ForceLaw.ROTATOR.hasTangential());
    }

    @Test
    void rotatorAttractTurnsTheDirectionByAHalfTurnTimesA() {
        double r = 0.6;
        // a = 0: a plain pull of strength 1 - r
        assertEquals(1 - r, ForceLaw.ROTATOR_ATTRACT.radial(r, 0, BETA), 1e-15);
        assertEquals(0, ForceLaw.ROTATOR_ATTRACT.tangential(r, 0, BETA), 1e-15);
        // a = 1/2: a quarter turn, purely sideways
        assertEquals(0, ForceLaw.ROTATOR_ATTRACT.radial(r, 0.5, BETA), 1e-15);
        assertEquals(1 - r, ForceLaw.ROTATOR_ATTRACT.tangential(r, 0.5, BETA), 1e-15);
        // a = 1: half a turn, a push of strength 1 - r
        assertEquals(-(1 - r), ForceLaw.ROTATOR_ATTRACT.radial(r, 1, BETA), 1e-15);
        assertEquals(0, ForceLaw.ROTATOR_ATTRACT.tangential(r, 1, BETA), 1e-12);
        // the magnitude is 1 - r whatever a is
        for (double a = -1; a <= 1; a += 0.25) {
            double fr = ForceLaw.ROTATOR_ATTRACT.radial(r, a, BETA);
            double ft = ForceLaw.ROTATOR_ATTRACT.tangential(r, a, BETA);
            assertEquals(1 - r, Math.hypot(fr, ft), 1e-12);
        }
        // inside the core the repulsion wins even for a = 0
        assertTrue(ForceLaw.ROTATOR_ATTRACT.radial(0, 0, BETA) < 0);
    }

    @Test
    void planetsIsInverseSquareGravityThatIgnoresTheMatrix() {
        for (double r : new double[]{0.05, 0.2, 0.5, 0.99}) {
            double expected = ForceLaw.PLANET_STRENGTH / (r * r);
            assertEquals(expected, ForceLaw.PLANETS.radial(r, 0.9, BETA), 1e-15);
            assertEquals(expected, ForceLaw.PLANETS.radial(r, -0.9, BETA), 1e-15);
            assertEquals(0, ForceLaw.PLANETS.tangential(r, 0.9, BETA), 0);
        }
        assertEquals(ForceLaw.PLANET_STRENGTH / (ForceLaw.R_MIN * ForceLaw.R_MIN), ForceLaw.PLANETS.radial(0, 0, BETA), 1e-9);
        assertTrue(!ForceLaw.PLANETS.usesMatrix() && ForceLaw.CLASSIC.usesMatrix());
    }

    @Test
    void alternativeNamesAreAccepted() {
        assertEquals(ForceLaw.CLASSIC, ForceLaw.byLabel("particle life"));
        assertEquals(ForceLaw.INVERSE, ForceLaw.byLabel("particle life / r"));
        assertEquals(ForceLaw.INVERSE_SQUARE, ForceLaw.byLabel("particle life / r^2"));
        assertEquals(ForceLaw.ROTATOR, ForceLaw.byLabel("rotator 90deg"));
        assertEquals(ForceLaw.ROTATOR_ATTRACT, ForceLaw.byLabel("rotator attr"));
        assertEquals(ForceLaw.PLANETS, ForceLaw.byLabel("Planets"));
        IllegalArgumentException e = org.junit.jupiter.api.Assertions.assertThrows(IllegalArgumentException.class,
                () -> ForceLaw.byLabel("antigravity"));
        assertTrue(e.getMessage().contains("classic") && e.getMessage().contains("planets"), e.getMessage());
    }
}
