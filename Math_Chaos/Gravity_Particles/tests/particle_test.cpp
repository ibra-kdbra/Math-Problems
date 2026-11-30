// Unit tests for particle.h. They need no window: run with `ctest --test-dir build --output-on-failure`.
#include <cmath>
#include <cstdio>

#include "particle.h"

float distanceFromOrigin(float x, float y);  // defined in second_tu.cpp

static int failures = 0;
static int checks = 0;

#define CHECK(cond)                                                              \
    do {                                                                         \
        ++checks;                                                                \
        if (!(cond)) {                                                           \
            ++failures;                                                          \
            std::fprintf(stderr, "%s:%d: CHECK failed: %s\n", __FILE__, __LINE__, #cond); \
        }                                                                        \
    } while (0)

static bool near(float a, float b, float eps = 1e-5f) { return std::fabs(a - b) <= eps; }

static Particle at(float x, float y, float vx = 0.0f, float vy = 0.0f)
{
    return Particle(Vector2{x, y}, Vector2{vx, vy}, Color{0, 0, 0, 255});
}

static void testDistanceAndNormal()
{
    const Particle p = at(4.0f, 3.0f);
    CHECK(near(p.getDist(Vector2{0.0f, 0.0f}), 5.0f));
    const Vector2 n = p.getNormal(Vector2{0.0f, 0.0f});
    CHECK(near(std::sqrt(n.x * n.x + n.y * n.y), 1.0f));  // unit length
    const Vector2 e = at(1.0f, 0.0f).getNormal(Vector2{0.0f, 0.0f});
    CHECK(near(e.x, 1.0f) && near(e.y, 0.0f));            // points from the target to the particle
    const Vector2 z = at(2.0f, 2.0f).getNormal(Vector2{2.0f, 2.0f});
    CHECK(z.x == 0.0f && z.y == 0.0f);                     // coincident points: no direction, no NaN
    CHECK(near(distanceFromOrigin(6.0f, 8.0f), 10.0f));    // particle.h used from a second TU
}

static void testAttract()
{
    Particle p = at(10.0f, 0.0f);
    p.attract(Vector2{0.0f, 0.0f}, 1.0f);
    CHECK(p.getVel().x < 0.0f && p.getVel().y == 0.0f);   // towards the target
    CHECK(near(p.getVel().x, -0.1f));                      // |a| = 1 / r

    Particle q = at(10.0f, 0.0f);
    q.attract(Vector2{0.0f, 0.0f}, 2.0f);
    CHECK(near(q.getVel().x, 2.0f * p.getVel().x));        // the multiplier scales the pull

    Particle close = at(0.1f, 0.0f);
    close.attract(Vector2{0.0f, 0.0f}, 1.0f);
    CHECK(near(close.getVel().x, -1.0f / Particle::MIN_DIST));  // softened below MIN_DIST

    Particle same = at(5.0f, 5.0f);
    same.attract(Vector2{5.0f, 5.0f}, 1.0f);
    CHECK(!std::isnan(same.getVel().x) && !std::isnan(same.getVel().y));
    CHECK(same.getVel().x == 0.0f && same.getVel().y == 0.0f);
}

static void testFriction()
{
    Particle p = at(0.0f, 0.0f, 2.0f, -4.0f);
    p.doFriction(0.5f);
    CHECK(near(p.getVel().x, 1.0f) && near(p.getVel().y, -2.0f));  // halves the velocity
    Particle twoFrames = at(0.0f, 0.0f, 1.0f, 0.0f);
    twoFrames.doFriction(0.99f, 2.0f);                              // one 30 FPS frame
    CHECK(near(twoFrames.getVel().x, 0.99f * 0.99f));
}

static void testMoveWraps()
{
    Particle left = at(0.0f, 10.0f, -1.0f, 0.0f);
    left.move(100, 50);
    CHECK(near(left.getPos().x, 99.0f));                   // x = -1 wraps to width - 1
    Particle right = at(99.0f, 10.0f, 1.0f, 0.0f);
    right.move(100, 50);
    CHECK(near(right.getPos().x, 0.0f));                   // x = width wraps to 0
    Particle fast = at(10.0f, 10.0f, 0.0f, -130.0f);
    fast.move(100, 50);
    CHECK(fast.getPos().y >= 0.0f && fast.getPos().y < 50.0f);  // more than a screen per step
    CHECK(near(fast.getPos().y, 30.0f));
}

// One second of motion at a 60 FPS cap and at a 30 FPS cap ends in about the same place.
static void testFrameRateIndependence()
{
    const Vector2 target{400.0f, 400.0f};
    Particle at60 = at(100.0f, 300.0f, 3.0f, -2.0f);
    Particle at30 = at60;
    for (int i = 0; i < 60; i++)
    {
        at60.attract(target, 1.0f, 1.0f);
        at60.doFriction(0.99f, 1.0f);
        at60.move(800, 800, 1.0f);
    }
    for (int i = 0; i < 30; i++)
    {
        at30.attract(target, 1.0f, 2.0f);
        at30.doFriction(0.99f, 2.0f);
        at30.move(800, 800, 2.0f);
    }
    const float travelled = at60.getDist(Vector2{100.0f, 300.0f});
    const float gap = at60.getDist(at30.getPos());
    CHECK(travelled > 100.0f);
    CHECK(gap < 0.02f * travelled);  // within 2 % of the distance travelled
}

int main()
{
    testDistanceAndNormal();
    testAttract();
    testFriction();
    testMoveWraps();
    testFrameRateIndependence();
    std::printf("%d checks, %d failures\n", checks, failures);
    return failures == 0 ? 0 : 1;
}
