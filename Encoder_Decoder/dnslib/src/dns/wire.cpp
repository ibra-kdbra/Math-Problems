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
    std::string text;
    walkName([&](const std::uint8_t* label, std::size_t length) {
        if (!text.empty())
            text.push_back('.');
        appendEscapedLabel(text, label, length);
    });
    return text;
}

Labels WireReader::nameLabels()
{
    Labels labels;
    walkName([&](const std::uint8_t* label, std::size_t length) {
        labels.emplace_back(reinterpret_cast<const char*>(label), length);
    });
    return labels;
}

// A name is a run of labels ended either by a zero byte or by a two-byte pointer (top bits 11) to
// the rest of the name somewhere earlier in the message. To guarantee termination on hostile input,
// every pointer must jump strictly backwards: below the start of the name and below the previous
// pointer target. The labels collected may not exceed 255 bytes in wire form, and at most
// kMaxPointerHops pointers are followed (a name has at most 127 labels, so well-formed data never
// needs more), which bounds the work per name no matter how the message was crafted.
template <class Visit>
void WireReader::walkName(Visit&& visit)
{
    std::size_t length = 1;        // wire length of the expanded name, including the root byte
    std::size_t cursor = pos_;
    std::size_t bound = limit_;    // labels written in place must stay inside the current field
    std::size_t lowest = pos_;     // the next pointer target must lie below this offset
    std::size_t resumeAt = 0;      // where reading continues after the first pointer
    std::size_t hops = 0;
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
            visit(data_ + cursor + 1, static_cast<std::size_t>(head));
            cursor += 1u + head;
        } else if (kind == 0xC0) {
            if (bound - cursor < 2)
                throw Error("truncated compression pointer");
            const std::size_t target = (static_cast<std::size_t>(head & 0x3Fu) << 8) | data_[cursor + 1];
            if (target >= lowest)
                throw Error("compression pointer does not point backwards");
            if (++hops > kMaxPointerHops)
                throw Error("too many compression pointers in one name");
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
}

// ---------------------------------------------------------------------------------------------
// WireWriter

WireWriter::WireWriter(std::size_t sizeLimit) : sizeLimit_(sizeLimit)
{
    out_.reserve(sizeLimit < 512 ? sizeLimit : 512);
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
    WireName parsed;
    parseName(text, parsed);
    wireName(parsed, compress);
}

void WireWriter::nameLabels(const Labels& labels, bool compress)
{
    if (wireLength(labels) > kMaxNameLength)
        throw Error("domain name longer than 255 bytes");
    WireName parsed;
    std::size_t at = 0;
    for (const std::string& label : labels) {
        if (label.empty() || label.size() > kMaxLabelLength)
            throw Error("label must be 1 to 63 bytes long");
        parsed.starts[parsed.labelCount++] = static_cast<std::uint8_t>(at);
        parsed.bytes[at++] = static_cast<std::uint8_t>(label.size());
        for (char c : label)
            parsed.bytes[at++] = static_cast<std::uint8_t>(c);
    }
    parsed.bytes[at] = 0;
    parsed.length = at + 1;
    wireName(parsed, compress);
}

namespace {

std::uint8_t fold(std::uint8_t c)
{
    return (c >= 'A' && c <= 'Z') ? static_cast<std::uint8_t>(c - 'A' + 'a') : c;
}

// Hash of the suffix that starts with the label at `labelAt`, given the hash of the suffix after it.
std::uint64_t extendHash(std::uint64_t next, const std::uint8_t* label)
{
    std::uint64_t h = 0xCBF29CE484222325ull;  // FNV-1a over the length byte and the folded label bytes
    for (std::size_t i = 0; i <= label[0]; ++i)
        h = (h ^ fold(label[i])) * 0x100000001B3ull;
    h = (h ^ next) * 0x9E3779B97F4A7C15ull;
    return h ^ (h >> 29);
}

}  // namespace

// Does the name stored at `offset` of the output (labels, possibly ending in a pointer) equal the
// wire-form suffix `suffix`, ignoring ASCII case?
bool WireWriter::suffixAt(std::size_t offset, const std::uint8_t* suffix, std::size_t length) const
{
    std::size_t at = 0;
    std::size_t cursor = offset;
    for (;;) {
        if (cursor >= out_.size())
            return false;
        const std::uint8_t head = out_[cursor];
        if ((head & 0xC0u) == 0xC0u) {
            if (cursor + 1 >= out_.size())
                return false;
            cursor = (static_cast<std::size_t>(head & 0x3Fu) << 8) | out_[cursor + 1];
            continue;
        }
        if (at >= length || head != suffix[at])
            return false;
        if (head == 0)
            return at + 1 == length;
        if (cursor + head >= out_.size())
            return false;
        for (std::size_t i = 1; i <= head; ++i) {
            if (fold(out_[cursor + i]) != fold(suffix[at + i]))
                return false;
        }
        cursor += 1u + head;
        at += 1u + head;
    }
}

std::optional<std::uint16_t> WireWriter::findSuffix(std::uint64_t hash, const std::uint8_t* suffix, std::size_t length) const
{
    if (slots_.empty())
        return std::nullopt;
    const std::size_t mask = slots_.size() - 1;
    for (std::size_t i = hash & mask;; i = (i + 1) & mask) {
        const Slot& slot = slots_[i];
        if (!slot.used)
            return std::nullopt;
        if (slot.hash == hash && suffixAt(slot.offset, suffix, length))
            return slot.offset;
    }
}

void WireWriter::addSuffix(std::uint64_t hash, std::uint16_t offset)
{
    if (slots_.empty() || (slotsUsed_ + 1) * 2 > slots_.size()) {
        std::vector<Slot> old(slots_.empty() ? 32 : slots_.size() * 2);
        old.swap(slots_);
        const std::size_t mask = slots_.size() - 1;
        for (const Slot& slot : old) {
            if (!slot.used)
                continue;
            std::size_t i = slot.hash & mask;
            while (slots_[i].used)
                i = (i + 1) & mask;
            slots_[i] = slot;
        }
    }
    const std::size_t mask = slots_.size() - 1;
    std::size_t i = hash & mask;
    while (slots_[i].used)
        i = (i + 1) & mask;
    slots_[i] = Slot{hash, offset, true};
    ++slotsUsed_;
}

void WireWriter::wireName(const WireName& name, bool compress)
{
    std::uint64_t hashes[kMaxNameLength / 2 + 1];
    if (compress) {
        std::uint64_t next = 0x1234567ull;  // the root
        for (std::size_t i = name.labelCount; i-- > 0;) {
            next = extendHash(next, &name.bytes[name.starts[i]]);
            hashes[i] = next;
        }
    }

    for (std::size_t first = 0; first < name.labelCount; ++first) {
        const std::size_t at = name.starts[first];
        if (compress) {
            if (const auto found = findSuffix(hashes[first], &name.bytes[at], name.length - at)) {
                u16(static_cast<std::uint16_t>(0xC000u | *found));
                return;
            }
            if (out_.size() <= 0x3FFF)
                addSuffix(hashes[first], static_cast<std::uint16_t>(out_.size()));
        }
        bytes(&name.bytes[at], 1u + name.bytes[at]);
    }
    u8(0);
}

}  // namespace dns
