#pragma once

#include <vector>

#include "geometry.hpp"
#include "object3D.hpp"
#include "shader.hpp"

// Geometry drawn with a shared Shader (not owned; it must outlive the mesh).
// Move-only, like Geometry.
class Mesh : public Object3D {
    public:
        Mesh(Geometry&& geometry, const Shader& shader);

        Mesh(Mesh&&) noexcept = default;
        Mesh& operator=(Mesh&&) noexcept = default;

        // Concatenated geometry of both meshes, drawn with the first one's shader.
        friend Mesh operator+(const Mesh& first, const Mesh& second);

        const Shader& shader() const;

        v_buffer_t get_vertices() const;

        unsigned n_children() const;
        Mesh& child(unsigned i);
        const Mesh& child(unsigned i) const;
        void add(Mesh&& new_child);

        void draw() const;
    private:
        Geometry m_geometry;
        const Shader* m_shader;

        std::vector<Mesh> m_children;
};
