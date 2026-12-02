// Equa Plot: tests for the PNG encoder, the CSV export, safe file output, the
// command line and the --eval mode.
// SPDX-License-Identifier: MIT
#include <chrono>
#include <cmath>
#include <cstdint>
#include <cstdlib>
#include <filesystem>
#include <fstream>
#include <sstream>
#include <string>
#include <vector>

#include "check.hpp"
#include "cli.hpp"
#include "export.hpp"
#include "png.hpp"
#include "view.hpp"

namespace fs = std::filesystem;
using equaplot::Options;

namespace {

// --- a minimal PNG reader, for round-trip tests ---------------------------------

std::uint32_t be32(const std::uint8_t* p) {
    return (static_cast<std::uint32_t>(p[0]) << 24) | (static_cast<std::uint32_t>(p[1]) << 16) |
           (static_cast<std::uint32_t>(p[2]) << 8) | p[3];
}

// Reads bits least significant first; Huffman codes are assembled MSB first.
struct BitReader {
    const std::uint8_t* data;
    std::size_t size;
    std::size_t bit = 0;
    bool ok = true;

    unsigned bit1() {
        if (bit / 8 >= size) {
            ok = false;
            return 0;
        }
        const unsigned b = (data[bit / 8] >> (bit % 8)) & 1u;
        ++bit;
        return b;
    }
    unsigned bits(int n) {
        unsigned v = 0;
        for (int i = 0; i < n; ++i) v |= bit1() << i;
        return v;
    }
    unsigned code_bits(int n) {
        unsigned v = 0;
        for (int i = 0; i < n; ++i) v = (v << 1) | bit1();
        return v;
    }
};

// Decodes a single DEFLATE block with the fixed Huffman code.
bool inflate_fixed(const std::uint8_t* data, std::size_t size, std::vector<std::uint8_t>& out) {
    static const unsigned length_base[] = {3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31, 35, 43, 51, 59, 67, 83, 99, 115, 131, 163, 195, 227, 258};
    static const int length_extra[] = {0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 0};
    static const unsigned dist_base[] = {1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97, 129, 193, 257, 385, 513, 769, 1025, 1537, 2049, 3073, 4097, 6145, 8193, 12289, 16385, 24577};
    static const int dist_extra[] = {0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10, 11, 11, 12, 12, 13, 13};
    BitReader r{data, size};
    if (r.bits(1) != 1) return false;  // final block
    if (r.bits(2) != 1) return false;  // fixed Huffman
    for (;;) {
        unsigned code = r.code_bits(7);
        unsigned symbol;
        if (code <= 23) {
            symbol = 256 + code;
        } else {
            code = (code << 1) | r.bit1();
            if (code >= 0x30 && code <= 0xBF) {
                symbol = code - 0x30;
            } else if (code >= 0xC0 && code <= 0xC7) {
                symbol = 280 + (code - 0xC0);
            } else {
                code = (code << 1) | r.bit1();
                if (code < 0x190 || code > 0x1FF) return false;
                symbol = 144 + (code - 0x190);
            }
        }
        if (!r.ok) return false;
        if (symbol < 256) {
            out.push_back(static_cast<std::uint8_t>(symbol));
        } else if (symbol == 256) {
            return true;
        } else {
            const unsigned lc = symbol - 257;
            if (lc >= 29) return false;
            const unsigned length = length_base[lc] + r.bits(length_extra[lc]);
            const unsigned dc = r.code_bits(5);
            if (dc >= 30) return false;
            const unsigned distance = dist_base[dc] + r.bits(dist_extra[dc]);
            if (distance > out.size()) return false;
            for (unsigned k = 0; k < length; ++k) out.push_back(out[out.size() - distance]);
        }
    }
}

struct Decoded {
    bool ok = false;
    int width = 0, height = 0;
    std::vector<std::uint8_t> rgb;
    std::size_t idat_size = 0;
};

Decoded decode_png(const std::vector<std::uint8_t>& png) {
    Decoded d;
    static const std::uint8_t signature[] = {0x89, 'P', 'N', 'G', 0x0D, 0x0A, 0x1A, 0x0A};
    if (png.size() < 8 || !std::equal(signature, signature + 8, png.begin())) return d;
    std::size_t pos = 8;
    std::vector<std::uint8_t> idat;
    bool saw_end = false;
    while (pos + 12 <= png.size()) {
        const std::uint32_t length = be32(&png[pos]);
        if (pos + 12 + length > png.size()) return d;
        const std::uint8_t* type = &png[pos + 4];
        const std::uint8_t* body = &png[pos + 8];
        if (equaplot::crc32(type, 4 + length) != be32(body + length)) return d;  // chunk CRC
        const std::string name(reinterpret_cast<const char*>(type), 4);
        if (name == "IHDR") {
            if (length != 13) return d;
            d.width = static_cast<int>(be32(body));
            d.height = static_cast<int>(be32(body + 4));
            if (body[8] != 8 || body[9] != 2 || body[10] != 0 || body[11] != 0 || body[12] != 0) return d;
        } else if (name == "IDAT") {
            idat.insert(idat.end(), body, body + length);
        } else if (name == "IEND") {
            saw_end = true;
        }
        pos += 12 + length;
    }
    if (!saw_end || pos != png.size() || idat.size() < 6) return d;
    d.idat_size = idat.size();
    if (idat[0] != 0x78 || ((idat[0] << 8) | idat[1]) % 31 != 0) return d;
    std::vector<std::uint8_t> raw;
    if (!inflate_fixed(idat.data() + 2, idat.size() - 6, raw)) return d;
    if (equaplot::adler32(raw.data(), raw.size()) != be32(&idat[idat.size() - 4])) return d;
    const std::size_t stride = static_cast<std::size_t>(d.width) * 3;
    if (raw.size() != (stride + 1) * static_cast<std::size_t>(d.height)) return d;
    d.rgb.assign(stride * static_cast<std::size_t>(d.height), 0);
    for (int y = 0; y < d.height; ++y) {
        const std::uint8_t filter = raw[static_cast<std::size_t>(y) * (stride + 1)];
        const std::uint8_t* in = &raw[static_cast<std::size_t>(y) * (stride + 1) + 1];
        std::uint8_t* row = &d.rgb[static_cast<std::size_t>(y) * stride];
        for (std::size_t i = 0; i < stride; ++i) {
            const std::uint8_t left = i >= 3 ? row[i - 3] : 0;
            const std::uint8_t above = y > 0 ? row[i - stride] : 0;
            if (filter == 0) row[i] = in[i];
            else if (filter == 1) row[i] = static_cast<std::uint8_t>(in[i] + left);
            else if (filter == 2) row[i] = static_cast<std::uint8_t>(in[i] + above);
            else return d;
        }
    }
    d.ok = true;
    return d;
}

std::uint32_t lcg(std::uint32_t& state) {
    state = state * 1664525u + 1013904223u;
    return state >> 8;
}

fs::path scratch_directory(const char* name) {
    static int counter = 0;
    const auto stamp = std::chrono::steady_clock::now().time_since_epoch().count();
    const fs::path dir =
        fs::temp_directory_path() / (std::string("equaplot-test-") + name + "-" + std::to_string(stamp) + "-" + std::to_string(counter++));
    fs::remove_all(dir);
    fs::create_directories(dir);
    return dir;
}

std::string read_file(const fs::path& path) {
    std::ifstream in(path, std::ios::binary);
    std::ostringstream s;
    s << in.rdbuf();
    return s.str();
}

bool contains(const std::string& text, const char* part) { return text.find(part) != std::string::npos; }

equaplot::ParseResult parse(std::vector<std::string> args) { return equaplot::parse_arguments(args); }

}  // namespace

