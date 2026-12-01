#version 120
// Draws a textured rectangle: a text panel or the (scaled) rendering. The corners of the rectangle
// in normalised device coordinates are u_rect = (left, bottom, right, top).
attribute vec2 a_corner;
uniform vec4 u_rect;
varying vec2 v_uv;

void main() {
    v_uv = a_corner * 0.5 + 0.5;
    vec2 t = a_corner * 0.5 + 0.5;
    gl_Position = vec4(mix(u_rect.xy, u_rect.zw, t), 0.0, 1.0);
}
