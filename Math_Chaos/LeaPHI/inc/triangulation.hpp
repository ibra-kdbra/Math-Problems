#pragma once

#include <vector>

#include <glm/glm.hpp>

// Constrained Delaunay triangulation of a simple polygon given as an outline in the xy-plane
// (z is ignored). Returns triangles as triples of indices into `outline`, counter-clockwise.
//
// No vertices are added. Consecutive duplicate points are skipped, so their indices may be unused.
// The polygon may be given in either orientation and must not self-intersect.
std::vector<unsigned> triangulate_xy_plane(const std::vector<glm::vec3>& outline);
