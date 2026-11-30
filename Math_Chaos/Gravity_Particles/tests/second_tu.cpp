// A second translation unit that includes particle.h: linking it with particle_test.cpp fails if the
// header defines anything with external linkage (ODR check).
#include "particle.h"

float distanceFromOrigin(float x, float y)
{
    return Particle(Vector2{x, y}, Vector2{0.0f, 0.0f}, Color{0, 0, 0, 255}).getDist(Vector2{0.0f, 0.0f});
}
