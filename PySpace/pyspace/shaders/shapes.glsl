// Signed distance helpers used by the GLSL that pyspace/compiler.py generates for shapes.

// exact signed distance to the box |q_i| <= h_i
float sd_box(vec3 q, vec3 h) {
    vec3 e = abs(q) - h;
    return length(max(e, 0.0)) + min(max(e.x, max(e.y, e.z)), 0.0);
}

// exact signed distance to the rectangle |q_i| <= h_i
float sd_rect(vec2 q, vec2 h) {
    vec2 e = abs(q) - h;
    return length(max(e, 0.0)) + min(max(e.x, e.y), 0.0);
}

// largest signed distance to the four faces of the tetrahedron with vertices
// r(1,1,1), r(1,-1,-1), r(-1,1,-1), r(-1,-1,1)
float sd_tetrahedron(vec3 q, float r) {
    float m = max(max(-q.x - q.y - q.z, -q.x + q.y + q.z), max(q.x - q.y + q.z, q.x + q.y - q.z));
    return (m - r) / sqrt(3.0);
}

// distance to the infinite cylinder of radius r around the line through 0 along unit u
float sd_line(vec3 q, vec3 u, float r) {
    return length(q - dot(q, u) * u) - r;
}
