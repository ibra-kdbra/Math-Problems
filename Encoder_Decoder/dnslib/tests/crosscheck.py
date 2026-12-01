#!/usr/bin/env python3
"""Cross-check dnslib against dnspython (pip install -r tests/requirements.txt).

1. Builds random messages with dnspython (every record type both libraries interpret, random
   labels with special bytes and mixed case, random header bits), decodes them with dnsdump and
   checks that dnslib re-encodes each one to the very same bytes (so names are compressed exactly
   where dnspython compresses them) and prints every record exactly as dnspython does.
2. Starts fakesrv and queries it with dnspython's resolver code over UDP.

usage: crosscheck.py --dnsdump build/dnsdump --fakesrv build/fakesrv [--count N] [--seed S]
CTest runs it as "dnspython_crosscheck" when dnspython is installed.
"""

import argparse
import base64
import datetime
import ipaddress
import random
import re
import socket
import subprocess
import sys

import dns.edns
import dns.flags
import dns.message
import dns.name
import dns.query
import dns.rcode
import dns.rdata
import dns.rdataclass
import dns.rdatatype
import dns.rrset

IN = dns.rdataclass.IN


def random_label(rng):
    """1..20 bytes: mostly letters (in both cases) and digits, sometimes bytes that need escaping."""
    alphabet = b"abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789-_"
    length = rng.randint(1, 20)
    if rng.random() < 0.1:
        return bytes(rng.randrange(256) for _ in range(length))
    return bytes(rng.choice(alphabet) for _ in range(length))


def random_name(rng, pool):
    """Reuses names from the pool (with random letter case) so that compression has work to do."""
    if pool and rng.random() < 0.5:
        base = rng.choice(pool)
        labels = list(base.labels[:-1])
        if labels and rng.random() < 0.5:
            labels = labels[rng.randrange(len(labels)):]
        if rng.random() < 0.5:
            labels = [random_label(rng)] + labels
        labels = [bytes(c ^ 0x20 if rng.random() < 0.2 and 65 <= (c & ~0x20) <= 90 else c for c in label)
                  for label in labels]
    else:
        labels = [random_label(rng) for _ in range(rng.randint(0, 4))]
    while sum(len(label) + 1 for label in labels) + 1 > 255:
        labels.pop()
    name = dns.name.Name(labels + [b""])
    pool.append(name)
    return name


def random_ipv6(rng):
    while True:
        groups = [rng.choice([0, 0, 0, rng.randrange(65536)]) for _ in range(8)]
        packed = b"".join(g.to_bytes(2, "big") for g in groups)
        # dnspython writes ::a.b.c.d for the deprecated IPv4-compatible range; dnslib uses RFC 5952
        if packed[:12] != bytes(12):
            return str(ipaddress.IPv6Address(packed))


def random_string(rng):
    return bytes(rng.randrange(256) if rng.random() < 0.1 else rng.randrange(32, 127)
                 for _ in range(rng.choice([0, 1, 5, 20, 255])))


def random_dnssec(rng, pool, kind):
    """DS, DNSKEY, RRSIG and NSEC records, built from their presentation form."""
    blob = bytes(rng.randrange(256) for _ in range(rng.randint(1, 80)))
    if kind == "DS":
        digest_type, size = rng.choice([(1, 20), (2, 32), (4, 48)])  # dnspython checks the digest length
        digest = bytes(rng.randrange(256) for _ in range(size))
        text = f"{rng.randrange(65536)} {rng.randrange(256)} {digest_type} {digest.hex()}"
    elif kind == "DNSKEY":
        text = f"{rng.randrange(65536)} {rng.randrange(256)} {rng.randrange(256)} {base64.b64encode(blob).decode()}"
    elif kind == "RRSIG":
        def stamp():
            moment = datetime.datetime(1970, 1, 1) + datetime.timedelta(seconds=rng.randrange(2 ** 32))
            return moment.strftime("%Y%m%d%H%M%S")
        covered = rng.choice(["A", "MX", "NS", "SOA", "AAAA", "TYPE4000"])
        text = (f"{covered} {rng.randrange(256)} {rng.randrange(256)} {rng.randrange(2 ** 32)} {stamp()} {stamp()} "
                f"{rng.randrange(65536)} {random_name(rng, pool).to_text()} {base64.b64encode(blob).decode()}")
    else:
        kinds = sorted(rng.sample([1, 2, 5, 6, 15, 16, 28, 33, 46, 47, 48, 255, 1234, 4000, 40000], rng.randint(1, 8)))
        text = random_name(rng, pool).to_text() + " " + " ".join(dns.rdatatype.to_text(k) for k in kinds)
    rdtype = {"DS": 43, "DNSKEY": 48, "RRSIG": 46, "NSEC": 47}[kind]
    return dns.rdata.from_text(IN, rdtype, text)