// --- PNG -----------------------------------------------------------------------------

TEST_CASE(tools, checksums_match_known_values) {
    const std::string nine = "123456789";
    CHECK(equaplot::crc32(reinterpret_cast<const std::uint8_t*>(nine.data()), nine.size()) == 0xCBF43926u);
    const std::string wiki = "Wikipedia";
    CHECK(equaplot::adler32(reinterpret_cast<const std::uint8_t*>(wiki.data()), wiki.size()) == 0x11E60398u);
    CHECK(equaplot::adler32(nullptr, 0) == 1u);
    // Incremental use gives the same result as one call.
    const std::uint32_t first = equaplot::crc32(reinterpret_cast<const std::uint8_t*>("1234"), 4);
    CHECK(equaplot::crc32(reinterpret_cast<const std::uint8_t*>("56789"), 5, first) == 0xCBF43926u);
}

TEST_CASE(tools, png_round_trip_of_a_gradient) {
    const int w = 37, h = 23;
    std::vector<std::uint8_t> rgb(static_cast<std::size_t>(w * h * 3));
    for (int y = 0; y < h; ++y)
        for (int x = 0; x < w; ++x) {
            rgb[static_cast<std::size_t>((y * w + x) * 3 + 0)] = static_cast<std::uint8_t>(x * 6);
            rgb[static_cast<std::size_t>((y * w + x) * 3 + 1)] = static_cast<std::uint8_t>(y * 11);
            rgb[static_cast<std::size_t>((y * w + x) * 3 + 2)] = static_cast<std::uint8_t>(x * y);
        }
    const auto png = equaplot::encode_png(rgb.data(), rgb.size(), w, h);
    const Decoded d = decode_png(png);
    CHECK(d.ok);
    CHECK(d.width == w && d.height == h);
    CHECK(d.rgb == rgb);
}

