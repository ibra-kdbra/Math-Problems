#version 330 core
// Draw styles: 0 disc, 1 glow (additive blending), 2 ring, 3 speed (fast particles turn white),
// 4 speed-fade (slow particles dim), 5 white, 6 flat (no antialiasing), 7 comet (tail along the
// velocity). The shape is a capsule: a disc whose centre may slide along the tail.

in vec2 vPoint;
in vec2 vAxis;
in float vTail;
in vec3 vColour;
in float vPixels;
in float vSpeed;

uniform int uStyle;
uniform float uOpacity;

out vec4 fragColour;

void main() {
    // distance to the tail segment [0, vTail] along vAxis, as a fraction of the radius
    float along = clamp(dot(vPoint, vAxis), 0.0, vTail);
    float r = length(vPoint - vAxis * along) / vPixels;
    float edge = 1.0 / vPixels;                       // one pixel, in units of the radius
    float disc = 1.0 - smoothstep(1.0 - edge, 1.0 + edge, r);
    if (uStyle == 1) {
        float glow = 0.6 * exp(-3.0 * r * r) * step(r, 1.0);
        fragColour = vec4(vColour * glow * uOpacity, 1.0);
        return;
    }
    vec3 colour = vColour;
    float alpha = disc;
    if (uStyle == 2) {
        float inner = smoothstep(0.55 - edge, 0.55 + edge, r);
        alpha *= max(inner, 0.15);
    } else if (uStyle == 3) {
        colour = mix(vColour, vec3(1.0), clamp(vSpeed, 0.0, 1.0) * 0.85);
    } else if (uStyle == 4) {
        alpha *= mix(0.12, 1.0, clamp(vSpeed, 0.0, 1.0));
    } else if (uStyle == 5) {
        colour = vec3(1.0);
    } else if (uStyle == 6) {
        alpha = step(r, 1.0);
    } else if (uStyle == 7) {
        float fade = vTail > 0.0 ? 1.0 - 0.85 * (along / vTail) : 1.0;
        alpha *= fade;
    }
    if (alpha <= 0.0) {
        discard;
    }
    fragColour = vec4(colour, alpha * uOpacity);
}
