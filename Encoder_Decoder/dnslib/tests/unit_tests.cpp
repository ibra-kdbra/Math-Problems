// SPDX-License-Identifier: MIT
// Unit tests for dnslib. Run with `ctest --test-dir build` or directly as build/unit_tests.
//
// Messages marked "dnspython" were produced with dnspython 2.9 (dns.message.make_response and
// dns.rrset.from_text, then to_wire()); the library must decode them and re-encode them to the same
// bytes, which also checks that it compresses names exactly where dnspython does.
#include <algorithm>
#include <cstdio>
#include <cstring>
#include <random>
#include <string>
#include <vector>

#include "dns/dns.h"
#include "roundtrip.h"
#include "tools/responder.h"

namespace {

// --- a minimal test harness -------------------------------------------------------------------

struct TestCase {
    const char* name;
    void (*run)();
};

std::vector<TestCase>& registry()
{
    static std::vector<TestCase> tests;
    return tests;
}

struct Registration {
    Registration(const char* name, void (*run)()) { registry().push_back({name, run}); }
};

int g_failedChecks = 0;

void reportFailure(const char* file, int line, const char* what)
{
    ++g_failedChecks;
    std::fprintf(stderr, "  %s:%d: check failed: %s\n", file, line, what);
}

#define TEST(name)                                         \
    void name();                                           \
    const Registration name##Registration{#name, &name};   \
    void name()

#define CHECK(condition)                                    \
    do {                                                    \
        if (!(condition))                                   \
            reportFailure(__FILE__, __LINE__, #condition);  \
    } while (0)

// The statement must throw dns::Error (and nothing else).
#define CHECK_THROWS(statement)                                                  \
    do {                                                                         \
        bool threw = false;                                                      \
        try {                                                                    \
            statement;                                                           \
        } catch (const dns::Error&) {                                            \
            threw = true;                                                        \
        }                                                                        \
        if (!threw)                                                              \
            reportFailure(__FILE__, __LINE__, "dns::Error from " #statement);    \
    } while (0)

using Bytes = std::vector<std::uint8_t>;

Bytes hex(const char* text)
{
    Bytes out;
    int high = -1;
    for (const char* p = text; *p != '\0'; ++p) {
        int digit;
        if (*p >= '0' && *p <= '9')
            digit = *p - '0';
        else if (*p >= 'a' && *p <= 'f')
            digit = *p - 'a' + 10;
        else
            continue;  // spaces group the bytes for readability
        if (high < 0) {
            high = digit;
        } else {
            out.push_back(static_cast<std::uint8_t>(high << 4 | digit));
            high = -1;
        }
    }
    return out;
}

dns::WireReader readerOf(const Bytes& data) { return dns::WireReader(data.data(), data.size()); }

std::string longName(std::size_t characters)
{
    std::string name;
    while (name.size() < characters) {
        if (!name.empty())
            name.push_back('.');
        const std::size_t room = characters - name.size();
        name.append(room < 63 ? room : 63, 'a');
    }
    return name;
}

// --- names in text ---------------------------------------------------------------------------

TEST(namesSplitAndJoin)
{
    CHECK((dns::splitName("www.example.com") == dns::Labels{"www", "example", "com"}));
    CHECK((dns::splitName("www.example.com.") == dns::Labels{"www", "example", "com"}));
    CHECK(dns::splitName("").empty());
    CHECK(dns::splitName(".").empty());
    CHECK((dns::splitName("a\\.b.c") == dns::Labels{"a.b", "c"}));
    CHECK((dns::splitName("\\065\\\\x") == dns::Labels{"A\\x"}));
    CHECK(dns::joinName({"a.b", "c"}) == "a\\.b.c");
    CHECK(dns::joinName({"sp ace", "q\"uote", "\x7f"}) == "sp\\032ace.q\\\"uote.\\127");
    CHECK(dns::joinName({}).empty());
    CHECK(dns::absoluteName("") == ".");
    CHECK(dns::absoluteName("example.com.") == "example.com.");
    CHECK(dns::sameName("WWW.Example.COM.", "www.example.com"));
    CHECK(!dns::sameName("www.example.com", "www.example.org"));

    for (const char* bad : {"a..b", ".a", "a..", "..", "a\\", "a\\25", "a\\256", "a\\1x2"})
        CHECK_THROWS(dns::splitName(bad));
    CHECK(dns::splitName(std::string(63, 'x')).size() == 1);
    CHECK_THROWS(dns::splitName(std::string(64, 'x')));
}

// RFC 1035: at most 255 bytes on the wire, which is 253 characters of text
TEST(namesLengthLimit)
{
    CHECK(dns::wireLength(dns::splitName(longName(253))) == 255);
    CHECK_THROWS(dns::splitName(longName(254)));
    CHECK_THROWS(dns::splitName(longName(255)));
}

// text form -> labels -> text form keeps every byte, including dots and backslashes inside labels
TEST(namesEscapeRoundTrip)
{
    std::mt19937 random(1035);
    for (int round = 0; round < 2000; ++round) {
        dns::Labels labels(1 + random() % 4);
        for (std::string& label : labels) {
            label.resize(1 + random() % 20);
            for (char& c : label)
                c = static_cast<char>(random() % 256);
        }
        CHECK(dns::splitName(dns::joinName(labels)) == labels);
    }
}

// --- reading primitives -----------------------------------------------------------------------

TEST(readerIntegersAndBounds)
{
    const Bytes data = hex("01 0203 04050607");
    dns::WireReader in = readerOf(data);
    CHECK(in.u8() == 0x01);
    CHECK(in.u16() == 0x0203);
    CHECK(in.u32() == 0x04050607u);
    CHECK(in.remaining() == 0);
    CHECK_THROWS(in.u8());

    // a huge count must not wrap the bounds check around
    dns::WireReader again = readerOf(data);
    again.bytes(4);
    CHECK_THROWS(again.bytes(0xFFFFFFFCu));
    CHECK_THROWS(again.bytes(4));
    again.bytes(3);
    CHECK(again.offset() == 7);

    // the position just after the data is valid, anything beyond is not
    again.seek(7);
    CHECK_THROWS(again.seek(8));
}

TEST(readerCharacterStrings)
{
    const Bytes data = hex("05 68656c6c6f 00 03 6162");
    dns::WireReader in = readerOf(data);
    CHECK(in.characterString() == "hello");
    CHECK(in.characterString().empty());
    CHECK_THROWS(in.characterString());  // claims 3 bytes, 2 left
}

TEST(readerNames)
{
    const Bytes plain = hex("03 777777 07 6578616d706c65 03 636f6d 00");
    dns::WireReader in = readerOf(plain);
    CHECK(in.name() == "www.example.com");
    CHECK(in.offset() == plain.size());

    // second name: "mail" + pointer to "example.com" at offset 4; reading resumes after the pointer
    const Bytes compressed = hex("03 777777 07 6578616d706c65 03 636f6d 00  04 6d61696c c004  ff");
    dns::WireReader c = readerOf(compressed);
    c.seek(17);
    CHECK(c.name() == "mail.example.com");
    CHECK(c.offset() == 24);

    // a pointer to a zero byte (the root) ends the name without adding a label
    const Bytes toRoot = hex("00 03 6e7330 c000");
    dns::WireReader r = readerOf(toRoot);
    r.seek(1);
    CHECK(r.name() == "ns0");
    CHECK(r.offset() == toRoot.size());

    // a label containing a dot is escaped in the text form
    const Bytes dotted = hex("03 636f2e 00");
    dns::WireReader d = readerOf(dotted);
    CHECK(d.name() == "co\\.");
}

TEST(readerRejectsBadNames)
{
    const char* bad[] = {
        "c000",                    // pointer to itself
        "03 616263 c000",          // pointer back to the start of this name (a loop)
        "03 616263 c008 00 0000",  // forward pointer
        "03 616263 c0",            // truncated pointer
        "03 6162",                 // label runs past the end
        "03 616263",               // no terminating zero
        "40 00",                   // label type 01 (extended)
        "80 00",                   // label type 10
    };
    for (const char* wire : bad) {
        const Bytes data = hex(wire);
        dns::WireReader in = readerOf(data);
        CHECK_THROWS(in.name());
    }

    // two pointers that jump back and forth (4 -> 0 -> 4): the second must point below the first target
    const Bytes pingPong = hex("c004 0000 c000");
    dns::WireReader in = readerOf(pingPong);
    in.seek(4);
    CHECK_THROWS(in.name());

    // 4 labels of 63 bytes: 257 bytes on the wire, over the limit
    Bytes tooLong;
    for (int label = 0; label < 4; ++label) {
        tooLong.push_back(63);
        tooLong.insert(tooLong.end(), 63, 'a');
    }
    tooLong.push_back(0);
    dns::WireReader t = readerOf(tooLong);
    CHECK_THROWS(t.name());

    // 255 bytes exactly is fine
    Bytes longest;
    for (int label = 0; label < 3; ++label) {
        longest.push_back(63);
        longest.insert(longest.end(), 63, 'a');
    }
    longest.push_back(61);
    longest.insert(longest.end(), 61, 'a');
    longest.push_back(0);
    dns::WireReader l = readerOf(longest);
    CHECK(l.name() == longName(253));
}

// --- writing primitives -----------------------------------------------------------------------

TEST(writerNames)
{
    dns::WireWriter w;
    w.name("abc.com", false);
    w.name("abc.com.", false);
    w.name("", false);
    w.name(".", false);
    CHECK(w.data() == hex("03616263 03636f6d 00  03616263 03636f6d 00  00 00"));

    for (const char* bad : {".abc.com", "abc.com..", "..", "a..b"}) {
        dns::WireWriter x;
        CHECK_THROWS(x.name(bad, false));
        CHECK_THROWS(x.name(bad, true));
    }
    dns::WireWriter limit;
    CHECK_THROWS(limit.name(longName(254)));
    limit.name(longName(253));
    CHECK(limit.size() == 255);
}

TEST(writerCompression)
{
    // a repeated name (with or without the trailing dot, in any letter case) becomes a pointer, and
    // so does the common suffix of a longer name
    dns::WireWriter w;
    w.name("abc.com");
    w.name("ABC.com.");
    w.name("www.abc.com");
    w.name("com");
    CHECK(w.data() == hex("03616263 03636f6d 00  c000  03777777 c000  c004"));

    // only complete suffixes are targets: "abc.com" is not a suffix of "abc.com.org"
    dns::WireWriter s;
    s.name("abc.com.org");
    s.name("abc.com.");
    CHECK(s.data() == hex("03616263 03636f6d 036f7267 00  03616263 03636f6d 00"));

    // names written without compression are neither compressed nor used as targets
    dns::WireWriter u;
    u.name("abc.com", false);
    u.name("abc.com", true);
    u.name("abc.com", true);
    CHECK(u.data() == hex("03616263 03636f6d 00  03616263 03636f6d 00  c009"));

    // pointers have 14 bits, so a name starting at 0x4000 or later cannot be a target
    dns::WireWriter far;
    const Bytes filler(0x4000, 0xEE);
    far.bytes(filler);
    far.name("abc.com");
    far.name("abc.com");
    CHECK(far.size() == 0x4000 + 18);
}

TEST(writerLimits)
{
    dns::WireWriter w(4);
    w.u16(1);
    w.u16(2);
    bool sizeError = false;
    try {
        w.u8(3);
    } catch (const dns::SizeError&) {
        sizeError = true;
    }
    CHECK(sizeError);

    dns::WireWriter s;
    s.characterString(std::string(255, 'x'));
    CHECK(s.size() == 256);
    CHECK_THROWS(s.characterString(std::string(256, 'x')));
}

// --- header -----------------------------------------------------------------------------------

// every flag, opcode and RCODE survives encode + decode (RFC 1035 4.1.1, RFC 4035 3.2)
TEST(headerRoundTrip)
{
    for (unsigned rcode = 0; rcode < 16; ++rcode) {
        for (unsigned opcode = 0; opcode < 16; ++opcode) {
            for (unsigned bits = 0; bits < 256; ++bits) {
                dns::Message m;
                m.header.id = static_cast<std::uint16_t>(0xA5C3 ^ bits);
                m.header.qr = bits & 1u;
                m.header.aa = bits & 2u;
                m.header.tc = bits & 4u;
                m.header.rd = bits & 8u;
                m.header.ra = bits & 16u;
                m.header.z = bits & 32u;
                m.header.ad = bits & 64u;
                m.header.cd = bits & 128u;
                m.header.opcode = static_cast<dns::Opcode>(opcode);
                m.header.rcode = static_cast<dns::Rcode>(rcode);
                const Bytes wire = m.encode();
                CHECK(wire.size() == 12);
                CHECK(dns::Message::decode(wire) == m);
            }
        }
    }

    // every bit set: QR, OPCODE 15, AA, TC, RD, RA, Z, AD, CD, RCODE 3
    const dns::Message all = dns::Message::decode(hex("1234 fff3 0000 0000 0000 0000"));
    CHECK(all.header.qr && all.header.aa && all.header.tc && all.header.rd && all.header.ra);
    CHECK(all.header.z && all.header.ad && all.header.cd);
    CHECK(all.header.opcode == static_cast<dns::Opcode>(15));
    CHECK(all.header.rcode == dns::Rcode::NXDOMAIN);
    CHECK(all.encode() == hex("1234 fff3 0000 0000 0000 0000"));
}

// --- resource data ----------------------------------------------------------------------------

dns::RData decodeData(dns::Type type, const Bytes& data, dns::Class cls = dns::Class::IN)
{
    dns::WireReader in = readerOf(data);
    return dns::decodeRData(type, cls, in, data.size());
}

Bytes encodeData(dns::Type type, const dns::RData& data, dns::Class cls = dns::Class::IN)
{
    dns::WireWriter out;
    dns::encodeRData(type, cls, data, out);
    return out.release();
}

TEST(rdataAddresses)
{
    const dns::RData a = decodeData(dns::Type::A, hex("c0000201"));
    CHECK(std::get<dns::rdata::A>(a).address == (dns::IPv4{192, 0, 2, 1}));
    CHECK(dns::toString(a) == "192.0.2.1");
    CHECK(encodeData(dns::Type::A, a) == hex("c0000201"));
    CHECK_THROWS(decodeData(dns::Type::A, hex("c00002")));
    CHECK_THROWS(decodeData(dns::Type::A, hex("c000020101")));

    const dns::RData aaaa = decodeData(dns::Type::AAAA, hex("20010db8 00000000 00000000 00000001"));
    CHECK(dns::toString(aaaa) == "2001:db8::1");
    CHECK(encodeData(dns::Type::AAAA, aaaa) == hex("20010db8 00000000 00000000 00000001"));
    CHECK_THROWS(decodeData(dns::Type::AAAA, hex("20010db8 00000000 00000000 000000")));

    // A, AAAA, WKS, SRV and NAPTR are defined for class IN only; elsewhere the bytes stay opaque
    const dns::RData chaos = decodeData(dns::Type::A, hex("c00002"), dns::Class::CH);
    CHECK(std::get<dns::rdata::Opaque>(chaos).data == hex("c00002"));
}

TEST(rdataNames)
{
    const Bytes wire = hex("03 777777 06 676f6f676c65 03 636f6d 00");
    for (dns::Type type : {dns::Type::NS, dns::Type::CNAME, dns::Type::PTR, dns::Type::MB, dns::Type::MD,
                           dns::Type::MF, dns::Type::MG, dns::Type::MR}) {
        const dns::RData data = decodeData(type, wire);
        CHECK(std::get<dns::rdata::Domain>(data).name == "www.google.com");
        CHECK(dns::toString(data) == "www.google.com.");
        CHECK(encodeData(type, data) == wire);
    }
    // the name must fill the RDATA exactly
    CHECK_THROWS(decodeData(dns::Type::NS, hex("03 777777 00 00")));
}

TEST(rdataMxSoaMinfo)
{
    const dns::RData mx = decodeData(dns::Type::MX, hex("000a 046d61696c 076578616d706c65 00"));
    CHECK(std::get<dns::rdata::MX>(mx).preference == 10);
    CHECK(dns::toString(mx) == "10 mail.example.");

    // dnspython: example. SOA ns.example. admin.example. 2024010101 7200 3600 1209600 300
    const Bytes soaWire = hex("026e73 076578616d706c65 00 0561646d696e 076578616d706c65 00"
                              "78a3f175 00001c20 00000e10 00127500 0000012c");
    const dns::RData soa = decodeData(dns::Type::SOA, soaWire);
    const auto& s = std::get<dns::rdata::SOA>(soa);
    CHECK(s.mname == "ns.example" && s.rname == "admin.example");
    CHECK(s.serial == 2024010101u && s.refresh == 7200 && s.retry == 3600 && s.expire == 1209600 && s.minimum == 300);
    CHECK(dns::toString(soa) == "ns.example. admin.example. 2024010101 7200 3600 1209600 300");
    CHECK_THROWS(decodeData(dns::Type::SOA, Bytes(soaWire.begin(), soaWire.end() - 1)));

    // the second name of SOA is compressed against the first
    CHECK(encodeData(dns::Type::SOA, soa) == hex("026e73 076578616d706c65 00 0561646d696e c003"
                                                 "78a3f175 00001c20 00000e10 00127500 0000012c"));

    const dns::RData minfo = decodeData(dns::Type::MINFO, hex("056f776e6572 00 066572726f7273 00"));
    CHECK(dns::toString(minfo) == "owner. errors.");
}

TEST(rdataStrings)
{
    const dns::RData txt = decodeData(dns::Type::TXT, hex("02 6565 00 03 646464"));
    CHECK((std::get<dns::rdata::TXT>(txt).strings == std::vector<std::string>{"ee", "", "ddd"}));
    CHECK(dns::toString(txt) == "\"ee\" \"\" \"ddd\"");
    CHECK(encodeData(dns::Type::TXT, txt) == hex("02 6565 00 03 646464"));
    CHECK_THROWS(decodeData(dns::Type::TXT, hex("02 6565 05 6464")));

    const dns::RData quoted = dns::rdata::TXT{{std::string("a\"b\\c\x01\xc3\xa9", 8)}};
    CHECK(dns::toString(quoted) == "\"a\\\"b\\\\c\\001\\195\\169\"");

    const dns::RData hinfo = decodeData(dns::Type::HINFO, hex("06 7838365f3634 05 4c696e7578"));
    CHECK(std::get<dns::rdata::HINFO>(hinfo).cpu == "x86_64");
    CHECK(dns::toString(hinfo) == "\"x86_64\" \"Linux\"");
    CHECK_THROWS(decodeData(dns::Type::HINFO, hex("06 7838365f3634")));
}

TEST(rdataWks)
{
    const dns::RData wks = decodeData(dns::Type::WKS, hex("01020304 aa ffef"));
    const auto& w = std::get<dns::rdata::WKS>(wks);
    CHECK(w.protocol == 0xAA);
    CHECK(w.bitmap.size() == 2);
    CHECK(dns::toString(wks) == "1.2.3.4 170 0 1 2 3 4 5 6 7 8 9 10 12 13 14 15");
    CHECK(encodeData(dns::Type::WKS, wks) == hex("01020304 aa ffef"));

    // RFC 1035 3.4.2: address and protocol are mandatory, the bitmap may be empty
    const Bytes full = hex("01020304 06 ffff 00");
    for (std::size_t size = 0; size < 5; ++size)
        CHECK_THROWS(decodeData(dns::Type::WKS, Bytes(full.begin(), full.begin() + static_cast<long>(size))));
    CHECK(std::get<dns::rdata::WKS>(decodeData(dns::Type::WKS, hex("01020304 06"))).bitmap.empty());

    dns::rdata::WKS smtp;
    smtp.setPorts({25, 22, 80});
    CHECK((smtp.ports() == std::vector<std::uint16_t>{22, 25, 80}));
    CHECK(smtp.bitmap.size() == 11);
}

TEST(rdataSrvNaptr)
{
    // RFC 2782: priority 20, weight 0, port 5269, target alt2.xmpp-server.l.google.com
    const Bytes srvWire = hex("0014 0000 1495 04616c7432 0b786d70702d736572766572 016c 06676f6f676c65 03636f6d 00");
    const dns::RData srv = decodeData(dns::Type::SRV, srvWire);
    const auto& s = std::get<dns::rdata::SRV>(srv);
    CHECK(s.priority == 20 && s.weight == 0 && s.port == 5269);
    CHECK(s.target == "alt2.xmpp-server.l.google.com");
    CHECK(encodeData(dns::Type::SRV, srv) == srvWire);
    for (std::size_t size = 0; size <= 6; ++size)
        CHECK_THROWS(decodeData(dns::Type::SRV, Bytes(srvWire.begin(), srvWire.begin() + static_cast<long>(size))));

    // RFC 2915: order 50, preference 51, flags "s", service "SIP+D2T", no regexp
    const Bytes naptrWire = hex("0032 0033 0173 075349502b443254 00 045f736970 045f746370 056963736366 0562726e3536"
                                "03696974 03696d73 00");
    const dns::RData naptr = decodeData(dns::Type::NAPTR, naptrWire);
    const auto& n = std::get<dns::rdata::NAPTR>(naptr);
    CHECK(n.order == 50 && n.preference == 51);
    CHECK(n.flags == "s" && n.services == "SIP+D2T" && n.regexp.empty());
    CHECK(n.replacement == "_sip._tcp.icscf.brn56.iit.ims");
    CHECK(dns::toString(naptr) == "50 51 \"s\" \"SIP+D2T\" \"\" _sip._tcp.icscf.brn56.iit.ims.");
    CHECK(encodeData(dns::Type::NAPTR, naptr) == naptrWire);

    // names in SRV and NAPTR are never compressed (RFC 2782, RFC 3597 section 4)
    dns::WireWriter out;
    out.name("example.com");
    dns::encodeRData(dns::Type::SRV, dns::Class::IN, dns::rdata::SRV{1, 2, 3, "example.com"}, out);
    CHECK(out.data() == hex("076578616d706c65 03636f6d 00  0001 0002 0003 076578616d706c65 03636f6d 00"));
}

TEST(rdataOpaque)
{
    const dns::RData unknown = decodeData(static_cast<dns::Type>(65280), hex("abcdef"));
    CHECK(std::get<dns::rdata::Opaque>(unknown).data == hex("abcdef"));
    CHECK(dns::toString(unknown) == "\\# 3 abcdef");
    CHECK(dns::toString(dns::RData{}) == "\\# 0");
    CHECK(dns::toString(static_cast<dns::Type>(65280)) == "TYPE65280");
    CHECK(dns::toString(dns::Type::NULL_) == "NULL");
    CHECK(dns::parseType("aaaa") == dns::Type::AAAA);
    CHECK(dns::parseType("TYPE65280") == static_cast<dns::Type>(65280));
    CHECK(!dns::parseType("TYPE65536").has_value());
    CHECK(dns::toString(static_cast<dns::Class>(32)) == "CLASS32");

    // the generic form is accepted for every type, a mismatched layout is not
    CHECK(encodeData(dns::Type::A, dns::rdata::Opaque{hex("01020304")}) == hex("01020304"));
    CHECK_THROWS(encodeData(dns::Type::A, dns::rdata::Domain{"example.com"}));
    CHECK_THROWS(encodeData(dns::Type::A, dns::rdata::A{}, dns::Class::CH));

    // RFC 2136 updates use empty RDATA with class ANY or NONE
    CHECK(std::holds_alternative<dns::rdata::Opaque>(decodeData(dns::Type::NS, Bytes{}, dns::Class::ANY)));
    CHECK_THROWS(decodeData(dns::Type::NS, Bytes{}, dns::Class::IN));
}

TEST(rdataDnssec)
{
    // the examples of RFC 4034 sections 2.3, 3.3 and 4.3; the wire forms come from dnspython
    const Bytes dnskeyWire = hex(
        "0100030501039e8a247418e318903b215a848acfd5f37f026bd4062db26c774c690968d5d56df8bfda91e6f36d9a279888f41333357c5e"
        "6029990d10fdf5663062a512763326980a615ddbf17a05ddfcce7e5fb3abcca05a31b0957452d4521e83870789063115bf97f6c308ccf5"
        "7cdc9ce7fe10f6ed1bd0cc0660038c50dcdb0feb963c2f17");
    const dns::RData key = decodeData(dns::Type::DNSKEY, dnskeyWire);
    const auto& dnskey = std::get<dns::rdata::DNSKEY>(key);
    CHECK(dnskey.flags == 256 && dnskey.protocol == 3 && dnskey.algorithm == 5 && dnskey.publicKey.size() == 130);
    CHECK(dns::toString(key) ==
          "256 3 5 AQOeiiR0GOMYkDshWoSKz9XzfwJr1AYtsmx3TGkJaNXVbfi/2pHm822aJ5iI9BMzNXxeYCmZDRD99WYwYqUSdjMmmAphXdvx"
          "egXd/M5+X7OrzKBaMbCVdFLUUh6DhweJBjEVv5f2wwjM9XzcnOf+EPbtG9DMBmADjFDc2w/rljwvFw==");
    CHECK(encodeData(dns::Type::DNSKEY, key) == dnskeyWire);

    const dns::RData ds = decodeData(dns::Type::DS, hex("ec45 05 01 2bb183af5f22588179a53b0a98631fad1a292118"));
    CHECK(dns::toString(ds) == "60485 5 1 2bb183af5f22588179a53b0a98631fad1a292118");
    CHECK(encodeData(dns::Type::DS, ds) == hex("ec45 05 01 2bb183af5f22588179a53b0a98631fad1a292118"));
    CHECK_THROWS(decodeData(dns::Type::DS, hex("ec45 05")));

    const Bytes rrsigWire = hex(
        "0001050300015180 3e7c9dd7 3e5510d7 0a52 076578616d706c6503636f6d00"
        "a090755ba58d1affa576f4375831b4310920e481218d18a9f164eb3d81afd3b875d3c75428631e0cf2a28d50875f70c329d7dbfafea807"
        "dc1fba1dc34c95d401f23f334ce63bfcf3f1b5b44739e5f0eded18d6b33f040a911376d173d757a9f0c1fa1798941bb0b36b2df906279"
        "0fa7f0166f2737eea907378341fb12dc0a77a");
    const dns::RData sig = decodeData(dns::Type::RRSIG, rrsigWire);
    const auto& rrsig = std::get<dns::rdata::RRSIG>(sig);
    CHECK(rrsig.covered == dns::Type::A && rrsig.algorithm == 5 && rrsig.labels == 3 && rrsig.originalTtl == 86400);
    CHECK(rrsig.keyTag == 2642 && rrsig.signer == "example.com" && rrsig.signature.size() == 128);
    CHECK(dns::toString(sig).rfind("A 5 3 86400 20030322173103 20030220173103 2642 example.com. oJB1W6WNGv+ldvQ3", 0) == 0);
    CHECK(encodeData(dns::Type::RRSIG, sig) == rrsigWire);
    // the signer is never compressed, even after the same name was written
    {
        dns::WireWriter out;
        out.name("example.com");
        dns::encodeRData(dns::Type::RRSIG, dns::Class::IN, sig, out);
        CHECK(out.size() == 13 + rrsigWire.size());
    }

    // window 4 holds type 1234 = 4 * 256 + 210: byte 26, bit 2, so 26 zero bytes and 0x20
    const Bytes nsecWire = hex("04686f7374076578616d706c6503636f6d00 0006400100000003 041b"
                               "0000000000000000000000000000000000000000000000000000 20");
    const dns::RData nsec = decodeData(dns::Type::NSEC, nsecWire);
    const auto& n = std::get<dns::rdata::NSEC>(nsec);
    CHECK(n.next == "host.example.com");
    CHECK((n.types == std::vector<dns::Type>{dns::Type::A, dns::Type::MX, dns::Type::RRSIG, dns::Type::NSEC,
                                              static_cast<dns::Type>(1234)}));
    CHECK(dns::toString(nsec) == "host.example.com. A MX RRSIG NSEC TYPE1234");
    CHECK(encodeData(dns::Type::NSEC, nsec) == nsecWire);
    // bitmap windows must ascend, and a block has 1..32 bytes
    CHECK_THROWS(decodeData(dns::Type::NSEC, hex("00 0102 0001 40 0001 40")));
    CHECK_THROWS(decodeData(dns::Type::NSEC, hex("00 0100")));
    CHECK_THROWS(decodeData(dns::Type::NSEC, hex("00 0001")));
    CHECK_THROWS(decodeData(dns::Type::NSEC, hex("00 0120 00")));
    // types given in any order are written sorted and without duplicates
    CHECK(encodeData(dns::Type::NSEC, dns::rdata::NSEC{"a", {dns::Type::MX, dns::Type::A, dns::Type::A}}) ==
          hex("0161 00 00 02 4001"));

    CHECK(dns::formatTime(0) == "19700101000000");
    CHECK(dns::formatTime(951782400) == "20000229000000");  // a leap day
    CHECK(dns::formatTime(0xFFFFFFFFu) == "21060207062815");
    CHECK(dns::base64({}) == "");
    CHECK(dns::base64({'f'}) == "Zg==");
    CHECK(dns::base64({'f', 'o'}) == "Zm8=");
    CHECK(dns::base64({'f', 'o', 'o'}) == "Zm9v");
    CHECK(dns::parseType("dnskey") == dns::Type::DNSKEY && dns::toString(dns::Type::RRSIG) == "RRSIG");
}

TEST(ednsRecords)
{
    // OPT with NSID (empty), cookie and padding options
    const dns::RData opt = decodeData(dns::Type::OPT, hex("0003 0000  000a 0008 0102030405060708  000c 0002 0000"),
                                      static_cast<dns::Class>(4096));
    const auto& options = std::get<dns::rdata::OPT>(opt).options;
    CHECK(options.size() == 3 && options[0].code == 3 && options[0].data.empty());
    CHECK(options[1].code == 10 && options[1].data == hex("0102030405060708") && options[2].code == 12);
    CHECK(dns::toString(opt) == "NSID= COOKIE=0102030405060708 PADDING=0000");
    CHECK(encodeData(dns::Type::OPT, opt, static_cast<dns::Class>(4096)) ==
          hex("0003 0000  000a 0008 0102030405060708  000c 0002 0000"));
    // options must fit exactly
    CHECK_THROWS(decodeData(dns::Type::OPT, hex("0003 0001")));
    CHECK_THROWS(decodeData(dns::Type::OPT, hex("0003")));
    CHECK_THROWS(decodeData(dns::Type::OPT, hex("000a 0008 0102")));

    dns::Message m = dns::Message::query("example.com", dns::Type::MX, 7);
    CHECK(!m.edns().has_value() && m.fullRcode() == 0);
    dns::Edns e;
    e.udpSize = 4096;
    e.dnssecOk = true;
    e.extendedRcode = 1;  // with RCODE 0 this is BADVERS (16)
    e.options.push_back({10, hex("0102030405060708")});
    m.setEdns(e);
    CHECK(m.additional.size() == 1 && m.edns() == e && m.fullRcode() == 16);
    m.setEdns(dns::Edns{});  // replaces, never duplicates
    CHECK(m.additional.size() == 1 && m.edns()->udpSize == 1232);
    m.setEdns(e);
    const Bytes wire = m.encode();
    // root name, type OPT, class 4096, TTL = ext-rcode 1, version 0, DO flag
    CHECK(wire.size() == 12 + 17 + 11 + 12);
    CHECK((Bytes(wire.begin() + 29, wire.end()) == hex("00 0029 1000 01008000 000c 000a 0008 0102030405060708")));
    const dns::Message back = dns::Message::decode(wire);
    CHECK(back == m && back.edns() == e);
    m.removeEdns();
    CHECK(m.additional.empty() && !m.edns().has_value());

    const std::string dig = back.toDig();
    CHECK(dig.find(";; ->>HEADER<<- opcode: QUERY, status: BADVERS, id: 7\n") != std::string::npos);
    CHECK(dig.find(";; OPT PSEUDOSECTION:\n; EDNS: version: 0, flags: do; udp: 4096\n; COOKIE=0102030405060708\n") !=
          std::string::npos);
    CHECK(dig.find("ADDITIONAL: 1") != std::string::npos && dig.find(";; ADDITIONAL SECTION") == std::string::npos);
}

TEST(digOutput)
{
    dns::Message reply = dns::Message::responseTo(dns::Message::query("www.example.com", dns::Type::MX, 4660));
    reply.header.aa = reply.header.ra = true;
    reply.answers.push_back({"www.example.com", dns::Type::MX, dns::Class::IN, 300, dns::rdata::MX{10, "mail.example.com"}});
    reply.additional.push_back({"mail.example.com", dns::Type::A, dns::Class::IN, 300, dns::rdata::A{{192, 0, 2, 25}}});
    CHECK(reply.toDig() ==
          ";; ->>HEADER<<- opcode: QUERY, status: NOERROR, id: 4660\n"
          ";; flags: qr aa rd ra; QUERY: 1, ANSWER: 1, AUTHORITY: 0, ADDITIONAL: 1\n"
          "\n;; QUESTION SECTION:\n;www.example.com.\t\tIN\tMX\n"
          "\n;; ANSWER SECTION:\nwww.example.com.\t300\tIN\tMX\t10 mail.example.com.\n"
          "\n;; ADDITIONAL SECTION:\nmail.example.com.\t300\tIN\tA\t192.0.2.25\n");
}

// A message whose question is "x." and whose n answers each name a pointer to the previous answer's
// name, so the k-th answer's name is a chain of k pointers.
Bytes pointerChain(unsigned answers)
{
    Bytes m = hex("0000 8000 0001 0000 0000 0000 0178 00 0001 0001");
    m[6] = static_cast<std::uint8_t>(answers >> 8);
    m[7] = static_cast<std::uint8_t>(answers);
    std::size_t previous = 12;
    for (unsigned i = 0; i < answers; ++i) {
        const std::size_t here = m.size();
        m.push_back(static_cast<std::uint8_t>(0xC0 | previous >> 8));
        m.push_back(static_cast<std::uint8_t>(previous));
        const Bytes rest = hex("0001 0001 00000000 0004 7f000001");
        m.insert(m.end(), rest.begin(), rest.end());
        previous = here;
    }
    return m;
}

TEST(pointerChainsAreBounded)
{
    // a name may follow at most kMaxPointerHops pointers (a name has at most 127 labels), however it is built
    const unsigned limit = static_cast<unsigned>(dns::kMaxPointerHops);
    const dns::Message ok = dns::Message::decode(pointerChain(limit));
    CHECK(ok.answers.size() == limit && ok.answers.back().name == "x");
    CHECK_THROWS(dns::Message::decode(pointerChain(limit + 1)));
    // 20000 hops would take a quadratic amount of work if they were followed
    CHECK_THROWS(dns::Message::decode(pointerChain(2000)));
}

TEST(compressionWithManyNames)
{
    // many names that share suffixes in different letter cases: every one decodes to the name that was
    // written (compared without regard to case) and the message is smaller than the uncompressed one
    std::mt19937 random(7);
    dns::Message m;
    m.header.qr = true;
    std::size_t plain = 12;
    const char* zones[] = {"example.com", "EXAMPLE.org", "Sub.Example.COM", "a.b.c.d.example.net"};
    for (int i = 0; i < 600; ++i) {
        std::string name;
        for (auto labels = random() % 3; labels > 0; --labels)
            name += "h" + std::to_string(random() % 40) + ".";
        name += zones[random() % 4];
        m.answers.push_back({name, dns::Type::NS, dns::Class::IN, 1, dns::rdata::Domain{name + (i % 2 ? "" : ".")}});
        plain += dns::parseName(name).length * 2 + 10;
    }
    const Bytes wire = m.encode();
    CHECK(wire.size() < plain / 2);
    const dns::Message back = dns::Message::decode(wire);
    CHECK(back.answers.size() == m.answers.size());
    for (std::size_t i = 0; i < back.answers.size(); ++i) {
        CHECK(dns::sameName(back.answers[i].name, m.answers[i].name));
        CHECK(dns::sameName(std::get<dns::rdata::Domain>(back.answers[i].data).name, m.answers[i].name));
    }
    CHECK(back.encode() == wire);
}

TEST(namesFastPathsAgreeWithTheGeneralCode)
{
    // absoluteName has a fast path for plain names; whatever it accepts must equal the general form
    std::mt19937 random(11);
    const std::string alphabet = "ab.AZ-_\\0123 \"@";
    for (int i = 0; i < 20000; ++i) {
        std::string text;
        for (auto n = random() % 14; n > 0; --n)
            text.push_back(alphabet[random() % alphabet.size()]);
        std::string general;
        bool generalThrew = false;
        try {
            general = dns::joinName(dns::splitName(text)) + ".";
        } catch (const dns::Error&) {
            generalThrew = true;
        }
        std::string quick;
        bool quickThrew = false;
        try {
            quick = dns::absoluteName(text);
        } catch (const dns::Error&) {
            quickThrew = true;
        }
        CHECK(generalThrew == quickThrew);
        CHECK(generalThrew || quick == general);
    }
    for (std::size_t length : {63u, 64u, 253u, 254u}) {
        const std::string name = longName(length);
        bool generalOk = true;
        try {
            (void)dns::splitName(name);
        } catch (const dns::Error&) {
            generalOk = false;
        }
        bool quickOk = true;
        try {
            (void)dns::absoluteName(name);
        } catch (const dns::Error&) {
            quickOk = false;
        }
        CHECK(generalOk == quickOk);
    }
}

TEST(addressText)
{
    const struct {
        const char* in;
        const char* out;
    } cases[] = {
        {"2001:db8::1", "2001:db8::1"},
        {"2001:0DB8:0000:0000:0000:0000:0000:0001", "2001:db8::1"},
        {"1:0:0:2:0:0:0:3", "1:0:0:2::3"},          // the longest zero run
        {"1:0:0:0:1:0:0:0", "1::1:0:0:0"},          // the first of two equal runs
        {"1:0:2:3:4:5:6:7", "1:0:2:3:4:5:6:7"},     // a single zero group stays
        {"::", "::"},
        {"::1", "::1"},
        {"1::", "1::"},
        {"::ffff:192.0.2.128", "::ffff:192.0.2.128"},  // IPv4-mapped
        {"64:ff9b::192.0.2.33", "64:ff9b::c000:221"},
    };
    for (const auto& c : cases) {
        dns::IPv6 address{};
        CHECK(dns::parseIPv6(c.in, address));
        CHECK(dns::formatIPv6(address) == c.out);
    }
    for (const char* bad : {"", ":", ":::", "1:2:3:4:5:6:7", "1:2:3:4:5:6:7:8:9", "1::2::3", "12345::", "g::",
                            "1:2:3:4:5:6:7:8::", "::1.2.3", "1.2.3.4::"}) {
        dns::IPv6 address{};
        CHECK(!dns::parseIPv6(bad, address));
    }

    dns::IPv4 v4{};
    CHECK(dns::parseIPv4("192.0.2.255", v4) && dns::formatIPv4(v4) == "192.0.2.255");
    for (const char* bad : {"", "1.2.3", "1.2.3.4.5", "256.1.1.1", "01.2.3.4", "1..2.3", "1.2.3.4 "})
        CHECK(!dns::parseIPv4(bad, v4));
}

// --- whole messages ---------------------------------------------------------------------------

void checkReencodes(const Bytes& wire)
{
    const dns::Message m = dns::Message::decode(wire);
    CHECK(m.encode() == wire);
    const dnsfuzz::Verdict verdict = dnsfuzz::checkRoundTrip(wire.data(), wire.size());
    CHECK(verdict.accepted && verdict.failure.empty());
}

TEST(messageSimpleResponses)
{
    // dnspython: www.example.com. 300 IN A 192.0.2.1, id 0x1234
    const Bytes a = hex("1234 8100 0001 0001 0000 0000 03777777076578616d706c6503636f6d00 0001 0001"
                        "c00c 0001 0001 0000012c 0004 c0000201");
    const dns::Message m = dns::Message::decode(a);
    CHECK(m.header.id == 0x1234 && m.header.qr && m.header.rd && !m.header.ra);
    CHECK(m.questions.size() == 1 && m.questions[0].name == "www.example.com");
    CHECK(m.questions[0].type == dns::Type::A && m.questions[0].qclass == dns::Class::IN);
    CHECK(m.answers.size() == 1 && m.answers[0].ttl == 300);
    CHECK(m.answers[0].toString() == "www.example.com. 300 IN A 192.0.2.1");
    checkReencodes(a);

    // dnspython: NXDOMAIN for nope.example. A, id 0xbeef
    const Bytes nx = hex("beef 8103 0001 0000 0000 0000 046e6f7065076578616d706c6500 0001 0001");
    CHECK(dns::Message::decode(nx).header.rcode == dns::Rcode::NXDOMAIN);
    checkReencodes(nx);

    // dnspython: host.example. 300 IN WKS 1.2.3.4 6 0 1 ... 15
    const Bytes wks = hex("0102 8100 0001 0001 0000 0000 04686f7374076578616d706c6500 000b 0001"
                          "c00c 000b 0001 0000012c 0007 01020304 06 ffff");
    CHECK(dns::Message::decode(wks).answers[0].toString() ==
          "host.example. 300 IN WKS 1.2.3.4 6 0 1 2 3 4 5 6 7 8 9 10 11 12 13 14 15");
    checkReencodes(wks);
}

// responses whose last bytes are a compression pointer
TEST(messageEndingWithPointer)
{
    // dnspython: www.example.com. 3600 IN CNAME example.com. (the whole RDATA is the pointer c010)
    const Bytes cname = hex("1234 8100 0001 0001 0000 0000 03777777076578616d706c6503636f6d00 0005 0001"
                            "c00c 0005 0001 00000e10 0002 c010");
    const dns::Message c = dns::Message::decode(cname);
    CHECK(c.answers[0].toString() == "www.example.com. 3600 IN CNAME example.com.");
    checkReencodes(cname);

    // dnspython: example.com. 300 IN MX 10 mail.example.com.
    const Bytes mx = hex("0007 8100 0001 0001 0000 0000 076578616d706c6503636f6d00 000f 0001"
                         "c00c 000f 0001 0000012c 0009 000a 046d61696c c00c");
    CHECK(std::get<dns::rdata::MX>(dns::Message::decode(mx).answers[0].data).exchange == "mail.example.com");
    checkReencodes(mx);
}

// dnspython: a response with eleven record types in three sections
TEST(messageMixedSections)
{
    const Bytes wire = hex(
        "abcd81000001000700010006076578616d706c65036f72670000ff0001c00c000600010000012c0027036e7331c00c0a686f73"
        "746d6173746572c00c78c423a500001c20000003840012750000000e10c00c000200010000012c0002c029c00c00020001000001"
        "2c0011036e7332076578616d706c65036e657400c00c000f00010000012c00070005026d78c00cc00c001000010000012c00180b"
        "68656c6c6f20776f726c640b763d73706631202d616c6cc00c001c00010000012c001020010db800000001000000000000005"
        "3c00c000d00010000012c000d06524953432d56054c696e7578c00c000200010000012c0002c029c029000100010000012c0004"
        "c6336435c029001c00010000012c001020010db8000000000000000000000053045f736970045f756470c00c002100010000012c"
        "0017000a003c13c403736970076578616d706c65036f726700c00c002300010000012c00260064000a0153075349502b443255"
        "00045f736970045f756470076578616d706c65036f726700c00cff0000010000012c0004deadbeef013103313030023531033139"
        "3807696e2d61646472046172706100000c00010000012c0002c029");
    const dns::Message m = dns::Message::decode(wire);
    const char* expected[] = {
        "example.org. 300 IN SOA ns1.example.org. hostmaster.example.org. 2026120101 7200 900 1209600 3600",
        "example.org. 300 IN NS ns1.example.org.",
        "example.org. 300 IN NS ns2.example.net.",
        "example.org. 300 IN MX 5 mx.example.org.",
        "example.org. 300 IN TXT \"hello world\" \"v=spf1 -all\"",
        "example.org. 300 IN AAAA 2001:db8:0:1::53",
        "example.org. 300 IN HINFO \"RISC-V\" \"Linux\"",
        "example.org. 300 IN NS ns1.example.org.",
        "ns1.example.org. 300 IN A 198.51.100.53",
        "ns1.example.org. 300 IN AAAA 2001:db8::53",
        "_sip._udp.example.org. 300 IN SRV 10 60 5060 sip.example.org.",
        "example.org. 300 IN NAPTR 100 10 \"S\" \"SIP+D2U\" \"\" _sip._udp.example.org.",
        "example.org. 300 IN TYPE65280 \\# 4 deadbeef",
        "1.100.51.198.in-addr.arpa. 300 IN PTR ns1.example.org.",
    };
    std::vector<const dns::Record*> records;
    for (const auto* section : {&m.answers, &m.authority, &m.additional}) {
        for (const dns::Record& rr : *section)
            records.push_back(&rr);
    }
    CHECK(m.answers.size() == 7 && m.authority.size() == 1 && m.additional.size() == 6);
    for (std::size_t i = 0; i < records.size() && i < std::size(expected); ++i)
        CHECK(records[i]->toString() == expected[i]);
    checkReencodes(wire);

    // cutting the message anywhere makes it invalid, and never crashes the decoder
    for (std::size_t size = 0; size < wire.size(); ++size)
        CHECK_THROWS(dns::Message::decode(wire.data(), size));
    // so does anything after the last record
    Bytes longer = wire;
    longer.push_back(0);
    CHECK_THROWS(dns::Message::decode(longer));
}

TEST(messageEdnsQuery)
{
    // dnspython: make_query("example.com.", "AAAA", use_edns=0, payload=1232) with AD set
    const Bytes wire = hex("4242 0120 0001 0000 0000 0001 076578616d706c6503636f6d00 001c 0001"
                           "00 0029 04d0 00000000 0000");
    const dns::Message m = dns::Message::decode(wire);
    CHECK(m.header.rd && m.header.ad && !m.header.qr);
    CHECK(m.additional.size() == 1);
    const dns::Record& opt = m.additional[0];
    CHECK(opt.type == dns::Type::OPT && static_cast<unsigned>(opt.rclass) == 1232);  // class = UDP payload size
    CHECK(opt.name.empty() && std::get<dns::rdata::OPT>(opt.data).options.empty());
    const auto edns = m.edns();
    CHECK(edns.has_value() && edns->udpSize == 1232 && edns->version == 0 && !edns->dnssecOk);
    checkReencodes(wire);
}

TEST(messageCountsAndSizes)
{
    // counts promise more than the message holds
    CHECK_THROWS(dns::Message::decode(hex("0000 0100 0001 0000 0000 0000")));
    CHECK_THROWS(dns::Message::decode(hex("0000 0100 0000 ffff 0000 0000 00 0001 0001")));
    CHECK_THROWS(dns::Message::decode(hex("0000 0100")));

    dns::Message big = dns::Message::query("example.com", dns::Type::TXT);
    big.header.qr = true;
    for (int i = 0; i < 3; ++i)
        big.answers.push_back(dns::Record{"example.com", dns::Type::TXT, dns::Class::IN, 60,
                                          dns::rdata::TXT{{std::string(200, 'x')}}});
    CHECK(big.encode().size() > 512);
    bool sizeError = false;
    try {
        big.encode(512);
    } catch (const dns::SizeError&) {
        sizeError = true;
    }
    CHECK(sizeError);
}

TEST(messageBuiltInCode)
{
    dns::Message m = dns::Message::query("_sip._udp.example.com", dns::Type::NAPTR, 45);
    dns::Message answer = dns::Message::responseTo(m);
    answer.header.aa = true;
    dns::rdata::NAPTR naptr;
    naptr.order = 50;
    naptr.preference = 51;
    naptr.flags = "s";
    naptr.services = "SIP+D2T";
    naptr.replacement = "_sip._tcp.icscf.brn56.iit.ims";
    answer.answers.push_back(dns::Record{"_sip._udp.example.com", dns::Type::NAPTR, dns::Class::IN, 60, naptr});
    dns::rdata::SOA soa{"ns.example.com", "admin.example.com", 1, 2, 3, 4, 5};
    answer.authority.push_back(dns::Record{"example.com", dns::Type::SOA, dns::Class::IN, 60, soa});

    const Bytes wire = answer.encode();
    CHECK(dns::Message::decode(wire) == answer);
    CHECK(wire[0] == 0 && wire[1] == 45 && (wire[2] & 0x84) == 0x84);  // id 45, QR and AA set
    CHECK(answer.toString().find("NAPTR 50 51 \"s\" \"SIP+D2T\" \"\" _sip._tcp.icscf.brn56.iit.ims.") !=
          std::string::npos);
}

// --- the example server's answers --------------------------------------------------------------

dns::Message ask(const fakesrv::Config& config, const dns::Message& query)
{
    const Bytes wire = query.encode();
    const auto datagram = fakesrv::reply(wire.data(), wire.size(), config);
    CHECK(datagram.has_value());
    return datagram ? dns::Message::decode(*datagram) : dns::Message{};
}

TEST(responderAnswers)
{
    const fakesrv::Config config;
    const dns::Message a = ask(config, dns::Message::query("www.example.test", dns::Type::A, 77));
    CHECK(a.header.id == 77 && a.header.qr && a.header.aa && a.header.rd && a.header.rcode == dns::Rcode::NOERROR);
    CHECK(a.answers.size() == 1 && a.answers[0].toString() == "www.example.test. 60 IN A 192.0.2.1");

    const dns::Message mx = ask(config, dns::Message::query("example.test", dns::Type::MX));
    CHECK(mx.answers.size() == 1 && mx.answers[0].toString() == "example.test. 60 IN MX 10 example.test.");
    CHECK(mx.additional.size() == 1 && mx.additional[0].type == dns::Type::A);

    const dns::Message any = ask(config, dns::Message::query("example.test", dns::Type::ANY));
    CHECK(any.answers.size() == 4);

    const dns::Message nx = ask(config, dns::Message::query("nxdomain.example.test", dns::Type::A));
    CHECK(nx.header.rcode == dns::Rcode::NXDOMAIN && nx.answers.empty() && nx.authority.size() == 1);
    CHECK(nx.authority[0].type == dns::Type::SOA && nx.authority[0].name == "test");

    const dns::Message nodata = ask(config, dns::Message::query("example.test", dns::Type::SRV));
    CHECK(nodata.header.rcode == dns::Rcode::NOERROR && nodata.answers.empty() && nodata.authority.size() == 1);

    dns::Message status = dns::Message::query("example.test", dns::Type::A);
    status.header.opcode = dns::Opcode::STATUS;
    CHECK(ask(config, status).header.rcode == dns::Rcode::NOTIMP);

    const dns::Message chaos = ask(config, dns::Message::query("version.bind", dns::Type::TXT, 1, dns::Class::CH));
    CHECK(chaos.header.rcode == dns::Rcode::REFUSED);
}

TEST(responderEdgeCases)
{
    fakesrv::Config config;
    // undecodable query: FORMERR with the same id
    const Bytes garbage = hex("abcd 0100 0001 0000 0000 0000 05 6162");
    const auto formerr = fakesrv::reply(garbage.data(), garbage.size(), config);
    CHECK(formerr.has_value());
    if (formerr) {
        const dns::Message m = dns::Message::decode(*formerr);
        CHECK(m.header.id == 0xABCD && m.header.qr && m.header.rd && m.header.rcode == dns::Rcode::FORMERR);
    }
    // responses and runts are ignored
    const Bytes response = dns::Message::responseTo(dns::Message::query("a.test", dns::Type::A)).encode();
    CHECK(!fakesrv::reply(response.data(), response.size(), config).has_value());
    CHECK(!fakesrv::reply(garbage.data(), 11, config).has_value());

    // an answer over the size limit is replaced by a truncated (TC) one
    config.udpLimit = 64;
    const dns::Message truncated = ask(config, dns::Message::query("www.example.test", dns::Type::ANY));
    CHECK(truncated.header.tc && truncated.answers.empty() && truncated.questions.size() == 1);
}

TEST(responderEdns)
{
    fakesrv::Config config;
    // no EDNS in the query, none in the answer
    CHECK(!ask(config, dns::Message::query("a.test", dns::Type::A)).edns().has_value());

    dns::Message query = dns::Message::query("a.test", dns::Type::A, 5);
    dns::Edns edns;
    edns.udpSize = 4096;
    edns.dnssecOk = true;
    query.setEdns(edns);
    const dns::Message answer = ask(config, query);
    CHECK(answer.edns().has_value() && answer.edns()->udpSize == config.ednsPayload && answer.edns()->version == 0);
    CHECK(answer.header.rcode == dns::Rcode::NOERROR && answer.fullRcode() == 0 && answer.answers.size() == 1);

    // an EDNS version this server does not speak: BADVERS (16) and nothing else
    edns.version = 1;
    query.setEdns(edns);
    const dns::Message badvers = ask(config, query);
    CHECK(badvers.fullRcode() == 16 && badvers.header.rcode == dns::Rcode::NOERROR && badvers.answers.empty());
    CHECK(badvers.edns().has_value() && badvers.edns()->version == 0);

    // the size limit follows what the client offers: tight limits truncate, EDNS or TCP lifts them
    config.udpLimit = 64;
    dns::Message any = dns::Message::query("www.example.test", dns::Type::ANY);
    CHECK(ask(config, any).header.tc);
    any.setEdns(dns::Edns{});
    const dns::Message big = ask(config, any);
    CHECK(!big.header.tc && big.answers.size() == 4);
    edns.version = 0;
    edns.udpSize = 100;  // below 512 counts as 512
    any.setEdns(edns);
    CHECK(!ask(config, any).header.tc);
    const Bytes wire = dns::Message::query("www.example.test", dns::Type::ANY).encode();
    const auto tcp = fakesrv::reply(wire.data(), wire.size(), config, fakesrv::Transport::Tcp);
    CHECK(tcp.has_value() && !dns::Message::decode(*tcp).header.tc);
}

TEST(tcpFraming)
{
    const Bytes first = dns::Message::query("a.test", dns::Type::A, 1).encode();
    const Bytes second = dns::Message::query("b.test", dns::Type::MX, 2).encode();
    Bytes stream = dns::tcpFrame(first);
    const Bytes framedSecond = dns::tcpFrame(second);
    stream.insert(stream.end(), framedSecond.begin(), framedSecond.end());
    CHECK(stream[0] == 0 && stream[1] == first.size());

    // however the stream is cut into pieces, the same two messages come out
    for (std::size_t piece : {1u, 2u, 3u, 7u, 1000u}) {
        dns::TcpDeframer deframer;
        std::vector<Bytes> got;
        for (std::size_t at = 0; at < stream.size(); at += piece) {
            const std::size_t n = std::min(piece, stream.size() - at);
            deframer.feed(stream.data() + at, n);
            while (auto message = deframer.next())
                got.push_back(*message);
        }
        CHECK(got.size() == 2 && got[0] == first && got[1] == second);
        CHECK(deframer.pending() == 0 && !deframer.next().has_value());
    }
    dns::TcpDeframer partial;
    partial.feed(hex("0005 0102"));
    CHECK(!partial.next().has_value() && partial.pending() == 4);
    partial.feed(hex("030405 00"));
    CHECK(partial.next() == hex("0102030405") && partial.pending() == 1);

    CHECK_THROWS(dns::tcpFrame(Bytes(65536)));
    CHECK(dns::tcpFrame(Bytes(65535)).size() == 65537);
    CHECK(dns::tcpFrame({}) == hex("0000"));
}

}  // namespace

int main()
{
    int failedTests = 0;
    for (const TestCase& test : registry()) {
        const int before = g_failedChecks;
        try {
            test.run();
        } catch (const std::exception& e) {
            ++g_failedChecks;
            std::fprintf(stderr, "  unexpected exception: %s\n", e.what());
        }
        const bool passed = g_failedChecks == before;
        failedTests += passed ? 0 : 1;
        std::printf("%s %s\n", passed ? "ok  " : "FAIL", test.name);
    }
    std::printf("%zu tests, %d failed, %d failed checks\n", registry().size(), failedTests, g_failedChecks);
    return failedTests == 0 ? 0 : 1;
}
