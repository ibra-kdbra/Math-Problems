#include "artigen.h"

#include <string.h>
#include <math.h>
#include <errno.h>
#include <sys/stat.h>

#include "lib/util/util.h"

#include "lib/util/dbg/logger.h"
#include "lib/util/dbg/debug.h"

#include "config.h"

#define INIT_PRINT_BUFFER() static char formula_buffer[MAX_FORMULA_LENGTH] = "";    \
    memset(formula_buffer, 0, sizeof(formula_buffer));                              \
    caret_t formula_caret = formula_buffer

/**
 * @brief Print one of the transition phrases into the article.
 * 
 * @param article 
 */
static void put_transition(ArticleProject* article);

/**
 * @brief Replace variable under equation with equation derivative.
 * 
 * @param equation 
 */
void diff_in_place(Equation** equation);

bool Article_file_path(char* buffer, size_t size, const char* folder, const char* file_name) {
    if (!buffer || size == 0 || !folder || !file_name) return false;
    const size_t folder_length = strlen(folder);
    const bool needs_separator = folder_length > 0 && folder[folder_length - 1] != '/';
    const int written = snprintf(buffer, size, "%s%s%s", folder, needs_separator ? "/" : "", file_name);
    if (written < 0 || (size_t)written >= size) {
        buffer[0] = '\0';
        return false;
    }
    return true;
}

bool make_directories(const char* path) {
    if (!path || !*path) return true;
    char partial[FILENAME_MAX] = "";
    const size_t length = strlen(path);
    if (length >= sizeof(partial)) return false;
    // Create every prefix ending at a '/' and then the whole path, like mkdir -p
    for (size_t index = 1; index <= length; ++index) {
        if (index != length && path[index] != '/') continue;
        memcpy(partial, path, index);
        partial[index] = '\0';
        if (mkdir(partial, 0777) != 0 && errno != EEXIST) return false;
    }
    errno = 0;
    return true;
}

void Article_ctor(ArticleProject* article, const char* dest_folder) {
    _LOG_FAIL_CHECK_(article, "error", ERROR_REPORTS, return, &errno, EFAULT);
    _LOG_FAIL_CHECK_(dest_folder, "error", ERROR_REPORTS, return, &errno, EFAULT);

    char full_file_name[FILENAME_MAX] = "";
    _LOG_FAIL_CHECK_(Article_file_path(full_file_name, sizeof(full_file_name), dest_folder, ART_MAIN_NAME),
                     "error", ERROR_REPORTS, return, &errno, ENAMETOOLONG);
    _LOG_FAIL_CHECK_(make_directories(dest_folder), "error", ERROR_REPORTS, return, NULL, 0);

    article->storage.folder_name = dest_folder;
    article->storage.file = fopen(full_file_name, "w");
    _LOG_FAIL_CHECK_(article->storage.file, "error", ERROR_REPORTS, return, &errno, ENOENT);

    fprintf(article->storage.file, "%s", ARTICLE_PREFIX);

    _LOG_FAIL_CHECK_(article->storage.file, "error", ERROR_REPORTS, return, &errno, ENOENT);
}

void Article_dtor(ArticleProject* article) {
    _LOG_FAIL_CHECK_(Article_is_fine(article), "error", ERROR_REPORTS, return, &errno, EINVAL);

    fprintf(article->storage.file, "%s", ARTICLE_POSTFIX);

    fclose(article->storage.file);
    article->storage.file =  NULL;

    article->storage.folder_name = "";
    article->info.max_dif_power = 0;
}

bool Article_is_fine(ArticleProject* article) {
    if (!article || !article->storage.file) return false;
    return true;
}

#define FILL_PRINT_BUFFER(eq) do {                      \
    formula_caret = formula_buffer;                     \
    Equation_write_as_tex(eq, &formula_caret, &errno);  \
    *formula_caret = '\0';                              \
} while (0)

//* Printf for article.
#define PUT(...) fprintf(article->storage.file, __VA_ARGS__)

