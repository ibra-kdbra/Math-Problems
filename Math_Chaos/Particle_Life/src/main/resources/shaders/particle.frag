#version 330 core
// Draw styles: 0 disc, 1 glow (drawn with additive blending), 2 ring, 3 speed (fast particles
// turn white).

in vec2 vLocal;
in vec3 vColour;
in float vPixels;
in float vSpeed;

uniform int uStyle;
uniform float uOpacity;

out vec4 fragColour;

void main() {
    float r = length(vLocal);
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
    }
    if (alpha <= 0.0) {
        discard;
    }
    fragColour = vec4(colour, alpha * uOpacity);
}
