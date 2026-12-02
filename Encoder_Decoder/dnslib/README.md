dnslib
======

A small C++20 library that turns DNS messages into plain C++ values and back: the 12-byte header with
every flag, the question section, EDNS(0) and resource records of the types listed below, with name
compression when encoding and loop-proof decompression when decoding. It does no networking itself
(it only cuts and frames messages for TCP); four small programs show it at work: `fakesrv` (a toy DNS
server over UDP and TCP), `dnsq` (send one query and print the answer in the layout of dig),
`dnsdump` (decode messages saved in files) and `dnsbench` (time decoding, encoding and printing).

Standards covered:

* RFC 1035, domain names: message format, name compression, the record types of section 3
* RFC 2782, SRV records; RFC 2915, NAPTR records; RFC 3596, AAAA records
* RFC 3597, unknown record types (kept as opaque bytes, printed as `\# <length> <hex>`)
* RFC 4035, the AD and CD header bits; RFC 2136, empty RDATA in update messages
* RFC 6891 (EDNS(0)) and RFC 3225 (the DO bit): the OPT record with its options, `Message::edns()`
* RFC 4034, the DNSSEC records DS, DNSKEY, RRSIG and NSEC
* RFC 7766, DNS over TCP: the two-byte length prefix (`tcpFrame`, `TcpDeframer`)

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
are bytes before it, and reading always terminates. A single name may follow at most
`kMaxPointerHops` = 128 pointers (a name has at most 127 labels, so well-formed data never needs more),
which bounds the work per name even for a message built as a chain of pointers to pointers. In
addition every label must lie inside the message, the expanded name may not exceed 255 bytes, and the
label types `01` and `10` (retired by RFC 6891) are rejected. Each record's RDATA must have exactly
the length its type needs, and a count that promises more records than the remaining bytes can hold
is rejected before any memory is reserved.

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
| OPT | `OPT{options}`, a list of `EdnsOption{code, data}` (the record's class is the UDP payload size and its TTL the extended RCODE, version and flags: see `Message::edns()`) |
| DS | `DS{keyTag, algorithm, digestType, digest}` |
| DNSKEY | `DNSKEY{flags, protocol, algorithm, publicKey}` |
| RRSIG | `RRSIG{covered, algorithm, labels, originalTtl, expiration, inception, keyTag, signer, signature}` |
| NSEC | `NSEC{next, types}` (the type bitmap of RFC 4034 is written from the sorted list `types`) |
| NULL and any other type | `Opaque{data}`, the raw bytes |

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

EDNS and TCP:

```cpp
dns::Message query = dns::Message::query("example.org", dns::Type::DNSKEY, 7);
dns::Edns edns;
edns.udpSize = 1232;
edns.dnssecOk = true;                       // the DO bit
query.setEdns(edns);                        // adds the OPT record (replacing an earlier one)
std::vector<std::uint8_t> framed = dns::tcpFrame(query.encode());   // length prefix for TCP

dns::TcpDeframer deframer;                  // feed it what recv() delivers, in pieces of any size
deframer.feed(buffer, received);
while (auto message = deframer.next())
    std::cout << dns::Message::decode(*message).toDig();            // the layout of dig
```

`Message::toString()` is a compact dump (one line per record), `Message::toDig()` the layout of dig
(header, flags, OPT pseudo section, sections with tab-separated records). `Message::fullRcode()` combines
the header's RCODE with the extended bits of the OPT record (BADVERS is 16).

`dns::Error` is the only exception the library throws on purpose; `dns::SizeError` (a subclass)
means the encoded message would exceed the size limit, which a UDP server answers by setting TC.

Build and run
-------------

Needs CMake 3.16 or newer and a C++20 compiler (tested with GCC 13 and Clang 18) on Linux or another
POSIX system. From this directory:

    ./build.sh -t                   # configure, build and run the tests: the same as the next four lines
    cmake -S src -B build           # (or: mkdir build && cd build && cmake ../src && make)
    cmake --build build
    ctest --test-dir build --output-on-failure

    ./build/fakesrv -p 5300 -v                          # terminal 1
    ./build/dnsq -p 5300 -t MX www.example.test         # terminal 2
    ./build/dnsdump fuzz/corpus/seed-soa.bin            # decode a saved message
    ./build/dnsbench                                    # time decode, encode and print

`build.sh` is a thin POSIX shell wrapper around CMake: `-d DIR` (build directory), `-j N`, `-t` (run
ctest), `-c` (start from a clean directory), `--asan` (sanitizers), `--fuzz` (libFuzzer, needs clang),
`--release`, `--debug`, `--` (pass the rest to cmake). The programs end up in the build directory under
the names `fakesrv`, `dnsq`, `dnsdump`, `dnsbench`, `unit_tests`, `corpus_replay` and `fuzz_decode`;
`fakecli` (the same program as `dnsq`), `unittests` (`unit_tests`) and `fuzz_replay` (`corpus_replay`)
are links next to them, also available as build targets. `cmake --install build --prefix DIR` installs
the library, the headers and the three programs.

**fakesrv** answers every name: A with `-4` (default 192.0.2.1), AAAA with `-6` (default 2001:db8::1),
TXT with `"served by fakesrv"`, MX with the name itself (and its address in the additional
section), ANY with all four. Other types get an empty answer plus an SOA (NODATA), names whose
first label is `nxdomain` get NXDOMAIN, other opcodes NOTIMP, other classes REFUSED, and undecodable
queries FORMERR. A query with an EDNS OPT record gets one back (version 0 only: others get BADVERS).
Over UDP an answer larger than 512 bytes, or than the size the client offers in EDNS (at most 1232),
is sent truncated with TC set; over TCP, on the same port, answers are not truncated (connections are
served one at a time, with a 5-second idle timeout). Options: `-p PORT` (0 picks a free port and
prints it), `-b ADDRESS` (default 127.0.0.1), `-4`, `-6`, `-t TTL`, `-c COUNT` (exit after COUNT
answers), `-v` (print each query and answer), `--no-tcp`, `-h`.

**dnsq** (also installed as `fakecli`) sends one query and prints the answer like dig:

    $ ./build/dnsq -p 5300 -t MX example.test
    ;; ->>HEADER<<- opcode: QUERY, status: NOERROR, id: 31822
    ;; flags: qr aa rd; QUERY: 1, ANSWER: 1, AUTHORITY: 0, ADDITIONAL: 1

    ;; QUESTION SECTION:
    ;example.test.          IN      MX

    ;; ANSWER SECTION:
    example.test.   60      IN      MX      10 example.test.

    ;; ADDITIONAL SECTION:
    example.test.   60      IN      A       192.0.2.1

    ;; Query time: 0 msec
    ;; SERVER: 127.0.0.1#5300 (UDP)
    ;; WHEN: Tue Dec  1 12:00:00 2026
    ;; MSG SIZE  rcvd: 62

Options: `-s SERVER` (an IPv4 or IPv6 address or a host name; default 127.0.0.1), `-p PORT` (default
5300; real resolvers use 53), `-t TYPE`, `-c CLASS`, `-x ADDRESS` (reverse lookup: a PTR query for an
IPv4 or IPv6 address), `-w SECONDS`, `-n` (clear RD), `-T` (TCP), `-U` (no retry over TCP when the
UDP answer is truncated), `-b SIZE` (EDNS with that UDP payload size), `-D` (the DO bit), `-S` (only the
data of the answer records), `-C` (the compact form of `Message::toString()`), `-h`. It works against a
real resolver: `dnsq -s 9.9.9.9 -p 53 -D -t DNSKEY .`.

**dnsdump** `[-x] [-e] [-d] [FILE...]` prints messages from binary files, or from hex lines with `-x`
(also from standard input); `-e` adds the message as the library encodes it again, `-d` prints in the
layout of dig.

Tests
-----

`ctest --test-dir build` runs:

* `unit_tests` (also `unittests`): names and escapes, the reader's bounds checks, pointer chains
  and their limit, compression (suffixes only, case folding, the 14-bit offset limit, hundreds of
  names sharing suffixes), every header bit with every opcode and RCODE, each record type including
  DNSSEC (the RFC 4034 examples) and EDNS, TCP framing in pieces of every size, messages produced by
  dnspython (re-encoded to the same bytes, cut short at every length), and fakesrv's answers
  (including EDNS, BADVERS and truncation);
* `fuzz_corpus`: `corpus_replay` (also `fuzz_replay`) over every file in `fuzz/corpus/` with the
  fuzzing property: an input is either rejected with `dns::Error`, or it prints, encodes, decodes again
  and re-encodes to identical bytes;
* `udp_server`: starts `fakesrv` on a free port and queries it with `dnsq` over UDP and TCP, in dig
  layout, compact and short forms, with EDNS and through the `fakecli` name;
* `dnspython_crosscheck` (only when dnspython is installed: `pip install -r tests/requirements.txt`
  before running cmake): 3000 random messages built by dnspython (every record type including
  DS, DNSKEY, RRSIG, NSEC, and EDNS with options) must re-encode to the same bytes and print the same
  records, and dnspython queries `fakesrv`.

Sanitizers (AddressSanitizer and UndefinedBehaviorSanitizer):

    ./build.sh -d build-asan --asan -t

Coverage-guided fuzzing with libFuzzer (clang); new inputs go to a scratch copy of the corpus:

    ./build.sh -d build-fuzz --fuzz
    cp -r fuzz/corpus /tmp/dnslib-corpus
    build-fuzz/fuzz_decode -max_len=512 -max_total_time=300 /tmp/dnslib-corpus

`python3 fuzz/make_corpus.py` regenerates the corpus (seeds encoded by dnspython plus hand-made
hostile messages: pointer loops and chains, forward pointers, a 257-byte name, short WKS and SRV data,
malformed NSEC bitmaps and EDNS options, a label containing a dot). `valgrind --leak-check=full
build/unit_tests` and `cppcheck --enable=warning --std=c++20 -I src src/dns/*.cpp` are clean as well.

Performance
-----------

`build/dnsbench` times decoding, encoding and printing of two messages (a 406-byte response with 8
answer, 4 authority and 3 additional records, and a 737-byte one whose records carry long names that
share suffixes); `-c N` runs a fixed number of iterations for profilers. The decoder writes a name
straight into its text form (no list of labels), the encoder parses a name into a fixed buffer and finds
compression targets in a hash table verified against the bytes already written, and names made of plain
characters take a fast path through the printer. Nanoseconds per message, best of 7 rounds of CPU time:

| Message | Step | Before | After |
| --- | --- | --- | --- |
| response, 406 bytes | decode | 6316 | 2591 |
| | encode | 7324 | 3252 |
| | print | 10147 | 4904 |
| long names, 737 bytes | decode | 33922 | 11901 |
| | encode | 45216 | 17636 |
| | print | 51872 | 12852 |

Source layout
-------------

| Path | Contents |
| --- | --- |
| `build.sh` | wrapper around the CMake build |
| `src/dns/` | the library: `types` (registries and mnemonics), `name` (text form and escapes), `wire` (reader and writer, compression), `rdata` (record layouts), `message` (messages, EDNS, dig layout), `tcp` (framing) |
| `src/tools/` | `fakesrv` (with its answering rules in `responder.cpp`), `dnsq`, `dnsdump`, `dnsbench` |
| `tests/` | unit tests, the UDP/TCP smoke test, the dnspython cross-check |
| `fuzz/` | the libFuzzer target, the round-trip property, `corpus_replay`, the corpus and its generator |

Limitations
-----------

* No zone transfers (the types AXFR and IXFR are only names), no zone-file parser, no DNSSEC
  validation, no TSIG; record types the library does not interpret (CAA, SVCB, HTTPS, ...) are
  carried as opaque bytes and printed in the generic form of RFC 3597.
* `fakesrv` and `dnsq` use a single thread and blocking sockets (`fakesrv` listens on an IPv4
  address); `fakesrv` is a demonstration, not a name server.
