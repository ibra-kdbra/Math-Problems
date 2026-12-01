// SPDX-License-Identifier: MIT
#include "roundtrip.h"

#include <algorithm>
#include <cctype>
#include <vector>

#include "dns/error.h"
#include "dns/message.h"

namespace dnsfuzz {
namespace {

std::string lowered(std::string text)
{
    std::transform(text.begin(), text.end(), text.begin(),
                   [](unsigned char c) { return static_cast<char>(std::tolower(c)); });
    return text;
}

}  // namespace

Verdict checkRoundTrip(const std::uint8_t* data, std::size_t size)
{
    Verdict verdict;
    dns::Message first;
    try {
        first = dns::Message::decode(data, size);
    } catch (const dns::Error& e) {
        verdict.reason = e.what();
        return verdict;
    }
    verdict.accepted = true;
    const std::string firstText = first.toString();

    std::vector<std::uint8_t> wire;
    try {
        wire = first.encode();
    } catch (const dns::SizeError&) {
        // Uncompressed SRV/NAPTR targets can make a re-encoded message larger than the input; only a
        // big input can grow beyond 65535 bytes that way.
        if (size < 4096)
            verdict.failure = "a small decoded message does not fit into 65535 bytes when encoded";
        return verdict;
    } catch (const dns::Error& e) {
        verdict.failure = std::string("a decoded message cannot be encoded: ") + e.what();
        return verdict;
    }

    dns::Message second;
    try {
        second = dns::Message::decode(wire);
    } catch (const dns::Error& e) {
        verdict.failure = std::string("the library rejects its own output: ") + e.what();
        return verdict;
    }
    if (second.encode() != wire)
        verdict.failure = "encoding is not stable: decode(encode(m)) encodes to different bytes";
    else if (lowered(second.toString()) != lowered(firstText))
        verdict.failure = "the re-decoded message differs from the original:\n" + firstText + "---\n" +
                          second.toString();
    return verdict;
}

}  // namespace dnsfuzz
