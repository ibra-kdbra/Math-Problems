// SPDX-License-Identifier: MIT
// RDATA: the type-specific part of a resource record.
//
// Each layout is a plain struct and a record's data is a std::variant of them. Types this library
// does not interpret (NULL, anything unknown) keep their bytes in rdata::Opaque, which can also
// carry the data of any known type in the generic form of RFC 3597.
#pragma once

#include <array>
#include <cstdint>
#include <string>
#include <string_view>
#include <variant>
#include <vector>

#include "dns/types.h"

namespace dns {

class WireReader;
class WireWriter;

using IPv4 = std::array<std::uint8_t, 4>;
using IPv6 = std::array<std::uint8_t, 16>;

namespace rdata {

// Bytes of an uninterpreted RDATA field.
struct Opaque {
    std::vector<std::uint8_t> data;
    bool operator==(const Opaque&) const = default;
};

// A (RFC 1035 3.4.1): a 32-bit IPv4 address.
struct A {
    IPv4 address{};
    bool operator==(const A&) const = default;
};

// AAAA (RFC 3596): a 128-bit IPv6 address.
struct AAAA {
    IPv6 address{};
    bool operator==(const AAAA&) const = default;
};

// One domain name: NS, CNAME, PTR and the mail types MB, MD, MF, MG, MR.
struct Domain {
    std::string name;
    bool operator==(const Domain&) const = default;
};

// MX (RFC 1035 3.3.9): a preference (lower is preferred) and a mail exchanger.
struct MX {
    std::uint16_t preference = 0;
    std::string exchange;
    bool operator==(const MX&) const = default;
};

// SOA (RFC 1035 3.3.13): the zone's primary server, the administrator's mailbox and five 32-bit
// counters (serial number and the refresh, retry, expire and negative-caching times in seconds).
struct SOA {
    std::string mname;
    std::string rname;
    std::uint32_t serial = 0;
    std::uint32_t refresh = 0;
    std::uint32_t retry = 0;
    std::uint32_t expire = 0;
    std::uint32_t minimum = 0;
    bool operator==(const SOA&) const = default;
};

// TXT (RFC 1035 3.3.14): one or more character-strings of up to 255 bytes each.
struct TXT {
    std::vector<std::string> strings;
    bool operator==(const TXT&) const = default;
};

// HINFO (RFC 1035 3.3.2): CPU and operating system as two character-strings.
struct HINFO {
    std::string cpu;
    std::string os;
    bool operator==(const HINFO&) const = default;
};

// MINFO (RFC 1035 3.3.7): the mailbox responsible for a list and the one receiving its errors.
struct MINFO {
    std::string rmailbx;
    std::string emailbx;
    bool operator==(const MINFO&) const = default;
};

// WKS (RFC 1035 3.4.2): an address, an IP protocol number and a bitmap in which bit n (counted from
// the most significant bit of the first byte) says whether port n offers a service.
struct WKS {
    IPv4 address{};
    std::uint8_t protocol = 0;
    std::vector<std::uint8_t> bitmap;

