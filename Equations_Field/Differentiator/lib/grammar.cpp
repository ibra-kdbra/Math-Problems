#include "grammar.h"

#include <ctype.h>
#include <cstring>

#include "util/dbg/debug.h"

#define GRAM(name) Equation* name(const LexStack& stack, int* caret)
#define CHECK_INPUT() do {                                                                          \
    _LOG_FAIL_CHECK_(stack.buffer, "error", ERROR_REPORTS, return NULL, NULL, EINVAL);              \
    _LOG_FAIL_CHECK_(*caret < (int)stack.size, "error", ERROR_REPORTS, return NULL, NULL, EINVAL);  \
    log_printf(STATUS_REPORTS, "status", "Called parsing of lexeme at index %d (type: %d).\n",      \
                                          *caret, (int)stack.buffer[*caret].type);                  \
}while (0)

//* Record a syntax error at the current lexeme (the first error wins), free `value` and return NULL.
#define CERROR(message) do {                                                                \
    if (!stack.parse_error) {                                                               \
        stack.parse_error = (message);                                                      \
        stack.parse_error_at = stack.buffer[*caret].address;                                \
        log_printf(ERROR_REPORTS, "error", "Syntax error at \"%-20s\": %s\n",               \
                stack.buffer[*caret].address, (message));                                   \
    }                                                                                       \
    Equation_dtor(&value);                                                                  \
    return NULL;                                                                            \
}while (0)

//* Assign the result of a sub-rule, or free `value` and return NULL if it failed.
#define ASSIGN_AND_CHECK(variable, expression) do {     \
    variable = (expression);                            \
    if (!(variable)) {                                  \
        Equation_dtor(&value);                          \
        return NULL;                                    \
    }                                                   \
} while (0)

static Lex current(const LexStack& stack, const int* caret) { return stack.buffer[*caret]; }

long LexStack_error_column(const LexStack* stack) {
    if (!stack || !stack->line) return 0;
    const char* at = stack->error_at ? stack->error_at : stack->parse_error_at;
    if (!at) return 0;
    return (at - stack->line) + 1;
}

void LexStack_ctor(LexStack* stack, size_t start_size) {
    stack->capacity = start_size;
    stack->buffer = (Lex*) calloc(stack->capacity, sizeof(*stack->buffer));
}

void LexStack_dtor(LexStack* stack) {
    free(stack->buffer);
    stack->capacity = 0;
    stack->size = 0;
}

void LexStack_push(LexStack* stack, Lex lexeme) {
    if (stack->size + 1 >= stack->capacity) {
        stack->capacity *= 2;
        Lex* new_buf = (Lex*)calloc(stack->capacity, sizeof(*stack->buffer));
        _LOG_FAIL_CHECK_(new_buf, "error", ERROR_REPORTS, return, &errno, ENOMEM);
        memcpy(new_buf, stack->buffer, stack->size * sizeof(*stack->buffer));
        free(stack->buffer);
        stack->buffer = new_buf;
        for (size_t id = stack->size; id < stack->capacity; ++id) {
            stack->buffer[id] = {};
        }
    }
    stack->buffer[stack->size++] = lexeme;
    log_printf(STATUS_REPORTS, "status", "Pushed lexeme of type %d {.value = { .ch = %d, .dbl = %lg }} "
                "at \"%-10s\" to index %ld.\n",
                (int) lexeme.type, (int) lexeme.value.ch, lexeme.value.dbl, lexeme.address, (long int)stack->size - 1);
}


LexStack lexify(const char* line) {
    LexStack stack = {};
    LexStack_ctor(&stack, 1);
    stack.line = line;

    const char* iter = line;

    for (int shift = 1; *iter != '\n' && *iter != '\0' && *iter != EOF; iter += shift, shift = 1) {
        char letter = *iter;

        if (isblank(letter)) continue;

        bool is_operator = false;
        for (size_t id = 0; id < OP_TYPE_COUNT; id++) {
            if (strncmp(iter, OP_TEXT_REPS[id], strlen(OP_TEXT_REPS[id])))
                continue;
            LexStack_push(&stack, { .type = (LexType)id, .address = iter });
            shift = (int)strlen(OP_TEXT_REPS[id]);
            is_operator = true;
            break;
        }

        if (isalpha(letter) && !is_operator) {
            if (!isalpha(iter[1])) {
                LexStack_push(&stack, { .type = LEX_VAR, .value = { .ch = letter }, .address = iter });
            } else {
                // a multi-letter name that is not a known function, e.g. tan or a typo
                stack.error_at = iter;
                break;
            }
        }

        if (is_operator || isalpha(letter)) continue;

        if (isdigit(letter) || (letter == '.' && isdigit(iter[1]))) {
            const char* dbl_end = iter;  // v~~~~ Why the F this function demands non-const pointers?
            double value = strtod(iter, (char**)&dbl_end);
            LexStack_push(&stack, { .type = LEX_NUM, .value = { .dbl = value }, .address = iter });
            shift = (int)(dbl_end - iter);
        } else if (letter == '(') {
            LexStack_push(&stack, { .type = LEX_OP_BRACKET, .address = iter });
        } else if (letter == ')') {
            LexStack_push(&stack, { .type = LEX_CL_BRACKET, .address = iter });
        } else if (letter != '\r') {
            // any other character (e.g. '@', ',' or '=') is not part of the syntax
            stack.error_at = iter;
            break;
        }
    }
    LexStack_push(&stack, { .type = LEX_OP_TERM, .address = iter });

    return stack;
}


