// SPDX-License-Identifier: MIT
#include "dns/types.h"

#include <array>
#include <cctype>
#include <utility>

namespace dns {
namespace {

constexpr std::array<std::pair<Type, std::string_view>, 29> kTypeNames{{
    {Type::A, "A"},         {Type::NS, "NS"},       {Type::MD, "MD"},       {Type::MF, "MF"},
    {Type::CNAME, "CNAME"}, {Type::SOA, "SOA"},     {Type::MB, "MB"},       {Type::MG, "MG"},
    {Type::MR, "MR"},       {Type::NULL_, "NULL"},  {Type::WKS, "WKS"},     {Type::PTR, "PTR"},
    {Type::HINFO, "HINFO"}, {Type::MINFO, "MINFO"}, {Type::MX, "MX"},       {Type::TXT, "TXT"},
    {Type::AAAA, "AAAA"},   {Type::SRV, "SRV"},     {Type::NAPTR, "NAPTR"}, {Type::OPT, "OPT"},
    {Type::DS, "DS"},       {Type::RRSIG, "RRSIG"}, {Type::NSEC, "NSEC"},   {Type::DNSKEY, "DNSKEY"},
    {Type::IXFR, "IXFR"},   {Type::AXFR, "AXFR"},   {Type::MAILB, "MAILB"}, {Type::MAILA, "MAILA"},
    {Type::ANY, "ANY"},
}};

constexpr std::array<std::pair<Class, std::string_view>, 6> kClassNames{{
    {Class::IN, "IN"}, {Class::CS, "CS"}, {Class::CH, "CH"},
    {Class::HS, "HS"}, {Class::NONE, "NONE"}, {Class::ANY, "ANY"},
}};

constexpr std::array<std::string_view, 24> kRcodeNames{
    "NOERROR", "FORMERR", "SERVFAIL", "NXDOMAIN", "NOTIMP", "REFUSED", "YXDOMAIN", "YXRRSET",
    "NXRRSET", "NOTAUTH", "NOTZONE", "", "", "", "", "",
    "BADVERS", "BADKEY", "BADTIME", "BADMODE", "BADNAME", "BADALG", "BADTRUNC", "BADCOOKIE",
};

bool equalsIgnoringCase(std::string_view a, std::string_view b)
{
    if (a.size() != b.size())
        return false;
    for (std::size_t i = 0; i < a.size(); ++i) {
        if (std::toupper(static_cast<unsigned char>(a[i])) != std::toupper(static_cast<unsigned char>(b[i])))
            return false;
    }
    return true;
}

// Parses the digits of "TYPE123" / "CLASS123" after the prefix: 0..65535, no sign, no empty string.
std::optional<std::uint16_t> genericNumber(std::string_view text, std::string_view prefix)
{
    if (text.size() <= prefix.size() || !equalsIgnoringCase(text.substr(0, prefix.size()), prefix))
        return std::nullopt;
    unsigned long value = 0;
    for (char c : text.substr(prefix.size())) {
        if (c < '0' || c > '9')
            return std::nullopt;
        value = value * 10 + static_cast<unsigned long>(c - '0');
        if (value > 0xFFFF)
            return std::nullopt;
    }
    return static_cast<std::uint16_t>(value);
}

}  // namespace

std::string toString(Type type)
{
    for (const auto& [value, name] : kTypeNames) {
        if (value == type)
            return std::string(name);
    }
    return "TYPE" + std::to_string(static_cast<unsigned>(type));
}

std::string toString(Class cls)
{
    for (const auto& [value, name] : kClassNames) {
        if (value == cls)
            return std::string(name);
    }
    return "CLASS" + std::to_string(static_cast<unsigned>(cls));
}

std::string toString(Opcode opcode)
{
    switch (opcode) {
    case Opcode::QUERY: return "QUERY";
    case Opcode::IQUERY: return "IQUERY";
    case Opcode::STATUS: return "STATUS";
    case Opcode::NOTIFY: return "NOTIFY";
    case Opcode::UPDATE: return "UPDATE";
    }
    return "OPCODE" + std::to_string(static_cast<unsigned>(opcode));
}

std::string toString(Rcode rcode)
{
    const auto index = static_cast<std::size_t>(rcode);
    if (index < kRcodeNames.size() && !kRcodeNames[index].empty())
        return std::string(kRcodeNames[index]);
    return "RCODE" + std::to_string(index);
}

std::optional<Type> parseType(std::string_view text)
{
    for (const auto& [value, name] : kTypeNames) {
        if (equalsIgnoringCase(text, name))
            return value;
    }
    if (auto number = genericNumber(text, "TYPE"))
        return static_cast<Type>(*number);
    return std::nullopt;
}

std::optional<Class> parseClass(std::string_view text)
{
    for (const auto& [value, name] : kClassNames) {
        if (equalsIgnoringCase(text, name))
            return value;
    }
    if (auto number = genericNumber(text, "CLASS"))
        return static_cast<Class>(*number);
    return std::nullopt;
}

}  // namespace dns
