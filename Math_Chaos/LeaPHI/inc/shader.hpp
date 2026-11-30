#pragma once

#include <GL/glew.h>
#include <glm/glm.hpp>

#include <map>
#include <string>

// A linked GL program. Move-only: copying would compile and link the program
// again, so meshes share one Shader through a pointer instead.
class Shader {
    public:
        Shader(const char* name, const char* v_path, const char* f_path);

        Shader(const Shader& other) = delete;
        Shader& operator=(const Shader& other) = delete;
        Shader(Shader&& other) noexcept;
        Shader& operator=(Shader&& other) noexcept;
        ~Shader();

        friend void swap(Shader& first, Shader& second) noexcept;

        void use() const;

        void uniform(const std::string& name, float value) const;
        void uniform(const std::string& name, const glm::vec2& value) const;
        void uniform(const std::string& name, const glm::vec3& value) const;
        void uniform(const std::string& name, const glm::vec4& value) const;
        void uniform(const std::string& name, int value) const;
        void uniform(const std::string& name, const glm::ivec2& value) const;
        void uniform(const std::string& name, const glm::ivec3& value) const;
        void uniform(const std::string& name, const glm::ivec4& value) const;
        void uniform(const std::string& name, const glm::mat4& value) const;
    private:
        std::string m_v_source;
        std::string m_f_source;
        GLuint m_program_id;
        std::string m_program_name;
        mutable std::map<std::string, GLint> m_uniform_location_cache;

        GLint uniform_location(const std::string& name) const;
};

// Path of a file under res/: "res/<relative>" if it exists relative to the
// working directory, else the same file in the source tree (LEAPHI_RES_DIR).
std::string resource_path(const std::string& relative);

// The shader all meshes use (res/shaders/basic.*). Compiled once, on first use;
// needs a current OpenGL context.
const Shader& basic_shader();
