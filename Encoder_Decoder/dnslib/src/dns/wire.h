// SPDX-License-Identifier: MIT
// Reading and writing the primitive fields of a DNS message: big-endian integers, character
// strings and (compressed) domain names.
#pragma once

#include <cstddef>
#include <cstdint>
#include <optional>
#include <string>
#include <string_view>
#include <utility>
#include <vector>

#include "dns/name.h"

namespace dns {

// Reads fields from a complete message. Every read is bounds-checked and throws dns::Error instead
// of running past the end. Reads stop at limit() (normally the end of the message, temporarily the
// end of an RDATA field), while compression pointers may refer to any earlier part of the message.
class WireReader {
public:
    WireReader(const std::uint8_t* data, std::size_t size);

    std::size_t size() const { return size_; }
    std::size_t offset() const { return pos_; }
    std::size_t limit() const { return limit_; }
    std::size_t remaining() const { return limit_ - pos_; }

    // Moves the read position; any offset up to limit() is valid (limit() itself means "at the end").
    void seek(std::size_t offset);
    // Restricts reads to [offset(), end); end may not lie beyond the message.
    void setLimit(std::size_t end);

    std::uint8_t u8();
    std::uint16_t u16();
    std::uint32_t u32();
    std::vector<std::uint8_t> bytes(std::size_t count);
    void bytes(std::uint8_t* out, std::size_t count);

    // <character-string>: a length byte and up to 255 bytes (RFC 1035 section 3.3).
    std::string characterString();

    // A domain name, following compression pointers (RFC 1035 section 4.1.4); returns its text form.
    std::string name();
    Labels nameLabels();

private:
    void need(std::size_t count) const;
    // Walks one name, calling visit(label bytes, label length) for each label in turn.
    template <class Visit>
    void walkName(Visit&& visit);

    const std::uint8_t* data_;
    std::size_t size_;
    std::size_t limit_;
    std::size_t pos_ = 0;
};

// Appends fields to a growing message. The writer remembers where each name suffix was written so
// that later names can point at it; writes that would make the message longer than the size limit
// throw dns::Error.
class WireWriter {
public:
    explicit WireWriter(std::size_t sizeLimit = 65535);

    std::size_t size() const { return out_.size(); }
    const std::vector<std::uint8_t>& data() const { return out_; }
    std::vector<std::uint8_t> release() { return std::move(out_); }

    void u8(std::uint8_t value);
    void u16(std::uint16_t value);
    void u32(std::uint32_t value);
    void bytes(const std::uint8_t* data, std::size_t count);
    void bytes(const std::vector<std::uint8_t>& data) { bytes(data.data(), data.size()); }
    // Overwrites two bytes written earlier (used for RDLENGTH once the RDATA is known).
    void patchU16(std::size_t offset, std::uint16_t value);

    void characterString(std::string_view text);

    // Writes a domain name given in text form. With compress, the longest suffix already in the
    // message becomes a pointer; either way the suffixes written here become pointer targets only
    // when compression is on, mirroring what common encoders do.
    void name(std::string_view text, bool compress = true);
    void nameLabels(const Labels& labels, bool compress);
    void wireName(const WireName& name, bool compress);

private:
    void reserve(std::size_t count);
    bool suffixAt(std::size_t offset, const std::uint8_t* suffix, std::size_t length) const;
    std::optional<std::uint16_t> findSuffix(std::uint64_t hash, const std::uint8_t* suffix, std::size_t length) const;
    void addSuffix(std::uint64_t hash, std::uint16_t offset);

    // A hash table from (hash of a lower-cased name suffix) to the offset where that suffix starts;
    // only offsets below 0x4000 fit into the 14 bits of a pointer. Hits are verified against the
    // bytes written so far, so a hash collision costs time but never correctness.
    struct Slot {
        std::uint64_t hash = 0;
        std::uint16_t offset = 0;
        bool used = false;
    };

    std::vector<std::uint8_t> out_;
    std::size_t sizeLimit_;
    std::vector<Slot> slots_;
    std::size_t slotsUsed_ = 0;
};

}  // namespace dns
