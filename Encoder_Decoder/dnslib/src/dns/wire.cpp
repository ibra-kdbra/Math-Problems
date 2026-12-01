// SPDX-License-Identifier: MIT
#include "dns/wire.h"

#include "dns/error.h"

namespace dns {

// ---------------------------------------------------------------------------------------------
// WireReader

WireReader::WireReader(const std::uint8_t* data, std::size_t size) : data_(data), size_(size), limit_(size)
{
}

void WireReader::need(std::size_t count) const
{
    // written as a subtraction so that a huge count cannot wrap around
    if (count > limit_ - pos_)
        throw Error("unexpected end of data");
}

void WireReader::seek(std::size_t offset)
{
    if (offset > limit_)
        throw Error("offset beyond the end of the data");
    pos_ = offset;
}

void WireReader::setLimit(std::size_t end)
{
    if (end > size_ || end < pos_)
        throw Error("field extends beyond the end of the message");
    limit_ = end;
}

std::uint8_t WireReader::u8()
{
    need(1);
    return data_[pos_++];
}

std::uint16_t WireReader::u16()
{
    need(2);
    const auto value = static_cast<std::uint16_t>((data_[pos_] << 8) | data_[pos_ + 1]);
    pos_ += 2;
    return value;
}

std::uint32_t WireReader::u32()
{
    need(4);
    std::uint32_t value = 0;
    for (int i = 0; i < 4; ++i)
        value = (value << 8) | data_[pos_++];
    return value;
}

void WireReader::bytes(std::uint8_t* out, std::size_t count)
{
    need(count);
    for (std::size_t i = 0; i < count; ++i)
        out[i] = data_[pos_ + i];
    pos_ += count;
}

std::vector<std::uint8_t> WireReader::bytes(std::size_t count)
{
    need(count);
    std::vector<std::uint8_t> out(data_ + pos_, data_ + pos_ + count);
    pos_ += count;
    return out;
}

std::string WireReader::characterString()
{
    const std::size_t length = u8();
    need(length);
    std::string text(reinterpret_cast<const char*>(data_ + pos_), length);
    pos_ += length;
    return text;
}

std::string WireReader::name()
{
    return joinName(nameLabels());
}

// A name is a run of labels ended either by a zero byte or by a two-byte pointer (top bits 11) to
// the rest of the name somewhere earlier in the message. To guarantee termination on hostile input,
// every pointer must jump strictly backwards: below the start of the name and below the previous
// pointer target. The labels collected may not exceed 255 bytes in wire form.
Labels WireReader::nameLabels()
{
    Labels labels;
    std::size_t length = 1;        // wire length of the expanded name, including the root byte
    std::size_t cursor = pos_;
    std::size_t bound = limit_;    // labels written in place must stay inside the current field
    std::size_t lowest = pos_;     // the next pointer target must lie below this offset
    std::size_t resumeAt = 0;      // where reading continues after the first pointer
    bool followedPointer = false;

    for (;;) {
        if (cursor >= bound)
            throw Error("domain name runs past the end of the data");
        const std::uint8_t head = data_[cursor];
        const unsigned kind = head & 0xC0u;

        if (kind == 0x00) {
            if (head == 0) {
                ++cursor;
                break;
            }
            if (head > bound - cursor - 1)
                throw Error("label runs past the end of the data");
            length += 1u + head;
            if (length > kMaxNameLength)
                throw Error("domain name longer than 255 bytes");
            labels.emplace_back(reinterpret_cast<const char*>(data_ + cursor + 1), head);
            cursor += 1u + head;
        } else if (kind == 0xC0) {
            if (bound - cursor < 2)
                throw Error("truncated compression pointer");
            const std::size_t target = (static_cast<std::size_t>(head & 0x3Fu) << 8) | data_[cursor + 1];
            if (target >= lowest)
                throw Error("compression pointer does not point backwards");
            if (!followedPointer) {
                followedPointer = true;
                resumeAt = cursor + 2;
                bound = size_;  // the target may be anywhere earlier in the message
            }
            lowest = target;
            cursor = target;
        } else {
            // 01 and 10 were extended and binary label types (RFC 6891 obsoleted them)
            throw Error("unsupported label type");
        }
    }

    pos_ = followedPointer ? resumeAt : cursor;
    return labels;
}

// ---------------------------------------------------------------------------------------------
// WireWriter

WireWriter::WireWriter(std::size_t sizeLimit) : sizeLimit_(sizeLimit)
{
}

void WireWriter::reserve(std::size_t count)
{
    if (count > sizeLimit_ - out_.size())
        throw SizeError("message larger than " + std::to_string(sizeLimit_) + " bytes");
}

void WireWriter::u8(std::uint8_t value)
{
    reserve(1);
    out_.push_back(value);
}

void WireWriter::u16(std::uint16_t value)
{
    reserve(2);
    out_.push_back(static_cast<std::uint8_t>(value >> 8));
    out_.push_back(static_cast<std::uint8_t>(value));
}

void WireWriter::u32(std::uint32_t value)
{
    reserve(4);
    for (int shift = 24; shift >= 0; shift -= 8)
        out_.push_back(static_cast<std::uint8_t>(value >> shift));
}

void WireWriter::bytes(const std::uint8_t* data, std::size_t count)
{
    reserve(count);
    out_.insert(out_.end(), data, data + count);
}

void WireWriter::patchU16(std::size_t offset, std::uint16_t value)
{
    if (offset > out_.size() || out_.size() - offset < 2)
        throw Error("patch outside the written data");
    out_[offset] = static_cast<std::uint8_t>(value >> 8);
    out_[offset + 1] = static_cast<std::uint8_t>(value);
}

void WireWriter::characterString(std::string_view text)
{
    if (text.size() > 255)
        throw Error("character-string longer than 255 bytes");
    u8(static_cast<std::uint8_t>(text.size()));
    bytes(reinterpret_cast<const std::uint8_t*>(text.data()), text.size());
}

void WireWriter::name(std::string_view text, bool compress)
{
    nameLabels(splitName(text), compress);
}

void WireWriter::nameLabels(const Labels& labels, bool compress)
{
    if (wireLength(labels) > kMaxNameLength)
        throw Error("domain name longer than 255 bytes");

    for (std::size_t first = 0; first < labels.size(); ++first) {
        if (compress) {
            // key: the suffix labels[first..] in wire form, letters folded to lower case
            std::string key;
            for (std::size_t i = first; i < labels.size(); ++i) {
                key.push_back(static_cast<char>(labels[i].size()));
                for (char c : labels[i])
                    key.push_back((c >= 'A' && c <= 'Z') ? static_cast<char>(c - 'A' + 'a') : c);
            }
            const auto found = suffixes_.find(key);
            if (found != suffixes_.end()) {
                u16(static_cast<std::uint16_t>(0xC000u | found->second));
                return;
            }
            if (out_.size() <= 0x3FFF)
                suffixes_.emplace(std::move(key), static_cast<std::uint16_t>(out_.size()));
        }
        const std::string& label = labels[first];
        if (label.empty() || label.size() > kMaxLabelLength)
            throw Error("label must be 1 to 63 bytes long");
        u8(static_cast<std::uint8_t>(label.size()));
        bytes(reinterpret_cast<const std::uint8_t*>(label.data()), label.size());
    }
    u8(0);
}

}  // namespace dns
