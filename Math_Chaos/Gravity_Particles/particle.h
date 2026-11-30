#ifndef GRAVITY_PARTICLES_PARTICLE_H
#define GRAVITY_PARTICLES_PARTICLE_H

#include <cmath>
#include "raylib.h"

// A particle pulled towards an attractor (the mouse cursor in main.cpp).
//
// Units: positions in pixels, velocities in pixels per frame at 60 frames per second. Every update
// takes a time scale `ts` = elapsed time * 60, so one call with ts = 2 (a 30 FPS frame) moves the
// particle about as far as two calls with ts = 1 (two 60 FPS frames), and the speed on screen does
// not depend on the frame rate.
//
// Force law: an inverse-distance pull, a = -multiplier * n / max(r, MIN_DIST), where n is the unit
// vector from the attractor to the particle and r their distance. This is gravity in two
// dimensions, where the field of a point mass falls off as 1/r (not 1/r^2 as in 3D).
// All member functions are defined in the class body, so they are implicitly inline and the header
// can be included from several translation units.
class Particle
{
public:
    static constexpr float MIN_DIST = 0.5f;  // Softening: closer than this the pull stops growing

    // A particle at a random pixel of the screen with a random velocity in [-1, 1] per axis
    // (uses raylib's GetRandomValue, seeded with SetRandomSeed).
    Particle(int screenWidth, int screenHeight)
        : pos{(float)GetRandomValue(0, screenWidth - 1), (float)GetRandomValue(0, screenHeight - 1)},
          vel{GetRandomValue(-100, 100) / 100.f, GetRandomValue(-100, 100) / 100.f},
          color{0, 0, 0, 100}
    {
    }

    Particle(Vector2 position, Vector2 velocity, Color c) : pos(position), vel(velocity), color(c) {}

    Vector2 getPos() const { return pos; }
    Vector2 getVel() const { return vel; }

    // Distance to another point.
    float getDist(Vector2 otherPos) const
    {
        const float dx = pos.x - otherPos.x;
        const float dy = pos.y - otherPos.y;
        return std::sqrt(dx * dx + dy * dy);
    }

    // Unit vector pointing from otherPos to this particle; (0, 0) when they coincide.
    Vector2 getNormal(Vector2 otherPos) const
    {
        const float dist = getDist(otherPos);
        if (dist == 0.0f) return Vector2{0.0f, 0.0f};
        return Vector2{(pos.x - otherPos.x) / dist, (pos.y - otherPos.y) / dist};
    }

    // Accelerate towards posToAttract: |a| = multiplier / max(r, MIN_DIST) per 60 Hz frame.
    void attract(Vector2 posToAttract, float multiplier, float ts = 1.0f)
    {
        const float dx = pos.x - posToAttract.x;
        const float dy = pos.y - posToAttract.y;
        const float dist = std::sqrt(dx * dx + dy * dy);  // computed once
        if (dist == 0.0f) return;                          // no direction: no pull
        // normal / max(dist, MIN_DIST) = (dx, dy) / (dist * max(dist, MIN_DIST))
        const float k = multiplier * ts / (dist * std::fmax(dist, MIN_DIST));
        vel.x -= dx * k;
        vel.y -= dy * k;
    }

    // Damping: the velocity keeps the fraction `amount` per 60 Hz frame.
    void doFriction(float amount, float ts = 1.0f)
    {
        const float f = std::pow(amount, ts);
        vel.x *= f;
        vel.y *= f;
    }

    // Move along the velocity and wrap round the screen edges (a torus).
    void move(int screenWidth, int screenHeight, float ts = 1.0f)
    {
        pos.x = wrap(pos.x + vel.x * ts, (float)screenWidth);
        pos.y = wrap(pos.y + vel.y * ts, (float)screenHeight);
    }

    void drawPixel() const { DrawPixelV(pos, color); }

private:
    Vector2 pos;
    Vector2 vel;
    Color color;

    // Wrap v into [0, size), also when it is more than one screen outside.
    static float wrap(float v, float size)
    {
        v = std::fmod(v, size);
        if (v < 0.0f) v += size;
        if (v >= size) v = 0.0f;  // -tiny + size can round up to size
        return v;
    }
};

#endif  // GRAVITY_PARTICLES_PARTICLE_H
