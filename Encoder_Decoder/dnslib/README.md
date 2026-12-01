dnslib
======

A small C++20 library that turns DNS messages into plain C++ values and back: the 12-byte header with
every flag, the question section and resource records of the types listed below, with name
compression when encoding and loop-proof decompression when decoding. It does no networking itself;
three small programs show it at work: `fakesrv` (a toy DNS server over UDP), `dnsq` (send one query
and print the answer) and `dnsdump` (decode messages saved in files).

Standards covered:

* RFC 1035, domain names: message format, name compression, the record types of section 3
* RFC 2782, SRV records; RFC 2915, NAPTR records; RFC 3596, AAAA records
* RFC 3597, unknown record types (kept as opaque bytes, printed as `\# <length> <hex>`)
* RFC 4035, the AD and CD header bits; RFC 2136, empty RDATA in update messages

The wire format
---------------

A message is a header, then four sections: questions, answers, authority records and additional
records. All integers are big-endian.

```
 header (12 bytes)   ID | flags | QDCOUNT | ANCOUNT | NSCOUNT | ARCOUNT
 flags word          bit 15: QR   14-11: OPCODE   10: AA   9: TC   8: RD   7: RA
                     6: Z   5: AD   4: CD   3-0: RCODE
 question            NAME  TYPE(16)  CLASS(16)
 resource record     NAME  TYPE(16)  CLASS(16)  TTL(32)  RDLENGTH(16)  RDATA
```

**Names.** A name is a sequence of labels, each a length byte $\ell \in [1, 63]$ followed by $\ell$
bytes, ended by a zero byte (the root). The whole name may take at most 255 bytes:

$$
\sum_{i=1}^{k} (1 + \ell_i) + 1 \le 255,
$$

which is 253 characters of text such as `www.example.com`.

**Compression.** A length byte whose top two bits are `11` starts a two-byte *pointer*: the other 14
bits give the offset, from the start of the message, where the rest of the name is written,

$$
\text{offset} = 256\,(b_0 \bmod 64) + b_1 , \qquad 0 \le \text{offset} < 2^{14} = 16384 .
$$

The encoder keeps a table from every name suffix it has written (compared without regard to letter
case) to the offset where that suffix starts. For a name $l_1.l_2.\dots.l_k$ it looks up the
suffixes $l_i.\dots.l_k$ for $i = 1, \dots, k$; the first one found becomes a pointer and ends the
name; every suffix written in full is added to the table if it starts below offset 16384. Only
whole suffixes are ever shared, so `abc.com` is never written as a pointer into `abc.com.org`.
Names inside NS, CNAME, PTR, MX, SOA, MINFO, MB, MD, MF, MG and MR records are compressed; names in
SRV and NAPTR records are not (RFC 2782 and RFC 3597, section 4 forbid it), and they are not used as
pointer targets either. These are the same choices dnspython makes, so both produce identical
bytes for the same message (the cross-check below tests this on thousands of random messages).

**Safe decompression.** Hostile input can contain pointers that point to themselves or chase each
other forever. The decoder accepts a pointer only if it points *strictly backwards*: below the start
of the name and below the previous pointer target. The targets then form a strictly decreasing
sequence of offsets $t_1 > t_2 > \dots \ge 0$, so a name can follow at most as many pointers as there
are bytes before it, and reading always terminates. In addition every label must lie inside the
message, the expanded name may not exceed 255 bytes, and the label types `01` and `10` (retired by
RFC 6891) are rejected. Each record's RDATA must have exactly the length its type needs.

Record types
------------

| Type | RDATA fields (`dns::rdata::...`) |
| --- | --- |
| A, AAAA | `A{address}`, `AAAA{address}` (class IN) |
| NS, CNAME, PTR, MB, MD, MF, MG, MR | `Domain{name}` |
| MX | `MX{preference, exchange}` |
| SOA | `SOA{mname, rname, serial, refresh, retry, expire, minimum}` |
| TXT | `TXT{strings}` (one or more character-strings) |
| HINFO | `HINFO{cpu, os}` |
| MINFO | `MINFO{rmailbx, emailbx}` |
| WKS | `WKS{address, protocol, bitmap}` with `ports()` / `setPorts()` (class IN) |
| SRV | `SRV{priority, weight, port, target}` (class IN) |
| NAPTR | `NAPTR{order, preference, flags, services, regexp, replacement}` (class IN) |
| NULL, OPT and any other type | `Opaque{data}`, the raw bytes |

A record's data is a `std::variant` of these structs. Names are text: `"www.example.com"`, with
one optional trailing dot and `""` or `"."` for the root. Bytes that mean something in text are
escaped as in master files: `\.` is a dot inside a label, `\\` a backslash, `\DDD` any byte.

Using the library
-----------------