void describe_differentiation(ArticleProject* article, const Equation* equation, unsigned int power) {
    _LOG_FAIL_CHECK_(Article_is_fine(article), "error", ERROR_REPORTS, return, &errno, EINVAL);
    _LOG_FAIL_CHECK_(!Equation_get_error(equation), "error", ERROR_REPORTS, return, &errno, EINVAL);

    Equation* current_stage = Equation_copy(equation);
    unsigned int cur_power = 0;

    while (cur_power < article->info.max_dif_power && cur_power < power) {
        diff_in_place(&current_stage);

        ++cur_power;
    }

    INIT_PRINT_BUFFER();

    if (cur_power > 0) {
        FILL_PRINT_BUFFER(equation);
        PUT("We have already proven the statement\n\\[(%s)^{(%ld)}=", formula_buffer, (long int)cur_power);

        FILL_PRINT_BUFFER(current_stage);
        PUT("%s\\]\n", formula_buffer);

        if (cur_power < power) {
            PUT("Let\'s now continue calculating derivatives.\\newline\n");
        }
    }

    while (cur_power < power) {
        put_transition(article);

        FILL_PRINT_BUFFER(current_stage);
        PUT("\\[(%s)'=", formula_buffer);

        diff_in_place(&current_stage);

        FILL_PRINT_BUFFER(current_stage);
        PUT("%s\\]\n", formula_buffer);

        ++cur_power;

        if(current_stage->type == TYPE_CONST) {
            PUT("As we know, any degree derivative of the constant is equal to "
                "zero, so we can stop differentiating at this point.\\newline\n");
            cur_power = (unsigned int)-1;
        }
    }

    Equation_dtor(&current_stage);

    if (cur_power > article->info.max_dif_power) article->info.max_dif_power = cur_power;
}

bool series_derivatives(const Equation* equation, double point, unsigned int power, double* values) {
    if (!equation || !values) return false;
    Equation* current_stage = Equation_copy(equation);
    bool finite = true;
    for (unsigned int k = 0; k <= power; ++k) {
        if (k > 0) diff_in_place(&current_stage);
        values[k] = Equation_calculate(current_stage, point);
        finite = finite && isfinite(values[k]);
    }
    Equation_dtor(&current_stage);
    return finite;
}

void describe_series(ArticleProject* article, const Equation* equation, double point, unsigned int power) {
    _LOG_FAIL_CHECK_(Article_is_fine(article), "error", ERROR_REPORTS, return, &errno, EINVAL);
    _LOG_FAIL_CHECK_(!Equation_get_error(equation), "error", ERROR_REPORTS, return, &errno, EINVAL);

    INIT_PRINT_BUFFER();

    PUT("Let's first calculate equation derivatives.\\newline\n");
    describe_differentiation(article, equation, power);

    // k! overflows 64 bits beyond k = 20
    if (power > SERIES_MAX_POWER) power = SERIES_MAX_POWER;
    double derivatives[SERIES_MAX_POWER + 1] = {};
    if (!series_derivatives(equation, point, power, derivatives)) {
        unsigned int first_undefined = 0;
        while (first_undefined < power && isfinite(derivatives[first_undefined])) ++first_undefined;
        if (first_undefined == 0) {
            PUT("The function is not defined at $x=%lg$, so it has no Taylor series at this point.\n", point);
        } else {
            PUT("The derivative of order %u is not defined at $x=%lg$, so the function has no Taylor series "
                "of order %u at this point.\n", first_undefined, point, power);
        }
        return;
    }

    PUT("Then we can just place values to previously calculated derivatives and paste them to the series formula.\n");

    FILL_PRINT_BUFFER(equation);
    PUT("\\[%s=", formula_buffer);

    // f(x) = sum_k f^(k)(a) / k! * (x - a)^k + o((x - a)^n)
    unsigned long long factorial = 1;
    bool any_term = false;
    for (unsigned int k = 0; k <= power; ++k) {
        if (k > 0) factorial *= k;

        const double value = derivatives[k];
        if (is_equal(value, 0.0)) continue;

        double top = fabs(value);
        unsigned long long bottom = factorial;
        if (is_equal(top, round(top)) && top < 9.0e18) {
            const unsigned long long div = gcd((unsigned long long)round(top), bottom);
            if (div > 1) {
                top /= (double)div;
                bottom /= div;
            }
        }

        if (value < 0) PUT("-");
        else if (any_term) PUT("+");

        const bool unit = bottom == 1 && is_equal(top, 1.0);
        if (bottom != 1) PUT("\\frac{%lg}{%llu}", top, bottom);
        else if (k == 0 || !unit) PUT("%lg", top);

        if (k > 0) {
            if (is_equal(point, 0.0)) PUT("x");
            else PUT("(x%+lg)", -point);
            if (k > 1) PUT("^{%u}", k);
        }
        any_term = true;
    }
    if (!any_term) PUT("0");

    if (power > 0) {
        if (!is_equal(point, 0.0)) PUT("+o((x%+lg)", -point);
        else PUT("+o(x");
        if (power > 1) {
            PUT("^{%d}", (int)power);
        }
        PUT(")");
    } else {
        PUT("+o(1)");
    }

    PUT("\\]");
}

