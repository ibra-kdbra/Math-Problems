// SPDX-License-Identifier: MIT
#include "dns/rdata.h"

#include <algorithm>
#include <array>
#include <cstdio>
#include <type_traits>
#include <utility>

#include "dns/error.h"
#include "dns/name.h"
#include "dns/wire.h"

namespace dns {
namespace {

// Position of T among the alternatives of RData, computed at compile time.
template <typename T, std::size_t I = 0>
constexpr std::size_t indexOf()
{
    static_assert(I < std::variant_size_v<RData>, "type is not an RData alternative");
    if constexpr (std::is_same_v<std::variant_alternative_t<I, RData>, T>)
        return I;
    else
        return indexOf<T, I + 1>();
}

template <typename... Fs>
struct Overloaded : Fs... {
    using Fs::operator()...;
};
template <typename... Fs>
Overloaded(Fs...) -> Overloaded<Fs...>;

constexpr char kHexDigits[] = "0123456789abcdef";

std::string hex(const std::vector<std::uint8_t>& data)
{
    std::string out;
    out.reserve(2 * data.size());
    for (std::uint8_t byte : data) {
        out.push_back(kHexDigits[byte >> 4]);
        out.push_back(kHexDigits[byte & 15]);
    }
    return out;
}

// Mnemonics of the registered EDNS option codes, "OPTION<n>" for the others.
std::string ednsOptionName(std::uint16_t code)
{
    switch (code) {
    case 3: return "NSID";
    case 8: return "ECS";
    case 9: return "EXPIRE";
    case 10: return "COOKIE";
    case 11: return "KEEPALIVE";
    case 12: return "PADDING";
    default: return "OPTION" + std::to_string(code);
    }
}

// Reads the fields of one layout; the reader's limit is the end of the RDATA.
RData readLayout(std::size_t layout, WireReader& in)
{
    switch (layout) {
    case indexOf<rdata::A>(): {
        rdata::A a;
        in.bytes(a.address.data(), a.address.size());
        return a;
    }
    case indexOf<rdata::AAAA>(): {
        rdata::AAAA aaaa;
        in.bytes(aaaa.address.data(), aaaa.address.size());
        return aaaa;
    }
    case indexOf<rdata::Domain>():
        return rdata::Domain{in.name()};
    case indexOf<rdata::MX>(): {
        rdata::MX mx;
        mx.preference = in.u16();
        mx.exchange = in.name();
        return mx;
    }
    case indexOf<rdata::SOA>(): {
        rdata::SOA soa;
        soa.mname = in.name();
        soa.rname = in.name();
        soa.serial = in.u32();
        soa.refresh = in.u32();
        soa.retry = in.u32();
        soa.expire = in.u32();
        soa.minimum = in.u32();
        return soa;
    }
    case indexOf<rdata::TXT>(): {
        rdata::TXT txt;
        while (in.remaining() > 0)
            txt.strings.push_back(in.characterString());
        return txt;
    }
    case indexOf<rdata::HINFO>(): {
        rdata::HINFO hinfo;
        hinfo.cpu = in.characterString();
        hinfo.os = in.characterString();
        return hinfo;
    }
    case indexOf<rdata::MINFO>(): {
        rdata::MINFO minfo;
        minfo.rmailbx = in.name();
        minfo.emailbx = in.name();
        return minfo;
    }
    case indexOf<rdata::WKS>(): {
        rdata::WKS wks;
        in.bytes(wks.address.data(), wks.address.size());
        wks.protocol = in.u8();
        wks.bitmap = in.bytes(in.remaining());
        return wks;
    }
    case indexOf<rdata::SRV>(): {
        rdata::SRV srv;
        srv.priority = in.u16();
        srv.weight = in.u16();
        srv.port = in.u16();
        srv.target = in.name();
        return srv;
    }
    case indexOf<rdata::NAPTR>(): {
        rdata::NAPTR naptr;
        naptr.order = in.u16();
        naptr.preference = in.u16();
        naptr.flags = in.characterString();
        naptr.services = in.characterString();
        naptr.regexp = in.characterString();
        naptr.replacement = in.name();
        return naptr;
    }
    case indexOf<rdata::OPT>(): {
        rdata::OPT opt;
        while (in.remaining() > 0) {
            rdata::EdnsOption option;
            option.code = in.u16();
            const std::size_t length = in.u16();
            option.data = in.bytes(length);
            opt.options.push_back(std::move(option));
        }
        return opt;
    }
    case indexOf<rdata::DS>(): {
        rdata::DS ds;
        ds.keyTag = in.u16();
        ds.algorithm = in.u8();
        ds.digestType = in.u8();
        ds.digest = in.bytes(in.remaining());
        return ds;
    }
    case indexOf<rdata::DNSKEY>(): {
        rdata::DNSKEY key;
        key.flags = in.u16();
        key.protocol = in.u8();
        key.algorithm = in.u8();
        key.publicKey = in.bytes(in.remaining());
        return key;
    }
    case indexOf<rdata::RRSIG>(): {
        rdata::RRSIG sig;
        sig.covered = static_cast<Type>(in.u16());
        sig.algorithm = in.u8();
        sig.labels = in.u8();
        sig.originalTtl = in.u32();
        sig.expiration = in.u32();
        sig.inception = in.u32();
        sig.keyTag = in.u16();
        sig.signer = in.name();
        sig.signature = in.bytes(in.remaining());
        return sig;
    }
    case indexOf<rdata::NSEC>(): {
        rdata::NSEC nsec;
        nsec.next = in.name();
        // type bitmap: blocks of (window number, length 1..32, bitmap), windows strictly ascending
        int previousWindow = -1;
        while (in.remaining() > 0) {
            const unsigned window = in.u8();
            const unsigned length = in.u8();
            if (static_cast<int>(window) <= previousWindow)
                throw Error("NSEC type bitmap windows are not in ascending order");
            if (length == 0 || length > 32)
                throw Error("NSEC type bitmap block must be 1 to 32 bytes long");
            previousWindow = static_cast<int>(window);
            const std::vector<std::uint8_t> bits = in.bytes(length);
            for (unsigned byte = 0; byte < length; ++byte) {
                for (unsigned bit = 0; bit < 8; ++bit) {
                    if (bits[byte] & (0x80u >> bit))
                        nsec.types.push_back(static_cast<Type>(window * 256 + byte * 8 + bit));
                }
            }
        }
        return nsec;
    }
    default:
        return rdata::Opaque{in.bytes(in.remaining())};
    }
}

}  // namespace

std::size_t layoutIndex(Type type, Class cls)
{
    const bool internet = cls == Class::IN;
    switch (type) {
    case Type::NS:
    case Type::MD:
    case Type::MF:
    case Type::CNAME:
    case Type::MB:
    case Type::MG:
    case Type::MR:
    case Type::PTR:
        return indexOf<rdata::Domain>();
    case Type::OPT: return indexOf<rdata::OPT>();
    case Type::DS: return indexOf<rdata::DS>();
    case Type::DNSKEY: return indexOf<rdata::DNSKEY>();
    case Type::RRSIG: return indexOf<rdata::RRSIG>();
    case Type::NSEC: return indexOf<rdata::NSEC>();
    case Type::SOA: return indexOf<rdata::SOA>();
    case Type::MX: return indexOf<rdata::MX>();
    case Type::TXT: return indexOf<rdata::TXT>();
    case Type::HINFO: return indexOf<rdata::HINFO>();
    case Type::MINFO: return indexOf<rdata::MINFO>();
    case Type::A: return internet ? indexOf<rdata::A>() : indexOf<rdata::Opaque>();
    case Type::AAAA: return internet ? indexOf<rdata::AAAA>() : indexOf<rdata::Opaque>();
    case Type::WKS: return internet ? indexOf<rdata::WKS>() : indexOf<rdata::Opaque>();
    case Type::SRV: return internet ? indexOf<rdata::SRV>() : indexOf<rdata::Opaque>();
    case Type::NAPTR: return internet ? indexOf<rdata::NAPTR>() : indexOf<rdata::Opaque>();
    default: return indexOf<rdata::Opaque>();
    }
}

RData decodeRData(Type type, Class cls, WireReader& reader, std::size_t length)
{
    const std::size_t start = reader.offset();
    const std::size_t outerLimit = reader.limit();
    if (length > outerLimit - start)
        throw Error("RDATA runs past the end of the message");
    const std::size_t end = start + length;
    reader.setLimit(end);

    const bool updatePrerequisite = length == 0 && (cls == Class::ANY || cls == Class::NONE);
    RData data = readLayout(updatePrerequisite ? indexOf<rdata::Opaque>() : layoutIndex(type, cls), reader);

    if (reader.offset() != end)
        throw Error(toString(type) + " RDATA longer than its fields (" + std::to_string(end - reader.offset()) +
                    " bytes left)");
    reader.setLimit(outerLimit);
    return data;
}

void encodeRData(Type type, Class cls, const RData& data, WireWriter& out)
{
    if (!std::holds_alternative<rdata::Opaque>(data) && data.index() != layoutIndex(type, cls))
        throw Error("RDATA layout does not belong to type " + toString(type) + " in class " + toString(cls));

    std::visit(Overloaded{
                   [&](const rdata::Opaque& v) { out.bytes(v.data); },
                   [&](const rdata::A& v) { out.bytes(v.address.data(), v.address.size()); },
                   [&](const rdata::AAAA& v) { out.bytes(v.address.data(), v.address.size()); },
                   [&](const rdata::Domain& v) { out.name(v.name, true); },
                   [&](const rdata::MX& v) {
                       out.u16(v.preference);
                       out.name(v.exchange, true);
                   },
                   [&](const rdata::SOA& v) {
                       out.name(v.mname, true);
                       out.name(v.rname, true);
                       for (std::uint32_t field : {v.serial, v.refresh, v.retry, v.expire, v.minimum})
                           out.u32(field);
                   },
                   [&](const rdata::TXT& v) {
                       for (const std::string& s : v.strings)
                           out.characterString(s);
                   },
                   [&](const rdata::HINFO& v) {
                       out.characterString(v.cpu);
                       out.characterString(v.os);
                   },
                   [&](const rdata::MINFO& v) {
                       out.name(v.rmailbx, true);
                       out.name(v.emailbx, true);
                   },
                   [&](const rdata::WKS& v) {
                       out.bytes(v.address.data(), v.address.size());
                       out.u8(v.protocol);
                       out.bytes(v.bitmap);
                   },
                   [&](const rdata::SRV& v) {
                       out.u16(v.priority);
                       out.u16(v.weight);
                       out.u16(v.port);
                       out.name(v.target, false);
                   },
                   [&](const rdata::NAPTR& v) {
                       out.u16(v.order);
                       out.u16(v.preference);
                       out.characterString(v.flags);
                       out.characterString(v.services);
                       out.characterString(v.regexp);
                       out.name(v.replacement, false);
                   },
                   [&](const rdata::OPT& v) {
                       for (const rdata::EdnsOption& option : v.options) {
                           if (option.data.size() > 0xFFFF)
                               throw Error("EDNS option longer than 65535 bytes");
                           out.u16(option.code);
                           out.u16(static_cast<std::uint16_t>(option.data.size()));
                           out.bytes(option.data);
                       }
                   },
                   [&](const rdata::DS& v) {
                       out.u16(v.keyTag);
                       out.u8(v.algorithm);
                       out.u8(v.digestType);
                       out.bytes(v.digest);
                   },
                   [&](const rdata::DNSKEY& v) {
                       out.u16(v.flags);
                       out.u8(v.protocol);
                       out.u8(v.algorithm);
                       out.bytes(v.publicKey);
                   },
                   [&](const rdata::RRSIG& v) {
                       out.u16(static_cast<std::uint16_t>(v.covered));
                       out.u8(v.algorithm);
                       out.u8(v.labels);
                       out.u32(v.originalTtl);
                       out.u32(v.expiration);
                       out.u32(v.inception);
                       out.u16(v.keyTag);
                       out.name(v.signer, false);  // never compressed (RFC 4034 section 3.1.7)
                       out.bytes(v.signature);
                   },
                   [&](const rdata::NSEC& v) {
                       out.name(v.next, false);
                       // one block per 256 types: the window number, the byte count and the bits
                       std::vector<std::uint16_t> types(v.types.size());
                       std::transform(v.types.begin(), v.types.end(), types.begin(),
                                      [](Type member) { return static_cast<std::uint16_t>(member); });
                       std::sort(types.begin(), types.end());
                       types.erase(std::unique(types.begin(), types.end()), types.end());
                       for (std::size_t i = 0; i < types.size();) {
                           const unsigned window = types[i] >> 8;
                           std::array<std::uint8_t, 32> bits{};
                           unsigned used = 0;
                           for (; i < types.size() && (types[i] >> 8) == window; ++i) {
                               const unsigned low = types[i] & 0xFFu;
                               bits[low / 8] = static_cast<std::uint8_t>(bits[low / 8] | (0x80u >> (low % 8)));
                               used = low / 8 + 1;
                           }
                           out.u8(static_cast<std::uint8_t>(window));
                           out.u8(static_cast<std::uint8_t>(used));
                           out.bytes(bits.data(), used);
                       }
                   },
               },
               data);
}

std::string toString(const RData& data)
{
    return std::visit(
        Overloaded{
            [](const rdata::Opaque& v) {
                std::string text = "\\# " + std::to_string(v.data.size());
                if (!v.data.empty())
                    text += " " + hex(v.data);
                return text;
            },
            [](const rdata::A& v) { return formatIPv4(v.address); },
            [](const rdata::AAAA& v) { return formatIPv6(v.address); },
            [](const rdata::Domain& v) { return absoluteName(v.name); },
            [](const rdata::MX& v) { return std::to_string(v.preference) + " " + absoluteName(v.exchange); },
            [](const rdata::SOA& v) {
                return absoluteName(v.mname) + " " + absoluteName(v.rname) + " " + std::to_string(v.serial) + " " +
                       std::to_string(v.refresh) + " " + std::to_string(v.retry) + " " + std::to_string(v.expire) +
                       " " + std::to_string(v.minimum);
            },
            [](const rdata::TXT& v) {
                std::string text;
                for (const std::string& s : v.strings)
                    text += (text.empty() ? "" : " ") + quoteString(s);
                return text;
            },
            [](const rdata::HINFO& v) { return quoteString(v.cpu) + " " + quoteString(v.os); },
            [](const rdata::MINFO& v) { return absoluteName(v.rmailbx) + " " + absoluteName(v.emailbx); },
            [](const rdata::WKS& v) {
                std::string text = formatIPv4(v.address) + " " + std::to_string(v.protocol);
                for (std::uint16_t port : v.ports())
                    text += " " + std::to_string(port);
                return text;
            },
            [](const rdata::SRV& v) {
                return std::to_string(v.priority) + " " + std::to_string(v.weight) + " " + std::to_string(v.port) +
                       " " + absoluteName(v.target);
            },
            [](const rdata::NAPTR& v) {
                return std::to_string(v.order) + " " + std::to_string(v.preference) + " " + quoteString(v.flags) +
                       " " + quoteString(v.services) + " " + quoteString(v.regexp) + " " +
                       absoluteName(v.replacement);
            },
            [](const rdata::OPT& v) {
                std::string text;
                for (const rdata::EdnsOption& option : v.options) {
                    if (!text.empty())
                        text += " ";
                    text += ednsOptionName(option.code) + "=" + hex(option.data);
                }
                return text;
            },
            [](const rdata::DS& v) {
                return std::to_string(v.keyTag) + " " + std::to_string(v.algorithm) + " " +
                       std::to_string(v.digestType) + " " + hex(v.digest);
            },
            [](const rdata::DNSKEY& v) {
                return std::to_string(v.flags) + " " + std::to_string(v.protocol) + " " + std::to_string(v.algorithm) +
                       " " + base64(v.publicKey);
            },
            [](const rdata::RRSIG& v) {
                return dns::toString(v.covered) + " " + std::to_string(v.algorithm) + " " + std::to_string(v.labels) +
                       " " + std::to_string(v.originalTtl) + " " + formatTime(v.expiration) + " " +
                       formatTime(v.inception) + " " + std::to_string(v.keyTag) + " " + absoluteName(v.signer) + " " +
                       base64(v.signature);
            },
            [](const rdata::NSEC& v) {
                std::string text = absoluteName(v.next);
                for (Type type : v.types)
                    text += " " + dns::toString(type);
                return text;
            },
        },
        data);
}

// ---------------------------------------------------------------------------------------------
// WKS bitmap

std::vector<std::uint16_t> rdata::WKS::ports() const
{
    std::vector<std::uint16_t> result;
    // a bitmap longer than 8192 bytes would describe ports above 65535; those bits are ignored
    const std::size_t usable = bitmap.size() < 8192 ? bitmap.size() : 8192;
    for (std::size_t byte = 0; byte < usable; ++byte) {
        for (unsigned bit = 0; bit < 8; ++bit) {
            if (bitmap[byte] & (0x80u >> bit))
                result.push_back(static_cast<std::uint16_t>(byte * 8 + bit));
        }
    }
    return result;
}

void rdata::WKS::setPorts(const std::vector<std::uint16_t>& portList)
{
    bitmap.clear();
    for (std::uint16_t port : portList) {
        const std::size_t byte = port / 8u;
        if (bitmap.size() <= byte)
            bitmap.resize(byte + 1, 0);
        bitmap[byte] = static_cast<std::uint8_t>(bitmap[byte] | (0x80u >> (port % 8u)));
    }
}

// ---------------------------------------------------------------------------------------------
// Text helpers

std::string base64(const std::vector<std::uint8_t>& data)
{
    static constexpr char kDigits[] = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    std::string out;
    out.reserve((data.size() + 2) / 3 * 4);
    for (std::size_t i = 0; i < data.size(); i += 3) {
        const std::size_t left = data.size() - i;
        const unsigned chunk = static_cast<unsigned>(data[i]) << 16 | (left > 1 ? static_cast<unsigned>(data[i + 1]) << 8 : 0u) |
                               (left > 2 ? data[i + 2] : 0u);
        out.push_back(kDigits[chunk >> 18]);
        out.push_back(kDigits[(chunk >> 12) & 63]);
        out.push_back(left > 1 ? kDigits[(chunk >> 6) & 63] : '=');
        out.push_back(left > 2 ? kDigits[chunk & 63] : '=');
    }
    return out;
}

std::string formatTime(std::uint32_t seconds)
{
    // civil date from the day number (days since 1970-01-01), proleptic Gregorian calendar
    const std::int64_t days = seconds / 86400;
    const unsigned rest = seconds % 86400;
    const std::int64_t z = days + 719468;
    const std::int64_t era = z / 146097;
    const auto dayOfEra = static_cast<unsigned>(z - era * 146097);
    const unsigned yearOfEra = (dayOfEra - dayOfEra / 1460 + dayOfEra / 36524 - dayOfEra / 146096) / 365;
    const unsigned dayOfYear = dayOfEra - (365 * yearOfEra + yearOfEra / 4 - yearOfEra / 100);
    const unsigned mp = (5 * dayOfYear + 2) / 153;
    const unsigned day = dayOfYear - (153 * mp + 2) / 5 + 1;
    const unsigned month = mp < 10 ? mp + 3 : mp - 9;
    const std::int64_t year = static_cast<std::int64_t>(yearOfEra) + era * 400 + (month <= 2 ? 1 : 0);
    char text[32];
    std::snprintf(text, sizeof text, "%04d%02u%02u%02u%02u%02u", static_cast<int>(year), month, day, rest / 3600,
                  rest / 60 % 60, rest % 60);
    return text;
}

std::string quoteString(std::string_view text)
{
    std::string out = "\"";
    for (char c : text) {
        const auto byte = static_cast<unsigned char>(c);
        if (byte < 0x20 || byte >= 0x7F) {
            char escaped[5];
            std::snprintf(escaped, sizeof escaped, "\\%03u", static_cast<unsigned>(byte));
            out += escaped;
        } else {
            if (c == '"' || c == '\\')
                out.push_back('\\');
            out.push_back(c);
        }
    }
    out.push_back('"');
    return out;
}

std::string formatIPv4(const IPv4& address)
{
    return std::to_string(address[0]) + "." + std::to_string(address[1]) + "." + std::to_string(address[2]) + "." +
           std::to_string(address[3]);
}

std::string formatIPv6(const IPv6& address)
{
    // IPv4-mapped addresses ::ffff:0:0/96 keep the IPv4 part in dotted form (RFC 5952 section 5)
    bool mapped = address[10] == 0xFF && address[11] == 0xFF;
    for (int i = 0; i < 10; ++i)
        mapped = mapped && address[static_cast<std::size_t>(i)] == 0;
    if (mapped)
        return "::ffff:" + formatIPv4({address[12], address[13], address[14], address[15]});

    unsigned groups[8];
    for (std::size_t i = 0; i < 8; ++i)
        groups[i] = static_cast<unsigned>(address[2 * i] << 8 | address[2 * i + 1]);

    // the longest run of two or more zero groups (the first one on a tie) becomes "::"
    int bestStart = -1;
    int bestLength = 1;
    for (int i = 0; i < 8;) {
        if (groups[i] != 0) {
            ++i;
            continue;
        }
        int j = i;
        while (j < 8 && groups[j] == 0)
            ++j;
        if (j - i > bestLength) {
            bestStart = i;
            bestLength = j - i;
        }
        i = j;
    }

    std::string text;
    char group[8];
    for (int i = 0; i < 8; ++i) {
        if (i == bestStart) {
            text += "::";
            i += bestLength - 1;
            continue;
        }
        if (!text.empty() && text.back() != ':')
            text.push_back(':');
        std::snprintf(group, sizeof group, "%x", groups[i]);
        text += group;
    }
    return text;
}

bool parseIPv4(std::string_view text, IPv4& address)
{
    std::size_t pos = 0;
    for (std::size_t part = 0; part < 4; ++part) {
        if (part > 0) {
            if (pos >= text.size() || text[pos] != '.')
                return false;
            ++pos;
        }
        const std::size_t first = pos;
        unsigned value = 0;
        while (pos < text.size() && text[pos] >= '0' && text[pos] <= '9' && pos - first < 3)
            value = value * 10 + static_cast<unsigned>(text[pos++] - '0');
        const std::size_t digits = pos - first;
        // no empty parts, no values above 255 and no leading zeros (which some parsers read as octal)
        if (digits == 0 || value > 255 || (digits > 1 && text[first] == '0'))
            return false;
        address[part] = static_cast<std::uint8_t>(value);
    }
    return pos == text.size();
}

namespace {

int hexValue(char c)
{
    if (c >= '0' && c <= '9')
        return c - '0';
    if (c >= 'a' && c <= 'f')
        return c - 'a' + 10;
    if (c >= 'A' && c <= 'F')
        return c - 'A' + 10;
    return -1;
}

// Parses colon-separated groups; `allowDotted` lets the last piece be an IPv4 address (two groups).
bool parseGroups(std::string_view text, bool allowDotted, std::vector<std::uint16_t>& groups)
{
    if (text.empty())
        return true;
    std::size_t start = 0;
    for (;;) {
        const std::size_t colon = text.find(':', start);
        const std::string_view piece = text.substr(start, colon == std::string_view::npos ? std::string_view::npos
                                                                                           : colon - start);
        const bool last = colon == std::string_view::npos;
        if (last && allowDotted && piece.find('.') != std::string_view::npos) {
            IPv4 v4;
            if (!parseIPv4(piece, v4))
                return false;
            groups.push_back(static_cast<std::uint16_t>(v4[0] << 8 | v4[1]));
            groups.push_back(static_cast<std::uint16_t>(v4[2] << 8 | v4[3]));
            return true;
        }
        if (piece.empty() || piece.size() > 4)
            return false;
        unsigned value = 0;
        for (char c : piece) {
            const int digit = hexValue(c);
            if (digit < 0)
                return false;
            value = value * 16 + static_cast<unsigned>(digit);
        }
        groups.push_back(static_cast<std::uint16_t>(value));
        if (last)
            return true;
        start = colon + 1;
    }
}

}  // namespace

bool parseIPv6(std::string_view text, IPv6& address)
{
    std::vector<std::uint16_t> head;
    std::vector<std::uint16_t> tail;
    const std::size_t gap = text.find("::");
    if (gap == std::string_view::npos) {
        if (!parseGroups(text, true, head) || head.size() != 8)
            return false;
    } else {
        if (text.find("::", gap + 1) != std::string_view::npos)
            return false;
        // "::" stands for one or more zero groups
        if (!parseGroups(text.substr(0, gap), false, head) || !parseGroups(text.substr(gap + 2), true, tail) ||
            head.size() + tail.size() > 7)
            return false;
    }
    std::uint16_t groups[8] = {};
    for (std::size_t i = 0; i < head.size(); ++i)
        groups[i] = head[i];
    for (std::size_t i = 0; i < tail.size(); ++i)
        groups[8 - tail.size() + i] = tail[i];
    for (std::size_t i = 0; i < 8; ++i) {
        address[2 * i] = static_cast<std::uint8_t>(groups[i] >> 8);
        address[2 * i + 1] = static_cast<std::uint8_t>(groups[i]);
    }
    return true;
}

}  // namespace dns