```cpp
#include "dns/dns.h"

// a response with one MX record
dns::Message reply = dns::Message::responseTo(dns::Message::query("example.org", dns::Type::MX, 42));
reply.answers.push_back({"example.org", dns::Type::MX, dns::Class::IN, 3600,
                         dns::rdata::MX{10, "mail.example.org"}});
std::vector<std::uint8_t> wire = reply.encode(512);   // throws dns::SizeError above 512 bytes

dns::Message back = dns::Message::decode(wire);       // throws dns::Error on malformed input
for (const dns::Record& rr : back.answers)
    std::cout << rr.toString() << "\n";               // example.org. 3600 IN MX 10 mail.example.org.
```

`dns::Error` is the only exception the library throws on purpose; `dns::SizeError` (a subclass)
means the encoded message would exceed the size limit, which a UDP server answers by setting TC.

Build and run
-------------

Needs CMake 3.16 or newer and a C++20 compiler (tested with GCC 13 and Clang 18). From this directory:

    cmake -S src -B build
    cmake --build build
    ./build/fakesrv -p 5300 -v                          # terminal 1
    ./build/dnsq -p 5300 -t MX www.example.test         # terminal 2
    ./build/dnsdump fuzz/corpus/seed-soa.bin            # decode a saved message

`fakesrv` answers every name: A with `-4` (default 192.0.2.1), AAAA with `-6` (default 2001:db8::1),
TXT with `"served by fakesrv"`, MX with the name itself (and its address in the additional
section), ANY with all four. Other types get an empty answer plus an SOA (NODATA), names whose
first label is `nxdomain` get NXDOMAIN, other opcodes NOTIMP, other classes REFUSED, and undecodable
queries FORMERR. Answers over 512 bytes are sent truncated with TC set. Options: `-p PORT` (0 picks a
free port and prints it), `-b ADDRESS` (default 127.0.0.1), `-t TTL`, `-c COUNT` (exit after COUNT
answers), `-v` (print each query and answer).

`dnsq [-s SERVER] [-p PORT] [-t TYPE] [-w SECONDS] [-n] NAME` sends one query (RD set unless `-n`)
and prints the answer; it also works against a real resolver with `-s 9.9.9.9 -p 53`.
`dnsdump [-x] [-e] FILE...` prints messages from binary files, or from hex lines with `-x`; `-e`
adds the message as the library encodes it again.

Tests
-----

`ctest --test-dir build` runs:

* `unit_tests`: names and escapes, the reader's bounds checks, compression (suffixes only, case
  folding, the 14-bit offset limit), every header bit with every opcode and RCODE, each record
  type, messages produced by dnspython (re-encoded to the same bytes, cut short at every length),
  and fakesrv's answers;
* `fuzz_corpus`: `corpus_replay` over every file in `fuzz/corpus/` with the fuzzing property: an
  input is either rejected with `dns::Error`, or it prints, encodes, decodes again and re-encodes to
  identical bytes;
* `udp_server`: starts `fakesrv` on a free port and queries it with `dnsq`;
* `dnspython_crosscheck` (only when dnspython is installed: `pip install -r tests/requirements.txt`
  before running cmake): 3000 random messages built by dnspython must re-encode to the same bytes
  and print the same records, and dnspython queries `fakesrv`.

Sanitizers (AddressSanitizer and UndefinedBehaviorSanitizer):

    cmake -S src -B build-asan -DDNSLIB_SANITIZERS=ON
    cmake --build build-asan
    ctest --test-dir build-asan

Coverage-guided fuzzing with libFuzzer (clang); new inputs go to a scratch copy of the corpus:

    cmake -S src -B build-fuzz -DCMAKE_CXX_COMPILER=clang++ -DDNSLIB_FUZZER=ON
    cmake --build build-fuzz
    cp -r fuzz/corpus /tmp/dnslib-corpus
    build-fuzz/fuzz_decode -max_len=512 -max_total_time=300 /tmp/dnslib-corpus

`python3 fuzz/make_corpus.py` regenerates the corpus (seeds encoded by dnspython plus hand-made
hostile messages: pointer loops, forward pointers, a 257-byte name, short WKS and SRV data, a label
containing a dot). `valgrind --leak-check=full build/unit_tests` and
`cppcheck --enable=warning --std=c++20 -I src src/dns/*.cpp` are clean as well.

Source layout
-------------

| Path | Contents |
| --- | --- |
| `src/dns/` | the library: `types` (registries and mnemonics), `name` (text form and escapes), `wire` (reader and writer, compression), `rdata` (record layouts), `message` |
| `src/tools/` | `fakesrv` (with its answering rules in `responder.cpp`), `dnsq`, `dnsdump` |
| `tests/` | unit tests, the UDP smoke test, the dnspython cross-check |
| `fuzz/` | the libFuzzer target, the round-trip property, `corpus_replay`, the corpus and its generator |

Limitations
-----------

* UDP-sized messages only: no TCP length framing, no zone transfers, no zone-file parser.
* DNSSEC, EDNS options and the many newer record types are carried as opaque bytes; EDNS is not
  interpreted (the OPT record's class is the UDP payload size, as on the wire).
* `fakesrv` and `dnsq` use IPv4 sockets and a single thread; `fakesrv` is a demonstration, not a
  name server.
