// SPDX-License-Identifier: MIT
#include "tools/responder.h"

#include "dns/error.h"
#include "dns/name.h"

namespace fakesrv {
namespace {

bool firstLabelIs(const dns::Labels& labels, const char* word)
{
    if (labels.empty())
        return false;
    const std::string& label = labels.front();
    std::size_t i = 0;
    for (; i < label.size() && word[i] != '\0'; ++i) {
        const char c = (label[i] >= 'A' && label[i] <= 'Z') ? static_cast<char>(label[i] - 'A' + 'a') : label[i];
        if (c != word[i])
            return false;
    }
    return i == label.size() && word[i] == '\0';
}

// Negative answers carry the SOA of the zone (here: the top-level label of the name) so that
// resolvers know how long to cache them (RFC 2308).
dns::Record zoneSoa(const dns::Labels& labels, const Config& config)
{
    dns::rdata::SOA soa;
    soa.mname = "ns.fakesrv.invalid";
    soa.rname = "hostmaster.fakesrv.invalid";
    soa.serial = 1;
    soa.refresh = 3600;
    soa.retry = 600;
    soa.expire = 86400;
    soa.minimum = config.ttl;
    const std::string zone = labels.empty() ? std::string() : dns::escapeLabel(labels.back());
    return dns::Record{zone, dns::Type::SOA, dns::Class::IN, config.ttl, soa};
}

dns::Message answerQuery(const dns::Message& query, const Config& config)
{
    dns::Message response = dns::Message::responseTo(query);
    response.header.aa = true;

    if (query.header.opcode != dns::Opcode::QUERY) {
        response.header.rcode = dns::Rcode::NOTIMP;
        return response;
    }
    if (query.questions.size() != 1) {
        response.header.rcode = dns::Rcode::FORMERR;
        return response;
    }
    const dns::Question& q = query.questions.front();
    if (q.qclass != dns::Class::IN && q.qclass != dns::Class::ANY) {
        response.header.rcode = dns::Rcode::REFUSED;
        return response;
    }

    const dns::Labels labels = dns::splitName(q.name);
    if (firstLabelIs(labels, "nxdomain")) {
        response.header.rcode = dns::Rcode::NXDOMAIN;
        response.authority.push_back(zoneSoa(labels, config));
        return response;
    }

    auto add = [&](dns::Type type, dns::RData data) {
        response.answers.push_back(dns::Record{q.name, type, dns::Class::IN, config.ttl, std::move(data)});
    };
    const bool any = q.type == dns::Type::ANY;
    if (any || q.type == dns::Type::A)
        add(dns::Type::A, dns::rdata::A{config.ipv4});
    if (any || q.type == dns::Type::AAAA)
        add(dns::Type::AAAA, dns::rdata::AAAA{config.ipv6});
    if (any || q.type == dns::Type::TXT)
        add(dns::Type::TXT, dns::rdata::TXT{{"served by fakesrv"}});
    if (any || q.type == dns::Type::MX) {
        // the name is its own mail exchanger; its address goes into the additional section
        add(dns::Type::MX, dns::rdata::MX{10, q.name});
        if (!any)
            response.additional.push_back(
                dns::Record{q.name, dns::Type::A, dns::Class::IN, config.ttl, dns::rdata::A{config.ipv4}});
    }
    if (response.answers.empty())
        response.authority.push_back(zoneSoa(labels, config));  // NODATA: the name exists, the type does not
    return response;
}

}  // namespace

dns::Message answer(const dns::Message& query, const Config& config)
{
    dns::Message response = answerQuery(query, config);
    // a query with EDNS gets an OPT record in return (RFC 6891 section 6.1.1); a version we do not
    // speak is answered with BADVERS and nothing else
    if (const auto edns = query.edns()) {
        dns::Edns mine;
        mine.udpSize = config.ednsPayload;
        if (edns->version != 0) {
            response = dns::Message::responseTo(query);
            response.header.aa = true;
            mine.extendedRcode = 1;  // BADVERS = 16 = (1 << 4) | 0
        }
        response.setEdns(mine);
    }
    return response;
}

std::optional<std::vector<std::uint8_t>> reply(const std::uint8_t* data, std::size_t size, const Config& config,
                                               Transport transport)
{
    if (size < 12 || (data[2] & 0x80u) != 0)
        return std::nullopt;

    dns::Message response;
    std::size_t limit = transport == Transport::Tcp ? 65535 : config.udpLimit;
    try {
        const dns::Message query = dns::Message::decode(data, size);
        response = answer(query, config);
        if (transport == Transport::Udp) {
            if (const auto edns = query.edns()) {
                // the client says how much it can take; never promise more than we advertise
                const std::size_t offered = edns->udpSize < 512 ? 512 : edns->udpSize;
                limit = offered < config.ednsPayload ? offered : config.ednsPayload;
            }
        }
    } catch (const dns::Error&) {
        // FORMERR with the request's id, opcode and RD flag and nothing else (RFC 1035 4.1.1)
        response = dns::Message{};
        response.header.id = static_cast<std::uint16_t>(data[0] << 8 | data[1]);
        response.header.setFlags(static_cast<std::uint16_t>((data[2] & 0x79u) << 8));
        response.header.qr = true;
        response.header.rcode = dns::Rcode::FORMERR;
    }

    try {
        return response.encode(limit);
    } catch (const dns::SizeError&) {
        // too large for UDP: keep the header, question and OPT record, set TC so the client can retry over TCP
        response.header.tc = true;
        response.answers.clear();
        response.authority.clear();
        std::erase_if(response.additional, [](const dns::Record& rr) { return rr.type != dns::Type::OPT; });
        return response.encode(limit);
    }
}

}  // namespace fakesrv
