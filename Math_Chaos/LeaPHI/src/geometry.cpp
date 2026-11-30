#include <geometry.hpp>

#include <assert.h>
#include <stdexcept>
#include <utility>

#include "util.hpp"

static constexpr GLuint NO_BUFFER = 0;

[[maybe_unused]] static bool is_aligned(std::size_t v_floats, std::size_t n_elements, GLenum type) {
    if (n_elements == 0) {
        return true;
    }
    const std::size_t n_vertices = v_floats / VERTEX_FLOATS;

    switch (type) {
        case GL_POINTS:
            return (n_vertices >= 1);
        case GL_LINE_LOOP:
            return (n_vertices >= 1) && (n_elements >= 2);
        case GL_LINES:
            return (n_vertices >= 2) && (n_elements % 2 == 0);
        case GL_TRIANGLES:
            return (n_vertices >= 3) && (n_elements % 3 == 0);
        default:
            throw std::runtime_error("GL_TYPE not supported");
    }
}

// public interface  +=+ - +=+ - +=+ - +=+ - +=+ - +=+ - +=+ - +=+ - +=+ - +=+ +

Geometry::Geometry(const v_buffer_t& v_buffer, const e_buffer_t& e_buffer, GLenum type)
    : m_bounding_box(compute_bounding_box(v_buffer)),
      m_gbi(create_geometry_buffer(v_buffer, e_buffer, type)),
      m_v_buffer(v_buffer), m_e_buffer(e_buffer) {
}

Geometry::Geometry(Geometry&& other) noexcept
    : m_bounding_box(other.m_bounding_box),
      m_gbi(std::exchange(other.m_gbi, gbi_t{NO_BUFFER, NO_BUFFER, NO_BUFFER, 0, other.m_gbi.type})),
      m_v_buffer(std::move(other.m_v_buffer)),
      m_e_buffer(std::move(other.m_e_buffer)) {
}
Geometry& Geometry::operator=(Geometry&& other) noexcept {
    if (this != &other) {
        destroy_geometry_buffer(m_gbi);

        m_bounding_box = other.m_bounding_box;
        m_gbi = std::exchange(other.m_gbi, gbi_t{NO_BUFFER, NO_BUFFER, NO_BUFFER, 0, other.m_gbi.type});
        m_v_buffer = std::move(other.m_v_buffer);
        m_e_buffer = std::move(other.m_e_buffer);
    }

    return *this;
}
Geometry::~Geometry() {
    destroy_geometry_buffer(m_gbi);
}

Geometry operator+(const Geometry& first, const Geometry& second) {
    if (first.m_gbi.type != second.m_gbi.type) {
        throw std::runtime_error("Geometry::operator+() for different gbi types");
    }

    v_buffer_t v_combined = first.m_v_buffer;
    v_combined.insert(v_combined.end(), second.m_v_buffer.begin(), second.m_v_buffer.end());

    e_buffer_t e_combined = first.m_e_buffer;
    const unsigned offset = unsigned(first.m_v_buffer.size() / VERTEX_FLOATS);
    for (unsigned e : second.m_e_buffer) {
        e_combined.push_back(e + offset);
    }

    return Geometry(v_combined, e_combined, first.m_gbi.type);
}

v_buffer_t Geometry::get_vertices() const {
    return m_v_buffer;
}
const aabb_t& Geometry::bounding_box() const {
    return m_bounding_box;
}

void Geometry::draw() const {
    if (m_gbi.n_elements == 0) {
        return;
    }
    GL(glBindVertexArray(m_gbi.vao));
    GL(glDrawElements(m_gbi.type, m_gbi.n_elements, GL_UNSIGNED_INT, NULL));
    GL(glBindVertexArray(0));
}

// private interface +=+ - +=+ - +=+ - +=+ - +=+ - +=+ - +=+ - +=+ - +=+ - +=+ +

Geometry::gbi_t Geometry::create_geometry_buffer(const v_buffer_t& v_buffer,
                                                 const e_buffer_t& e_buffer,
                                                 GLenum type) {
    assert(v_buffer.size() % VERTEX_FLOATS == 0);
    assert(is_aligned(v_buffer.size(), e_buffer.size(), type));

    const GLsizeiptr v_size = GLsizeiptr(sizeof(float) * v_buffer.size());
    const GLsizeiptr e_size = GLsizeiptr(sizeof(unsigned) * e_buffer.size());

    // data() is valid (possibly null) for empty vectors, and glBufferData accepts size 0.
    GLuint vao;
    GL(glGenVertexArrays(1, &vao));
    GL(glBindVertexArray(vao));

    GLuint vbo;
    GL(glGenBuffers(1, &vbo));
    GL(glBindBuffer(GL_ARRAY_BUFFER, vbo));
    GL(glBufferData(GL_ARRAY_BUFFER, v_size, v_buffer.data(), GL_STATIC_DRAW));
    GL(glVertexAttribPointer(0, 3, GL_FLOAT, GL_FALSE, VERTEX_FLOATS*sizeof(float), (void *)0));
    GL(glVertexAttribPointer(1, 3, GL_FLOAT, GL_FALSE, VERTEX_FLOATS*sizeof(float), (void *)(3*sizeof(float))));
    GL(glEnableVertexAttribArray(0));
    GL(glEnableVertexAttribArray(1));

    GLuint ebo;
    GL(glGenBuffers(1, &ebo));
    GL(glBindBuffer(GL_ELEMENT_ARRAY_BUFFER, ebo));
    GL(glBufferData(GL_ELEMENT_ARRAY_BUFFER, e_size, e_buffer.data(), GL_STATIC_DRAW));

    GL(glBindVertexArray(0));
    GL(glBindBuffer(GL_ARRAY_BUFFER, 0));
    GL(glBindBuffer(GL_ELEMENT_ARRAY_BUFFER, 0));

    return {vao, vbo, ebo, GLsizei(e_buffer.size()), type};
}
void Geometry::destroy_geometry_buffer(const Geometry::gbi_t& gbi) {
    if (gbi.vao == NO_BUFFER) {
        return; // moved-from object
    }
    GL(glBindVertexArray(0));
    GL(glBindBuffer(GL_ARRAY_BUFFER, 0));
    GL(glBindBuffer(GL_ELEMENT_ARRAY_BUFFER, 0));

    GL(glDeleteBuffers(1, &gbi.ebo));
    GL(glDeleteBuffers(1, &gbi.vbo));
    GL(glDeleteVertexArrays(1, &gbi.vao));
}
