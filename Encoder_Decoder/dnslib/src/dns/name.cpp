// SPDX-License-Identifier: MIT
#include "dns/name.h"

#include <utility>

#include "dns/error.h"

namespace dns {
namespace {

bool isDigit(char c) { return c >= '0' && c <= '9'; }

char lowerAscii(char c) { return (c >= 'A' && c <= 'Z') ? static_cast<char>(c - 'A' + 'a') : c; }

void finishLabel(Labels& labels, std::string& label)
{
    if (label.empty())
        throw Error("empty label in domain name");
    if (label.size() > kMaxLabelLength)
        throw Error("label longer than 63 bytes");
    labels.push_back(std::move(label));
    label.clear();
}

}  // namespace

Labels splitName(std::string_view text)
{
    Labels labels;
    if (text.empty() || text == ".")
        return labels;

    std::string label;
    bool endsWithDot = false;
    for (std::size_t i = 0; i < text.size(); ++i) {
        const char c = text[i];
        endsWithDot = false;
        if (c == '.') {
            finishLabel(labels, label);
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
                label.push_back(static_cast<char>(value));
                i += 2;
            } else {
                label.push_back(text[i]);
            }
        } else {
            label.push_back(c);
        }
    }
    if (!endsWithDot)
        finishLabel(labels, label);

    if (wireLength(labels) > kMaxNameLength)
        throw Error("domain name longer than 255 bytes");
    return labels;
}

std::string escapeLabel(std::string_view raw)
{
    static constexpr std::string_view kSpecial = "\"().;\\@$";
    std::string out;
    out.reserve(raw.size());
    for (char c : raw) {
        const auto byte = static_cast<unsigned char>(c);
        if (byte <= 0x20 || byte >= 0x7F) {
            out.push_back('\\');
            out.push_back(static_cast<char>('0' + byte / 100));
            out.push_back(static_cast<char>('0' + byte / 10 % 10));
            out.push_back(static_cast<char>('0' + byte % 10));
        } else {
            if (kSpecial.find(c) != std::string_view::npos)
                out.push_back('\\');
            out.push_back(c);
        }
    }
    return out;
}

std::string joinName(const Labels& labels)
{
    std::string text;
    for (const std::string& label : labels) {
        if (!text.empty())
            text.push_back('.');
        text += escapeLabel(label);
    }
    return text;
}

std::size_t wireLength(const Labels& labels)
{
    std::size_t length = 1;  // the root's zero byte
    for (const std::string& label : labels)
        length += 1 + label.size();
    return length;
}

std::string absoluteName(std::string_view name)
{
    std::string text = joinName(splitName(name));
    text.push_back('.');
    return text;
}

bool sameName(std::string_view a, std::string_view b)
{
    const Labels left = splitName(a);
    const Labels right = splitName(b);
    if (left.size() != right.size())
        return false;
    for (std::size_t i = 0; i < left.size(); ++i) {
        if (left[i].size() != right[i].size())
            return false;
        for (std::size_t j = 0; j < left[i].size(); ++j) {
            if (lowerAscii(left[i][j]) != lowerAscii(right[i][j]))
                return false;
        }
    }
    return true;
}

}  // namespace dns
