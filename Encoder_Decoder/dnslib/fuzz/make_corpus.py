#!/usr/bin/env python3
"""Regenerate the fuzzing corpus in fuzz/corpus/ (needs dnspython: pip install -r tests/requirements.txt).

seed-*.bin     well-formed messages encoded by dnspython, one per record type dnslib interprets,
               plus a few with unusual but legal features (EDNS, update-style empty RDATA).
regress-*.bin  hand-made hostile or borderline messages: compression loops, pointers to the root,
               names one byte over the limit, RDATA too short for its type, every header bit set.

CTest replays every file with corpus_replay ("fuzz_corpus" test); libFuzzer uses them as seeds.
usage: python3 fuzz/make_corpus.py
"""

import pathlib
import struct

import dns.edns
import dns.flags
import dns.message
import dns.rcode
import dns.rrset

CORPUS = pathlib.Path(__file__).resolve().parent / "corpus"


def answer(qname, qtype, records, rcode=None, ident=0x1234):
    """A response to `qname qtype` with (owner, type, rdata-text) records in the answer section."""
    query = dns.message.make_query(qname, qtype)
    query.id = ident
    response = dns.message.make_response(query)
    for owner, rtype, text in records:
        response.answer.append(dns.rrset.from_text(owner, 300, "IN", rtype, text))
    if rcode is not None:
        response.set_rcode(rcode)
    return response.to_wire()


def header(flags=0x8180, qd=0, an=0, ns=0, ar=0, ident=0x1234):
    return struct.pack("!6H", ident, flags, qd, an, ns, ar)


def wire_name(text):
    """Uncompressed wire form of a dotted name ("" is the root)."""
    out = b"".join(bytes([len(label)]) + label.encode() for label in text.split(".") if label)
    return out + b"\0"


def record(owner, rtype, rdata, rclass=1, ttl=300):
    return owner + struct.pack("!HHIH", rtype, rclass, ttl, len(rdata)) + rdata


def generic(rdata):
    """RFC 3597 text for RDATA dnspython has no presentation format for."""
    return r"\# %d %s" % (len(rdata), rdata.hex())


def pointer_chain(answers):
    """A question "x." and `answers` records, each named by a pointer to the previous one's name."""
    message = header(qd=1, an=answers) + wire_name("x") + b"\x00\x01\x00\x01"
    previous = 12
    for _ in range(answers):
        here = len(message)
        message += struct.pack("!H", 0xC000 | previous) + struct.pack("!HHIH", 1, 1, 60, 4) + b"\x7f\x00\x00\x01"
        previous = here
    return message