def random_rdata(rng, pool):
    from dns.rdtypes.ANY import CNAME, HINFO, MX, NS, PTR, SOA, TXT
    from dns.rdtypes.IN import AAAA, NAPTR, SRV, WKS, A

    kind = rng.choice(["A", "AAAA", "NS", "CNAME", "PTR", "MX", "SOA", "TXT", "HINFO", "SRV", "NAPTR", "WKS",
                       "DS", "DNSKEY", "RRSIG", "NSEC", "generic"])
    t = dns.rdatatype
    if kind in ("DS", "DNSKEY", "RRSIG", "NSEC"):
        return random_dnssec(rng, pool, kind)
    if kind == "A":
        return A.A(IN, t.A, str(ipaddress.IPv4Address(rng.randrange(2 ** 32))))
    if kind == "AAAA":
        return AAAA.AAAA(IN, t.AAAA, random_ipv6(rng))
    if kind == "NS":
        return NS.NS(IN, t.NS, random_name(rng, pool))
    if kind == "CNAME":
        return CNAME.CNAME(IN, t.CNAME, random_name(rng, pool))
    if kind == "PTR":
        return PTR.PTR(IN, t.PTR, random_name(rng, pool))
    if kind == "MX":
        return MX.MX(IN, t.MX, rng.randrange(65536), random_name(rng, pool))
    if kind == "SOA":
        return SOA.SOA(IN, t.SOA, random_name(rng, pool), random_name(rng, pool),
                       *(rng.randrange(2 ** 32) for _ in range(5)))
    if kind == "TXT":
        return TXT.TXT(IN, t.TXT, [random_string(rng) for _ in range(rng.randint(1, 3))])
    if kind == "HINFO":
        return HINFO.HINFO(IN, t.HINFO, random_string(rng), random_string(rng))
    if kind == "SRV":
        return SRV.SRV(IN, t.SRV, rng.randrange(65536), rng.randrange(65536), rng.randrange(65536),
                       random_name(rng, pool))
    if kind == "NAPTR":
        return NAPTR.NAPTR(IN, t.NAPTR, rng.randrange(65536), rng.randrange(65536), random_string(rng),
                           random_string(rng), random_string(rng), random_name(rng, pool))
    if kind == "WKS":
        bitmap = bytes(rng.randrange(256) for _ in range(rng.randint(0, 12)))
        return WKS.WKS(IN, t.WKS, str(ipaddress.IPv4Address(rng.randrange(2 ** 32))), rng.randrange(256), bitmap)
    data = bytes(rng.randrange(256) for _ in range(rng.randint(0, 70)))
    return dns.rdata.GenericRdata(IN, rng.choice([65280, 65534, 4000, 1234]), data)


def random_message(rng):
    pool = []
    m = dns.message.Message(id=rng.randrange(65536))
    # any flag bits, any opcode except UPDATE (whose sections dnspython reads differently), a named RCODE
    opcode = rng.choice([op for op in range(16) if op != 5])
    m.flags = rng.randrange(65536) & ~0x780F | opcode << 11 | rng.randrange(11)
    for _ in range(rng.randint(0, 2)):
        m.question.append(dns.rrset.RRset(random_name(rng, pool), IN, rng.choice([1, 15, 28, 255, 65280])))
    for section in (m.answer, m.authority, m.additional):
        for _ in range(rng.randint(0, 4)):
            rd = random_rdata(rng, pool)
            rrset = dns.rrset.RRset(random_name(rng, pool), IN, rd.rdtype)
            rrset.update_ttl(rng.randrange(2 ** 31))
            rrset.add(rd)
            section.append(rrset)
    if rng.random() < 0.3:
        # option codes that dnspython keeps as generic options
        options = [dns.edns.GenericOption(rng.choice([3, 12, 40000, 65001]),
                                          bytes(rng.randrange(256) for _ in range(rng.randint(0, 16))))
                   for _ in range(rng.randint(0, 3))]
        m.use_edns(0, rng.choice([0, dns.flags.DO]), rng.choice([512, 1232, 4096]), options=options)
    return m


def normalise(line):
    """dnspython splits generic hex into 128-character chunks and leaves a space after '\\# 0'."""
    fixed = {"DS": 7, "DNSKEY": 7, "RRSIG": 12}.get(line.split()[3] if len(line.split()) > 3 else "")
    if fixed and len(line.split()) > fixed:
        # dnspython breaks long hex and base64 fields into chunks separated by spaces
        parts = line.split()
        line = " ".join(parts[:fixed] + ["".join(parts[fixed:])])
    line = re.sub(r"\\# (\d+)((?: [0-9a-f]+)*)",
                  lambda mo: "\\# " + mo.group(1) + (" " + mo.group(2).replace(" ", "") if mo.group(2) else ""),
                  line)
    return line.rstrip()