TEST_CASE(tools, png_round_trip_of_noise_and_patterns) {
    std::uint32_t state = 7;
    for (int round = 0; round < 6; ++round) {
        const int w = 1 + static_cast<int>(lcg(state) % 90), h = 1 + static_cast<int>(lcg(state) % 40);
        std::vector<std::uint8_t> rgb(static_cast<std::size_t>(w * h * 3));
        for (std::size_t i = 0; i < rgb.size(); ++i) {
            if (round % 3 == 0) rgb[i] = static_cast<std::uint8_t>(lcg(state));             // noise
            else if (round % 3 == 1) rgb[i] = static_cast<std::uint8_t>((i / 3) % 5 * 40); // repeating pattern
            else rgb[i] = (i % 17 == 0) ? 255 : 12;                                          // mostly flat
        }
        const auto png = equaplot::encode_png(rgb.data(), rgb.size(), w, h);
        const Decoded d = decode_png(png);
        CHECK_MSG(d.ok && d.rgb == rgb, "round " << round << " " << w << "x" << h);
    }
}

TEST_CASE(tools, png_of_flat_images_is_tiny) {
    const int w = 1280, h = 800;
    std::vector<std::uint8_t> rgb(static_cast<std::size_t>(w * h * 3), 26);
    const auto png = equaplot::encode_png(rgb.data(), rgb.size(), w, h);
    CHECK_MSG(png.size() < 30000, "size " << png.size());
    const Decoded d = decode_png(png);
    CHECK(d.ok);
    CHECK(d.rgb == rgb);
}

TEST_CASE(tools, png_rejects_bad_dimensions) {
    std::vector<std::uint8_t> rgb(12, 0);
    CHECK(equaplot::encode_png(rgb.data(), rgb.size(), 0, 2).empty());
    CHECK(equaplot::encode_png(rgb.data(), rgb.size(), 2, -1).empty());
    CHECK(equaplot::encode_png(rgb.data(), rgb.size(), 40000, 1).empty());
    CHECK(equaplot::encode_png(rgb.data(), rgb.size(), 2, 3).empty());   // buffer too small: needs 18 bytes
    CHECK(equaplot::encode_png(nullptr, 0, 1, 1).empty());
    CHECK(!equaplot::encode_png(rgb.data(), rgb.size(), 2, 2).empty());
}

// --- CSV and files ------------------------------------------------------------------------

