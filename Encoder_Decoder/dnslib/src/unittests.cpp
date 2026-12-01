/**
 * Copyright (c) 2014 Michal Nezerka
 * All rights reserved.
 *
 * Developed by: Michal Nezerka
 *               https://github.com/mnezerka/
 *               mailto:michal.nezerka@gmail.com
 *
 * Permission is hereby granted, free of charge, to any person obtaining
 * a copy of this software and associated documentation files
 * (the "Software"), to deal with the Software without restriction,
 * including without limitation the rights to use, copy, modify, merge,
 * publish, distribute, sublicense, and/or sell copies of the Software,
 * and to permit persons to whom the Software is furnished to do so,
 * subject to the following conditions:
 *
 *  * Redistributions of source code must retain the above copyright
 *    notice, this list of conditions and the following disclaimers.
 *  * Redistributions in binary form must reproduce the above copyright
 *    notice, this list of conditions and the following disclaimers in the
 *    documentation and/or other materials provided with the distribution.
 *  * Neither the name of Michal Nezerka, nor the names of its contributors
 *    may be used to endorse or promote products derived from this Software
 *    without specific prior written permission. 
 *
 * THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS
 * OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF
 * MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT.
 * IN NO EVENT SHALL THE CONTRIBUTORS OR COPYRIGHT HOLDERS BE LIABLE FOR
 * ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT,
 * TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE
 * SOFTWARE OR THE USE OR OTHER DEALINGS WITH THE SOFTWARE.
 *
 */

#include <iostream>

#include "exception.h"
#include "message.h"
#include "rr.h"
#include "buffer.h"
#include <algorithm>
#include <cstdio>
#include <cstdlib>
#include <cstring>

using namespace std;

