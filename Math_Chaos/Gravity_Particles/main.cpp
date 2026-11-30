#include <cmath>
#include <vector>
#include "raylib.h"

#include "particle.h"

int main()
{
    // Initialization
    //--------------------------------------------------------------------------------------
    const int screenWidth = 800;
    const int screenHeight = 800;
    const int particleCount = 100000;
    const float pull = 1.0f;         // Attraction strength (the multiplier of the 1/r pull)
    const float friction = 0.99f;    // Fraction of the velocity kept per 60 Hz frame
    const float maxTimeScale = 4.0f; // Longest step: 4 frames at 60 Hz, so a stall does not fling particles

    SetRandomSeed(1);

    std::vector<Particle> particles;
    particles.reserve(particleCount);
    for (int i = 0; i < particleCount; i++)
    {
        particles.emplace_back(screenWidth, screenHeight);
    }

    InitWindow(screenWidth, screenHeight, "Gravity Particles");

    SetTargetFPS(60);               // Set our game to run at 60 frames-per-second
    //--------------------------------------------------------------------------------------

    // Main game loop
    while (!WindowShouldClose())    // Detect window close button or ESC key
    {
        // Update: advance by the real elapsed time, in units of 60 Hz frames
        //----------------------------------------------------------------------------------
        const float ts = std::fmin(GetFrameTime() * 60.0f, maxTimeScale);
        const Vector2 mousePos = GetMousePosition();
        for (Particle &particle : particles)
        {
            particle.attract(mousePos, pull, ts);
            particle.doFriction(friction, ts);
            particle.move(screenWidth, screenHeight, ts);
        }
        //----------------------------------------------------------------------------------

        // Draw
        //----------------------------------------------------------------------------------
        BeginDrawing();

            ClearBackground(RAYWHITE);

            for (const Particle &particle : particles)
            {
                particle.drawPixel();
            }

            DrawFPS(10, 10);

        EndDrawing();
        //----------------------------------------------------------------------------------
    }

    // De-Initialization
    //--------------------------------------------------------------------------------------
    CloseWindow();        // Close window and OpenGL context
    //--------------------------------------------------------------------------------------

    return 0;
}
