#version 330 core
// One instanced quad per particle. Positions are in world units; the camera maps them to
// window pixels (origin at the window centre, y pointing down), then to clip space.

layout(location = 0) in vec2 aCorner;   // quad corner in [-1, 1]^2
layout(location = 1) in vec2 aPosition; // particle position (world)
layout(location = 2) in vec2 aVelocity; // particle velocity (world units per second)
layout(location = 3) in float aType;    // particle type, an integer stored as float

uniform vec2 uCentre;       // world point shown at the window centre
uniform float uScale;       // window pixels per world unit
uniform vec2 uWindow;       // window size in pixels
uniform vec2 uTile;         // offset of the periodic copy being drawn (multiples of the world size)
uniform float uRadius;      // particle radius in world units
uniform float uMinPixels;   // particles never get smaller than this many pixels
uniform float uSpeedScale;  // speed that counts as "fast" for the speed style
uniform vec3 uPalette[32];  // colour of each type

out vec2 vLocal;            // position inside the disc, unit circle
out vec3 vColour;
out float vPixels;          // radius in pixels, for antialiasing
out float vSpeed;           // speed relative to uSpeedScale

void main() {
    float pixels = max(uRadius * uScale, uMinPixels);
    vec2 offset = (aPosition + uTile - uCentre) * uScale + aCorner * (pixels + 1.0);
    vec2 ndc = offset / (0.5 * uWindow);
    gl_Position = vec4(ndc.x, -ndc.y, 0.0, 1.0);
    vLocal = aCorner * (pixels + 1.0) / pixels;
    vColour = uPalette[clamp(int(aType + 0.5), 0, 31)];
    vPixels = pixels;
    vSpeed = length(aVelocity) / uSpeedScale;
}