def check_codec(dnsdump, count, seed):
    rng = random.Random(seed)
    messages = []
    for _ in range(count):
        m = random_message(rng)
        messages.append((m, m.to_wire(max_size=65535)))
    stdin = "".join(wire.hex() + "\n" for _, wire in messages)
    out = subprocess.run([dnsdump, "-x", "-e"], input=stdin, capture_output=True, text=True, check=False).stdout
    blocks = out.split("\n\n")

    failures = 0
    for index, (m, wire) in enumerate(messages):
        lines = blocks[index].splitlines() if index < len(blocks) else []
        ours_wire = next((l[len(";; wire "):] for l in lines if l.startswith(";; wire ")), None)
        ours_records = [normalise(l) for l in lines if l and not l.startswith(";;")][len(m.question):]
        # the OPT pseudo record is not part of dnspython's sections: check it separately
        ours_opt = [l for l in ours_records if l.split()[3:4] == ["OPT"]]
        ours_records = [l for l in ours_records if l.split()[3:4] != ["OPT"]]
        # compare with dnspython's own decoding of the bytes: a compressed name takes the letter case of
        # the name its pointer refers to, so the original objects may differ in case
        parsed = dns.message.from_wire(wire, one_rr_per_rrset=True)
        theirs_records = [normalise(rr.to_text(origin=None, relativize=False))
                          for section in (parsed.answer, parsed.authority, parsed.additional) for rr in section]
        header = lines[0] if lines else ""
        problems = []
        if len(ours_opt) != (1 if parsed.edns >= 0 else 0):
            problems.append(f"OPT record: {ours_opt}")
        elif ours_opt:
            names = {3: "NSID", 8: "ECS", 10: "COOKIE", 12: "PADDING"}
            expected = [f". {parsed.ednsflags} CLASS{parsed.payload} OPT"]
            expected += [f"{names.get(o.otype, 'OPTION%d' % o.otype)}={o.to_wire().hex()}" for o in parsed.options]
            if ours_opt[0] != " ".join(expected):
                problems.append(f"OPT record: {ours_opt[0]!r} != {' '.join(expected)!r}")
        if ours_wire != wire.hex():
            problems.append(f"re-encoded bytes differ\n  dnspython {wire.hex()}\n  dnslib    {ours_wire}")
        if ours_records != theirs_records:
            problems.append("record text differs\n  dnspython " + "\n            ".join(theirs_records) +
                            "\n  dnslib    " + "\n            ".join(ours_records))
        if f";; id {m.id}," not in header or f"rcode {dns.rcode.to_text(m.rcode())}," not in header:
            problems.append(f"header line: {header}")
        if problems:
            failures += 1
            if failures <= 5:
                print(f"FAIL message {index}:\n" + "\n".join(problems))
    print(f"{'ok  ' if failures == 0 else 'FAIL'} {count} random dnspython messages: "
          f"same bytes after decode + encode and same text ({failures} wrong)")
    return failures == 0


def check_server(fakesrv):
    server = subprocess.Popen([fakesrv, "-p", "0", "-6", "2001:db8::53"], stdout=subprocess.PIPE, text=True)
    try:
        port = int(server.stdout.readline().rsplit(":", 1)[1])
        ok = True

        def ask(name, rdtype):
            return dns.query.udp(dns.message.make_query(name, rdtype), "127.0.0.1", port=port, timeout=5)

        def expect(what, condition):
            nonlocal ok
            print(f"{'ok  ' if condition else 'FAIL'} fakesrv: {what}")
            ok = ok and condition

        r = ask("www.example.test.", "A")
        expect("A answer parsed by dnspython", r.answer[0].to_text() == "www.example.test. 60 IN A 192.0.2.1"
               and r.flags & dns.flags.AA)
        r = ask("www.example.test.", "AAAA")
        expect("AAAA answer", r.answer[0][0].address == "2001:db8::53")
        r = ask("Mail.Example.Test.", "MX")
        expect("MX answer with the address in ADDITIONAL",
               r.answer[0].to_text() == "Mail.Example.Test. 60 IN MX 10 Mail.Example.Test."
               and r.additional[0].rdtype == dns.rdatatype.A)
        r = ask("nxdomain.example.test.", "A")
        expect("NXDOMAIN with an SOA", r.rcode() == dns.rcode.NXDOMAIN and r.authority[0].rdtype == dns.rdatatype.SOA)
        r = ask("example.test.", "SRV")
        expect("NODATA for other types", r.rcode() == dns.rcode.NOERROR and not r.answer and r.authority)
        r = ask("example.test.", "ANY")
        expect("ANY gives A, AAAA, TXT and MX", sorted(rr.rdtype for rr in r.answer) == [1, 15, 16, 28])

        with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as s:
            s.settimeout(5)
            s.sendto(bytes.fromhex("abcd010000010000000000000561"), ("127.0.0.1", port))
            reply = dns.message.from_wire(s.recv(512))
        expect("FORMERR for a malformed query", reply.id == 0xABCD and reply.rcode() == dns.rcode.FORMERR)
        return ok
    finally:
        server.terminate()
        server.wait()


def main():
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--dnsdump", required=True)
    parser.add_argument("--fakesrv")
    parser.add_argument("--count", type=int, default=3000)
    parser.add_argument("--seed", type=int, default=2026)
    args = parser.parse_args()
    ok = check_codec(args.dnsdump, args.count, args.seed)
    if args.fakesrv:
        ok = check_server(args.fakesrv) and ok
    return 0 if ok else 1


if __name__ == "__main__":
    sys.exit(main())