def build():
    files = {
        "seed-a.bin": answer("www.example.com.", "A", [("www.example.com.", "A", "192.0.2.1")]),
        "seed-aaaa.bin": answer("www.example.com.", "AAAA", [("www.example.com.", "AAAA", "2001:db8::1")]),
        # the CNAME's RDATA is nothing but a compression pointer, the last two bytes of the message
        "seed-cname-trailing-pointer.bin": answer("www.example.com.", "CNAME",
                                                  [("www.example.com.", "CNAME", "example.com.")]),
        "seed-mx.bin": answer("example.com.", "MX", [("example.com.", "MX", "10 mail.example.com.")]),
        "seed-ns.bin": answer("example.com.", "NS", [("example.com.", "NS", "ns1.example.com.")]),
        "seed-ptr.bin": answer("1.2.0.192.in-addr.arpa.", "PTR",
                               [("1.2.0.192.in-addr.arpa.", "PTR", "host.example.com.")]),
        "seed-soa.bin": answer("example.com.", "SOA", [
            ("example.com.", "SOA", "ns.example.com. admin.example.com. 2024010101 7200 3600 1209600 300")]),
        "seed-txt.bin": answer("example.com.", "TXT", [("example.com.", "TXT", '"v=spf1 -all" "second"')]),
        "seed-hinfo.bin": answer("host.example.", "HINFO", [("host.example.", "HINFO", '"x86_64" "Linux"')]),
        "seed-minfo.bin": answer("list.example.", "MINFO", [
            ("list.example.", "MINFO", generic(wire_name("owner.example") + wire_name("errors.example")))]),
        "seed-srv.bin": answer("_xmpp-server._tcp.example.com.", "SRV",
                               [("_xmpp-server._tcp.example.com.", "SRV", "20 0 5269 xmpp.example.com.")]),
        "seed-naptr.bin": answer("example.com.", "NAPTR",
                                 [("example.com.", "NAPTR", '100 10 "s" "SIP+D2U" "" _sip._udp.example.com.')]),
        "seed-wks.bin": answer("host.example.", "WKS", [("host.example.", "WKS", "1.2.3.4 6 21 22 25 80")]),
        "seed-unknown-type.bin": answer("example.com.", "TYPE65280",
                                        [("example.com.", "TYPE65280", r"\# 3 abcdef")]),
        "seed-nxdomain.bin": answer("nope.example.", "A", [], rcode=dns.rcode.NXDOMAIN),
        "seed-edns-query.bin": dns.message.make_query("example.com.", "AAAA", use_edns=0, payload=1232,
                                                      id=0x4242).to_wire(),
        # EDNS with options and the DO bit, and the DNSSEC record types of RFC 4034
        "seed-edns-options.bin": dns.message.make_query(
            "example.com.", "A", use_edns=0, ednsflags=dns.flags.DO, payload=4096, id=0x4343,
            options=[dns.edns.GenericOption(3, b""), dns.edns.GenericOption(65001, b"\x01\x02\x03")]).to_wire(),
        "seed-dnskey.bin": answer("example.com.", "DNSKEY", [
            ("example.com.", "DNSKEY", "256 3 5 AQOeiiR0GOMYkDshWoSKz9XzfwJr1AYtsmx3TGkJaNXVbfi/2pHm822aJ5iI9BMzNXx"
             "eYCmZDRD99WYwYqUSdjMmmAphXdvxegXd/M5+X7OrzKBaMbCVdFLUUh6DhweJBjEVv5f2wwjM9XzcnOf+EPbtG9DMBmADjFDc2w/"
             "rljwvFw==")]),
        "seed-ds.bin": answer("dskey.example.com.", "DS", [
            ("dskey.example.com.", "DS", "60485 5 1 2BB183AF5F22588179A53B0A98631FAD1A292118")]),
        "seed-rrsig.bin": answer("host.example.com.", "RRSIG", [
            ("host.example.com.", "RRSIG", "A 5 3 86400 20030322173103 20030220173103 2642 example.com. "
             "oJB1W6WNGv+ldvQ3WDG0MQkg5IEhjRip8WTrPYGv07h108dUKGMeDPKijVCHX3DDKdfb+v6oB9wfuh3DTJXUAfI/M0zmO/zz8bW0Rz"
             "nl8O3tGNazPwQKkRN20XPXV6nwwfoXmJQbsLNrLfkGJ5D6fwFm8nN+6pBzeDQfsS3Ap3o=")]),
        "seed-nsec.bin": answer("alfa.example.com.", "NSEC", [
            ("alfa.example.com.", "NSEC", "host.example.com. A MX RRSIG NSEC TYPE1234")]),
        # RFC 2136 "delete an RRset": class ANY and empty RDATA, here for an NS record
        "seed-update-empty-rdata.bin": header(flags=0x2800, an=1)
                                       + record(wire_name("example.com"), 2, b"", rclass=255, ttl=0),

        # WKS needs at least an address and a protocol byte; this RDATA has one byte
        "regress-wks-short-rdata.bin": header(an=1) + record(wire_name("a"), 11, b"\x01"),
        # SRV with priority, weight and port but no target name
        "regress-srv-short-rdata.bin": header(an=1) + record(wire_name("a"), 33, b"\x00\x01\x00\x02\x13\xc4"),
        # four 63-byte labels: 257 bytes on the wire, two more than RFC 1035 allows
        "regress-name-255.bin": header(qd=1) + wire_name(".".join(["a" * 63] * 4)) + b"\x00\x01\x00\x01",
        # the message ends with the compression pointer of a CNAME target
        "regress-trailing-pointer.bin": header(qd=1, an=1) + wire_name("www.example.com") + b"\x00\x05\x00\x01"
                                        + b"\xc0\x0c" + struct.pack("!HHIH", 5, 1, 3600, 2) + b"\xc0\x10",
        # a question name that is a pointer to itself
        "regress-pointer-loop.bin": header(qd=1) + b"\xc0\x0c\x00\x01\x00\x01",
        # an NS target "ns0" followed by a pointer to the zero byte that ends "example.com"
        "regress-pointer-to-root.bin": header(qd=1, an=1) + wire_name("example.com") + b"\x00\x02\x00\x01"
                                       + b"\xc0\x0c" + struct.pack("!HHIH", 2, 1, 300, 6) + b"\x03ns0\xc0\x18",
        # the label "co." contains a dot, which the text form writes as "co\."
        "regress-dot-in-label.bin": header(qd=1) + b"\x03www\x07example\x03co.\x00\x00\x05\x00\x01",
        # QR, opcode 15, AA, TC, RD, RA, Z, AD, CD and RCODE 3 all at once
        "regress-header-bits.bin": header(flags=0xFFF3),
        # a pointer that jumps forward, to a name later in the message
        "regress-forward-pointer.bin": header(qd=2) + b"\xc0\x12\x00\x01\x00\x01" + wire_name("example")
                                       + b"\x00\x01\x00\x01",
        # label length bytes 0x40 and 0x80 are the retired extended label types
        "regress-reserved-label-type.bin": header(qd=1) + b"\x41a\x00\x00\x01\x00\x01",
        # an answer whose name is a chain of 129 pointers, one more than a name may follow
        "regress-pointer-chain.bin": pointer_chain(129),
        # NSEC type bitmaps with windows out of order and with an empty block
        "regress-nsec-window-order.bin": header(an=1) + record(wire_name("a"), 47,
                                                               b"\x00" + b"\x00\x01\x40" + b"\x00\x01\x40"),
        "regress-nsec-empty-block.bin": header(an=1) + record(wire_name("a"), 47, b"\x00" + b"\x00\x00"),
        # an EDNS option that claims more data than the OPT record holds
        "regress-opt-short-option.bin": header(ar=1) + record(b"\x00", 41, b"\x00\x0a\x00\x08\x01\x02", rclass=4096, ttl=0),
        # one byte after the last record
        "regress-trailing-byte.bin": header(qd=1) + wire_name("example") + b"\x00\x01\x00\x01\x00",
    }
    return files


def main():
    CORPUS.mkdir(exist_ok=True)
    files = build()
    for name, data in files.items():
        (CORPUS / name).write_bytes(data)
    print(f"wrote {len(files)} files to {CORPUS}")


if __name__ == "__main__":
    main()
