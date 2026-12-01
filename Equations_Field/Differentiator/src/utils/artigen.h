/**
 * @file artigen.h
 * @author Kudryashov Ilya (kudriashov.it@phystech.edu)
 * @brief Article formatter module.
 * @version 0.1
 * @date 2022-11-24
 * 
 * @copyright Copyright (c) 2022
 * 
 */

#ifndef ARTIGEN_H
#define ARTIGEN_H

#include "lib/bin_tree.h"

struct ArticleStorage {
    const char* folder_name = NULL;
    FILE* file = NULL;
};

struct ArticleInfo {
    unsigned int max_dif_power = 0;
};

struct ArticleProject {
    ArticleStorage storage = {};

    ArticleInfo info = {};
};

/**
 * @brief Write "<folder>/<file_name>" to buffer, adding the '/' only when folder does not end with one.
 *
 * @return false (and an empty buffer) if the result does not fit into size bytes
 */
bool Article_file_path(char* buffer, size_t size, const char* folder, const char* file_name);

/**
 * @brief Create the directory and all missing parents, like mkdir -p.
 *
 * @return true if the directory exists afterwards
 */
bool make_directories(const char* path);

/**
 * @brief Open <dest_folder>/main.tex (creating the folder if needed) and write the article header.
 * On failure article->storage.file stays NULL.
 */
void Article_ctor(ArticleProject* article, const char* dest_folder);
void Article_dtor(ArticleProject* article);
bool Article_is_fine(ArticleProject* article);

void describe_differentiation(ArticleProject* article, const Equation* equation, unsigned int power);

void describe_series(ArticleProject* article, const Equation* equation, double point, unsigned int power);

void describe_tangent(ArticleProject* article, const Equation* equation, double point);

//* Highest series order: k! overflows 64 bits beyond k = 20.
static const unsigned int SERIES_MAX_POWER = 20;

/**
 * @brief Compute the derivatives f^(k)(point) for k = 0..power (power <= SERIES_MAX_POWER).
 *
 * @param values array of power + 1 elements
 * @return true if all of them are finite numbers
 */
bool series_derivatives(const Equation* equation, double point, unsigned int power, double* values);

enum TangentKind {
    TANGENT_LINE,               // f(a) and f'(a) are finite: y = f'(a)(x - a) + f(a)
    TANGENT_VERTICAL,           // f(a) is finite and |f'(a)| is infinite: x = a
    TANGENT_UNDEFINED_VALUE,    // f(a) is not a finite number: f is not defined at a
    TANGENT_UNDEFINED_SLOPE,    // f(a) is finite but f'(a) is NaN
};

//* Decide which tangent statement is true for the given f(a) and f'(a).
TangentKind classify_tangent(double value, double slope);

#endif
