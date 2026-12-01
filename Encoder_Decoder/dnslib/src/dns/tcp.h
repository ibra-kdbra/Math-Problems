// SPDX-License-Identifier: MIT
// DNS over TCP (RFC 1035 section 4.2.2, RFC 7766): every message is preceded by its length as a
// 16-bit big-endian integer, and a connection may carry any number of messages one after another.
#pragma once

#include <cstddef>
#include <cstdint>
#include <optional>
#include <vector>

namespace dns {

// The message with its two-byte length prefix. Throws dns::Error above 65535 bytes.
std::vector<std::uint8_t> tcpFrame(const std::vector<std::uint8_t>& message);

// Cuts a byte stream into messages: feed it whatever the socket delivers, in pieces of any size,
// and take complete messages out as they appear.
class TcpDeframer {
public:
    // Appends received bytes.
    void feed(const std::uint8_t* data, std::size_t size);
    void feed(const std::vector<std::uint8_t>& data) { feed(data.data(), data.size()); }

    // The next complete message, or nothing if more bytes are needed.
    std::optional<std::vector<std::uint8_t>> next();

    // Bytes received that do not yet form a complete message.
    std::size_t pending() const { return buffer_.size() - start_; }

private:
    std::vector<std::uint8_t> buffer_;
    std::size_t start_ = 0;  // consumed bytes at the front of buffer_
};

}  // namespace dns
