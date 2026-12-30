// L-systems: words, rules that rewrite every letter of a word at once, and the text format that describes a system.
#pragma once

#include <array>
#include <cctype>
#include <cstdint>
#include <cstdio>
#include <sstream>
#include <stdexcept>
#include <string>
#include <string_view>
#include <vector>

namespace lsys {

/// A mistake in a word, a rule or a system.
struct ParseError : std::runtime_error {
    using std::runtime_error::runtime_error;
};

/// One symbol of a word, with the number in brackets behind it if there is one: `F`, `+` or `+(30)`.
struct Symbol {
    char letter = 0;
    bool has_value = false;
    double value = 0;
    double value_or(double other) const { return has_value ? value : other; }
};
using Word = std::vector<Symbol>;

/// What the turtle understands besides the letters F, G (a line) and f (a step without a line).
inline constexpr std::string_view kSigns = "+-&^\\/|[]!*@%";

inline bool is_letter(char c) { return (c >= 'A' && c <= 'Z') || (c >= 'a' && c <= 'z'); }
inline bool draws_line(char c) { return c == 'F' || c == 'G'; }

/// Shortest text that gives the number back to six digits.
inline std::string number_text(double x) {
    char text[32];
    std::snprintf(text, sizeof text, "%g", x);
    return text;
}
inline double parse_number(const std::string& text, const std::string& what) {
    std::size_t used = 0;
    double x = 0;
    try {
        x = std::stod(text, &used);
    } catch (const std::exception&) {
        used = 0;
    }
    if (used == 0 || used != text.size() || !(x > -1e9 && x < 1e9)) throw ParseError(what + " is not a number: " + text);
    return x;
}

/// Reads a word such as `F[+(30)F]F`. Spaces do not count. Every [ needs its ].
inline Word parse_word(std::string_view text) {
    Word word;
    int open = 0;
    for (std::size_t i = 0; i < text.size(); ++i) {
        const char c = text[i];
        if (c == ' ' || c == '\t') continue;
        if (!is_letter(c) && kSigns.find(c) == std::string_view::npos) throw ParseError(std::string("unknown sign: ") + c);
        if (c == '[') ++open;
        if (c == ']' && --open < 0) throw ParseError("a ] without its [");
        Symbol symbol{c, false, 0};
        if (i + 1 < text.size() && text[i + 1] == '(') {
            const std::size_t end = text.find(')', i);
            if (end == std::string_view::npos) throw ParseError("a ( without its )");
            symbol.has_value = true;
            symbol.value = parse_number(std::string(text.substr(i + 2, end - i - 2)), std::string("the number behind ") + c);
            i = end;
        }
        word.push_back(symbol);
    }
    if (open) throw ParseError("a [ without its ]");
    return word;
}
inline std::string word_text(const Word& word) {
    std::string text;
    for (const Symbol& s : word) {
        text += s.letter;
        if (s.has_value) text += "(" + number_text(s.value) + ")";
    }
    return text;
}

/// One way to rewrite a letter. With several, chance decides, in proportion to their weights.
struct Choice {
    double weight = 1;
    Word word;
};
using Rules = std::array<std::vector<Choice>, 128>;
inline std::vector<Choice>& rules_of(Rules& rules, char c) { return rules[static_cast<std::size_t>(c)]; }
inline const std::vector<Choice>& rules_of(const Rules& rules, char c) { return rules[static_cast<std::size_t>(c)]; }

enum class Look {
    Line,   ///< a curve, coloured from its start to its end
    Plant,  ///< stems from brown to green
};

struct System {
    Word axiom;          ///< the word at the start
    Rules rules;         ///< applied to every letter in every step
    Rules ends;          ///< applied once, after the last step
    double angle = 90;   ///< degrees, for turns without a number of their own
    double heading = 90; ///< direction of the turtle at the start: 0 is right, 90 is up
    double width = 1;    ///< of the first line, in percent of the size of the drawing
    int steps = 4;       ///< a good number to look at
    Look look = Look::Line;

