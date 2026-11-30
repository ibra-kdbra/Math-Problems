#pragma once

#include <GL/glew.h>

#include "vertex_buffer.hpp"

// Vertex/element buffers uploaded to the GPU. Move-only: copying would have to
// duplicate the GPU buffers, so it is not allowed by accident.
class Geometry {
    public:
        Geometry(const v_buffer_t& v_buffer, const e_buffer_t& e_buffer, GLenum type = GL_TRIANGLES);

        Geometry(const Geometry& other) = delete;
        Geometry& operator=(const Geometry& other) = delete;
        Geometry(Geometry&& other) noexcept;
        Geometry& operator=(Geometry&& other) noexcept;
        ~Geometry();

        friend Geometry operator+(const Geometry& first, const Geometry& second);

        v_buffer_t get_vertices() const;
        const aabb_t& bounding_box() const;

        void draw() const;
    private:
        aabb_t m_bounding_box;

        struct gbi_t { // geometry buffer ids
            GLuint vao, vbo, ebo;
            GLsizei n_elements;
            GLenum type;
        } m_gbi;

        v_buffer_t m_v_buffer;
        e_buffer_t m_e_buffer;

        static gbi_t create_geometry_buffer(const v_buffer_t& v_buffer,
                                            const e_buffer_t& e_buffer,
                                            GLenum type);
        static void destroy_geometry_buffer(const gbi_t& gbi);
};
