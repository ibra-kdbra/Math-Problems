/**
 * Fuzz target for dns::Message::decode / asString / encode.
 *
 * Part of dnslib and distributed under the same University of Illinois/NCSA Open Source License
 * (see LICENSE). Build it with clang and libFuzzer (cmake -DDNSLIB_FUZZER=ON, see README.md), or
 * link it with fuzz_replay.cpp to run a directory of saved inputs as a regression test.
 *
 * Properties checked for every input:
 *  - malformed input is only ever rejected with dns::Exception (no crash, no sanitizer report);
 *  - a decoded message can be printed and encoded again;
 *  - what the library encodes, it can decode, and encoding that again gives the same bytes.
 * The decoded text itself is not compared with the input: a label may contain a '.' byte, which the
 * text form of a name cannot express, so such a name legitimately changes on the first re-encode.
 */

#include <cstdint>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <string>
#include <vector>

#include "exception.h"
#include "message.h"

namespace
{

// encode into a generous buffer; returns false if the library rejects the message
bool encode(dns::Message& message, std::vector<char>& wire)
{
    wire.assign(4 * dns::MAX_MSG_LEN, 0);
    dns::uint size = 0;
    try
    {
        message.encode(wire.data(), wire.size(), size);
    }
    catch (dns::Exception const&)
    {
        return false;
    }
    wire.resize(size);
    return true;
}

[[noreturn]] void fail(const char* what)
{
    fprintf(stderr, "fuzz_decode: %s\n", what);
    abort();
}

} // namespace

extern "C" int LLVMFuzzerTestOneInput(const uint8_t* data, size_t size)
{
    // Message::decode rejects anything longer than a UDP message up front.
    if (size > dns::MAX_MSG_LEN)
        return 0;

    // copy the input so that reading past its end is caught by AddressSanitizer
    std::vector<char> input(data, data + size);

    dns::Message decoded;
    try
    {
        decoded.decode(input.data(), input.size());
    }
    catch (dns::Exception const&)
    {
        return 0;
    }
    (void)decoded.asString();

    // Encoding can legitimately fail, e.g. for a name with an empty label ("a..b" from a label "a.").
    std::vector<char> first;
    if (!encode(decoded, first) || first.size() > dns::MAX_MSG_LEN)
        return 0;

    dns::Message again;
    try
    {
        again.decode(first.data(), first.size());
    }
    catch (dns::Exception const& e)
    {
        fprintf(stderr, "fuzz_decode: %s\n", e.what());
        fail("a message encoded by the library does not decode");
    }
    (void)again.asString();

    std::vector<char> second;
    if (!encode(again, second))
        fail("a message decoded from the library's own output does not encode");
    if (second != first)
        fail("encoding is not stable: decode + encode of encoded bytes changed them");
    return 0;
}
