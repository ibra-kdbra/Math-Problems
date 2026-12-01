// SPDX-License-Identifier: MIT
// A DNS message (RFC 1035 section 4): header, questions and three sections of resource records.
#pragma once

#include <cstddef>
#include <cstdint>
#include <string>
#include <vector>

#include "dns/rdata.h"
#include "dns/types.h"

namespace dns {

// The fixed 12-byte header without its four counts (those follow from the section sizes).
//
//   bit  15  14..11  10  9   8   7   6  5   4   3..0
//        QR  OPCODE  AA  TC  RD  RA  Z  AD  CD  RCODE
//
// Z must be zero in RFC 1035; AD and CD were taken from its reserved bits by DNSSEC (RFC 4035).
struct Header {
    std::uint16_t id = 0;
    bool qr = false;  // response (true) or query
    Opcode opcode = Opcode::QUERY;
    bool aa = false;  // authoritative answer
    bool tc = false;  // truncated
    bool rd = false;  // recursion desired
    bool ra = false;  // recursion available
    bool z = false;   // reserved
    bool ad = false;  // authentic data
    bool cd = false;  // checking disabled
    Rcode rcode = Rcode::NOERROR;

    // The second 16-bit word of the header and its inverse.
    std::uint16_t flags() const;
    void setFlags(std::uint16_t word);

    bool operator==(const Header&) const = default;
};

struct Question {
    std::string name;
    Type type = Type::A;
    Class qclass = Class::IN;

    bool operator==(const Question&) const = default;
};

struct Record {
    std::string name;
    Type type = Type::A;
    Class rclass = Class::IN;
    std::uint32_t ttl = 0;
    RData data;

    // "www.example.com. 300 IN A 192.0.2.1"
    std::string toString() const;
    bool operator==(const Record&) const = default;
};

struct Message {
    Header header;
    std::vector<Question> questions;
    std::vector<Record> answers;
    std::vector<Record> authority;
    std::vector<Record> additional;

    // A standard query for one name and type with RD set.
    static Message query(const std::string& name, Type type, std::uint16_t id = 0, Class cls = Class::IN);
    // An empty response to `request`: same id, opcode, RD flag and questions, QR set.
    static Message responseTo(const Message& request);

    // Parses a complete message. Throws dns::Error on malformed input (bad counts, truncated fields,
    // compression loops, RDATA of the wrong size, trailing bytes, ...).
    static Message decode(const std::uint8_t* data, std::size_t size);
    static Message decode(const std::vector<std::uint8_t>& wire) { return decode(wire.data(), wire.size()); }

    // Wire form with name compression. Throws dns::Error if a field cannot be encoded or the result
    // would exceed sizeLimit bytes (512 is the classic UDP limit, 65535 the protocol's).
    std::vector<std::uint8_t> encode(std::size_t sizeLimit = 65535) const;

    // Human-readable dump in the style of dig: header line, flags, then one section per block.
    std::string toString() const;

    bool operator==(const Message&) const = default;
};

}  // namespace dns