GRAM(parse) {
    Equation* value = NULL;
    ASSIGN_AND_CHECK(value, parse_expr(stack, caret));

    if (current(stack, caret).type == LEX_CL_BRACKET) CERROR("unmatched ')'");
    if (current(stack, caret).type != LEX_OP_TERM) CERROR("expected an operator or the end of the expression");

    return value;
}

GRAM(parse_expr) {
    CHECK_INPUT();
    Equation* value = NULL;
    ASSIGN_AND_CHECK(value, parse_mult(stack, caret));
    while (current(stack, caret).type == LEX_PLUS || current(stack, caret).type == LEX_MINUS) {
        LexType type = stack.buffer[(*caret)++].type;
        Equation* next_arg = NULL;
        ASSIGN_AND_CHECK(next_arg, parse_mult(stack, caret));
        value = Equation_new(TYPE_OP, { .op = type==LEX_PLUS ? OP_ADD : OP_SUB }, value, next_arg);
    }
    return value;
}

GRAM(parse_mult) {
    CHECK_INPUT();
    Equation* value = NULL;
    ASSIGN_AND_CHECK(value, parse_unary(stack, caret));
    while (current(stack, caret).type == LEX_MUL || current(stack, caret).type == LEX_DIV) {
        LexType type = stack.buffer[(*caret)++].type;
        Equation* next_arg = NULL;
        ASSIGN_AND_CHECK(next_arg, parse_unary(stack, caret));
        value = Equation_new(TYPE_OP, { .op = type==LEX_MUL ? OP_MUL : OP_DIV }, value, next_arg);
    }
    return value;
}

GRAM(parse_unary) {
    CHECK_INPUT();
    Equation* value = NULL;
    if (current(stack, caret).type == LEX_MINUS) {
        ++*caret;
        Equation* operand = NULL;
        ASSIGN_AND_CHECK(operand, parse_unary(stack, caret));
        value = Equation_new(TYPE_OP, { .op = OP_MUL },
                             Equation_new(TYPE_CONST, { .dbl = -1.0 }, NULL, NULL), operand);
    } else {
        ASSIGN_AND_CHECK(value, parse_pow(stack, caret));
    }
    return value;
}

GRAM(parse_pow) {
    CHECK_INPUT();
    Equation* value = NULL;
    ASSIGN_AND_CHECK(value, parse_brackets(stack, caret));

    // Right recursion: the exponent is itself a (signed) power, so a^b^c = a^(b^c).
    if (current(stack, caret).type == LEX_POW) {
        ++*caret;
        Equation* exponent = NULL;
        ASSIGN_AND_CHECK(exponent, parse_unary(stack, caret));
        value = Equation_new(TYPE_OP, { .op = OP_POW }, value, exponent);
    }
    return value;
}

GRAM(parse_brackets) {
    CHECK_INPUT();
    Equation* value = NULL;
    if (current(stack, caret).type == LEX_OP_BRACKET) {
        ++*caret;
        ASSIGN_AND_CHECK(value, parse_expr(stack, caret));
        if (current(stack, caret).type != LEX_CL_BRACKET) CERROR("expected ')'");
        ++*caret;
    } else {
        ASSIGN_AND_CHECK(value, parse_function(stack, caret));
    }
    return value;
}

GRAM(parse_function) {
    CHECK_INPUT();
    Equation* value = NULL;
    const LexType type = current(stack, caret).type;
    if (type == LEX_SIN || type == LEX_COS || type == LEX_LN) {
        ++*caret;
        const LexType after_name = current(stack, caret).type;
        if (after_name != LEX_OP_BRACKET) CERROR("expected '(' after the function name");
        ++*caret;
        Equation* argument = NULL;
        ASSIGN_AND_CHECK(argument, parse_expr(stack, caret));
        value = Equation_new(TYPE_OP, { .op = (Operator)type }, Equation_new(TYPE_CONST, {}, NULL, NULL), argument);
        if (current(stack, caret).type != LEX_CL_BRACKET) CERROR("expected ')'");
        ++*caret;
    } else if (type == LEX_NUM || type == LEX_VAR) {
        ASSIGN_AND_CHECK(value, parse_number(stack, caret));
    } else if (type == LEX_OP_TERM) {
        CERROR("unexpected end of the expression, expected a number, a variable, a function or '('");
    } else {
        CERROR("expected a number, a variable, a function or '('");
    }
    return value;
}

GRAM(parse_number) {
    CHECK_INPUT();
    Equation* value = NULL;
    if (current(stack, caret).type == LEX_NUM) {
        ASSIGN_AND_CHECK(value, Equation_new(TYPE_CONST, { .dbl = stack.buffer[*caret].value.dbl }, NULL, NULL));
        ++*caret;
    } else if (current(stack, caret).type == LEX_VAR) {
        ASSIGN_AND_CHECK(value, Equation_new(TYPE_VAR, { .id = (unsigned long)stack.buffer[*caret].value.ch },
            NULL, NULL));
        ++*caret;
    } else {
        CERROR("expected a number or a variable");
    }
    return value;
}