TEST_CASE(tools, csv_has_one_row_per_point) {
    equaplot::ExportCurve a;
    a.label = "sin(x)";
    equaplot::Polyline p0, p1;
    p0.x = {0.0, 0.5};
    p0.y = {0.0, 0.479425538604203};
    p1.x = {2.0};
    p1.y = {-1.5};
    a.pieces = {p0, p1};
    const std::string csv = equaplot::curves_to_csv({a});
    CHECK(csv == "series,piece,x,y\n"
                 "sin(x),0,0,0\n"
                 "sin(x),0,0.5,0.47942553860420301\n"
                 "sin(x),1,2,-1.5\n");
    CHECK(equaplot::curves_to_csv({}) == "series,piece,x,y\n");
}

TEST_CASE(tools, csv_quotes_labels_and_defuses_formulas) {
    equaplot::ExportCurve a, b, c;
    equaplot::Polyline p;
    p.x = {1.0};
    p.y = {2.0};
    a.label = "max(x, 1)";
    b.label = "say \"hi\"";
    c.label = "=1+1";
    a.pieces = b.pieces = c.pieces = {p};
    const std::string csv = equaplot::curves_to_csv({a, b, c});
    CHECK(contains(csv, "\"max(x, 1)\",0,1,2\n"));
    CHECK(contains(csv, "\"say \"\"hi\"\"\",0,1,2\n"));
    CHECK(contains(csv, "'=1+1,0,1,2\n"));   // a leading apostrophe keeps spreadsheets from evaluating it
}

TEST_CASE(tools, csv_numbers_read_back_exactly) {
    equaplot::ExportCurve a;
    a.label = "f";
    equaplot::Polyline p;
    p.x = {0.1, 1.0 / 3.0, 1e-300, 12345678.123456789};
    p.y = {-0.1, 2.0 / 3.0, 1e300, -0.0};
    a.pieces = {p};
    const std::string csv = equaplot::curves_to_csv({a});
    std::istringstream lines(csv);
    std::string line;
    std::getline(lines, line);
    std::size_t i = 0;
    while (std::getline(lines, line)) {
        const std::size_t c2 = line.find(',', line.find(',') + 1);
        const std::size_t c3 = line.find(',', c2 + 1);
        CHECK(std::strtod(line.substr(c2 + 1, c3 - c2 - 1).c_str(), nullptr) == p.x[i]);
        CHECK(std::strtod(line.substr(c3 + 1).c_str(), nullptr) == p.y[i]);
        ++i;
    }
    CHECK(i == 4);
}

TEST_CASE(tools, files_are_written_atomically) {
    const fs::path dir = scratch_directory("files");
    const std::string path = (dir / "out.txt").string();
    std::string error;
    CHECK(equaplot::write_file_atomic(path, "first", 5, &error));
    CHECK(read_file(path) == "first");
    CHECK(equaplot::write_file_atomic(path, "second!", 7, &error));   // replaces the file
    CHECK(read_file(path) == "second!");
    CHECK(!fs::exists(path + ".part"));                                  // no temporary file left over
    CHECK(!equaplot::write_file_atomic(dir.string(), "x", 1, &error));  // a directory is not a file
    CHECK(contains(error, "directory"));
    CHECK(!equaplot::write_file_atomic("", "x", 1, &error));
    CHECK(!equaplot::write_file_atomic((dir / "missing" / "f.txt").string(), "x", 1, &error));
    CHECK(contains(error, "cannot create"));
    fs::remove_all(dir);
}

TEST_CASE(tools, unused_file_names_count_up) {
    const fs::path dir = scratch_directory("names");
    const std::string d = dir.string();
    const std::string first = equaplot::unused_file_name("plot", "png", d);
    CHECK(fs::path(first).filename() == "plot-001.png");
    std::ofstream(first).put('x');
    CHECK(fs::path(equaplot::unused_file_name("plot", "png", d)).filename() == "plot-002.png");
    CHECK(fs::path(equaplot::unused_file_name("plot", "csv", d)).filename() == "plot-001.csv");
    fs::remove_all(dir);
}

// --- command line ----------------------------------------------------------------------------

