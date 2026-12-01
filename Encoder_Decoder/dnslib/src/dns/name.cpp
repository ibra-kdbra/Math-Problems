// SPDX-License-Identifier: MIT
#include "dns/name.h"

#include <numeric>
#include <utility>

#include "dns/error.h"

namespace dns {
namespace {

bool isDigit(char c) { return c >= '0' && c <= '9'; }

char lowerAscii(char c) { return (c >= 'A' && c <= 'Z') ? static_cast<char>(c - 'A' + 'a') : c; }

// Bytes that appear unescaped in the text form of a label: printable ASCII except the characters
// " ( ) . ; \ @ $ that have a meaning in master files.
constexpr bool isPlain(unsigned byte)
{
    return byte > 0x20 && byte < 0x7F && byte != '"' && byte != '(' && byte != ')' && byte != '.' && byte != ';' &&
           byte != '\\' && byte != '@' && byte != '$';
}

}  // namespace

void parseName(std::string_view text, WireName& out)
{
    out.labelCount = 0;
    if (text.empty() || text == ".") {
        out.bytes[0] = 0;
        out.length = 1;
        return;
    }

    // `lengthByte` is where the current label's length byte goes; its data follows it, up to `used`.
    std::size_t lengthByte = 0;
    std::size_t used = 1;
    auto finishLabel = [&] {
        const std::size_t length = used - lengthByte - 1;
        if (length == 0)
            throw Error("empty label in domain name");
        if (length > kMaxLabelLength)
            throw Error("label longer than 63 bytes");
        // the next slot (a length byte or the final zero) must still fit into 255 bytes
        if (used >= kMaxNameLength)
            throw Error("domain name longer than 255 bytes");
        out.bytes[lengthByte] = static_cast<std::uint8_t>(length);
        out.starts[out.labelCount++] = static_cast<std::uint8_t>(lengthByte);
        lengthByte = used++;
    };
    auto put = [&](std::uint8_t byte) {
        if (used >= kMaxNameLength)
            throw Error("domain name longer than 255 bytes");
        out.bytes[used++] = byte;
    };

    bool endsWithDot = false;
    for (std::size_t i = 0; i < text.size(); ++i) {
        const char c = text[i];
        endsWithDot = false;
        if (c == '.') {
            finishLabel();
            endsWithDot = true;
        } else if (c == '\\') {
            if (++i == text.size())
                throw Error("domain name ends with a lone backslash");
            if (isDigit(text[i])) {
                // \DDD: exactly three decimal digits
                if (i + 2 >= text.size() || !isDigit(text[i + 1]) || !isDigit(text[i + 2]))
                    throw Error("\\DDD escape needs three digits");
                const int value = (text[i] - '0') * 100 + (text[i + 1] - '0') * 10 + (text[i + 2] - '0');
                if (value > 255)
                    throw Error("\\DDD escape above 255");
                put(static_cast<std::uint8_t>(value));
                i += 2;
            } else {
                put(static_cast<std::uint8_t>(text[i]));
            }
        } else {
            // copy the run of ordinary bytes that follows in one go
            std::size_t run = i + 1;
            while (run < text.size() && text[run] != '.' && text[run] != '\\')
                ++run;
            if (run - i > kMaxNameLength - used)
                throw Error("domain name longer than 255 bytes");
            for (; i < run; ++i)
                out.bytes[used++] = static_cast<std::uint8_t>(text[i]);
            --i;
        }
    }
    // a name that ends with a dot has just finished its last label; otherwise finish it now
    if (!endsWithDot)
        finishLabel();
    out.bytes[lengthByte] = 0;
    out.length = lengthByte + 1;
}

WireName parseName(std::string_view text)
{
    WireName name;
    parseName(text, name);
    return name;
}

Labels splitName(std::string_view text)
{
    const WireName name = parseName(text);
    Labels labels;
    labels.reserve(name.labelCount);
    for (std::size_t i = 0; i < name.labelCount; ++i) {
        const std::size_t at = name.starts[i];
        labels.emplace_back(reinterpret_cast<const char*>(&name.bytes[at + 1]), name.bytes[at]);
    }
    return labels;
}

void appendEscapedLabel(std::string& out, const std::uint8_t* label, std::size_t length)
{
    std::size_t i = 0;
    while (i < length) {
        // copy a run of plain bytes in one go
        std::size_t run = i;
        while (run < length && isPlain(label[run]))
            ++run;
        if (run != i) {
            out.append(reinterpret_cast<const char*>(label + i), run - i);
            i = run;
            continue;
        }
        const unsigned byte = label[i++];
        if (byte <= 0x20 || byte >= 0x7F) {
            const char escape[4] = {'\\', static_cast<char>('0' + byte / 100), static_cast<char>('0' + byte / 10 % 10),
                                   static_cast<char>('0' + byte % 10)};
            out.append(escape, 4);
        } else {
            const char escape[2] = {'\\', static_cast<char>(byte)};
            out.append(escape, 2);
        }
    }
}

std::string escapeLabel(std::string_view raw)
{
    std::string out;
    out.reserve(raw.size());
    appendEscapedLabel(out, reinterpret_cast<const std::uint8_t*>(raw.data()), raw.size());
    return out;
}

std::string joinName(const Labels& labels)
{
    std::string text;
    for (const std::string& label : labels) {
        if (!text.empty())
            text.push_back('.');
        appendEscapedLabel(text, reinterpret_cast<const std::uint8_t*>(label.data()), label.size());
    }
    return text;
}

std::size_t wireLength(const Labels& labels)
{
    // the root's zero byte, plus a length byte and the bytes of every label
    return std::accumulate(labels.begin(), labels.end(), std::size_t{1},
                           [](std::size_t length, const std::string& label) { return length + 1 + label.size(); });
}

std::string absoluteName(std::string_view name)
{
    // Fast path: names made of plain characters only are already in canonical form; they just have to
    // be checked for empty labels and the length limits.
    if (!name.empty() && name.size() <= kMaxNameLength - 2) {
        std::size_t labelLength = 0;
        bool plain = true;
        for (std::size_t i = 0; i < name.size() && plain; ++i) {
            const auto byte = static_cast<unsigned char>(name[i]);
            if (byte == '.') {
                plain = labelLength != 0;  // an empty label needs the slow path's error
                labelLength = 0;
            } else if (isPlain(byte) && ++labelLength <= kMaxLabelLength) {
                // inside a label
            } else {
                plain = false;
            }
        }
        if (plain && name.back() != '.' && labelLength != 0) {
            std::string text(name);
            text.push_back('.');
            return text;
        }
        if (plain && name.back() == '.' && name.size() > 1) {
            return std::string(name);
        }
    }

    const WireName wire = parseName(name);
    std::string text;
    text.reserve(name.size() + 1);
    for (std::size_t i = 0; i < wire.labelCount; ++i) {
        const std::size_t at = wire.starts[i];
        if (i != 0)
            text.push_back('.');
        appendEscapedLabel(text, &wire.bytes[at + 1], wire.bytes[at]);
    }
    text.push_back('.');
    return text;
}

bool sameName(std::string_view a, std::string_view b)
{
    const WireName left = parseName(a);
    const WireName right = parseName(b);
    if (left.length != right.length)
        return false;
    for (std::size_t i = 0; i < left.length; ++i) {
        // length bytes are at most 63 and unchanged by folding letters, so one pass over the bytes works
        if (lowerAscii(static_cast<char>(left.bytes[i])) != lowerAscii(static_cast<char>(right.bytes[i])))
            return false;
    }
    return true;
}

}  // namespace dns
