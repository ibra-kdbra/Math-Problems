// SPDX-License-Identifier: MIT
// Domain names in text form.
//
// The library passes names around as text such as "www.example.com". One trailing dot is accepted
// ("www.example.com." is the same name) and "" or "." is the root. Decoded names never end with a
// dot. A label is any sequence of 1..63 bytes, so bytes that have a meaning in text are escaped the
// way master files do it (RFC 1035 section 5.1): "\." is a dot inside a label, "\\" a backslash,
// and "\DDD" any byte by its decimal value. The library writes the characters " ( ) . ; \ @ $ with
// a backslash and bytes outside 0x21..0x7E as \DDD.
#pragma once

#include <array>
#include <cstddef>
#include <cstdint>
#include <string>
#include <string_view>
#include <vector>

namespace dns {

inline constexpr std::size_t kMaxLabelLength = 63;
// Wire length of a name: one length byte plus the bytes of every label, plus the final zero byte.
inline constexpr std::size_t kMaxNameLength = 255;
// Compression pointers followed while reading one name; a name has at most 127 labels, so
// well-formed data never needs more.
inline constexpr std::size_t kMaxPointerHops = 128;

// The raw bytes of each label, leftmost first; the root name has no labels.
using Labels = std::vector<std::string>;

// A name in uncompressed wire form (length-prefixed labels and the final zero byte) in a fixed buffer,
// so that the encoder can work on it without allocating memory.
struct WireName {
    std::array<std::uint8_t, kMaxNameLength> bytes{};
    std::size_t length = 1;  // used bytes, including the final zero
    std::size_t labelCount = 0;
    std::array<std::uint8_t, kMaxNameLength / 2> starts{};  // offset of each label's length byte
};

// Parses the text form into wire form; throws dns::Error for the same inputs as splitName.
void parseName(std::string_view text, WireName& out);
WireName parseName(std::string_view text);

// Appends the text form of one raw label to `out` (the escapes of escapeLabel).
void appendEscapedLabel(std::string& out, const std::uint8_t* label, std::size_t length);

// Splits a text name into labels, undoing escapes. Throws dns::Error for empty labels ("a..b",
// ".a", "a.."), labels over 63 bytes, names over 255 wire bytes and malformed escapes.
Labels splitName(std::string_view text);

// The text form of labels (escaped, without a trailing dot; "" for the root).
std::string joinName(const Labels& labels);

// A label in text form, with the escapes described above.
std::string escapeLabel(std::string_view raw);

// Bytes the name occupies on the wire without compression.
std::size_t wireLength(const Labels& labels);

// Presentation form of a name: the text with a trailing dot ("." for the root).
std::string absoluteName(std::string_view name);

// Case-insensitive comparison of two names (ASCII letters only, as RFC 4343 specifies).
bool sameName(std::string_view a, std::string_view b);

}  // namespace dns