TEST_CASE(tools, command_line_formulas_and_flags) {
    auto r = parse({"sin(x)", "-x^2", "--derivative", "--light"});
    CHECK(r.error.empty());
    CHECK(r.options.formulas == (std::vector<std::string>{"sin(x)", "-x^2"}));  // "-x^2" is a formula, not an option
    CHECK(r.options.derivative);
    CHECK(r.options.light_theme);
    CHECK(!r.options.open_help);
    r = parse({"--show-help"});
    CHECK(r.options.open_help);
    r = parse({});
    CHECK(r.error.empty() && r.options.formulas.empty() && !r.options.help && !r.options.version);
    r = parse({"--help"});
    CHECK(r.options.help);
    r = parse({"-h"});
    CHECK(r.options.help);
    r = parse({"--version"});
    CHECK(r.options.version);
    r = parse({"--", "--weird", "x"});
    CHECK(r.error.empty() && r.options.formulas.size() == 2 && r.options.formulas[0] == "--weird");
}

TEST_CASE(tools, command_line_values) {
    auto r = parse({"--view", "-3", "3", "-1.5", "5", "--size", "800x600", "--screenshot", "out.png"});
    CHECK(r.error.empty());
    CHECK(r.options.view.has_value());
    if (r.options.view) {
        CHECK((*r.options.view)[0] == -3.0 && (*r.options.view)[1] == 3.0 && (*r.options.view)[2] == -1.5 && (*r.options.view)[3] == 5.0);
    }
    CHECK(r.options.width == 800 && r.options.height == 600);
    CHECK(r.options.screenshot == std::string("out.png"));
    r = parse({"-p", "a=2", "--param", "freq=-0.5", "a*x"});
    CHECK(r.error.empty());
    CHECK(r.options.parameters.size() == 2);
    if (r.options.parameters.size() == 2) {
        CHECK(r.options.parameters[0].name == "a" && r.options.parameters[0].value == 2.0);
        CHECK(r.options.parameters[1].name == "freq" && r.options.parameters[1].value == -0.5);
    }
    r = parse({"--eval", "x*2", "1", "2.5", "-3"});
    CHECK(r.options.eval_formula == std::string("x*2"));
    CHECK(r.options.eval_points == (std::vector<double>{1.0, 2.5, -3.0}));
    r = parse({"--eval", "x*2"});
    CHECK(r.options.eval_points == (std::vector<double>{0.0}));
}

TEST_CASE(tools, command_line_errors) {
    struct Case {
        std::vector<std::string> args;
        const char* fragment;
    };
    const Case cases[] = {
        {{"--bogus"}, "unknown option --bogus"},
        {{"--view", "1", "2", "3"}, "four numbers"},
        {{"--view", "1", "abc", "3", "4"}, "'abc' is not a number"},
        {{"--view", "3", "1", "0", "1"}, "X0 < X1"},
        {{"--view", "0", "1", "0", "1e30"}, "out of range"},
        {{"--view", "0", "nan", "0", "1"}, "not a number"},
        {{"--size", "100x100"}, "--size must look like"},
        {{"--size", "800"}, "--size must look like"},
        {{"--size", "9000x600"}, "--size must look like"},
        {{"--size"}, "needs WIDTHxHEIGHT"},
        {{"--screenshot"}, "needs a file name"},
        {{"--screenshot", ""}, "needs a file name"},
        {{"--file"}, "needs a file name"},
        {{"--eval"}, "needs a formula"},
        {{"-p"}, "needs NAME=VALUE"},
        {{"-p", "a"}, "NAME=VALUE"},
        {{"-p", "a=b"}, "must be a finite number"},
        {{"-p", "a=inf"}, "must be a finite number"},
        {{"-p", "x=1"}, "plotted variable"},
        {{"-p", "sin=1"}, "is a function"},
        {{"-p", "pi=1"}, "constant"},
        {{"-p", "1a=1"}, "starts with a letter"},
        {{"-p", "a=1", "-p", "a=2"}, "given twice"},
        {{"1", "2", "3", "4", "5", "6", "7", "8", "9"}, "at most 8 formulas"},
    };
    for (const Case& c : cases) {
        const auto r = parse(c.args);
        CHECK_MSG(contains(r.error, c.fragment), (c.args.empty() ? "" : c.args[0]) << " -> '" << r.error << "'");
    }
    // More than eight parameters.
    std::vector<std::string> many;
    for (char n = 'a'; n <= 'i'; ++n) {
        many.push_back("-p");
        many.push_back(std::string(1, n) + "1=1");
    }
    CHECK(contains(parse(many).error, "at most 8 parameters"));
}

