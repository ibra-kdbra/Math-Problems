/**
 * @file main.c
 * @author Ilya Kudryashov (kudriashov.it@phystech.edu)
 * @brief Equation differentiator.
 * @version 0.1
 * @date 2022-08-26
 * 
 * @copyright Copyright (c) 2022
 * 
 */

#include <stdio.h>
#include <stdlib.h>
#include <cstring>
#include <ctype.h>

#include "lib/util/dbg/debug.h"
#include "lib/util/argparser.h"
#include "lib/alloc_tracker/alloc_tracker.h"
#include "lib/file_helper.h"

#include "utils/config.h"

#include "lib/bin_tree.h"
#include "lib/grammar.h"
#include "utils/artigen.h"

#include "utils/main_utils.h"

#define MAIN

#define MAKE_WRAPPER(name) void* __wrapper_##name[] = {&name}

/**
 * @brief Print the first line of the input with a marker under the given 1-based column.
 */
static void show_error_position(const char* line, long column) {
    const char* end = line;
    while (*end && *end != '\n' && *end != '\r') ++end;
    fprintf(stderr, "  %.*s\n  %*s^\n", (int)(end - line), line, (int)(column - 1), "");
}

// Errors are reported by main itself. errno is cleared before exiting so that the exit hook
// (log_end_program) does not print a stale value left by the C library, e.g. ERANGE from log(0).
#define exit_main(status) do { errno = 0; return_clean(status); } while (0)

int main(const int argc, const char** argv) {
    atexit(log_end_program);

    start_local_tracking();

    unsigned int log_threshold = STATUS_REPORTS;
    MAKE_WRAPPER(log_threshold);
    int differentiation_power = 2;
    MAKE_WRAPPER(differentiation_power);
    int series_power = 5;
    MAKE_WRAPPER(series_power);
    double series_point = 0.0;
    MAKE_WRAPPER(series_point);

    ActionTag line_tags[] = {
        #include "cmd_flags/main_flags.h"
    };
    const int number_of_tags = ARR_SIZE(line_tags);

    parse_args(argc, argv, number_of_tags, line_tags);
    log_init("program_log.html", log_threshold, &errno);
    print_label();

    const char* f_name = get_input_file_name(argc, argv, DEFAULT_DB_NAME);

    log_printf(STATUS_REPORTS, "status", "Opening file %s as the equation source.\n", f_name);

    char* source_equation = read_whole(f_name);
    if (!source_equation) {
        fprintf(stderr, "Error: cannot open '%s': %s\n", f_name, strerror(errno));
        exit_main(EXIT_FAILURE);
    }

    log_printf(STATUS_REPORTS, "status", "File content:\n%s\n", source_equation);

    srand((unsigned int)get_simple_hash(source_equation, source_equation + strlen(source_equation)));

    LexStack eq_lex_stack = lexify(source_equation);
    int lex_caret = 0;

    if (eq_lex_stack.error_at) {
        size_t length = 0;
        while (isalpha(eq_lex_stack.error_at[length])) ++length;
        const long column = LexStack_error_column(&eq_lex_stack);
        if (length > 0) {
            fprintf(stderr, "Error: unknown function '%.*s' at column %ld (supported: sin, cos, ln).\n",
                    (int)length, eq_lex_stack.error_at, column);
        } else {
            fprintf(stderr, "Error: unexpected character '%c' at column %ld.\n", *eq_lex_stack.error_at, column);
        }
        show_error_position(source_equation, column);
        LexStack_dtor(&eq_lex_stack);
        free(source_equation);
        exit_main(EXIT_FAILURE);
    }

    log_printf(STATUS_REPORTS, "status", "Lexeme stack size = %ld.\n", (long int)eq_lex_stack.size);
    _log_printf(STATUS_REPORTS, "status", "Lexeme stack capacity = %ld.\n", (long int)eq_lex_stack.capacity);

    Equation* equation = parse(eq_lex_stack, &lex_caret);
    track_allocation(equation, Equation_dtor);

    if (!equation) {
        const long column = LexStack_error_column(&eq_lex_stack);
        fprintf(stderr, "Error: %s at column %ld.\n",
                eq_lex_stack.parse_error ? eq_lex_stack.parse_error : "invalid expression", column);
        if (column > 0) show_error_position(source_equation, column);
        LexStack_dtor(&eq_lex_stack);
        free(source_equation);
        exit_main(EXIT_FAILURE);
    }

    LexStack_dtor(&eq_lex_stack);

    free(source_equation);

    Equation_dump(equation, ABSOLUTE_IMPORTANCE);
    if (Equation_get_error(equation)) {
        fprintf(stderr, "Error: the expression tree is malformed.\n");
        exit_main(EXIT_FAILURE);
    }

    ArticleProject article = {};
    Article_ctor(&article, "./");
    if (!Article_is_fine(&article)) {
        fprintf(stderr, "Error: cannot create the article file: %s\n", strerror(errno));
        exit_main(EXIT_FAILURE);
    }
    track_allocation(article, Article_dtor);

    fprintf(article.storage.file, "\n\\subsection{Derivatives}\n\n");

    describe_differentiation(&article, equation, (unsigned int)max(0, differentiation_power));

    fprintf(article.storage.file, "\n\\subsection{Series representation}\n\n");

    describe_series(&article, equation, series_point, (unsigned int)max(0, series_power));

    fprintf(article.storage.file, "\n\\subsection{Tangent at $X=%lg$}\n\n", series_point);

    describe_tangent(&article, equation, series_point);

    // Domain errors while evaluating (log(0), 0^-1, ...) are reported in the article, not as a failure.
    exit_main(EXIT_SUCCESS);
}