// Like CHECK(), but never compiled out (NDEBUG has no effect), so the checked expression may call
// the code under test.
#define CHECK(cond) \
    do { \
        if (!(cond)) { \
            fprintf(stderr, "%s:%d: check failed: %s\n", __FILE__, __LINE__, #cond); \
            abort(); \
        } \
    } while (0)

void testBuffer()
{
    // check decoding of character string
    char b1[] = {'\x05', 'h', 'e', 'l', 'l', 'o', '\x00', 'a', 'h', 'o', 'j' };
    dns::Buffer b(b1, sizeof(b1));

    std::string strCheck = b.getDnsCharacterString();
    CHECK (strCheck == "hello");

    strCheck = b.getDnsCharacterString();
    CHECK (strCheck == "");

    // check decoding of domain name
    char b2[] = "\x03\x77\x77\x77\x06\x67\x6f\x6f\x67\x6c\x65\x03\x63\x6f\x6d\x00";
    dns::Buffer buff2(b2, sizeof(b2) - 1);
    strCheck  = buff2.getDnsDomainName();
    CHECK (strCheck == "www.google.com");
}

// check encoding of empty domain name
void testBufferEmptyDomainName()
{
    char buffer[] = "xxxxxxxxxxxxxxxxxxxxxxxxxxxxx";
    dns::Buffer dnsBuffer(buffer, sizeof(buffer) - 1);
    dnsBuffer.putDnsDomainName("");
    CHECK (buffer[0] == '\x00');
    CHECK (buffer[1] == 'x');
}

// check encoding of domain name
void testBufferDomainName()
{
    char buffer[] = "xxxxxxxxxxxxxxxxxxxxxxxxxxxxx";
    dns::Buffer dnsBuffer(buffer, sizeof(buffer) - 1);
    dnsBuffer.putDnsDomainName("abc.com");
    CHECK (buffer[0] == '\x03');
    CHECK (buffer[1] == 'a');
    CHECK (buffer[2] == 'b');
    CHECK (buffer[3] == 'c');
    CHECK (buffer[4] == '\x03');
    CHECK (buffer[5] == 'c');
    CHECK (buffer[6] == 'o');
    CHECK (buffer[7] == 'm');
    // check proper termination
    CHECK (buffer[8] == '\x00');
    CHECK (buffer[9] == 'x');
}

// check encoding of domain name which ends with '.'
void testBufferDotEndedDomainName()
{
    char buffer[] = "xxxxxxxxxxxxxxxxxxxxxxxxxxxxx";
    dns::Buffer dnsBuffer(buffer, sizeof(buffer) - 1);
    dnsBuffer.putDnsDomainName("abc.com.");
    CHECK (buffer[0] == '\x03');
    CHECK (buffer[1] == 'a');
    CHECK (buffer[2] == 'b');
    CHECK (buffer[3] == 'c');
    CHECK (buffer[4] == '\x03');
    CHECK (buffer[5] == 'c');
    CHECK (buffer[6] == 'o');
    CHECK (buffer[7] == 'm');
    // check proper termination
    CHECK (buffer[8] == '\x00');
    CHECK (buffer[9] == 'x');
}

void testBufferCharacterString()
{
    // check encoding of domain name
    char b1[] = "xxxxxxxxxxxxxxxxxxxxxxxxxxxxx";
    dns::Buffer buff1(b1, sizeof(b1) - 1);
    buff1.putDnsCharacterString("");
    CHECK (b1[0] == '\x00');
    CHECK (b1[1] == 'x');

    buff1.setPos(0);
    buff1.putDnsCharacterString("ah");
    CHECK (b1[0] == '\x02');
    CHECK (b1[1] == 'a');
    CHECK (b1[2] == 'h');
    CHECK (b1[3] == 'x');
}

void testCNAME_MB_MD_MF_MG_MR_NS_PTR()
{
    char wireData[] = "\x03\x77\x77\x77\x06\x67\x6f\x6f\x67\x6c\x65\x03\x63\x6f\x6d\x00";
    dns::uint wireDataSize = sizeof(wireData) - 1;
    dns::Buffer buff(wireData, wireDataSize);

    dns::RDataCNAME rCNAME;
    rCNAME.decode(buff, wireDataSize);
    CHECK (rCNAME.getName() == "www.google.com");
    CHECK (rCNAME.getType() == dns::RDATA_CNAME);

    dns::RDataMB rMB;
    buff.setPos(0);
    rMB.decode(buff, wireDataSize);
    CHECK (rMB.getName() == "www.google.com");
    CHECK (rMB.getType() == dns::RDATA_MB);

    dns::RDataMD rMD;
    buff.setPos(0);
    rMD.decode(buff, wireDataSize);
    CHECK (rMD.getName() == "www.google.com");
    CHECK (rMD.getType() == dns::RDATA_MD);

    dns::RDataMF rMF;
    buff.setPos(0);
    rMF.decode(buff, wireDataSize);
    CHECK (rMF.getName() == "www.google.com");
    CHECK (rMF.getType() == dns::RDATA_MF);

    dns::RDataMG rMG;
    buff.setPos(0);
    rMG.decode(buff, wireDataSize);
    CHECK (rMG.getName() == "www.google.com");
    CHECK (rMG.getType() == dns::RDATA_MG);

    dns::RDataMR rMR;
    buff.setPos(0);
    rMR.decode(buff, wireDataSize);
    CHECK (rMR.getName() == "www.google.com");
    CHECK (rMR.getType() == dns::RDATA_MR);

    dns::RDataNS rNS;
    buff.setPos(0);
    rNS.decode(buff, wireDataSize);
    CHECK (rNS.getName() == "www.google.com");
    CHECK (rNS.getType() == dns::RDATA_NS);

    dns::RDataPTR rPTR;
    buff.setPos(0);
    rPTR.decode(buff, wireDataSize);
    CHECK (rPTR.getName() == "www.google.com");
    CHECK (rPTR.getType() == dns::RDATA_PTR);
}

void testHINFO()
{
    dns::RDataHINFO r;
    CHECK (r.getType() == dns::RDATA_HINFO);
}


void testMINFO()
{
    dns::RDataMINFO r;
    CHECK (r.getType() == dns::RDATA_MINFO);
}

void testMX()
{
    dns::RDataMX r;
    CHECK (r.getType() == dns::RDATA_MX);
}

void testNULL()
{
    dns::RDataNULL r;
    CHECK (r.getType() == dns::RDATA_NULL);
}

void testSOA()
{
    dns::RDataSOA r;
    CHECK (r.getType() == dns::RDATA_SOA);
}

void testTXT()
{
    dns::RDataTXT r;
    CHECK (r.getType() == dns::RDATA_TXT);

    char txtData[] = { '\x02', '\x65', '\x65', '\x00'};
    dns::Buffer b(txtData, sizeof(txtData));
    r.decode(b, sizeof(txtData));

    char txtData2[] = { '\x02', '\x65', '\x65', '\x03', '\x64', '\x64', '\x64', '\x00'};
    dns::Buffer b2(txtData2, sizeof(txtData2));
    r.decode(b2, sizeof(txtData2));
}

void testRDataA()
{
    dns::RDataA r;
    CHECK (r.getType() == dns::RDATA_A);

    char addr[] = { '\x01', '\x02', '\x03', '\x04' };
    dns::Buffer b(addr, sizeof(addr));
    r.decode(b, sizeof(addr));
    dns::uchar *addr2 = r.getAddress();
    CHECK (addr2[0] == 1);
    CHECK (addr2[1] == 2);
    CHECK (addr2[2] == 3);
    CHECK (addr2[3] == 4);

    b.setPos(0);
    r.encode(b);
}

void testWKS()
{
    dns::RDataWKS r;
    CHECK (r.getType() == dns::RDATA_WKS);

    char wksData[] = { '\x01', '\x02', '\x03', '\x04', '\xaa', '\xff', '\xef'};
    dns::Buffer b(wksData, sizeof(wksData));
    r.decode(b, sizeof(wksData));

    CHECK(r.getProtocol() == 0xaa);
    CHECK(r.getBitmapSize() == 2);

    b.setPos(0);
    r.encode(b);
}

void testRDataAAAA()
{
    dns::RDataAAAA r;
    CHECK (r.getType() == dns::RDATA_AAAA);

    char addr[] = { '\x01', '\x02', '\x03', '\x04', '\x05', '\x06', '\x07', '\x08', '\x09', '\x0a', '\x0b', '\x0c', '\x0d', '\x0e', '\x0f', '\x10' };
    dns::Buffer b(addr, sizeof(addr));
    r.decode(b, sizeof(addr));
    dns::uchar *addr2 = r.getAddress();
    for (unsigned int i = 0; i < 16; i++)
        CHECK (addr2[i] == i + 1);

    b.setPos(0);
    r.encode(b);
}

void testNAPTR()
{
    dns::RDataNAPTR r;

    char naptr1[] = "\x00\x32\x00\x33\x01\x73\x07\x53\x49\x50\x2b\x44\x32\x54\x00\x04\x5f\x73\x69\x70\x04\x5f\x74\x63\x70\x05\x69\x63\x73\x63\x66\x05\x62\x72\x6e\x35\x36\x03\x69\x69\x74\x03\x69\x6d\x73\x00";
    dns::Buffer b(naptr1, sizeof(naptr1) - 1);
    r.decode(b, sizeof(naptr1) - 1);
    CHECK (r.getOrder() == 50);
    CHECK (r.getPreference() == 51);
    CHECK (r.getFlags() == "s");
    CHECK (r.getServices() == "SIP+D2T");
    CHECK (r.getRegExp() == "");
    CHECK (r.getReplacement() == "_sip._tcp.icscf.brn56.iit.ims");
}

void testSRV()
{
    dns::RDataSRV r;
    char dasrv[] = "\x00\x14\x00\x00\x14\x95\x04\x61\x6c\x74\x32\x0b\x78\x6d\x70\x70\x2d\x73\x65\x72\x76\x65\x72\x01\x6c\x06\x67\x6f\x6f\x67\x6c\x65\x03\x63\x6f\x6d\x00";

    CHECK (r.getType() == dns::RDATA_SRV);
    dns::Buffer b(dasrv, sizeof(dasrv) - 1);
    r.decode(b, sizeof(dasrv) - 1);
    CHECK (r.getPriority() == 20);
    CHECK (r.getWeight() == 0);
    CHECK (r.getPort() == 5269);
    CHECK (r.getTarget() == "alt2.xmpp-server.l.google.com");
}

// returns true if fn() throws dns::Exception
template <typename F> static bool throwsDnsException(F fn)
{
    try
    {
        fn();
    }
    catch (dns::Exception const&)
    {
        return true;
    }
    return false;
}

// SRV RDATA shorter than 7 bytes (priority, weight, port and at least a root target) must be rejected, not crash
void testSRVShortRdata()
{
    char rdata[] = "\x00\x01\x00\x02\x13\xc4";
    for (uint size = 0; size <= 6; size++)
    {
        dns::RDataSRV r;
        dns::Buffer b(rdata, size);
        CHECK (throwsDnsException([&] { r.decode(b, size); }));
    }
}

// encoding a decoded SRV record must reproduce the original bytes
void testSRVRoundTrip()
{
    char dasrv[] = "\x00\x14\x00\x00\x14\x95\x04\x61\x6c\x74\x32\x0b\x78\x6d\x70\x70\x2d\x73\x65\x72\x76\x65\x72\x01\x6c\x06\x67\x6f\x6f\x67\x6c\x65\x03\x63\x6f\x6d\x00";
    const uint size = sizeof(dasrv) - 1;
    dns::RDataSRV r;
    dns::Buffer in(dasrv, size);
    r.decode(in, size);

    char out[64];
    dns::Buffer b(out, sizeof(out));
    r.encode(b);
    CHECK (b.getPos() == size);
    CHECK (memcmp(out, dasrv, size) == 0);
}

// a name of n characters made of 63-character labels
static std::string nameOfLength(size_t n)
{
    std::string name;
    while (name.length() < n)
    {
        if (!name.empty())
            name += '.';
        name.append(std::min<size_t>(63, n - name.length()), 'a');
    }
    return name;
}

// RFC 1035 limits names to 255 bytes on the wire, which is 253 text characters
void testDomainNameLimits()
{
    char buffer[300];

    // 253 characters fit exactly
    {
        dns::Buffer w(buffer, sizeof(buffer));
        w.putDnsDomainName(nameOfLength(253), false);
        CHECK (w.getPos() == 255);
        dns::Buffer r(buffer, sizeof(buffer));
        CHECK (r.getDnsDomainName(false) == nameOfLength(253));
    }

    // 254 and 255 characters would need 256 and 257 bytes
    for (size_t n : {254, 255})
    {
        dns::Buffer w(buffer, sizeof(buffer));
        CHECK (throwsDnsException([&] { w.putDnsDomainName(nameOfLength(n), false); }));
    }

    // a 255-character name on the wire (257 bytes) is rejected when decoding
    {
        uint pos = 0;
        for (uint label = 0; label < 4; label++)
        {
            buffer[pos++] = 63;
            memset(buffer + pos, 'a', 63);
            pos += 63;
        }
        buffer[pos++] = 0;
        dns::Buffer r(buffer, pos);
        CHECK (throwsDnsException([&] { r.getDnsDomainName(false); }));
    }

    // empty labels are invalid
    {
        dns::Buffer w(buffer, sizeof(buffer));
        CHECK (throwsDnsException([&] { w.putDnsDomainName("a..b", false); }));
    }
}

// RFC 1035 3.4.2: WKS RDATA is a 4-byte address, a protocol byte and a bitmap; anything shorter than
// 5 bytes must be rejected instead of underflowing the bitmap size
void testWKSShortRdata()
{
    char rdata[] = { '\x01', '\x02', '\x03', '\x04', '\x06', '\xff', '\xff', '\x00' };
    for (uint size = 0; size < 5; size++)
    {
        dns::RDataWKS r;
        dns::Buffer b(rdata, sizeof(rdata));
        CHECK (throwsDnsException([&] { r.decode(b, size); }));
    }

    // an empty bitmap is valid
    dns::RDataWKS r;
    dns::Buffer b(rdata, 5);
    r.decode(b, 5);
    CHECK (r.getBitmapSize() == 0);
}

// a huge read must not wrap the bounds check around
void testBufferHugeRead()
{
    char data[8] = { 0 };
    dns::Buffer b(data, sizeof(data));
    b.getBytes(4);
    CHECK (throwsDnsException([&] { b.getBytes(0xFFFFFFFCu); }));
    CHECK (throwsDnsException([&] { b.getBytes(5); }));
    b.getBytes(4);
    CHECK (b.getPos() == 8);
}

// encode the message again and compare it with the wire data it was decoded from
static void checkReencodesTo(dns::Message& m, const char* wire, uint size)
{
    char out[dns::MAX_MSG_LEN];
    uint outSize = 0;
    m.encode(out, sizeof(out), outSize);
    CHECK (outSize == size);
    CHECK (memcmp(out, wire, size) == 0);
}

// response with one WKS answer (1.2.3.4, protocol 6, ports 0-15), encoded with dnspython 2.9
void testWKSMessage()
{
    char packet[] = "\x01\x02\x81\x00\x00\x01\x00\x01\x00\x00\x00\x00\x04\x68\x6f\x73\x74\x07\x65\x78\x61\x6d\x70\x6c\x65\x00\x00\x0b\x00\x01\xc0\x0c\x00\x0b\x00\x01\x00\x00\x01\x2c\x00\x07\x01\x02\x03\x04\x06\xff\xff";
    const uint size = sizeof(packet) - 1;
    dns::Message m;
    m.decode(packet, size);
    CHECK (m.getAnCount() == 1);

    dns::ResourceRecord* rr = m.getAnswers()[0];
    CHECK (rr->getType() == dns::RDATA_WKS);
    CHECK (rr->getName() == "host.example");
    CHECK (rr->getTtl() == 300);
    CHECK (rr->getRData()->getType() == dns::RDATA_WKS);
    dns::RDataWKS* wks = static_cast<dns::RDataWKS*>(rr->getRData());
    const dns::uchar* addr = wks->getAddress();
    CHECK (addr[0] == 1 && addr[1] == 2 && addr[2] == 3 && addr[3] == 4);
    CHECK (wks->getProtocol() == 6);
    CHECK (wks->getBitmapSize() == 2);
    CHECK (memcmp(wks->getBitmap(), "\xff\xff", 2) == 0);

    checkReencodesTo(m, packet, size);
}

// responses whose last two bytes are a compression pointer (CNAME, MX), encoded with dnspython 2.9
void testTrailingCompressionPointer()
{
    // www.example.com. 3600 IN CNAME example.com.  (RDATA is the pointer c0 10)
    char cname[] = "\x12\x34\x81\x00\x00\x01\x00\x01\x00\x00\x00\x00\x03\x77\x77\x77\x07\x65\x78\x61\x6d\x70\x6c\x65\x03\x63\x6f\x6d\x00\x00\x05\x00\x01\xc0\x0c\x00\x05\x00\x01\x00\x00\x0e\x10\x00\x02\xc0\x10";
    dns::Message m;
    m.decode(cname, sizeof(cname) - 1);
    CHECK (m.getAnCount() == 1);
    dns::ResourceRecord* rr = m.getAnswers()[0];
    CHECK (rr->getName() == "www.example.com");
    CHECK (rr->getType() == dns::RDATA_CNAME);
    CHECK (static_cast<dns::RDataCNAME*>(rr->getRData())->getName() == "example.com");
    checkReencodesTo(m, cname, sizeof(cname) - 1);

    // example.com. 300 IN MX 10 mail.example.com.  (RDATA ends with the pointer c0 0c)
    char mx[] = "\x00\x07\x81\x00\x00\x01\x00\x01\x00\x00\x00\x00\x07\x65\x78\x61\x6d\x70\x6c\x65\x03\x63\x6f\x6d\x00\x00\x0f\x00\x01\xc0\x0c\x00\x0f\x00\x01\x00\x00\x01\x2c\x00\x09\x00\x0a\x04\x6d\x61\x69\x6c\xc0\x0c";
    m.decode(mx, sizeof(mx) - 1);
    rr = m.getAnswers()[0];
    dns::RDataMX* rmx = static_cast<dns::RDataMX*>(rr->getRData());
    CHECK (rmx->getPreference() == 10);
    CHECK (rmx->getExchange() == "mail.example.com");
    checkReencodesTo(m, mx, sizeof(mx) - 1);

    // the position just past the end of a buffer is a valid position, beyond it is not
    char data[4] = { 0 };
    dns::Buffer b(data, sizeof(data));
    b.setPos(4);
    CHECK (throwsDnsException([&] { b.get8bits(); }));
    CHECK (throwsDnsException([&] { b.setPos(5); }));
}

// every header bit and every RCODE survive encode + decode (RFC 1035 4.1.1)
void testHeaderRoundTrip()
{
    for (uint rcode = 0; rcode < 16; rcode++)
    {
        for (uint bits = 0; bits < 64; bits++)
        {
            dns::Message m;
            m.setId(0xa5c3);
            m.setQr(bits & 1);
            m.setAA((bits >> 1) & 1);
            m.setTC((bits >> 2) & 1);
            m.setRD((bits >> 3) & 1);
            m.setRA((bits >> 4) & 1);
            m.setZ(bits & 1 ? 5 : 2);
            m.setOpCode((bits + rcode) & 15);
            m.setRCode(rcode);

            char wire[12];
            uint size = 0;
            m.encode(wire, sizeof(wire), size);
            CHECK (size == 12);

            dns::Message d;
            d.decode(wire, size);
            CHECK (d.getId() == 0xa5c3);
            CHECK (d.getQr() == m.getQr());
            CHECK (d.getOpCode() == m.getOpCode());
            CHECK (d.getAA() == m.getAA());
            CHECK (d.getTC() == m.getTC());
            CHECK (d.getRD() == m.getRD());
            CHECK (d.getRA() == m.getRA());
            CHECK (d.getZ() == m.getZ());
            CHECK (d.getRCode() == rcode);
        }
    }

    // NXDOMAIN response for nope.example. A, encoded with dnspython 2.9
    char nx[] = "\xbe\xef\x81\x03\x00\x01\x00\x00\x00\x00\x00\x00\x04\x6e\x6f\x70\x65\x07\x65\x78\x61\x6d\x70\x6c\x65\x00\x00\x01\x00\x01";
    dns::Message m;
    m.decode(nx, sizeof(nx) - 1);
    CHECK (m.getRCode() == 3);
    CHECK (m.getQr() == 1);
    CHECK (m.getRD() == 1);
    checkReencodesTo(m, nx, sizeof(nx) - 1);
}

// "abc.com." is the fully qualified form of "abc.com" and must give the same wire bytes
void testBufferDotEndedDomainNameNoCompression()
{
    char buffer[] = "xxxxxxxxxxxxxxxxxxxxxxxxxxxxx";
    dns::Buffer dnsBuffer(buffer, sizeof(buffer) - 1);
    dnsBuffer.putDnsDomainName("abc.com.", false);
    CHECK (dnsBuffer.getPos() == 9);
    CHECK (memcmp(buffer, "\x03" "abc" "\x03" "com" "\x00" "x", 10) == 0);

    // root name: a single zero byte, with and without compression
    for (int compression = 0; compression < 2; compression++)
    {
        char root[] = "xxxx";
        dns::Buffer b(root, sizeof(root) - 1);
        b.putDnsDomainName(".", compression);
        b.putDnsDomainName("", compression);
        CHECK (b.getPos() == 2);
        CHECK (memcmp(root, "\x00\x00x", 3) == 0);
    }

    // empty labels (leading dot, two trailing dots) are rejected
    for (const char* bad : { ".abc.com", "abc.com..", ".." })
    {
        dns::Buffer b(buffer, sizeof(buffer) - 1);
        CHECK (throwsDnsException([&] { b.putDnsDomainName(bad, false); }));
        CHECK (throwsDnsException([&] { b.putDnsDomainName(bad, true); }));
    }
}

// compression may only point at a complete suffix (labels up to the terminating zero)
void testCompressionTarget()
{
    char buffer[64];

    // "abc.com." after "abc.com.org" shares no suffix with it and is written in full
    {
        dns::Buffer b(buffer, sizeof(buffer));
        b.putDnsDomainName("abc.com.org");
        b.putDnsDomainName("abc.com.");
        CHECK (b.getPos() == 13 + 9);
        CHECK (memcmp(buffer + 13, "\x03" "abc" "\x03" "com" "\x00", 9) == 0);

        dns::Buffer r(buffer, b.getPos());
        CHECK (r.getDnsDomainName() == "abc.com.org");
        CHECK (r.getDnsDomainName() == "abc.com");
    }

    // a repeated name (with or without the trailing dot) becomes a pointer to the first one,
    // including when the first one ends exactly at the current position
    {
        dns::Buffer b(buffer, sizeof(buffer));
        b.putDnsDomainName("abc.com");
        b.putDnsDomainName("abc.com.");
        b.putDnsDomainName("www.abc.com");
        CHECK (b.getPos() == 9 + 2 + 6);
        CHECK (memcmp(buffer + 9, "\xc0\x00" "\x03" "www" "\xc0\x00", 8) == 0);

        dns::Buffer r(buffer, b.getPos());
        CHECK (r.getDnsDomainName() == "abc.com");
        CHECK (r.getDnsDomainName() == "abc.com");
        CHECK (r.getDnsDomainName() == "www.abc.com");
        CHECK (r.getPos() == b.getPos());
    }

    // "com" is a suffix of "abc.com"
    {
        dns::Buffer b(buffer, sizeof(buffer));
        b.putDnsDomainName("abc.com");
        b.putDnsDomainName("com");
        CHECK (b.getPos() == 9 + 2);
        CHECK (memcmp(buffer + 9, "\xc0\x04", 2) == 0);
    }
}

// a link to the root name ends the name without adding a label (found by fuzz_decode)
void testPointerToRoot()
{
    char wire[] = "\x00\x03ns0\xc0\x00";
    dns::Buffer b(wire, sizeof(wire) - 1);
    b.setPos(1);
    CHECK (b.getDnsDomainName() == "ns0");
    CHECK (b.getPos() == sizeof(wire) - 1);
}

// pointers hold 14-bit offsets, so names beyond offset 0x3FFF are never used as targets
void testCompressionOffsetLimit()
{
    std::vector<char> big(0x4000 + 64, 'x');
    dns::Buffer b(big.data(), big.size());
    b.setPos(0x4000);
    b.putDnsDomainName("abc.com");
    const uint second = b.getPos();
    b.putDnsDomainName("abc.com");
    CHECK (b.getPos() == second + 9);
    CHECK (memcmp(big.data() + second, "\x03" "abc" "\x03" "com" "\x00", 9) == 0);
}

// SOA text form lists every field once (values from dnspython 2.9)
void testSOAAsString()
{
    char soa[] = "\x02\x6e\x73\x07\x65\x78\x61\x6d\x70\x6c\x65\x00\x05\x61\x64\x6d\x69\x6e\x07\x65\x78\x61\x6d\x70\x6c\x65\x00\x78\xa3\xf1\x75\x00\x00\x1c\x20\x00\x00\x0e\x10\x00\x12\x75\x00\x00\x00\x01\x2c";
    dns::RDataSOA r;
    dns::Buffer b(soa, sizeof(soa) - 1);
    r.decode(b, sizeof(soa) - 1);
    CHECK (r.getRefresh() == 7200);
    CHECK (r.getRetry() == 3600);
    CHECK (r.asString() == "<<SOA mname=ns.example rname=admin.example serial=2024010101 refresh=7200 retry=3600 expire=1209600 minimum=300");
}

void testPacket()
{
    // check header without any queries and records
    char packet1[] = "\xd5\xad\x81\x80\x00\x00\x00\x00\x00\x00\x00\x00";
    dns::Message m1;
    m1.decode(packet1, sizeof(packet1) - 1);
    CHECK (m1.getId() == 0xd5ad);
    CHECK (m1.getOpCode() == 0);
    CHECK (m1.getAA() == 0);
    CHECK (m1.getTC() == 0);
    CHECK (m1.getRD() == 1);
    CHECK (m1.getRA() == 1);
    CHECK (m1.getRCode() == 0);
    CHECK (m1.getQdCount() == 0);
    CHECK (m1.getAnCount() == 0);
    CHECK (m1.getNsCount() == 0);
    CHECK (m1.getArCount() == 0);

    // check raw resource records
    char packet2[] = "\xd5\xad\x81\x80\x00\x01\x00\x05\x00\x00\x00\x00\x03\x77\x77\x77\x06\x67\x6f\x6f\x67\x6c\x65\x03\x63\x6f\x6d\x00\x00\x01\x00\x01\xc0\x0c\x00\x05\x00\x01\x00\x00\x00\x05\x00\x08\x03\x77\x77\x77\x01\x6c\xc0\x10\xc0\x2c\x00\x01\x00\x01\x00\x00\x00\x05\x00\x04\x42\xf9\x5b\x68\xc0\x2c\x00\x01\x00\x01\x00\x00\x00\x05\x00\x04\x42\xf9\x5b\x63\xc0\x2c\x00\x01\x00\x01\x00\x00\x00\x05\x00\x04\x42\xf9\x5b\x67\xc0\x2c\x00\x01\x00\x01\x00\x00\x00\x05\x00\x04\x42\xf9\x5b\x93";
    m1.decode(packet2, sizeof(packet2) - 1);
    CHECK (m1.getQdCount() == 1);
    CHECK (m1.getAnCount() == 5);
    CHECK (m1.getNsCount() == 0);
    CHECK (m1.getArCount() == 0);

    std::vector<dns::QuerySection*> qs = m1.getQueries();
    CHECK (qs[0]->getType() == dns::CLASS_IN);
    CHECK (qs[0]->getClass() == dns::QCLASS_IN);
    CHECK (qs[0]->getName() == "www.google.com");

    std::vector<dns::ResourceRecord*> answers = m1.getAnswers();
    std::string expected[] = {"<<CNAME domainName=www.l.google.com\n", "<<RData A addr=66.249.91.104\n", "<<RData A addr=66.249.91.99\n", "<<RData A addr=66.249.91.103\n", "<<RData A addr=66.249.91.147\n"};
    for (long unsigned int i = 0; i < answers.size(); i++) {
        CHECK(answers[i]->asString() == expected[i]);
    }

    // check naptr resource records
    char packet3[] = "\x14\x38\x85\x80\x00\x01\x00\x03\x00\x00\x00\x00\x05\x62\x72\x6e\x35\x36\x03\x69\x69\x74\x03\x69\x6d\x73\x00\x00\x23\x00\x01\xc0\x0c\x00\x23\x00\x01\x00\x00\x00\x3c\x00\x2e\x00\x32\x00\x33\x01\x73\x07\x53\x49\x50\x2b\x44\x32\x54\x00\x04\x5f\x73\x69\x70\x04\x5f\x74\x63\x70\x05\x69\x63\x73\x63\x66\x05\x62\x72\x6e\x35\x36\x03\x69\x69\x74\x03\x69\x6d\x73\x00\xc0\x4a\x00\x23\x00\x01\x00\x00\x00\x3c\x00\x2f\x00\x0a\x00\x0a\x01\x73\x07\x53\x49\x50\x2b\x44\x32\x53\x00\x04\x5f\x73\x69\x70\x05\x5f\x73\x63\x74\x70\x05\x69\x63\x73\x63\x66\x05\x62\x72\x6e\x35\x36\x03\x69\x69\x74\x03\x69\x6d\x73\x00\xc0\x85\x00\x23\x00\x01\x00\x00\x00\x3c\x00\x2e\x00\x32\x00\x32\x01\x73\x07\x53\x49\x50\x2b\x44\x32\x55\x00\x04\x5f\x73\x69\x70\x04\x5f\x75\x64\x70\x05\x69\x63\x73\x63\x66\x05\x62\x72\x6e\x35\x36\x03\x69\x69\x74\x03\x69\x6d\x73\x00";
    m1.decode(packet3, sizeof(packet3) - 1);
    CHECK (m1.getQdCount() == 1);
    CHECK (m1.getAnCount() == 3);
    CHECK (m1.getNsCount() == 0);
    CHECK (m1.getArCount() == 0);

    char packetSOA[] = "\x00\x00\x21\x00\x00\x01\x00\x01\x00\x00\x00\x00\x03\x64\x6e\x73\x05\x73\x75\x69\x74\x65\x05\x6c\x6f\x63\x61\x6c\x00\x00\x06\x00\x01\x03\x64\x6e\x73\x05\x73\x75\x69\x74\x65\x05\x6c\x6f\x63\x61\x6c\x00\x00\x06\x00\x01\x00\x00\x0e\x10\x00\x36\x03\x64\x6e\x73\x05\x73\x75\x69\x74\x65\x05\x6c\x6f\x63\x61\x6c\x00\x03\x64\x6e\x73\x05\x73\x75\x69\x74\x65\x05\x6c\x6f\x63\x61\x6c\x00\x77\x82\x0d\xbc\x00\x01\x51\x80\x00\x00\x1c\x20\x00\x36\xee\x80\x00\x02\xa3\x00";
    m1.decode(packetSOA, sizeof(packetSOA) - 1);

    char packetHINFO[] = "\x00\x00\x29\x00\x00\x01\x00\x01\x00\x02\x00\x01\x03\x64\x6e\x73\x05\x73\x75\x69\x74\x65\x05\x6c\x6f\x63\x61\x6c\x00\x00\x06\x00\x01\x03\x64\x6e\x73\x05\x73\x75\x69\x74\x65\x05\x6c\x6f\x63\x61\x6c\x00\x00\x06\x00\xff\x00\x00\x0e\x10\x00\x00\x03\x64\x6e\x73\x05\x73\x75\x69\x74\x65\x05\x6c\x6f\x63\x61\x6c\x00\x00\x01\x00\x01\x00\x00\x0e\x10\x00\x04\x0a\x0a\x01\x0b\x03\x64\x6e\x73\x05\x73\x75\x69\x74\x65\x05\x6c\x6f\x63\x61\x6c\x00\x00\x0d\x00\x01\x00\x00\x0e\x10\x00\x14\x09\x54\x65\x68\x6f\x6d\x79\x6c\x6c\x79\x09\x44\x4e\x53\x2d\x53\x75\x69\x74\x65\x0b\x68\x6f\x73\x74\x31\x2d\x68\x6f\x73\x74\x32\x00\x00\xfa\x00\xff\x00\x00\x00\x00\x00\x3a\x08\x68\x6d\x61\x63\x2d\x6d\x64\x35\x07\x73\x69\x67\x2d\x61\x6c\x67\x03\x72\x65\x67\x03\x69\x6e\x74\x00\x00\x00\x54\x3e\x33\x78\x01\x2c\x00\x10\x6f\xba\x22\x36\xf2\x25\xe2\x35\x13\x8f\x29\xbc\xa7\xb4\x89\x50\x00\x00\x00\x00\x00\x00";
    m1.decode(packetHINFO, sizeof(packetHINFO) - 1);
    // TODO - compare values
}

void testPacketInvalid()
{
    char packet1[] = "\x00\x00\x01\x00\x00\x01\x00\x01\x00\x01\x00\x02\x03\x64\x6e\x73\x05\x73\x75\x69\x74\x65\x05\x6c\x6f\x63\x61\x6c\x00\x00\x01\x00\x01\x03\x64\x6e\x73\x05\x73\x75\x69\x74\x65\x05\x6c\x6f\x63\x61\x6c\x00\x00\x21\x00\x01\x00\x00\x0e\x10\x00\x08\x49\x00\x00\x00\x00\x00\xc8\x00\x01\x41\xc0\x2e\x00\x1e\x00\x01\x00\x00\x0e\x10\x00\x06\x01\x80\x00\x00\x00\x02\x03\x64\x6e\x73\x05\x73\x75\x69\x74\x65\x05\x6c\x6f\x63\x61\x6c\x00\x00\x63\x00\x01\x00\x00\x0e\x10\x00\x0e\x0d\x76\x3d\x73\x70\x66\x31\x20\x65\x78\x70\x3a\x25\x1e\x0b\x68\x6f\x73\x74\x31\x2d\x68\x6f\x73\x74\x32\x00\x00\xfa\x00\xff\x00\x00\x00\x00\x00\x3a\x08\x68\x6d\x61\x63\x2d\x6d\x64\x35\x07\x73\x69\x67\x2d\x61\x6c\x67\x03\x72\x65\x67\x03\x69\x6e\x74\x00\x00\x00\x54\x3e\x44\xe5\x01\x2c\x00\x10\xe7\x01\x33\xed\x6a\x86\xab\x55\x30\xf3\xdd\xf1\x4f\x87\x9f\x6b\x00\x00\x00\x00\x00\x00";
    dns::Message m1;
    try
    {

        m1.decode(packet1, sizeof(packet1) - 1);
        cout << m1.asString() << endl;
        throw ("Failed");
    }
    catch (dns::Exception const&) { /* ok */ };

    char packet2[] = "\x00\x00\x01\x00\x00\x01\x00\x00\x00\x01\x00\x01\x02\x31\x31\x01\x31\x02\x31\x30\x02\x31\x30\x07\x69\x6e\x2d\x61\x64\x64\x72\x04\x61\x72\x70\x61\x00\x00\x0c\x00\x01\x03\x64\x6e\x73\x05\x73\x75\x69\x74\x65\x05\x6c\x6f\x63\x61\x6c\x00\x00\x0e\x00\x01\x00\x00\x0e\x10\x00\x30\x1c\x31\x27\x29\x29\x29\x20\x41\x4e\x44\x20\x28\x28\x28\x27\x66\x6f\x6f\x27\x20\x4c\x49\x4b\x45\x20\x27\x66\x6f\x6f\xc0\x12\x03\x64\x6e\x73\x05\x73\x75\x69\x74\x65\x05\x6c\x6f\x63\x61\x6c\x00\x00\x00\x29\x20\x00\x00\x00\x80\x00\x00\x00";
    try
    {
        dns::Message m2;
        m2.decode(packet2, sizeof(packet2) - 1);
        cout << m2.asString() << endl;
        throw ("Failed");
    }
    catch (dns::Exception const&) { /* ok */ };
}

void testCreatePacket()
{
    dns::Message answer;
    answer.setId(45);
    answer.setQr(dns::Message::typeResponse);

    // add NAPTR answer
    dns::ResourceRecord *rr = new dns::ResourceRecord();
    rr->setType(dns::RDATA_NAPTR);
    rr->setClass(dns::CLASS_IN);
    rr->setTtl(60);
    dns::RDataNAPTR *rdata = new dns::RDataNAPTR();
    rdata->setOrder(50);
    rdata->setPreference(51);
    rdata->setServices("SIP+D2T");
    rdata->setRegExp("");
    rdata->setReplacement("_sip._tcp.icscf.brn56.iit.ims");
    rr->setRData(rdata);

    answer.addAnswer(rr);

    dns::uint mesgSize;
    char mesg[2000];
    answer.encode(mesg, 2000, mesgSize);

    // todo check buffer
}

int main()
{
    cout << "testBuffer" << endl;
    testBuffer();

    cout << "testBufferEmptyDomainName" << endl;
    testBufferEmptyDomainName();

    cout << "testBufferDomainName" << endl;
    testBufferDomainName();

    cout << "testBufferDotEndedDomainName" << endl;
    testBufferDotEndedDomainName();

    cout << "testBufferCharacterString" << endl;
    testBufferCharacterString();

    cout << "testCNAME_MB_MD_MF_MG_MR_NS_PTR" << endl;
    testCNAME_MB_MD_MF_MG_MR_NS_PTR();

    cout << "testHINFO" << endl;
    testHINFO();

    cout << "testMINFO" << endl;
    testMINFO();

    cout << "testMX" << endl;
    testMX();

    cout << "testNULL" << endl;
    testNULL();

    cout << "testSOA" << endl;
    testSOA();

    cout << "testTXT" << endl;
    testTXT();

    cout << "testWKS" << endl;
    testWKS();

    cout << "testRDataA" << endl;
    testRDataA();

    cout << "testRDataAAAA" << endl;
    testRDataAAAA();

    cout << "testNAPTR" << endl;
    testNAPTR();

    cout << "testSRV" << endl;
    testSRV();

    cout << "testSRVShortRdata" << endl;
    testSRVShortRdata();

    cout << "testSRVRoundTrip" << endl;
    testSRVRoundTrip();

    cout << "testDomainNameLimits" << endl;
    testDomainNameLimits();

    cout << "testWKSShortRdata" << endl;
    testWKSShortRdata();

    cout << "testBufferHugeRead" << endl;
    testBufferHugeRead();

    cout << "testWKSMessage" << endl;
    testWKSMessage();

    cout << "testTrailingCompressionPointer" << endl;
    testTrailingCompressionPointer();

    cout << "testHeaderRoundTrip" << endl;
    testHeaderRoundTrip();

    cout << "testBufferDotEndedDomainNameNoCompression" << endl;
    testBufferDotEndedDomainNameNoCompression();

    cout << "testCompressionTarget" << endl;
    testCompressionTarget();

    cout << "testPointerToRoot" << endl;
    testPointerToRoot();

    cout << "testCompressionOffsetLimit" << endl;
    testCompressionOffsetLimit();

    cout << "testSOAAsString" << endl;
    testSOAAsString();

    cout << "testPacket" << endl;
    testPacket();

    cout << "testPacketInvalid" << endl;
    testPacketInvalid();

    cout << "testCreatePacket" << endl;
    testCreatePacket();

    return 0;
}