TEST_CASE(tools, usage_mentions_every_option) {
    const std::string u = equaplot::usage();
    for (const char* option : {"--help", "--version", "--file", "--param", "--view", "--derivative", "--light", "--size",
                               "--screenshot", "--eval", "--show-help", "--"})
        CHECK_MSG(contains(u, option), option);
}

TEST_CASE(tools, formula_files) {
    const fs::path dir = scratch_directory("formulas");
    auto write = [&](const char* name, const std::string& text) {
        const fs::path p = dir / name;
        std::ofstream(p, std::ios::binary) << text;
        return p.string();
    };
    std::string error;
    auto ok = equaplot::load_formula_file(write("a.txt", "# my curves\n\nsin(x)\r\n  x^2 - 1  \n# end\n"), &error);
    CHECK(ok.has_value());
    if (ok) CHECK(*ok == (std::vector<std::string>{"sin(x)", "x^2 - 1"}));
    CHECK(!equaplot::load_formula_file((dir / "missing.txt").string(), &error));
    CHECK(contains(error, "cannot open"));
    CHECK(!equaplot::load_formula_file(write("nul.txt", std::string("x\0y\n", 4)), &error));
    CHECK(contains(error, "not a text file"));
    CHECK(!equaplot::load_formula_file(write("big.txt", std::string(70000, 'x')), &error));
    CHECK(contains(error, "64 KiB"));
    std::string nine;
    for (int i = 0; i < 9; ++i) nine += "x+" + std::to_string(i) + "\n";
    CHECK(!equaplot::load_formula_file(write("nine.txt", nine), &error));
    CHECK(contains(error, "more than 8"));
    CHECK(!equaplot::load_formula_file(write("long.txt", std::string(5000, 'x') + "\n"), &error));
    CHECK(contains(error, "longer than the limit"));
    // --file merges with positional formulas, in order.
    const auto r = parse({"x", "--file", write("b.txt", "x^2\nx^3\n")});
    CHECK(r.error.empty() && r.options.formulas == (std::vector<std::string>{"x", "x^2", "x^3"}));
    CHECK(contains(parse({"--file", (dir / "nope").string()}).error, "cannot open"));
    fs::remove_all(dir);
}

TEST_CASE(tools, source_positions) {
    auto p = equaplot::locate("a := 1;\nb := a + ;\nb", 16);
    CHECK(p.line == 2 && p.column == 9);
    CHECK(p.line_text == "b := a + ;");
    p = equaplot::locate("x + 1", 4);
    CHECK(p.line == 1 && p.column == 5 && p.line_text == "x + 1");
    p = equaplot::locate("x", 99);   // past the end: clamped
    CHECK(p.line == 1 && p.column == 2);
    p = equaplot::locate("", 0);
    CHECK(p.line == 1 && p.column == 1 && p.line_text.empty());
}

TEST_CASE(tools, eval_mode) {
    Options o;
    o.eval_formula = "a*x + 1";
    o.parameters = {{"a", 3.0}};
    o.eval_points = {0.0, 2.0, -0.5};
    std::ostringstream out, err;
    CHECK(equaplot::run_eval(o, out, err) == 0);
    CHECK(out.str() == "f(0) = 1\nf(2) = 7\nf(-0.5) = -0.5\n");
    CHECK(err.str().empty());

    o.eval_formula = "sum(1, 2,";
    std::ostringstream out2, err2;
    CHECK(equaplot::run_eval(o, out2, err2) == 2);
    CHECK(out2.str().empty());
    CHECK(contains(err2.str(), "ends too early"));
    CHECK(contains(err2.str(), "column 10"));
    CHECK(contains(err2.str(), "         ^"));   // the caret is under the problem

    o.eval_formula = "x";
    o.eval_points = {1.0 / 3.0};
    std::ostringstream out3, err3;
    CHECK(equaplot::run_eval(o, out3, err3) == 0);
    CHECK(contains(out3.str(), "0.33333333333333331"));   // 17 digits: reads back exactly
}

