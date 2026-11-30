package com.particle_life.app.utils;

import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.assertEquals;

class MathUtilsTest {

    @Test
    void moduloIsAlwaysNonNegative() {
        assertEquals(2, MathUtils.modulo(-1, 3));
        assertEquals(1, MathUtils.modulo(7, 3));
        assertEquals(0, MathUtils.modulo(6, 3));
        assertEquals(0, MathUtils.modulo(0, 3));
        assertEquals(1, MathUtils.modulo(-8, 3));
    }

    @Test
    void constrainClampsIntegers() {
        assertEquals(3, MathUtils.constrain(5, 0, 3));
        assertEquals(0, MathUtils.constrain(-2, 0, 3));
        assertEquals(2, MathUtils.constrain(2, 0, 3));
    }

    @Test
    void constrainClampsDoubles() {
        assertEquals(1.0, MathUtils.constrain(1.5, 0.0, 1.0));
        assertEquals(0.0, MathUtils.constrain(-0.1, 0.0, 1.0));
        assertEquals(0.25, MathUtils.constrain(0.25, 0.0, 1.0));
    }

    @Test
    void lerpInterpolatesLinearly() {
        assertEquals(2.0, MathUtils.lerp(2, 4, 0));
        assertEquals(4.0, MathUtils.lerp(2, 4, 1));
        assertEquals(3.0, MathUtils.lerp(2, 4, 0.5));
    }

    @Test
    void tolerantFloorRoundsValuesJustBelowAnInteger() {
        assertEquals(3.0, MathUtils.tolerantFloor(2.9999, 0.001));
        assertEquals(2.0, MathUtils.tolerantFloor(2.99, 0.001));
        assertEquals(2.0, MathUtils.tolerantFloor(2.5, 0.001));
        assertEquals(-3.0, MathUtils.tolerantFloor(-2.5, 0.001));
    }

    @Test
    void tolerantCeilRoundsValuesJustAboveAnInteger() {
        assertEquals(3.0, MathUtils.tolerantCeil(3.0001, 0.001));
        assertEquals(4.0, MathUtils.tolerantCeil(3.01, 0.001));
        assertEquals(3.0, MathUtils.tolerantCeil(2.5, 0.001));
    }
}
