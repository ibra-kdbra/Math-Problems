// The built-in pixel font and the ASCII spelling of the overlay text.

#include "check.hpp"
#include "overlay_text.hpp"
#include "pixel_font.hpp"
#include "quadratic_map.hpp"

#include <random>
#include <string>

using namespace chaos;
using testing::check;

namespace {

void glyphsAreWellFormed()
{
    for (const Glyph& g : glyphs) {
        for (const auto row : g.rows)
            check(row.size() == static_cast<std::size_t>(kGlyphWidth) && row.find_first_not_of("#.") == std::string_view::npos,
                  std::string("glyph '") + g.symbol + "' has 5 cells of '#' or '.' per row");
    }
    for (std::size_t i = 0; i < glyphs.size(); ++i)
        for (std::size_t j = i + 1; j < glyphs.size(); ++j)
            check(glyphs[i].symbol != glyphs[j].symbol, std::string("'") + glyphs[i].symbol + "' is defined once");
    // different glyphs look different (a blank in the table would be a missing character)
    for (std::size_t i = 0; i < glyphs.size(); ++i)
        for (std::size_t j = i + 1; j < glyphs.size(); ++j)
            check(glyphs[i].rows != glyphs[j].rows, std::string("'") + glyphs[i].symbol + "' and '" + glyphs[j].symbol + "' differ");
    check(findGlyph('x') == findGlyph('X') && findGlyph('x') != nullptr, "lower case uses the capitals");
    check(findGlyph('~') == nullptr && findGlyph('\0') == nullptr, "unknown symbols have no glyph");
}

void asciiSpelling()
{
    check(asciiText("x\xC2\xB2 - y\xC2\xB2") == "x^2 - y^2", "the superscript two");
    check(asciiText("a\xE2\x88\x92" "b") == "a-b" && asciiText("a\xE2\x80\x93" "b") == "a-b", "minus signs and dashes");
    check(asciiText("2\xC3\x97" "3") == "2x3", "the multiplication sign");
    check(asciiText("x\xE2\x80\xB2") == "x'", "the prime");
    check(asciiText("caf\xC3\xA9") == "caf?", "anything else becomes ?");
    check(asciiText("") == "" && asciiText("plain ASCII 123") == "plain ASCII 123", "ASCII passes through");
    check(asciiText("x\xE2") == "x?", "a cut-off sequence does not read past the end");
}

// Every character the overlay can print must have a glyph, so that the fallback never shows holes.
void overlayCanBeDrawn()
{
    std::mt19937 rng(5);
    for (int k = 0; k < 3000; ++k) {
        const QuadraticMap map = randomMap(rng);
        StatusInfo s;
        s.code = encode(map);
        s.xEquation = formatComponent(map, 0);
        s.yEquation = formatComponent(map, 1);
        s.t = -3.0 + 6.0 * (k % 100) / 100.0;
        s.fps = 59.7;
        s.dots = 400000;
        s.automatic = k % 2 == 0;
        s.paused = k % 3 == 0;
        s.reverse = k % 5 == 0;
        s.speed = k % 3 - 1;
        s.enteringCode = k % 7 == 0;
        s.entry = "SJZ_";
        s.message = "Saved " + s.code + " to saved.txt";
        for (const std::string& line : statusLines(s))
            for (const char c : asciiText(line))
                if (findGlyph(c) == nullptr) {
                    check(false, std::string("no glyph for '") + c + "' in: " + line);
                    return;
                }
    }
    for (const std::string& line : helpLines())
        for (const char c : asciiText(line))
            check(findGlyph(c) != nullptr, std::string("no glyph for '") + c + "' in the help");
    for (const char c : kCodeAlphabet)
        check(findGlyph(c) != nullptr, std::string("no glyph for the code letter '") + c + "'");
    for (const char* text : {"Dot size 10", "Trails: permanent", "Round, anti-aliased dots", "Glow: overlapping dots add up",
                             "Could not write chaos_20260101_120000.png", "A code is six characters from _ and A to Z",
                             "Automatic mode: a new equation after each sweep", "Hiding the first 100 iterates"})
        for (const char c : asciiText(text))
            check(findGlyph(c) != nullptr, std::string("no glyph for '") + c + "' in: " + text);
}

}  // namespace

int main()
{
    glyphsAreWellFormed();
    asciiSpelling();
    overlayCanBeDrawn();
    return testing::report("font_test");
}