    std::vector<std::uint16_t> ports() const;
    // Sets the bitmap to exactly the given ports (the shortest bitmap that holds them).
    void setPorts(const std::vector<std::uint16_t>& ports);
    bool operator==(const WKS&) const = default;
};

// SRV (RFC 2782): priority, weight, port and the target host of a service.
struct SRV {
    std::uint16_t priority = 0;
    std::uint16_t weight = 0;
    std::uint16_t port = 0;
    std::string target;
    bool operator==(const SRV&) const = default;
};

// NAPTR (RFC 2915): rewrite rule of the Dynamic Delegation Discovery System.
struct NAPTR {
    std::uint16_t order = 0;
    std::uint16_t preference = 0;
    std::string flags;
    std::string services;
    std::string regexp;
    std::string replacement;
    bool operator==(const NAPTR&) const = default;
};

// One EDNS(0) option (RFC 6891 section 6.1.2): a 16-bit option code and its data, for example
// NSID (3), client subnet (8), cookie (10), TCP keepalive (11) or padding (12).
struct EdnsOption {
    std::uint16_t code = 0;
    std::vector<std::uint8_t> data;
    bool operator==(const EdnsOption&) const = default;
};

// OPT (RFC 6891): the RDATA of the EDNS(0) pseudo record, a list of options. The record's class
// holds the sender's UDP payload size and its TTL the extended RCODE, version and flags; see
// dns::Edns, which Message::edns() builds from them.
struct OPT {
    std::vector<EdnsOption> options;
    bool operator==(const OPT&) const = default;
};

// DS (RFC 4034 section 5): the digest of a child zone's key, published in the parent zone.
struct DS {
    std::uint16_t keyTag = 0;
    std::uint8_t algorithm = 0;
    std::uint8_t digestType = 0;
    std::vector<std::uint8_t> digest;
    bool operator==(const DS&) const = default;
};

// DNSKEY (RFC 4034 section 2): a zone's public key (flags 256 = zone key, 257 = key signing key).
struct DNSKEY {
    std::uint16_t flags = 0;
    std::uint8_t protocol = 3;
    std::uint8_t algorithm = 0;
    std::vector<std::uint8_t> publicKey;
    bool operator==(const DNSKEY&) const = default;
};

// RRSIG (RFC 4034 section 3): a signature over the record set of type `covered`; the validity
// period is given in seconds since 1970 (mod 2^32).
struct RRSIG {
    Type covered = Type::A;
    std::uint8_t algorithm = 0;
    std::uint8_t labels = 0;
    std::uint32_t originalTtl = 0;
    std::uint32_t expiration = 0;
    std::uint32_t inception = 0;
    std::uint16_t keyTag = 0;
    std::string signer;
    std::vector<std::uint8_t> signature;
    bool operator==(const RRSIG&) const = default;
};

// NSEC (RFC 4034 section 4): the next name in the zone and the record types that exist at this
// name, in ascending order (written on the wire as a windowed bitmap).
struct NSEC {
    std::string next;
    std::vector<Type> types;
    bool operator==(const NSEC&) const = default;
};

}  // namespace rdata

using RData = std::variant<rdata::Opaque, rdata::A, rdata::AAAA, rdata::Domain, rdata::MX, rdata::SOA,
                           rdata::TXT, rdata::HINFO, rdata::MINFO, rdata::WKS, rdata::SRV, rdata::NAPTR,
                           rdata::OPT, rdata::DS, rdata::DNSKEY, rdata::RRSIG, rdata::NSEC>;

// The variant alternative (index into RData) that decodeRData produces for a record of this type and
// class: A, AAAA, WKS, SRV and NAPTR are defined for class IN only, the RFC 1035 name and text types,
// OPT and the DNSSEC types for every class, and everything else is Opaque.
std::size_t layoutIndex(Type type, Class cls);

// Decodes `length` bytes of RDATA at the reader's position (names may point into the rest of the
// message). Throws dns::Error unless the data has exactly the layout of the type. Update messages
// (RFC 2136) send empty RDATA with class ANY or NONE; that is decoded as Opaque for every type.
RData decodeRData(Type type, Class cls, WireReader& reader, std::size_t length);

// Writes RDATA (without RDLENGTH). Names in the RFC 1035 types are compressed, names in SRV and NAPTR
// are not (RFC 2782, RFC 3597 section 4). Throws dns::Error if the alternative does not belong to
// the type and class or a field cannot be encoded.
void encodeRData(Type type, Class cls, const RData& data, WireWriter& writer);

// Presentation (master file) form of the data, e.g. "10 mail.example.com." for MX; Opaque data is
// written as "\# <length> <hex>" (RFC 3597).
std::string toString(const RData& data);

// Text forms of addresses. formatIPv6 follows RFC 5952 (lower case, longest zero run as "::",
// IPv4-mapped addresses as ::ffff:a.b.c.d). The parsers return false on malformed text.
std::string formatIPv4(const IPv4& address);
std::string formatIPv6(const IPv6& address);
bool parseIPv4(std::string_view text, IPv4& address);
bool parseIPv6(std::string_view text, IPv6& address);

// Base64 (RFC 4648, with padding) of the bytes, and the master-file form of a time in seconds
// since 1970 as used by RRSIG: YYYYMMDDHHmmSS in UTC.
std::string base64(const std::vector<std::uint8_t>& data);
std::string formatTime(std::uint32_t seconds);

// A character-string in double quotes, with " and \ escaped by a backslash and bytes outside
// 0x20..0x7E as \DDD.
std::string quoteString(std::string_view text);

}  // namespace dns
