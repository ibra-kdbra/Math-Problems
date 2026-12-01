/**
 * @file grammar.h
 * @author Kudryashov Ilya (kudriashov.it@phystech.edu)
 * @brief Text parsing functions.
 * @version 0.1
 * @date 2022-11-22
 * 
 * @copyright Copyright (c) 2022
 * 
 */

#ifndef GRAMMAR_H
#define GRAMMAR_H

#include "bin_tree.h"

enum LexType {
    LEX_PLUS = OP_ADD,
    LEX_MINUS = OP_SUB,
    LEX_MUL = OP_MUL,
    LEX_DIV = OP_DIV,
    LEX_SIN = OP_SIN,
    LEX_COS = OP_COS,
    LEX_POW = OP_POW,
    LEX_LN = OP_LN,

    LEX_OP_TERM,

    LEX_OP_BRACKET,
    LEX_CL_BRACKET,

    LEX_VAR,
    LEX_NUM,
};

union LexValue {
    double dbl;
    char ch;
};

struct Lex {
    LexType type = LEX_OP_TERM;
    LexValue value = { .ch = 0 };
    const char* address = NULL;
};

struct LexStack {
    Lex* buffer = NULL;
    size_t size = 0;
    size_t capacity = 0;
    const char* line = NULL;      // the text that was split into lexemes (for error columns)
    const char* error_at = NULL;  // first unknown identifier or character, if any (lexing stops there)

    // Set by parse() when the lexemes do not form an expression: where, and what was expected there.
    mutable const char* parse_error_at = NULL;
    mutable const char* parse_error = NULL;
};

void LexStack_ctor(LexStack* stack, size_t start_size);
void LexStack_dtor(LexStack* stack);

void LexStack_push(LexStack* stack, Lex lexeme);


LexStack lexify(const char* line);

/**
 * @brief 1-based column of the parse (or lexing) error in stack.line, 0 if there is none.
 */
long LexStack_error_column(const LexStack* stack);

// Every parsing function returns NULL on a syntax error, after recording it in
// stack.parse_error / stack.parse_error_at. The partially built tree is freed.
#define GRAM_FUNCTION(name) Equation* name(const LexStack& stack, int* caret);

//* G = eq END
GRAM_FUNCTION(parse); 

//* eq = mult ([+-]mult)*
GRAM_FUNCTION(parse_expr);

//* mult = unary ([*/]unary)*
GRAM_FUNCTION(parse_mult);

//* unary = '-'unary | pow                  (-x is parsed as (-1)*x, and -x^2 as -(x^2))
GRAM_FUNCTION(parse_unary);

//* pow = brackets ('^'unary)?              (right associative: 2^3^2 = 2^(3^2), 2^-x = 2^(-x))
GRAM_FUNCTION(parse_pow);

//* brackets = function | '('eq')'
GRAM_FUNCTION(parse_brackets);

//* function = number | ((sin|cos|ln)'('eq')')
GRAM_FUNCTION(parse_function);

//* number = std::double | std::alpha
GRAM_FUNCTION(parse_number);

#undef GRAM_FUNCTION

#endif