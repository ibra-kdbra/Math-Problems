// SPDX-License-Identifier: MIT
// What fakesrv answers, separated from the socket code so that the unit tests can call it directly.
#pragma once

#include <cstddef>
#include <cstdint>
#include <optional>
#include <vector>

#include "dns/message.h"

namespace fakesrv {

struct Config {
    dns::IPv4 ipv4{192, 0, 2, 1};                                    // TEST-NET-1 (RFC 5737)
    dns::IPv6 ipv6{0x20, 0x01, 0x0d, 0xb8, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1};  // 2001:db8::1 (RFC 3849)
    std::uint32_t ttl = 60;
    std::size_t udpLimit = 512;  // classic UDP payload limit; larger answers are sent truncated
    // The UDP payload size advertised in the OPT record of an answer to a query with EDNS, and the
    // most that will be sent to a client that offers more (1232 avoids IP fragmentation, DNS flag day 2020).
    std::uint16_t ednsPayload = 1232;
};

enum class Transport { Udp, Tcp };

// The answer to a decoded query (see fakesrv's usage text for the rules).
dns::Message answer(const dns::Message& query, const Config& config);

// The message to send back for a received one, or nothing when it must be ignored (shorter than a
// header, or itself a response). Undecodable queries get FORMERR. Over UDP an answer larger than the
// limit (udpLimit, or what the client's EDNS option allows up to ednsPayload) is replaced by a
// truncated one (TC); over TCP only the protocol's 65535 bytes limit applies.
std::optional<std::vector<std::uint8_t>> reply(const std::uint8_t* data, std::size_t size, const Config& config,
                                               Transport transport = Transport::Udp);

}  // namespace fakesrv
