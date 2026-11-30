#pragma once

#include <optional>

#include "mesh.hpp"

#define DEFAULT_LEAF_SIZE 1.0f
#define FULLY_GROWN 1.0f

class Leaf {
    public:
        // f: generation factor [-1,1] and size_factor: size of fully grown leaf
        Leaf(float f, float size_factor = DEFAULT_LEAF_SIZE);
        Leaf();

        // leaf mesh at growth stage g, where g > 1.0f just scales it up and
        // g <= 0 gives an empty mesh
        Mesh mesh(float growth_stage = FULLY_GROWN) const;

        // Mesh to draw at growth stage g > 0, cached between frames. Below full
        // growth it is rebuilt only when g moves to another of GROWTH_STEPS levels;
        // from g = 1 on the fully grown mesh is reused and `scale` is set to the
        // uniform scale to apply (1 below full growth). Returns nullptr while the
        // leaf is too small to draw.
        const Mesh* cached_mesh(float growth_stage, float& scale) const;

        static constexpr int GROWTH_STEPS = 512;
    private:
        float m_f;
        float m_size_factor;
        glm::vec3 m_color;

        mutable int m_cache_key = -1;
        mutable std::optional<Mesh> m_cache;
};
