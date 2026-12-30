// Checks the rewriting against a second, simpler rewriter, the growth numbers against closed formulas, and the drawings
// against what is known about the curves. All seeds are fixed, so a run always gives the same result.
#include "gallery.hpp"
#include "growth.hpp"
#include "picture.hpp"

#include <cstdio>
#include <map>
#include <set>
#include <sstream>
#include <string>

using namespace lsys;

namespace {

int checks = 0, failures = 0;

void check(bool ok, const std::string& what) {
    ++checks;
    if (ok) return;
    ++failures;
    std::printf("FAILED: %s\n", what.c_str());
}
void near(double value, double expected, double tolerance, const std::string& what) {
    char text[96];
    std::snprintf(text, sizeof text, ": %.12g, expected %.12g", value, expected);
    check(std::abs(value - expected) <= tolerance, what + text);
}
template <class Run> void fails(Run run, const std::string& part) {
    try {
        run();
    } catch (const ParseError& e) {
        check(std::string(e.what()).find(part) != std::string::npos, "the message \"" + std::string(e.what()) + "\" names \"" + part + "\"");
        return;
    }
    check(false, "a mistake is reported: " + part);
}
const System& gallery(std::string_view id) {
    static std::map<std::string, System> all;
    if (all.empty())
        for (const Entry& e : kGallery) all[e.id] = parse_system(e.text);
    return all.at(std::string(id));
}
const double kGolden = (1 + std::sqrt(5.0)) / 2;

void reading() {
    const Word word = parse_word(" F[+(30.5) F ] !(0.5)-");
    check(word.size() == 7 && word[2].letter == '+' && word[2].value == 30.5 && word[2].has_value && !word[0].has_value, "numbers behind symbols");
    check(word_text(word) == "F[+(30.5)F]!(0.5)-", "a word as text");
    fails([] { parse_word("F[+F"); }, "[ without its ]");
    fails([] { parse_word("F]F"); }, "] without its [");
    fails([] { parse_word("F][F"); }, "] without its [");
    fails([] { parse_word("F?"); }, "unknown sign: ?");
    fails([] { parse_word("+(30"); }, "( without its )");
    fails([] { parse_word("+(3x)"); }, "not a number: 3x");
    fails([] { parse_word("+()"); }, "not a number");
    fails([] { parse_system("X = F\n"); }, "axiom");
    fails([] { parse_system("axiom =\n"); }, "axiom");
    fails([] { parse_system("axiom = F\nFF = F\n"); }, "unknown entry");
    fails([] { parse_system("axiom = F\nlook = green\n"); }, "unknown entry");
    fails([] { parse_system("axiom = F\nangle 30\n"); }, "needs a =");
    fails([] { parse_system("axiom = F\nsteps = 41\n"); }, "steps goes from 0 to 40");
    fails([] { parse_system("axiom = F\nF:0 = F\n"); }, "above 0");
    fails([] { parse_system("axiom = F\n+ = F\n"); }, "one letter");
    const System s = parse_system("# a comment\n axiom = X # another\n\nX:2 = F X\nX : 0.5 = f\nend X = @(2)\nangle=-12.5\nheading = 0\nwidth = 3\nsteps = 7\nlook = plant\r\n");
    check(s.random() && rules_of(s.rules, 'X').size() == 2 && rules_of(s.rules, 'X')[1].weight == 0.5 && rules_of(s.ends, 'X').size() == 1, "rules with weights");
    check(s.angle == -12.5 && s.heading == 0 && s.width == 3 && s.steps == 7 && s.look == Look::Plant && s.planar(), "settings");
    check(!parse_system("axiom = F&F\n").planar() && !parse_system("axiom = F\nend F = /F\n").planar(), "in space");
    for (const Entry& e : kGallery) {
        const System one = parse_system(e.text), two = parse_system(system_text(one));
        check(system_text(one) == system_text(two) && word_after(one, 2).size() == word_after(two, 2).size() && one.heading == two.heading && one.width == two.width && one.look == two.look, std::string("written and read again: ") + e.id);
    }
}

/// Rewrites a whole word at once, the way the definition says it. Only without chance.
Word rewrite(const Word& word, const Rules& rules) {
    Word next;
    for (const Symbol& s : word) {
        const std::vector<Choice>& choices = rules_of(rules, s.letter);
        if (choices.empty()) next.push_back(s);
        else next.insert(next.end(), choices[0].word.begin(), choices[0].word.end());
    }
    return next;
}

void rewriting() {
    for (const Entry& e : kGallery) {
        const System& s = gallery(e.id);
        if (s.random()) continue;
        Word word = s.axiom;
        for (int n = 0; n <= 4; ++n) {
            check(word_text(rewrite(word, s.ends)) == word_text(word_after(s, n)), std::string("the same word as step by step: ") + e.id);
            word = rewrite(word, s.rules);
        }
    }
    const System algae = parse_system("axiom = A\nA = AB\nB = A\n");
    check(word_text(word_after(algae, 5)) == "ABAABABAABAAB", "algae");
    const System gone = parse_system("axiom = ABA\nA =\nB = B\n");
    check(word_text(word_after(gone, 1)) == "B" && word_after(gone, 0).size() == 3, "an empty rule");
    // A letter without a rule meets its end rule once, whenever it came up.
    const System late = parse_system("axiom = X\nX = YX\nend X = @\nend Y = XY\n");
    check(word_text(word_after(late, 3)) == "XYXYXY@", "end rules are applied once");
    check(word_after(gallery("dragon"), 12, 1, 100).size() == 100, "only the beginning of a word");
    long long seen = 0;
    check(!expand(parse_system("axiom = A\nA = AA\n"), 40, 1, [&](const Symbol&) { return ++seen, true; }) && seen > kMostWork / 4 && seen <= kMostWork, "stops before it takes for ever");
}

void chance() {
    // Every X leaves the letter of its choice, so the word is the list of decisions.
    const System coin = parse_system("axiom = X\nX:3 = aX\nX:1 = bX\n");
    const std::string word = word_text(word_after(coin, 40, 5)), before = word_text(word_after(coin, 39, 5));
    check(word.substr(0, 39) == before.substr(0, 39), "one more step changes nothing about the older part");
    check(word == word_text(word_after(coin, 40, 5)) && word != word_text(word_after(coin, 40, 6)), "a seed repeats");
    int a = 0, same = 0, total = 0;
    for (std::uint32_t seed = 0; seed < 1000; ++seed) {
        const std::string w = word_text(word_after(coin, 40, seed));
        for (std::size_t i = 0; i < 40; ++i) a += w[i] == 'a', ++total;
        for (std::size_t i = 1; i < 40; ++i) same += w[i] == w[i - 1];
    }
    near(static_cast<double>(a) / total, 0.75, 4 * std::sqrt(0.75 * 0.25 / total), "three to one");
    near(static_cast<double>(same) / 39000, 0.625, 4 * std::sqrt(0.625 * 0.375 / 39000), "neighbours decide on their own");
    // Letters next to each other, too.
    const System row = parse_system("axiom = XXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXX\nX:1 = a\nX:1 = b\n");
    int ones = 0, pairs = 0;
    for (std::uint32_t seed = 0; seed < 1000; ++seed) {
        const std::string w = word_text(word_after(row, 1, seed));
        for (std::size_t i = 0; i < 40; ++i) ones += w[i] == 'a', pairs += i && w[i] == w[i - 1];
    }
    near(ones / 40000.0, 0.5, 0.01, "one to one"), near(pairs / 39000.0, 0.5, 0.0102, "side by side");

    // The mean of many plants is what the matrix says.
    for (const char* id : {"wild", "tree"}) {
        const Growth growth(gallery(id));
        double sum = 0, squares = 0;
        constexpr int kPlants = 2000;
        for (std::uint32_t seed = 0; seed < kPlants; ++seed) {
            const double lines = static_cast<double>(draw(gallery(id), 4, seed).lines);
            sum += lines, squares += lines * lines;
        }
        const double mean = sum / kPlants, deviation = std::sqrt(squares / kPlants - mean * mean);
        near(mean, growth.lines(4), 4 * deviation / std::sqrt(kPlants), std::string("lines on average: ") + id);
    }
}

void growing() {
    for (const Entry& e : kGallery) {
        const System& s = gallery(e.id);
        if (s.random()) continue;
        const Growth growth(s);
        for (int n = 0; n <= 4; ++n) {
            std::map<char, double> count;
            const Word word = word_after(s, n);
            for (const Symbol& symbol : word) ++count[symbol.letter];
            const std::vector<double> counts = growth.counts(n);
            bool same = true;
            for (std::size_t i = 0; i < counts.size(); ++i) same = same && counts[i] == count[growth.letters()[i]];
            check(same && growth.length(n) == static_cast<double>(word.size()) && growth.lines(n) == count['F'] + count['G'], std::string("counted without rewriting: ") + e.id);
        }
    }
    const auto known = [](const std::string& id, double rate, double scale) {
        const Growth growth(gallery(id));
        near(growth.rate(), rate, 1e-9, "lines per step: " + id);
        near(growth.scale().value_or(0), scale, 1e-9, "size per step: " + id);
        near(growth.dimension().value_or(0), std::log(rate) / std::log(scale), 1e-9, "dimension: " + id);
    };
    known("snowflake", 4, 3), known("arrowhead", 3, 2), known("dragon", 2, std::sqrt(2.0)), known("c-curve", 2, std::sqrt(2.0));
    known("gosper", 7, std::sqrt(7.0)), known("hilbert", 4, 2), known("cube", 8, 2), known("weed", 3, 2), known("bush", 8, 2);
    known("penrose", kGolden * kGolden, kGolden);
    const Growth wild(gallery("wild")), spruce(gallery("spruce")), lupin(gallery("lupin"));
    near(wild.rate(), (3 * 3 + 2 * 2 + 2 * 2) / 7.0, 1e-9, "wild: shoots per shoot on average");
    near(Growth(gallery("tree")).rate(), (3 * 3 + 2 * 2) / 5.0, 1e-9, "branches per branch on average");
    check(!wild.scale() && !Growth(gallery("tree")).scale(), "no size with chance or shrinking steps");
    near(spruce.rate(), 1, 1e-6, "the spruce grows like a polynomial"), near(lupin.rate(), 1, 1e-6, "so does the lupin");
    check(!spruce.dimension() && !lupin.dimension(), "and has no dimension");
    check(spruce.degree() == 3 && lupin.degree() == 2 && !wild.degree() && Growth(parse_system("axiom = FX\nX = X+\n")).degree() == 0 && Growth(parse_system("axiom = X\nX = FX\n")).degree() == 1, "but like a power");
    // One F of the stem per step, five B for each of them, and two C for each B, all of which go on.
    for (int n = 0; n <= 40; n += 8) near(spruce.lines(n), 1 + n + 5 * (n * (n - 1) / 2.0 + 2 * n * (n - 1) * (n - 2) / 6.0), 1e-6, "lines of the spruce");

    const Growth algae(parse_system("axiom = A\nA = AB\nB = A\n"));
    for (int n = 0, a = 1, b = 2; n <= 30; ++n) near(algae.length(n), a, 0, "Fibonacci numbers"), std::swap(a, b), b += a;
    near(Growth(parse_system("axiom = F\nF = FfF\nf = fff\n")).dimension().value_or(0), std::log(2) / std::log(3), 1e-9, "Cantor's dust");
    near(Growth(parse_system("axiom = F\nF = +F-F\nangle = 137\n")).scale().value_or(0), 2 * std::cos(137 * kPi / 360), 1e-9, "any angle");
    // A letter that never comes up, or that never leads to a line, does not count.
    near(Growth(parse_system("axiom = F\nF = FFQ\nQ = QQQ\nZ = FFFFFZZZZZ\n")).rate(), 2, 1e-9, "letters without lines");
    near(Growth(parse_system("axiom = F\nF = FF\nZ = ZZZZZF\n")).scale().value_or(0), 2, 1e-9, "letters that never come up");
    near(Growth(parse_system("axiom = F(2)X\nX = F(2)X\n")).scale().value_or(0), 1, 1e-6, "a straight stem");
    check(!Growth(parse_system("axiom = X\nX = X+\n")).scale() && Growth(parse_system("axiom = X\nX = X+\n")).rate() == 0, "nothing to draw");
    check(!Growth(parse_system("axiom = X\nX = XX\nend X = F(2)|FF|\n")).scale(), "there and back again");
    check(!Growth(parse_system("axiom = X\nX = XX\nend X = F+F+F\nangle = 120\n")).scale(), "once around a triangle");
    // Another well-known set of rules for the same tiling draws lines more and more often. The largest eigenvalue of its
    // ways is 1.87, but no letter has a part in it: the tiling grows by the golden ratio.
    const Growth often(parse_system("axiom = [X]++[X]++[X]++[X]++[X]\nW = YF++ZF----XF[-YF----WF]++\nX = +YF--ZF[---WF--XF]+\nY = -WF++XF[+++YF++ZF]-\nZ = --YF++++WF[+ZF++++XF]--XF\nF =\nangle = 36\n"));
    near(often.scale().value_or(0), kGolden, 1e-6, "the long way to Penrose's tiling");
}

using Point = std::array<long, 3>;
Point rounded(const Vec& p) { return {std::lround(p.x * 1000), std::lround(p.y * 1000), std::lround(p.z * 1000)}; }
std::set<Point> points(const Drawing& d) {
    std::set<Point> all;
    for (const Part& p : d.parts) all.insert(rounded(p.from)), all.insert(rounded(p.to));
    return all;
}
/// How often every line is drawn, in either direction.
std::map<std::pair<Point, Point>, int> edges(const Drawing& d) {
    std::map<std::pair<Point, Point>, int> all;
    for (const Part& p : d.parts) {
        const Point a = rounded(p.from), b = rounded(p.to);
        ++all[{std::min(a, b), std::max(a, b)}];
    }
    return all;
}
double way(const Drawing& d) { return size(d.parts.back().to - d.parts.front().from); }

void curves() {
    for (int n = 0; n <= 5; ++n) {
        const Drawing snow = draw(gallery("snowflake"), n);
        double area = 0;
        for (const Part& p : snow.parts) area += (p.from.x * p.to.y - p.to.x * p.from.y) / 2;
        near(way(snow), 0, 1e-9 * snow.extent(), "the snowflake is closed");
        near(std::abs(area), std::sqrt(3.0) / 4 * std::pow(9, n) * (1 + 0.6 * (1 - std::pow(4 / 9.0, n))), 1e-6 * std::pow(9, n), "area of the snowflake");
        check(n == 0 || points(snow).size() == snow.lines, "it never meets itself");

        const Drawing arrow = draw(gallery("arrowhead"), n);
        near(way(arrow), std::pow(2, n), 1e-9 * way(arrow), "side of the triangle");
        const Drawing hilbert = draw(gallery("hilbert"), n);
        const double side = std::pow(2, n);
        check(n == 0 || (points(hilbert).size() == static_cast<std::size_t>(side * side) && hilbert.lines + 1 == points(hilbert).size()), "Hilbert's curve visits every square once");
        near(hilbert.high.x - hilbert.low.x, side - 1, 1e-9, "and fills a square"), near(hilbert.high.y - hilbert.low.y, side - 1, 1e-9, "of that height");
        const Drawing gosper = draw(gallery("gosper"), n);
        near(way(gosper), std::pow(7, n / 2.0), 1e-6, "way of the Gosper curve");
        check(points(gosper).size() == gosper.lines + 1, "it visits every point once");
    }
    for (int n = 0; n <= 12; ++n) {
        const Drawing dragon = draw(gallery("dragon"), n), c = draw(gallery("c-curve"), n);
        near(way(dragon), std::pow(2, n / 2.0), 1e-9 * way(dragon), "ends of the dragon"), near(way(c), std::pow(2, n / 2.0), 1e-9 * way(c), "ends of the C curve");
        check(edges(dragon).size() == dragon.lines && dragon.lines == 1U << n, "the dragon draws no line twice");
    }
    for (int n = 1; n <= 4; ++n) {
        const Drawing cube = draw(gallery("cube"), n);
        const double side = std::pow(2, n) - 1;
        check(points(cube).size() == cube.lines + 1 && cube.lines + 1 == 1U << (3 * n), "the curve in space visits every cube once");
        near(cube.high.x - cube.low.x + cube.high.y - cube.low.y + cube.high.z - cube.low.z, 3 * side, 1e-9, "and fills a cube");
        check(!cube.planar, "in space");
    }
}

void tiling() {
    // The triangles, without the lines that are drawn at the end.
    System bare = gallery("penrose");
    bare.ends = {};
    for (int n = 0; n <= 7; ++n) {
        std::map<char, double> count;
        for (const Symbol& s : word_after(bare, n)) ++count[s.letter];
        const double sharp = count['R'] + count['r'], blunt = count['B'] + count['b'];
        // The ten triangles of the start keep their area. The longest side of each kind is 1 at the end.
        near((sharp * std::sin(kPi / 5) + blunt * std::sin(3 * kPi / 5)) / 2, 5 * std::sin(kPi / 5) * std::pow(kGolden, 2 * n), 1e-6 * sharp + 1e-9, "the triangles fill the decagon");
        if (n == 7) near(blunt / sharp, kGolden, 1e-4, "blunt and sharp in the golden ratio");
    }
    const Drawing tiles = draw(gallery("penrose"), 6);
    std::map<int, int> times;
    double shortest = 9;
    for (const auto& [edge, n] : edges(tiles)) ++times[n];
    check(times.size() == 2 && times[2] > 8 * times[1], "every line belongs to two tiles, or lies at the rim");
    for (const Part& p : tiles.parts) {
        const double degrees = std::atan2(p.to.y - p.from.y, p.to.x - p.from.x) * 180 / kPi;
        if (std::abs(size(p.to - p.from) - 1) > 1e-9 || std::abs(std::remainder(degrees - 90, 36)) > 1e-6) shortest = 0;
    }
    check(shortest > 0, "all sides are 1 long, in ten directions");
    // The corners of a tiling with such tiles keep apart: the nearest two are the short diagonal of the thin tile.
    const std::set<Point> corners = points(tiles);
    for (auto a = corners.begin(); a != corners.end(); ++a)
        for (auto b = std::next(a); b != corners.end() && (*b)[0] - (*a)[0] < 1000; ++b) shortest = std::min(shortest, std::hypot((*b)[0] - (*a)[0], (*b)[1] - (*a)[1]) / 1000);
    near(shortest, 1 / kGolden, 0.003, "tiles do not overlap");
    check(static_cast<long>(corners.size()) - static_cast<long>(edges(tiles).size()) + static_cast<long>(times[2] + times[1] - static_cast<int>(corners.size()) + 1) == 1, "one piece");
}

void turtle() {
    const auto last = [](const std::string& word) { return draw(parse_system("axiom = " + word + "\nangle = 90\n"), 0).parts.back(); };
    const auto goes = [&](const std::string& word, const Vec& there) {
        const Part p = last(word);
        check(size(p.to - p.from - there) < 1e-12, "direction of " + word);
    };
    goes("F", {0, 1, 0}), goes("+F", {-1, 0, 0}), goes("-F", {1, 0, 0}), goes("|F", {0, -1, 0});
    goes("&F", {0, 0, -1}), goes("^F", {0, 0, 1}), goes("/+F", {0, 0, 1}), goes("\\+F", {0, 0, -1}), goes("/&F", {-1, 0, 0});
    goes("+(30)F(2)", {-1, std::sqrt(3.0), 0}), goes("+(-90)G", {1, 0, 0});
    goes("+&/^\\-+(12)&(34)/(56)\\(56)^(34)-(12)+/&\\^-F", {0, 1, 0});  // and all the way back
    const Drawing d = draw(parse_system("axiom = F[+!(0.5)*(0.5)F[F]f@(2)]fF(3)%\n"), 0);
    check(d.parts.size() == 5 + 6 && d.lines == 4 && d.most_order == 2, "parts of a drawing");
    check(d.parts[1].width == 0.5 && d.parts[1].order == 1 && size(d.parts[1].to - d.parts[1].from) == 0.5 && d.parts[2].order == 2 && d.thinnest == 0.5, "thinner and shorter");
    check(d.parts[3].kind == Kind::Leaf && std::abs(size(d.parts[3].to - d.parts[3].from) - 1) < 1e-12 && std::abs(d.parts[3].from.x + 1) < 1e-12, "a leaf, after a step");
    check(d.parts[4].width == 1 && d.parts[4].order == 0 && size(d.parts[4].from - Vec{0, 2, 0}) < 1e-12, "a branch ends where it began");
    check(d.parts[5].kind == Kind::Petal && d.parts[10].kind == Kind::Heart, "a blossom");
    for (const char* word : {"axiom = %\n", "axiom = %\nend F = &\n"}) {  // in the plane, and in space
        const Drawing blossom = draw(parse_system(word), 0);
        Vec sum;
        for (const Part& p : blossom.parts) sum = sum + (p.to - p.from);
        near(sum.x * sum.x + sum.z * sum.z, 0, 1e-20, "five petals all around"), near(sum.y, blossom.planar ? 0 : 1.8, 1e-12, "that open forwards");
    }
    near(d.high.y, 5.6, 1e-12, "the box around it"), near(d.low.x, -2, 1e-12, "to the left");
    near(draw(parse_system("axiom = !!**F\n"), 0).parts[0].width, 0.49, 1e-12, "thinner without a number");
    near(draw(parse_system("axiom = !!**F\n"), 0).extent(), 0.64, 1e-12, "shorter without a number");
    check(draw(gallery("dragon"), 12, 1, 100).cut && !draw(gallery("dragon"), 12).cut, "a limit");

    // Blossoms follow each other at the golden angle.
    const Drawing lupin = draw(gallery("lupin"), 30);
    std::vector<Vec> hearts;
    for (const Part& p : lupin.parts)
        if (p.kind == Kind::Heart) hearts.push_back(p.from);
    bool golden = hearts.size() == 31;
    for (std::size_t i = 1; i < 29; ++i) golden = golden && std::abs(std::abs(std::remainder((std::atan2(hearts[i].z, hearts[i].x) - std::atan2(hearts[i - 1].z, hearts[i - 1].x)) * 180 / kPi, 360)) - 137.5) < 1e-6;
    check(golden, "137.5 degrees from blossom to blossom");
    check(lupin.reach > 1 && lupin.reach < lupin.extent() / 2, "reach");
}

void pictures() {
    for (const Entry& e : kGallery) {
        const System& s = gallery(e.id);
        const Drawing d = draw(s, s.steps);
        for (const double yaw : {0.5, 2.0}) {
            View view;
            view.yaw = yaw;
            const std::vector<Shape> all = shapes(s, d, view, 400, 300);
            bool inside = true, ordered = true;
            double left = 400, right = 0, top = 300, bottom = 0;
            for (std::size_t i = 0; i < all.size(); ++i) {
                ordered = ordered && (d.planar || i == 0 || all[i - 1].depth <= all[i].depth);
                left = std::min(left, all[i].at[0]), right = std::max(right, all[i].at[0]), top = std::min(top, all[i].at[1]), bottom = std::max(bottom, all[i].at[1]);
            }
            inside = left > 0 && right < 400 && top > 0 && bottom < 300;
            check(inside && all.size() == d.parts.size(), std::string("fits the picture: ") + e.id);
            check(ordered, std::string("the back comes first: ") + e.id);
            check(right - left > 0.7 * 400 || bottom - top > 0.6 * 300, std::string("and fills it: ") + e.id);
        }
    }
    const System line = parse_system("axiom = FFFF\nheading = 0\nwidth = 5\n");
    const Drawing d = draw(line, 0);
    const std::vector<Shape> all = shapes(line, d, {}, 100, 40);
    near(all[3].at[2] - all[0].at[0], 90, 1e-9, "nine tenths of the width"), near(all[0].width, 4.5, 1e-9, "width in percent");
    check(shapes(line, d, {}, 100, 40, 0.5).size() == 2 && shapes(line, d, {}, 100, 40, 0).empty(), "part of the way");
    check(all[0].colour == moment_colour(0) && all[3].colour == moment_colour(1) && moment_colour(0.25) == Rgb({140, 84, 224}), "from blue to yellow");
    const System thick = parse_system("axiom = FF\nheading = 0\nwidth = 20\n");
    near(shapes(thick, draw(thick, 0), {}, 100, 40)[0].width, kGap * 45, 1e-9, "lines of a curve stay apart");
    View closer;
    closer.zoom = 2, closer.x = 0.25;
    near(shapes(line, d, closer, 100, 40)[0].at[0], 60 - 90, 1e-9, "closer, and to the side");

    const Picture p = picture_of(all, 100, 40);
    check(p.at(50, 20) != kPaper && p.at(50, 16) == kPaper && p.at(50, 24) == kPaper && p.at(6, 20) != kPaper && p.at(1, 20) == kPaper, "a line of 4.5 pixels");
    check(p.at(10, 20) == moment_colour(0) && p.at(90, 20) == moment_colour(1), "its colours");
    const System leaf = parse_system("axiom = @(10)\nlook = plant\n");
    const Picture q = picture_of(shapes(leaf, draw(leaf, 0), {}, 60, 60), 60, 60);
    check(q.at(30, 35) != kPaper && q.at(20, 38) != kPaper && q.at(20, 10) == kPaper && q.at(12, 38) == kPaper, "a leaf is filled");
    std::ostringstream bmp;
    write_bmp(bmp, p);
    const std::string b = bmp.str();
    const auto byte = [&](std::size_t i) { return static_cast<int>(static_cast<unsigned char>(b[i])); };
    check(b.size() == 54 + 300 * 40 && b.substr(0, 2) == "BM" && byte(18) == 100 && byte(22) == 40 && byte(28) == 24, "head of the BMP file");
    const std::size_t at = 54 + 300 * (39 - 20) + 3 * 90;
    check(Rgb({static_cast<std::uint8_t>(byte(at + 2)), static_cast<std::uint8_t>(byte(at + 1)), static_cast<std::uint8_t>(byte(at))}) == moment_colour(1), "its pixels, from the bottom");

    std::ostringstream upright;
    write_bmp(upright, q);
    const std::string u = upright.str();
    bool same = true;
    for (int y = 0; y < 60; ++y)
        for (int x = 0; x < 60; ++x) same = same && static_cast<unsigned char>(u[static_cast<std::size_t>(54 + 180 * (59 - y) + 3 * x + 1)]) == q.at(x, y).g;
    check(same, "a leaf the right way up");

    std::ostringstream svg;
    const System plant = parse_system("axiom = FF[+F@]F\nlook = plant\nangle = 90\nheading = 0\nwidth = 10\n");
    write_svg(svg, shapes(plant, draw(plant, 0), {}, 100, 60), 100, 60);
    const std::string t = svg.str();
    const auto times = [&](const std::string& part) {
        int n = 0;
        for (std::size_t i = t.find(part); i != std::string::npos; i = t.find(part, i + 1)) ++n;
        return n;
    };
    check(times("<path") == 4 && times("L") == 4 + 5 && times("M") == 4 && times("Z") == 1 && times("\"/>") == 5, "paths of the SVG file");
    check(t.find("M9.50 57.00L36.50 57.00L63.50 57.00\"/>") != std::string::npos && t.find("stroke-width=\"9.73\"") != std::string::npos && t.rfind("</svg>\n") == t.size() - 7, "lines that follow each other are one path");

    // From the front, the side and above; what is near looks larger.
    const System corner = parse_system("axiom = F[+F][&F]\n");
    const Drawing three = draw(corner, 0);
    const auto length = [&](double yaw, double pitch, std::size_t part) {
        View view;
        view.yaw = yaw, view.pitch = pitch;
        const std::vector<Shape> parts = shapes(corner, three, view, 100, 100);
        // The parts are sorted by depth, so look for the colour.
        for (const Shape& s : parts)
            if (s.colour.b == mix(kPaper, moment_colour(static_cast<double>(part) / 2), 0.62 + 0.38 * std::clamp((s.depth / (three.extent() / 2) + 1) / 2, 0.0, 1.0)).b) return std::hypot(s.at[2] - s.at[0], s.at[3] - s.at[1]);
        return -1.0;
    };
    check(length(0, 0, 0) > 30 && length(0, 0, 1) > 25 && length(0, 0, 2) < 12, "from the front");
    check(length(kPi / 2, 0, 1) < 12 && length(kPi / 2, 0, 2) > 25, "from the side");
    check(length(0, kPi / 2, 0) < 12 && length(0, kPi / 2, 2) > 25, "from above");
    View front, above, below;
    front.yaw = front.pitch = above.yaw = below.yaw = 0, above.pitch = kPi / 2, below.pitch = -kPi / 2;
    const System pair = parse_system("axiom = [&f+F][^f+F]\n"), stairs = parse_system("axiom = [&&+F]f(2)[&&-F]\n");
    const std::vector<Shape> two = shapes(pair, draw(pair, 0), front, 100, 100);
    check(two[0].depth < two[1].depth && std::abs(two[1].at[2] - two[1].at[0]) > 1.2 * std::abs(two[0].at[2] - two[0].at[0]), "what is near looks larger");
    check(shapes(stairs, draw(stairs, 0), above, 100, 100).back().at[2] > 50 && shapes(stairs, draw(stairs, 0), below, 100, 100).back().at[2] < 50, "what is on top hides the rest, seen from above");
}

/// The browser explorer checks the same values, so a seed gives the same plant there.
void shared() {
    check(word_text(word_after(gallery("wild"), 2, 1)) == "FF[!+F[!-@(6)]F@(6)][!-F[!+@(6)]F@(6)]FFF[!-@(6)]F@(6)", "the first wild plant");
    check(word_text(word_after(gallery("wild"), 2, 2)) == "FF[!+F[!-@(6)]F@(6)][!-F[!-@(6)]F@(6)]FFF[!-@(6)]F@(6)", "the second one");
    const std::array<std::array<double, 4>, 3> trees{{{282, 1623, 9.330174958, 3.017101237}, {185, 1121, 8.886810483, 2.901949026}, {111, 630, 8.532000915, 2.717143335}}};
    for (std::uint32_t seed = 1; seed <= 3; ++seed) {
        const Drawing d = draw(gallery("tree"), 6, seed);
        const std::array<double, 4>& t = trees[seed - 1];
        check(d.lines == static_cast<std::size_t>(t[0]) && d.parts.size() == static_cast<std::size_t>(t[1]), "lines and leaves of a tree");
        near(d.extent(), t[2], 1e-8, "size of a tree"), near(d.reach, t[3], 1e-8, "reach of a tree");
    }
}

}  // namespace

int main() {
    reading();
    rewriting();
    chance();
    growing();
    curves();
    tiling();
    turtle();
    pictures();
    shared();
    std::printf("%d checks, %d failures\n", checks, failures);
    return failures ? 1 : 0;
}
