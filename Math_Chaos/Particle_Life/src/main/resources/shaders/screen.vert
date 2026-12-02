#version 330 core
// A single triangle that covers the whole viewport, generated from the vertex index.

out vec2 vUv;

void main() {
    vec2 p = vec2(float((gl_VertexID & 1) << 2), float((gl_VertexID & 2) << 1)); // (0,0) (4,0) (0,4)
    vUv = 0.5 * p;
    gl_Position = vec4(p - 1.0, 0.0, 1.0);
}
