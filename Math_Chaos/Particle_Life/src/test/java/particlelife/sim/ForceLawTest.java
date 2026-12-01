package particlelife.sim;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.EnumSource;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

class ForceLawTest {

    private static final double BETA = 0.3;

    @ParameterizedTest
    @EnumSource(ForceLaw.class)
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
    @EnumSource(ForceLaw.class)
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
}
