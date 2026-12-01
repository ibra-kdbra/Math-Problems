#include "parser.hpp"

#include <cctype>
#include <cmath>
#include <cstdlib>
#include <vector>

#include "limits.hpp"

namespace calc {

namespace {

enum class TokenType { Number, Name, Symbol, End };

struct Token {
    TokenType type = TokenType::End;
    std::size_t column = 1;
    std::string text;          // the characters of the token
    double value = 0;          // TokenType::Number
};

struct Failure {
    ParseError error;
};

bool is_digit(char c) { return std::isdigit(static_cast<unsigned char>(c)) != 0; }
bool is_letter(char c) { return std::isalpha(static_cast<unsigned char>(c)) != 0; }

std::vector<Token> tokenize(std::string_view text) {
    std::vector<Token> tokens;
    std::size_t i = 0;
    while (i < text.size()) {
        const char c = text[i];
        if (c == ' ' || c == '\t') {
            ++i;
            continue;
        }
        Token token;
        token.column = i + 1;
        if (is_digit(c) || (c == '.' && i + 1 < text.size() && is_digit(text[i + 1]))) {
            std::size_t end = i;
            while (end < text.size() && is_digit(text[end])) ++end;
            if (end < text.size() && text[end] == '.') {
                ++end;
                while (end < text.size() && is_digit(text[end])) ++end;
            }
            // exponent only when digits follow: "2e" is the number 2 and then Euler's number
            if (end < text.size() && (text[end] == 'e' || text[end] == 'E')) {
                std::size_t digits = end + 1;
                if (digits < text.size() && (text[digits] == '+' || text[digits] == '-')) ++digits;
                if (digits < text.size() && is_digit(text[digits])) {
                    end = digits;
                    while (end < text.size() && is_digit(text[end])) ++end;
                }
            }
            token.type = TokenType::Number;
            token.text = std::string(text.substr(i, end - i));
            token.value = std::strtod(token.text.c_str(), nullptr);
            if (!std::isfinite(token.value)) throw Failure{{token.column, "the number '" + token.text + "' is too large"}};
            i = end;
        } else if (is_letter(c)) {
            std::size_t end = i;
            while (end < text.size() && is_letter(text[end])) ++end;
            token.type = TokenType::Name;
            token.text = std::string(text.substr(i, end - i));
            i = end;
        } else if (std::string_view("+-*/^()").find(c) != std::string_view::npos) {
            token.type = TokenType::Symbol;
            token.text = std::string(1, c);
            ++i;
        } else {
            const std::string shown = std::isprint(static_cast<unsigned char>(c)) ? std::string(1, c) : "\\x" + std::to_string(static_cast<unsigned char>(c));
            throw Failure{{i + 1, "unexpected character '" + shown + "'"}};
        }
        tokens.push_back(std::move(token));
    }
    Token end;
    end.type = TokenType::End;
    end.column = text.size() + 1;
    tokens.push_back(end);
    return tokens;
}

class Parser {
public:
    explicit Parser(std::vector<Token> tokens) : tokens_(std::move(tokens)) {}

    Expr parse_all() {
        Expr e = expression();
        if (peek().type != TokenType::End) fail(peek(), "unexpected '" + peek().text + "'");
        return e;
    }

private:
    const Token& peek() const { return tokens_[position_]; }

    bool accept(const char* symbol) {
        if (peek().type == TokenType::Symbol && peek().text == symbol) {
            ++position_;
            return true;
        }
        return false;
    }

    [[noreturn]] static void fail(const Token& token, const std::string& message) {
        throw Failure{{token.column, message}};
    }

    [[noreturn]] void fail_here(const std::string& expected) const { fail(peek(), expected); }

    // Guards the recursion against inputs such as ten thousand '(' in a row.
    struct Depth {
        explicit Depth(Parser& parser) : parser_(parser) {
            if (++parser_.depth_ > kMaxDepth) fail(parser_.peek(), "expression nested too deeply");
        }
        ~Depth() { --parser_.depth_; }
        Depth(const Depth&) = delete;
        Depth& operator=(const Depth&) = delete;
        Parser& parser_;
    };
    static constexpr int kMaxDepth = limits::kMaxNesting;

    // An expression built from `at` on; refused when the tree gets deeper than the limit (a long
    // chain of "1+1+1+..." is deep without any nesting).
    Expr bounded(const Expr& e, const Token& at) const {
        if (e->depth > static_cast<std::uint32_t>(limits::kMaxTreeDepth)) fail(at, "expression nested too deeply");
        return e;
    }

    Expr expression() {
        Expr e = term();
        for (;;) {
            const Token& at = peek();
            if (accept("+")) e = bounded(add(e, term()), at);
            else if (accept("-")) e = bounded(subtract(e, term()), at);
            else return e;
        }
    }

    Expr term() {
        Expr e = unary();
        for (;;) {
            const Token& at = peek();
            if (accept("*")) e = bounded(multiply(e, unary()), at);
            else if (accept("/")) e = bounded(divide(e, unary()), at);
            else return e;
        }
    }

    Expr unary() {
        const Depth depth(*this);
        const Token& at = peek();
        if (accept("-")) return bounded(negate(unary()), at);
        return power_level();
    }

    Expr power_level() {
        Expr base = primary();
        const Token& at = peek();
        if (accept("^")) return bounded(power(base, unary()), at);
        return base;
    }

    Expr primary() {
        const Token token = peek();
        switch (token.type) {
            case TokenType::Number:
                ++position_;
                return number(Number::from_literal(token.text, token.value));
            case TokenType::Name: {
                ++position_;
                if (token.text == "pi") return constant(Constant::Pi);
                if (token.text == "e") return constant(Constant::E);
                if (const auto f = function_by_name(token.text)) {
                    if (!accept("(")) fail_here("expected '(' after " + token.text);
                    Expr argument = expression();
                    if (!accept(")")) fail_here("expected ')'");
                    return bounded(call(*f, argument), token);
                }
                if (token.text.size() == 1 && token.text[0] >= 'a' && token.text[0] <= 'z') return variable(token.text[0]);
                fail(token, "unknown name '" + token.text + "'");
            }
            case TokenType::Symbol:
                if (token.text == "(") {
                    ++position_;
                    Expr inner = expression();
                    if (!accept(")")) fail_here("expected ')'");
                    return inner;
                }
                fail(token, "unexpected '" + token.text + "'");
            case TokenType::End:
                fail(token, "unexpected end of input");
        }
        fail(token, "unexpected input");
    }

    std::vector<Token> tokens_;
    std::size_t position_ = 0;
    int depth_ = 0;
};

}  // namespace

ParseResult parse(std::string_view text) {
    ParseResult result;
    if (text.size() > limits::kMaxInputChars) {
        result.error = ParseError{limits::kMaxInputChars + 1,
                                  "the expression is longer than " + std::to_string(limits::kMaxInputChars) + " characters"};
        return result;
    }
    try {
        Parser parser(tokenize(text));
        result.expression = parser.parse_all();
    } catch (const Failure& failure) {
        result.error = failure.error;
    }
    return result;
}

std::string describe(const ParseError& error, std::string_view text) {
    std::string out = "Error: " + error.message + " at column " + std::to_string(error.column) + ".\n  ";
    out += text;
    out += "\n  " + std::string(error.column > 0 ? error.column - 1 : 0, ' ') + "^\n";
    return out;
}

}  // namespace calc
