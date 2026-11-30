#pragma once

#include <glm/glm.hpp>

#include <cstdio>
#include <cstdlib>
#include <string>

#include "util_math.hpp"

// GL(x) runs x and, in debug builds (NDEBUG not defined), checks glGetError()
// afterwards and exits with a message on error.
#ifndef NDEBUG
#define GL(x) x;                                                               \
              {                                                                \
                  int gl_error = glGetError();                                 \
                  if (gl_error != GL_NO_ERROR) {                               \
                      std::fprintf(stderr, "OpenGL error: %d near '%s:%d'\n",  \
                              gl_error, __FILE__, __LINE__);                   \
                      std::exit(gl_error);                                     \
                  }                                                            \
              }
#else
#define GL(x) x
#endif

std::string to_string(const glm::vec2& value);
std::string to_string(const glm::vec3& value);

void sleep(int ms);

glm::vec3 arc_ball_mapping(glm::vec2 screen_vec, glm::ivec2 screen_size);

float noise_p(float range);  // [0, range]
float noise_np(float range); // [-range, range]
bool noise_b();