    bool random() const {
        for (const std::vector<Choice>& choices : rules)
            if (choices.size() > 1) return true;
        return false;
    }
    /// Calls `see` with every word of the system.
    template <class See> void each_word(See see) const {
        see(axiom);
        for (const Rules* set : {&rules, &ends})
            for (const std::vector<Choice>& choices : *set)
                for (const Choice& choice : choices) see(choice.word);
    }
    bool uses(std::string_view signs) const {
        bool found = false;
        each_word([&](const Word& word) {
            for (const Symbol& s : word) found = found || signs.find(s.letter) != std::string_view::npos;
        });
        return found;
    }
    /// Whether the turtle stays in the plane.
    bool planar() const { return !uses("&^\\/"); }
};

inline constexpr int kMostSteps = 40;

namespace detail {
inline std::string trimmed(const std::string& s) {
    const std::size_t from = s.find_first_not_of(" \t\r"), to = s.find_last_not_of(" \t\r");
    return from == std::string::npos ? "" : s.substr(from, to - from + 1);
}
}  // namespace detail

/// Reads a rule such as `F = FF` or, with a weight, `F:2 = FF`, and adds it.
inline void add_rule(Rules& rules, const std::string& text) {
    const std::size_t equals = text.find('=');
    if (equals == std::string::npos) throw ParseError("a rule needs a =, such as F = FF: " + text);
    const std::string left = detail::trimmed(text.substr(0, equals));
    const std::size_t colon = left.find(':');
    const std::string letter = detail::trimmed(left.substr(0, colon));
    if (letter.size() != 1 || !is_letter(letter[0])) throw ParseError("a rule starts with one letter, such as F = FF: " + text);
    Choice choice;
    if (colon != std::string::npos) choice.weight = parse_number(detail::trimmed(left.substr(colon + 1)), "the weight of " + letter);
    if (!(choice.weight > 0)) throw ParseError("the weight of " + letter + " has to be above 0");
    choice.word = parse_word(detail::trimmed(text.substr(equals + 1)));
    rules_of(rules, letter[0]).push_back(std::move(choice));
}

/// Reads a system: one entry per line, `#` starts a comment. Lines with one letter in front are rules.
///     axiom = X
///     X = F[+X][-X]
///     end X = @
///     angle = 25
///     steps = 5
/// `heading`, `width` and `look = plant` are optional.
inline System parse_system(const std::string& text) {
    System system;
    std::istringstream lines(text);
    bool has_axiom = false;
    for (std::string line; std::getline(lines, line);) {
        line = detail::trimmed(line.substr(0, line.find('#')));
        if (line.empty()) continue;
        const std::size_t equals = line.find('=');
        if (equals == std::string::npos) throw ParseError("a line needs a =: " + line);
        const std::string name = detail::trimmed(line.substr(0, equals)), value = detail::trimmed(line.substr(equals + 1));
        const auto within = [&](double low, double high) {
            const double x = parse_number(value, name);
            if (x < low || x > high) throw ParseError(name + " goes from " + number_text(low) + " to " + number_text(high));
            return x;
        };
        if (name == "axiom") system.axiom = parse_word(value), has_axiom = true;
        else if (name == "angle") system.angle = within(-360, 360);
        else if (name == "heading") system.heading = within(-360, 360);
        else if (name == "width") system.width = within(0, 20);
        else if (name == "steps") system.steps = static_cast<int>(within(0, kMostSteps));
        else if (name == "look" && (value == "plant" || value == "line")) system.look = value == "plant" ? Look::Plant : Look::Line;
        else if (name.rfind("end ", 0) == 0) add_rule(system.ends, line.substr(4));
        else if (name.size() == 1 || name.find(':') != std::string::npos) add_rule(system.rules, line);
        else throw ParseError("unknown entry: " + line);
    }
    if (!has_axiom || system.axiom.empty()) throw ParseError("a system needs an axiom, the word to start with");
    return system;
}

inline std::string system_text(const System& system) {
    std::string text = "axiom = " + word_text(system.axiom) + "\n";
    for (const bool end : {false, true})
        for (std::size_t c = 0; c < 128; ++c)
            for (const Choice& choice : (end ? system.ends : system.rules)[c])
                text += (end ? "end " : "") + std::string(1, static_cast<char>(c)) + (choice.weight != 1 ? ":" + number_text(choice.weight) : "") + " = " + word_text(choice.word) + "\n";
    text += "angle = " + number_text(system.angle) + "\nsteps = " + std::to_string(system.steps) + "\n";
    if (system.heading != 90) text += "heading = " + number_text(system.heading) + "\n";
    if (system.width != 1) text += "width = " + number_text(system.width) + "\n";
    if (system.look == Look::Plant) text += "look = plant\n";
    return text;
}

// ---- rewriting ------------------------------------------------------------------------------------------------------

/// Every letter carries a key from which chance decides about it, and hands keys down to the letters it becomes. So one
/// more step adds to a plant and changes nothing about what is already there.
inline std::uint32_t mixed(std::uint32_t z) {
    z = (z ^ (z >> 16)) * 0x85ebca6bU;
    z = (z ^ (z >> 13)) * 0xc2b2ae35U;
    return z ^ (z >> 16);
}
inline std::uint32_t child_key(std::uint32_t key, std::size_t index) { return mixed(key * 0x9e3779b1U + static_cast<std::uint32_t>(index) + 0x9e3779b9U); }

inline const Word& chosen(const std::vector<Choice>& choices, std::uint32_t key) {
    if (choices.size() == 1) return choices[0].word;
    double total = 0;
    for (const Choice& choice : choices) total += choice.weight;
    double left = (mixed(key ^ 0x5bd1e995U) + 0.5) / 4294967296.0 * total;
    for (const Choice& choice : choices)
        if ((left -= choice.weight) < 0) return choice.word;
    return choices.back().word;
}

/// Rewriting stops after this many symbols, counting those that are rewritten themselves. A rule such as A = AA would
/// go on for hours without drawing a line.
inline constexpr long long kMostWork = 50000000;

/// Goes through the word after `steps` steps from left to right without ever storing it. `visit` returns false to stop.
template <class Visit> bool expand(const System& system, const Word& word, int steps, std::uint32_t key, long long& work, Visit& visit) {
    for (std::size_t i = 0; i < word.size(); ++i) {
        if (--work < 0) return false;
        // A letter without a rule waits for the end; -1 stands for the time after it.
        const bool grows = steps > 0 && !rules_of(system.rules, word[i].letter).empty();
        const std::vector<Choice>& choices = rules_of(grows ? system.rules : system.ends, word[i].letter);
        if (steps < 0 || choices.empty()) {
            if (!visit(word[i])) return false;
        } else {
            const std::uint32_t mine = child_key(key, i);
            if (!expand(system, chosen(choices, mine), grows ? steps - 1 : -1, mine, work, visit)) return false;
        }
    }
    return true;
}
/// Returns whether it came to the end of the word.
template <class Visit> bool expand(const System& system, int steps, std::uint32_t seed, Visit visit) {
    long long work = kMostWork;
    return expand(system, system.axiom, steps, mixed(seed + 0x9e3779b9U), work, visit);
}

/// The word itself, or its beginning if it has more than `most` symbols.
inline Word word_after(const System& system, int steps, std::uint32_t seed = 1, std::size_t most = 1000000) {
    Word word;
    expand(system, steps, seed, [&](const Symbol& s) {
        if (word.size() == most) return false;
        word.push_back(s);
        return true;
    });
    return word;
}

}  // namespace lsys