void describe_tangent(ArticleProject* article, const Equation* equation, double point) {
    _LOG_FAIL_CHECK_(Article_is_fine(article), "error", ERROR_REPORTS, return, &errno, EINVAL);
    _LOG_FAIL_CHECK_(!Equation_get_error(equation), "error", ERROR_REPORTS, return, &errno, EINVAL);

    INIT_PRINT_BUFFER();

    const double value = Equation_calculate(equation, point);

    Equation* deriv = Equation_diff(equation, 'x');
    Equation_simplify(deriv);

    const double slope_k = Equation_calculate(deriv, point);

    FILL_PRINT_BUFFER(equation);
    PUT("To find the tangent, first we need to calculate first derivative of the equation at point $x=%lg$.\n", point);
    PUT("\\[(%s)'=", formula_buffer);

    FILL_PRINT_BUFFER(deriv);
    if (isfinite(value) && isfinite(slope_k)) PUT("%s=%lg\\]\n", formula_buffer, slope_k);
    else PUT("%s\\]\n", formula_buffer);

    const TangentKind kind = classify_tangent(value, slope_k);
    switch (kind) {
    case TANGENT_UNDEFINED_VALUE:
        PUT("The function itself is not defined at $x=%lg$, so it has no tangent at this point.\\newline\n\n", point);
        break;
    case TANGENT_UNDEFINED_SLOPE:
        PUT("The function is defined at $x=%lg$, but its derivative is not, so it has no tangent "
            "at this point.\\newline\n\n", point);
        break;
    case TANGENT_VERTICAL:
        PUT("As we can see, derivative at this point is reaching infinity, "
            "meaning, that tangent at this point is a vertical line $x=%lg$\\newline\n\n", point);
        break;
    case TANGENT_LINE:
    default:
        PUT("Using this data we can assume that the tangent at given point is $y=%lgx%+lg$\\newline\n\n",
            slope_k, value - slope_k * point);
        break;
    }

    PUT(ARTICLE_GRAPH_PREFIX_TEMPLATE, point, point);

    formula_caret = formula_buffer;
    Equation_write_as_formula(equation, &formula_caret, &errno);
    *formula_caret = '\0';
    PUT(ARTICLE_GRAPH_TEMPLATE, point, point, "blue", formula_buffer);

    if (kind == TANGENT_LINE) {
        const char* tangent_formula = dynamic_sprintf("%lf*x%+lf", slope_k, value - slope_k * point);
        PUT(ARTICLE_GRAPH_TEMPLATE, point, point, "red", tangent_formula);
        free((void*)tangent_formula);
        tangent_formula = NULL;
    }

    PUT(ARTICLE_GRAPH_SUFFIX);

    Equation_dtor(&deriv);
}

TangentKind classify_tangent(double value, double slope) {
    if (!isfinite(value)) return TANGENT_UNDEFINED_VALUE;
    if (isnan(slope)) return TANGENT_UNDEFINED_SLOPE;
    if (isinf(slope)) return TANGENT_VERTICAL;
    return TANGENT_LINE;
}

static void put_transition(ArticleProject* article) {
    PUT("%s", TRANSITION_PHRASES[(unsigned int)rand() % TRANSITION_PHRASE_COUNT]);
}

void diff_in_place(Equation** equation) {
    _LOG_FAIL_CHECK_(!Equation_get_error(*equation), "error", ERROR_REPORTS, return, &errno, EINVAL);

    Equation* next_stage = Equation_diff(*equation, 'x');
    Equation_dtor(equation);
    *equation = next_stage;
    Equation_simplify(*equation);
}
