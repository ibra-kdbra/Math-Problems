#!/usr/bin/env python3
"""Write the dnslib fuzz seed corpus and regression inputs to fuzz/corpus/.

Seeds are well-formed messages encoded with dnspython (pip install dnspython), one per record type
dnslib understands. Files named regress-*.bin are hand-made malformed messages that crashed or were
mis-decoded by earlier versions; fuzz_replay (CTest test "fuzz_corpus") runs all of them.

usage: python3 fuzz/make_corpus.py
"""

import pathlib
import struct

import dns.flags
import dns.message
import dns.rcode
import dns.rrset

OUT = pathlib.Path(__file__).resolve().parent / "corpus"


def response(qname, qtype, answers, rcode=None, msg_id=0x1234):
    query = dns.message.make_query(qname, qtype)
    query.id = msg_id
    msg = dns.message.make_response(query)
    for owner, rtype, rdata in answers:
        msg.answer.append(dns.rrset.from_text(owner, 300, "IN", rtype, rdata))
    if rcode is not None:
        msg.set_rcode(rcode)
    return msg.to_wire()


def header(qd=0, an=0, ns=0, ar=0, flags=0x8180, msg_id=0x1234):
    return struct.pack(">HHHHHH", msg_id, flags, qd, an, ns, ar)


def name(text):
    wire = b""
    for label in text.split("."):
        wire += bytes([len(label)]) + label.encode()
    return wire + b"\x00"


def rr(owner_wire, rtype, rdata):
    return owner_wire + struct.pack(">HHIH", rtype, 1, 300, len(rdata)) + rdata


SEEDS = {
    "seed-a.bin": response("www.example.com.", "A", [("www.example.com.", "A", "192.0.2.1")]),
    "seed-aaaa.bin": response("www.example.com.", "AAAA", [("www.example.com.", "AAAA", "2001:db8::1")]),
    "seed-cname-trailing-pointer.bin": response("www.example.com.", "CNAME",
                                                [("www.example.com.", "CNAME", "example.com.")]),
    "seed-mx.bin": response("example.com.", "MX", [("example.com.", "MX", "10 mail.example.com.")]),
    "seed-ns.bin": response("example.com.", "NS", [("example.com.", "NS", "ns1.example.com.")]),
    "seed-ptr.bin": response("1.2.0.192.in-addr.arpa.", "PTR",
                             [("1.2.0.192.in-addr.arpa.", "PTR", "host.example.com.")]),
    "seed-soa.bin": response("example.com.", "SOA", [
        ("example.com.", "SOA", "ns.example.com. admin.example.com. 2024010101 7200 3600 1209600 300")]),
    "seed-txt.bin": response("example.com.", "TXT", [("example.com.", "TXT", '"v=spf1 -all" "second"')]),
    "seed-hinfo.bin": response("host.example.", "HINFO", [("host.example.", "HINFO", '"x86_64" "Linux"')]),
    # dnspython has no text form for MINFO, so its RDATA is given in the generic RFC 3597 form
    "seed-minfo.bin": response("list.example.", "MINFO", [("list.example.", "MINFO", r"\# {} {}".format(
        len(name("owner.example") + name("errors.example")),
        (name("owner.example") + name("errors.example")).hex()))]),
    "seed-srv.bin": response("_xmpp-server._tcp.example.com.", "SRV",
                             [("_xmpp-server._tcp.example.com.", "SRV", "20 0 5269 xmpp.example.com.")]),
    "seed-naptr.bin": response("example.com.", "NAPTR",
                               [("example.com.", "NAPTR", '100 10 "s" "SIP+D2U" "" _sip._udp.example.com.')]),
    "seed-wks.bin": response("host.example.", "WKS", [("host.example.", "WKS", "1.2.3.4 6 21 22 25 80")]),
    "seed-unknown-type.bin": response("example.com.", "TYPE65280", [("example.com.", "TYPE65280", r"\# 3 abcdef")]),
    "seed-nxdomain.bin": response("nope.example.", "A", [], rcode=dns.rcode.NXDOMAIN),
    # WKS RDATA of 1 byte: decoded as A before, and a size - 5 underflow once mapped to WKS
    "regress-wks-short-rdata.bin": header(an=1) + rr(name("a"), 11, b"\x01"),
    # SRV RDATA of 6 bytes (no target): crashed in RDataSRV::decode
    "regress-srv-short-rdata.bin": header(an=1) + rr(name("a"), 33, b"\x00\x01\x00\x02\x13\xc4"),
    # 255-character name (257 wire bytes): wrote past a 256-byte stack buffer when re-encoded
    "regress-name-255.bin": header(qd=1) + name(".".join(["a" * 63] * 4)) + b"\x00\x01\x00\x01",
    # message whose last two bytes are a compression pointer: rejected before
    "regress-trailing-pointer.bin": header(qd=1, an=1) + name("www.example.com")
                                    + b"\x00\x05\x00\x01" + b"\xc0\x0c\x00\x05\x00\x01\x00\x00\x0e\x10\x00\x02\xc0\x10",
    # compression pointer to itself
    "regress-pointer-loop.bin": header(qd=1) + b"\xc0\x0c\x00\x01\x00\x01",
    # NS answer whose name is "ns0" plus a pointer to a zero byte (the root): decoded as "ns0." before
    "regress-pointer-to-root.bin": header(qd=1, an=1) + name("example.com") + b"\x00\x02\x00\x01"
                                   + b"\xc0\x0c\x00\x02\x00\x01\x00\x00\x01\x2c\x00\x06\x03ns0\xc0\x18",
    # label "co." contains a dot byte, which the text form cannot express
    "regress-dot-in-label.bin": header(qd=1) + b"\x03www\x07example\x03co.\x00\x00\x05\x00\x01",
    # NXDOMAIN with every header bit set (RCODE and Z were not decoded)
    "regress-header-bits.bin": header(flags=0xFFF3),
}


def main():
    OUT.mkdir(exist_ok=True)
    for filename, wire in SEEDS.items():
        (OUT / filename).write_bytes(wire)
    print(f"wrote {len(SEEDS)} files to {OUT}")


if __name__ == "__main__":
    main()
