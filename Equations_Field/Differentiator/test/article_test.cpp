// Tests for the article generator: Taylor coefficients, the tangent statement at points outside the
// domain, and the article file path. Run with `make test`.

#include <cmath>
#include <cstdio>
#include <cstring>
#include <initializer_list>
#include <string>
#include <sys/stat.h>
#include <unistd.h>

#include "lib/bin_tree.h"
#include "lib/grammar.h"
#include "src/utils/artigen.h"
#include "check.h"

static Equation* parse_text(const char* text) {
    LexStack stack = lexify(text);
    int caret = 0;
    Equation* eq = stack.error_at ? NULL : parse(stack, &caret);
    LexStack_dtor(&stack);
    return eq;
}

// The Taylor coefficients f^(k)(point) / k! must match the expected ones.
static void check_series(const char* text, double point, std::initializer_list<double> expected) {
    Equation* f = parse_text(text);
    const unsigned int power = (unsigned int)expected.size() - 1;
    double derivatives[SERIES_MAX_POWER + 1] = {};
    const bool finite = f && series_derivatives(f, point, power, derivatives);
    double worst = finite ? 0.0 : INFINITY;
    double factorial = 1;
    unsigned int k = 0;
    for (const double coefficient : expected) {
        if (!finite) break;
        if (k > 0) factorial *= k;
        worst = std::fmax(worst, std::fabs(derivatives[k] / factorial - coefficient));
        ++k;
    }
    CHECK(worst < 1e-12, "Taylor coefficients of %-26s at %g (max error %.1e)", text, point, worst);
    if (f) Equation_dtor(&f);
}

static void check_tangent(const char* text, double point, TangentKind expected, const char* description) {
    Equation* f = parse_text(text);
    Equation* df = Equation_diff(f, 'x');
    Equation_simplify(df);
    const TangentKind kind = classify_tangent(Equation_calculate(f, point), Equation_calculate(df, point));
    CHECK(kind == expected, "%-10s at x = %g: %s", text, point, description);
    Equation_dtor(&df);
    Equation_dtor(&f);
}

static std::string read_text(const char* path) {
    std::string text;
    FILE* file = fopen(path, "r");
    if (!file) return text;
    for (int c = fgetc(file); c != EOF; c = fgetc(file)) text += (char)c;
    fclose(file);
    return text;
}

int main() {
    check_series("sin(x)", 0, {0, 1, 0, -1.0 / 6, 0, 1.0 / 120});
    check_series("cos(x)", 0, {1, 0, -0.5, 0, 1.0 / 24});
    check_series("ln(1+x)", 0, {0, 1, -0.5, 1.0 / 3, -0.25});
    check_series("(x - 3)^2 * (7 - x) + x^2", 0, {63, -51, 14, -1, 0, 0});   // assets/simple.math
    check_series("x^3", 2, {8, 12, 6, 1});                                   // (2 + t)^3
    check_series("1/(1-x)", 0, {1, 1, 1, 1, 1});

    // Points outside the domain: no finite coefficients, and the right statement about the tangent
    double derivatives[SERIES_MAX_POWER + 1] = {};
    Equation* ln = parse_text("ln(x)");
    CHECK(!series_derivatives(ln, 0, 3, derivatives), "ln(x) has no Taylor series at 0");
    Equation_dtor(&ln);

    check_tangent("ln(x)", 0, TANGENT_UNDEFINED_VALUE, "not defined, no tangent");
    check_tangent("1/x", 0, TANGENT_UNDEFINED_VALUE, "not defined, no tangent");
    check_tangent("x^x", 0, TANGENT_UNDEFINED_SLOPE, "defined, but the derivative is not");
    check_tangent("x^(1/3)", 0, TANGENT_VERTICAL, "vertical tangent x = 0");
    check_tangent("ln(x)", 1, TANGENT_LINE, "tangent y = x - 1");
    check_tangent("x^2", 0, TANGENT_LINE, "tangent y = 0");

    // Article file path: with or without a trailing '/', and too long for the buffer
    char path[64] = "";
    CHECK(Article_file_path(path, sizeof(path), "./", "main.tex") && strcmp(path, "./main.tex") == 0,
          "path for './' is '%s'", path);
    CHECK(Article_file_path(path, sizeof(path), "article/", "main.tex") && strcmp(path, "article/main.tex") == 0,
          "path for 'article/' is '%s'", path);
    CHECK(Article_file_path(path, sizeof(path), "article", "main.tex") && strcmp(path, "article/main.tex") == 0,
          "path for 'article' is '%s'", path);
    CHECK(Article_file_path(path, sizeof(path), "", "main.tex") && strcmp(path, "main.tex") == 0,
          "path for '' is '%s'", path);
    const std::string long_folder(100, 'a');
    CHECK(!Article_file_path(path, sizeof(path), long_folder.c_str(), "main.tex") && path[0] == '\0',
          "a path longer than the buffer is rejected");

    // The article is written into a folder that does not exist yet
    char folder_template[] = "/tmp/differentiator_test_XXXXXX";
    const char* base = mkdtemp(folder_template);
    CHECK(base != NULL, "temporary folder created");
    if (base) {
        const std::string folder = std::string(base) + "/nested/article/";
        ArticleProject article = {};
        Article_ctor(&article, folder.c_str());
        const bool opened = Article_is_fine(&article);
        if (opened) Article_dtor(&article);
        const std::string file = folder + "main.tex";
        const std::string text = read_text(file.c_str());
        CHECK(opened && text.find("\\documentclass{article}") == 0 && text.find("\\end{document}") != std::string::npos,
              "article written to %s", file.c_str());
        remove(file.c_str());
        rmdir(folder.c_str());
        rmdir((std::string(base) + "/nested").c_str());
        rmdir(base);
    }

    return TEST_RESULT();
}
