#version 330 core
// One instanced quad per particle. Positions are in world units; the camera maps them to
// framebuffer pixels (origin at the centre, y pointing down), then to clip space. The quad is
// aligned with the velocity so that the comet style can stretch it into a tail.

layout(location = 0) in vec2 aCorner;   // quad corner in [-1, 1]^2
layout(location = 1) in vec2 aPosition; // particle position (world)
layout(location = 2) in vec2 aVelocity; // particle velocity (world units per second)
layout(location = 3) in float aType;    // particle type, an integer stored as float

uniform vec2 uCentre;       // world point shown at the window centre
uniform float uScale;       // framebuffer pixels per world unit
uniform vec2 uWindow;       // framebuffer size in pixels
uniform vec2 uTile;         // offset of the periodic copy being drawn (multiples of the world size)
uniform float uRadius;      // particle radius in world units
uniform float uMinPixels;   // particles never get smaller than this many pixels
uniform float uSpeedScale;  // speed that counts as "fast"
uniform int uStyle;         // see particle.frag
uniform vec3 uPalette[32];  // colour of each type

out vec2 vPoint;            // position relative to the particle centre, in pixels
out vec2 vAxis;             // unit vector along which the tail extends (opposite to the velocity)
out float vTail;            // tail length in pixels (0 unless the style is comet)
out vec3 vColour;
out float vPixels;          // radius in pixels
out float vSpeed;           // speed relative to uSpeedScale

void main() {
    float pixels = max(uRadius * uScale, uMinPixels);
    float speed = length(aVelocity);
    vec2 forward = speed > 1e-6 ? aVelocity / speed : vec2(1.0, 0.0);
    float tail = uStyle == 7 ? min(speed / uSpeedScale * 6.0 * pixels, 12.0 * pixels) : 0.0;

    // along the velocity: from -(pixels + 1 + tail) to +(pixels + 1); across: +-(pixels + 1)
    float along = mix(-(pixels + 1.0 + tail), pixels + 1.0, 0.5 * (aCorner.x + 1.0));
    float across = aCorner.y * (pixels + 1.0);
    vec2 side = vec2(-forward.y, forward.x);
    vec2 point = along * forward + across * side;

    vec2 offset = (aPosition + uTile - uCentre) * uScale + point;
    vec2 ndc = offset / (0.5 * uWindow);
    gl_Position = vec4(ndc.x, -ndc.y, 0.0, 1.0);
    vPoint = point;
    vAxis = -forward;
    vTail = tail;
    vColour = uPalette[clamp(int(aType + 0.5), 0, 31)];
    vPixels = pixels;
    vSpeed = speed / uSpeedScale;
}
