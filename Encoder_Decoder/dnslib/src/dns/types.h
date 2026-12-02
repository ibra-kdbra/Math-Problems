// SPDX-License-Identifier: MIT
// Numeric registries of the DNS: record types, classes, opcodes and response codes.
#pragma once

#include <cstdint>
#include <optional>
#include <string>
#include <string_view>

namespace dns {

// Every enum has a fixed underlying type, so any 16-bit (or 4-bit) value read from the wire is a valid
// enum value even when it has no name below.
enum class Type : std::uint16_t {
    A = 1,       // RFC 1035: IPv4 host address
    NS = 2,      // authoritative name server
    MD = 3,      // mail destination (obsolete)
    MF = 4,      // mail forwarder (obsolete)
    CNAME = 5,   // canonical name of an alias
    SOA = 6,     // start of a zone of authority
    MB = 7,      // mailbox domain name (experimental)
    MG = 8,      // mail group member (experimental)
    MR = 9,      // mail rename domain name (experimental)
    NULL_ = 10,  // anything at all (experimental); written NULL in text
    WKS = 11,    // well known services
    PTR = 12,    // domain name pointer
    HINFO = 13,  // host information
    MINFO = 14,  // mailbox or mail list information
    MX = 15,     // mail exchange
    TXT = 16,    // text strings
    AAAA = 28,   // RFC 3596: IPv6 host address
    SRV = 33,    // RFC 2782: service location
    NAPTR = 35,  // RFC 2915: naming authority pointer
    OPT = 41,    // RFC 6891: EDNS(0) pseudo record
    DS = 43,     // RFC 4034: delegation signer
    RRSIG = 46,  // RFC 4034: signature over a record set
    NSEC = 47,   // RFC 4034: next secure record
    DNSKEY = 48, // RFC 4034: public key
    IXFR = 251,  // query types (QTYPE) only
    AXFR = 252,
    MAILB = 253,
    MAILA = 254,
    ANY = 255,
};

enum class Class : std::uint16_t {
    IN = 1,  // the Internet
    CS = 2,  // CSNET (obsolete)
    CH = 3,  // CHAOS
    HS = 4,  // Hesiod
    NONE = 254,
    ANY = 255,
};

enum class Opcode : std::uint8_t {
    QUERY = 0,
    IQUERY = 1,
    STATUS = 2,
    NOTIFY = 4,
    UPDATE = 5,
};

enum class Rcode : std::uint8_t {
    NOERROR = 0,
    FORMERR = 1,
    SERVFAIL = 2,
    NXDOMAIN = 3,
    NOTIMP = 4,
    REFUSED = 5,
    YXDOMAIN = 6,
    YXRRSET = 7,
    NXRRSET = 8,
    NOTAUTH = 9,
    NOTZONE = 10,
    // 16 and above need the extended bits of an OPT record (see Message::fullRcode)
    BADVERS = 16,  // also BADSIG (TSIG)
    BADKEY = 17,
    BADTIME = 18,
    BADMODE = 19,
    BADNAME = 20,
    BADALG = 21,
    BADTRUNC = 22,
    BADCOOKIE = 23,
};

// Mnemonics ("AAAA", "IN", "NXDOMAIN"); values without one are written in the generic form of
// RFC 3597 ("TYPE65280", "CLASS32") or as "RCODE12" / "OPCODE9".
std::string toString(Type type);
std::string toString(Class cls);
std::string toString(Opcode opcode);
std::string toString(Rcode rcode);

// Inverse of toString for types and classes, case-insensitive; accepts the generic forms too.
std::optional<Type> parseType(std::string_view text);
std::optional<Class> parseClass(std::string_view text);

}  // namespace dns
