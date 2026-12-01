// SPDX-License-Identifier: MIT
#include "dns/tcp.h"

#include "dns/error.h"

namespace dns {

std::vector<std::uint8_t> tcpFrame(const std::vector<std::uint8_t>& message)
{
    if (message.size() > 0xFFFF)
        throw Error("message longer than 65535 bytes cannot be sent over TCP");
    std::vector<std::uint8_t> framed;
    framed.reserve(message.size() + 2);
    framed.push_back(static_cast<std::uint8_t>(message.size() >> 8));
    framed.push_back(static_cast<std::uint8_t>(message.size()));
    framed.insert(framed.end(), message.begin(), message.end());
    return framed;
}

void TcpDeframer::feed(const std::uint8_t* data, std::size_t size)
{
    // drop what next() has consumed before growing the buffer
    if (start_ != 0 && start_ == buffer_.size()) {
        buffer_.clear();
        start_ = 0;
    } else if (start_ > 65536) {
        buffer_.erase(buffer_.begin(), buffer_.begin() + static_cast<std::ptrdiff_t>(start_));
        start_ = 0;
    }
    buffer_.insert(buffer_.end(), data, data + size);
}

std::optional<std::vector<std::uint8_t>> TcpDeframer::next()
{
    if (pending() < 2)
        return std::nullopt;
    const std::size_t length = static_cast<std::size_t>(buffer_[start_]) << 8 | buffer_[start_ + 1];
    if (pending() < 2 + length)
        return std::nullopt;
    const auto first = buffer_.begin() + static_cast<std::ptrdiff_t>(start_ + 2);
    std::vector<std::uint8_t> message(first, first + static_cast<std::ptrdiff_t>(length));
    start_ += 2 + length;
    return message;
}

}  // namespace dns
