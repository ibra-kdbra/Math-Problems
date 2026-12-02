// SPDX-License-Identifier: MIT
#include "dns/message.h"

#include <utility>
#include <variant>

#include "dns/error.h"
#include "dns/name.h"
#include "dns/wire.h"

namespace dns {

// ---------------------------------------------------------------------------------------------
// Header flags

std::uint16_t Header::flags() const
{
    unsigned word = 0;
    word |= (qr ? 1u : 0u) << 15;
    word |= (static_cast<unsigned>(opcode) & 0xFu) << 11;
    word |= (aa ? 1u : 0u) << 10;
    word |= (tc ? 1u : 0u) << 9;
    word |= (rd ? 1u : 0u) << 8;
    word |= (ra ? 1u : 0u) << 7;
    word |= (z ? 1u : 0u) << 6;
    word |= (ad ? 1u : 0u) << 5;
    word |= (cd ? 1u : 0u) << 4;
    word |= static_cast<unsigned>(rcode) & 0xFu;
    return static_cast<std::uint16_t>(word);
}

void Header::setFlags(std::uint16_t word)
{
    qr = (word >> 15) & 1u;
    opcode = static_cast<Opcode>((word >> 11) & 0xFu);
    aa = (word >> 10) & 1u;
    tc = (word >> 9) & 1u;
    rd = (word >> 8) & 1u;
    ra = (word >> 7) & 1u;
    z = (word >> 6) & 1u;
    ad = (word >> 5) & 1u;
    cd = (word >> 4) & 1u;
    rcode = static_cast<Rcode>(word & 0xFu);
}

// ---------------------------------------------------------------------------------------------
// Construction helpers

Message Message::query(const std::string& name, Type type, std::uint16_t id, Class cls)
{
    Message m;
    m.header.id = id;
    m.header.rd = true;
    m.questions.push_back(Question{name, type, cls});
    return m;
}

Message Message::responseTo(const Message& request)
{
    Message m;
    m.header.id = request.header.id;
    m.header.qr = true;
    m.header.opcode = request.header.opcode;
    m.header.rd = request.header.rd;
    m.header.cd = request.header.cd;
    m.questions = request.questions;
    return m;
}

// ---------------------------------------------------------------------------------------------
// Decoding

namespace {

Record readRecord(WireReader& in)
{
    Record rr;
    rr.name = in.name();
    rr.type = static_cast<Type>(in.u16());
    rr.rclass = static_cast<Class>(in.u16());
    rr.ttl = in.u32();
    const std::uint16_t length = in.u16();
    rr.data = decodeRData(rr.type, rr.rclass, in, length);
    return rr;
}

void readSection(WireReader& in, std::uint16_t count, std::vector<Record>& section)
{
    // a record takes at least 11 bytes, so the count cannot exceed what is left; checking first
    // keeps a forged count from reserving memory for 65535 records
    if (count > in.remaining() / 11)
        throw Error("record count exceeds the size of the message");
    section.reserve(count);
    for (unsigned i = 0; i < count; ++i)
        section.push_back(readRecord(in));
}

}  // namespace

Message Message::decode(const std::uint8_t* data, std::size_t size)
{
    WireReader in(data, size);
    Message m;
    m.header.id = in.u16();
    m.header.setFlags(in.u16());
    const std::uint16_t questionCount = in.u16();
    const std::uint16_t answerCount = in.u16();
    const std::uint16_t authorityCount = in.u16();
    const std::uint16_t additionalCount = in.u16();

    if (questionCount > in.remaining() / 5)
        throw Error("question count exceeds the size of the message");
    m.questions.reserve(questionCount);
    for (unsigned i = 0; i < questionCount; ++i) {
        Question q;
        q.name = in.name();
        q.type = static_cast<Type>(in.u16());
        q.qclass = static_cast<Class>(in.u16());
        m.questions.push_back(std::move(q));
    }
    readSection(in, answerCount, m.answers);
    readSection(in, authorityCount, m.authority);
    readSection(in, additionalCount, m.additional);

    if (in.remaining() != 0)
        throw Error("trailing data after the last record (" + std::to_string(in.remaining()) + " bytes)");
    return m;
}

// ---------------------------------------------------------------------------------------------
// Encoding

namespace {

std::uint16_t count(std::size_t n, const char* section)
{
    if (n > 0xFFFF)
        throw Error(std::string("more than 65535 entries in the ") + section + " section");
    return static_cast<std::uint16_t>(n);
}

void writeRecord(WireWriter& out, const Record& rr)
{
    out.name(rr.name, true);
    out.u16(static_cast<std::uint16_t>(rr.type));
    out.u16(static_cast<std::uint16_t>(rr.rclass));
    out.u32(rr.ttl);
    const std::size_t lengthAt = out.size();
    out.u16(0);  // RDLENGTH, filled in below
    encodeRData(rr.type, rr.rclass, rr.data, out);
    const std::size_t length = out.size() - lengthAt - 2;
    if (length > 0xFFFF)
        throw Error("RDATA longer than 65535 bytes");
    out.patchU16(lengthAt, static_cast<std::uint16_t>(length));
}

}  // namespace

std::vector<std::uint8_t> Message::encode(std::size_t sizeLimit) const
{
    WireWriter out(sizeLimit < 65535 ? sizeLimit : 65535);
    out.u16(header.id);
    out.u16(header.flags());
    out.u16(count(questions.size(), "question"));
    out.u16(count(answers.size(), "answer"));
    out.u16(count(authority.size(), "authority"));
    out.u16(count(additional.size(), "additional"));

    for (const Question& q : questions) {
        out.name(q.name, true);
        out.u16(static_cast<std::uint16_t>(q.type));
        out.u16(static_cast<std::uint16_t>(q.qclass));
    }
    for (const auto* section : {&answers, &authority, &additional}) {
        for (const Record& rr : *section)
            writeRecord(out, rr);
    }
    return out.release();
}

// ---------------------------------------------------------------------------------------------
// EDNS

namespace {

bool isOpt(const Record& rr)
{
    return rr.type == Type::OPT && std::holds_alternative<rdata::OPT>(rr.data);
}

}  // namespace

std::optional<Edns> Message::edns() const
{
    for (const Record& rr : additional) {
        if (!isOpt(rr))
            continue;
        Edns e;
        e.udpSize = static_cast<std::uint16_t>(rr.rclass);
        e.extendedRcode = static_cast<std::uint8_t>(rr.ttl >> 24);
        e.version = static_cast<std::uint8_t>(rr.ttl >> 16);
        e.dnssecOk = (rr.ttl & 0x8000u) != 0;
        e.reservedFlags = static_cast<std::uint16_t>(rr.ttl & 0x7FFFu);
        e.options = std::get<rdata::OPT>(rr.data).options;
        return e;
    }
    return std::nullopt;
}

void Message::removeEdns()
{
    std::erase_if(additional, isOpt);
}

void Message::setEdns(const Edns& e)
{
    removeEdns();
    Record rr;
    rr.type = Type::OPT;
    rr.rclass = static_cast<Class>(e.udpSize);
    rr.ttl = static_cast<std::uint32_t>(e.extendedRcode) << 24 | static_cast<std::uint32_t>(e.version) << 16 |
             (e.dnssecOk ? 0x8000u : 0u) | (e.reservedFlags & 0x7FFFu);
    rr.data = rdata::OPT{e.options};
    additional.push_back(std::move(rr));
}

std::uint16_t Message::fullRcode() const
{
    const auto e = edns();
    return static_cast<std::uint16_t>((e ? e->extendedRcode << 4 : 0) | static_cast<unsigned>(header.rcode));
}

// ---------------------------------------------------------------------------------------------
// Text

std::string Record::toString() const
{
    return absoluteName(name) + " " + std::to_string(ttl) + " " + dns::toString(rclass) + " " + dns::toString(type) +
           " " + dns::toString(data);
}

std::string Message::toString() const
{
    std::string text = ";; id " + std::to_string(header.id) + ", opcode " + dns::toString(header.opcode) +
                       ", rcode " + dns::toString(header.rcode) + ", flags:";
    const std::pair<bool, const char*> flagNames[] = {
        {header.qr, "qr"}, {header.aa, "aa"}, {header.tc, "tc"}, {header.rd, "rd"}, {header.ra, "ra"},
        {header.z, "z"},   {header.ad, "ad"}, {header.cd, "cd"},
    };
    for (const auto& [set, label] : flagNames) {
        if (set)
            text += std::string(" ") + label;
    }
    text += "\n;; QUESTION (" + std::to_string(questions.size()) + ")\n";
    for (const Question& q : questions)
        text += absoluteName(q.name) + " " + dns::toString(q.qclass) + " " + dns::toString(q.type) + "\n";

    const std::pair<const char*, const std::vector<Record>*> sections[] = {
        {"ANSWER", &answers}, {"AUTHORITY", &authority}, {"ADDITIONAL", &additional}};
    for (const auto& [title, records] : sections) {
        text += ";; " + std::string(title) + " (" + std::to_string(records->size()) + ")\n";
        for (const Record& rr : *records)
            text += rr.toString() + "\n";
    }
    return text;
}

std::string Message::toDig() const
{
    const unsigned code = fullRcode();
    const std::string status = dns::toString(static_cast<Rcode>(code));  // 12 bits, but names stop at 23
    std::string text = ";; ->>HEADER<<- opcode: " + dns::toString(header.opcode) + ", status: " + status +
                       ", id: " + std::to_string(header.id) + "\n;; flags:";
    const std::pair<bool, const char*> flagNames[] = {
        {header.qr, "qr"}, {header.aa, "aa"}, {header.tc, "tc"}, {header.rd, "rd"},
        {header.ra, "ra"}, {header.z, "z"},   {header.ad, "ad"}, {header.cd, "cd"},
    };
    for (const auto& [set, label] : flagNames) {
        if (set)
            text += std::string(" ") + label;
    }
    text += "; QUERY: " + std::to_string(questions.size()) + ", ANSWER: " + std::to_string(answers.size()) +
            ", AUTHORITY: " + std::to_string(authority.size()) + ", ADDITIONAL: " + std::to_string(additional.size()) +
            "\n";

    if (const auto e = edns()) {
        text += "\n;; OPT PSEUDOSECTION:\n; EDNS: version: " + std::to_string(e->version) + ", flags:" +
                (e->dnssecOk ? " do" : "") + "; udp: " + std::to_string(e->udpSize) + "\n";
        for (const rdata::EdnsOption& option : e->options)
            text += "; " + dns::toString(RData{rdata::OPT{{option}}}) + "\n";
    }
    if (!questions.empty()) {
        text += "\n;; QUESTION SECTION:\n";
        for (const Question& q : questions)
            text += ";" + absoluteName(q.name) + "\t\t" + dns::toString(q.qclass) + "\t" + dns::toString(q.type) + "\n";
    }
    const std::pair<const char*, const std::vector<Record>*> sections[] = {
        {"ANSWER", &answers}, {"AUTHORITY", &authority}, {"ADDITIONAL", &additional}};
    for (const auto& [title, records] : sections) {
        std::string block;
        for (const Record& rr : *records) {
            if (isOpt(rr))
                continue;  // shown in the pseudo section
            block += absoluteName(rr.name) + "\t" + std::to_string(rr.ttl) + "\t" + dns::toString(rr.rclass) + "\t" +
                     dns::toString(rr.type) + "\t" + dns::toString(rr.data) + "\n";
        }
        if (!block.empty())
            text += "\n;; " + std::string(title) + " SECTION:\n" + block;
    }
    return text;
}

}  // namespace dns