TEST_CASE(tools, parameter_name_rules) {
    CHECK(equaplot::parameter_name_problem("a").empty());
    CHECK(equaplot::parameter_name_problem("freq_2").empty());
    CHECK(equaplot::parameter_name_problem("_k").empty());
    CHECK(!equaplot::parameter_name_problem("").empty());
    CHECK(!equaplot::parameter_name_problem("2a").empty());
    CHECK(!equaplot::parameter_name_problem("a b").empty());
    CHECK(!equaplot::parameter_name_problem("a-b").empty());
    CHECK(!equaplot::parameter_name_problem("x").empty());
    CHECK(!equaplot::parameter_name_problem("pi").empty());
    CHECK(!equaplot::parameter_name_problem("and").empty());
    CHECK(!equaplot::parameter_name_problem("sin").empty());
    CHECK(!equaplot::parameter_name_problem("sum").empty());
    CHECK(!equaplot::parameter_name_problem(std::string(33, 'a')).empty());
    CHECK(equaplot::keywords().size() == 15);
}

// --- choosing a view -----------------------------------------------------------------

TEST_CASE(tools, robust_range_ignores_poles) {
    equaplot::Polyline smooth, wild;
    for (int i = 0; i <= 1000; ++i) {
        const double x = -5.0 + 0.01 * i;
        smooth.x.push_back(x);
        smooth.y.push_back(std::sin(x));
        wild.x.push_back(x);
        wild.y.push_back(i % 250 == 0 ? 1e12 : std::sin(x));   // a few huge samples, as near a pole
    }
    const std::vector<equaplot::Polyline> a{smooth}, b{wild};
    auto r = equaplot::robust_y_range({&a}, -5.0, 5.0);
    CHECK(r.has_value());
    if (r) {
        CHECK(r->low < -1.0 && r->low > -1.3);
        CHECK(r->high > 1.0 && r->high < 1.3);
    }
    r = equaplot::robust_y_range({&b}, -5.0, 5.0);
    CHECK(r.has_value());
    if (r) CHECK(r->high < 2.0);                        // the 1e12 samples are trimmed away
    r = equaplot::robust_y_range({&a, &b}, 0.0, 1.0);   // only x in [0, 1] counts
    CHECK(r.has_value());
    if (r) CHECK(r->low >= -0.1 && r->high <= 1.0);
}

TEST_CASE(tools, robust_range_of_flat_and_empty_input) {
    equaplot::Polyline flat;
    for (int i = 0; i < 10; ++i) {
        flat.x.push_back(i);
        flat.y.push_back(4.0);
    }
    const std::vector<equaplot::Polyline> a{flat};
    auto r = equaplot::robust_y_range({&a}, 0.0, 9.0);
    CHECK(r.has_value());
    if (r) {
        CHECK_NEAR(r->low, 3.0, 1e-12);
        CHECK_NEAR(r->high, 5.0, 1e-12);
    }
    CHECK(!equaplot::robust_y_range({}, 0.0, 1.0).has_value());
    CHECK(!equaplot::robust_y_range({&a}, 100.0, 200.0).has_value());
    CHECK(!equaplot::robust_y_range({nullptr}, 0.0, 1.0).has_value());
    equaplot::Polyline nan_only;
    nan_only.x = {0.0};
    nan_only.y = {std::nan("")};
    const std::vector<equaplot::Polyline> n{nan_only};
    CHECK(!equaplot::robust_y_range({&n}, -1.0, 1.0).has_value());
}
