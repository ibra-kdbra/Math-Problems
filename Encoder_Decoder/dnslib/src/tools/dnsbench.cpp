// SPDX-License-Identifier: MIT
// dnsbench: times decoding, encoding and printing of typical messages.
//
//   dnsbench [-n ROUNDS] [-t SECONDS] [-c ITERATIONS]
//
// Each case is run repeatedly for about SECONDS (default 0.5); the best of ROUNDS (default 5) rounds is
// reported as nanoseconds per message and as megabytes of wire data per second. With -c every case
// runs exactly ITERATIONS times in a single round, which makes the work reproducible for profilers
// and instruction counters.
#include <algorithm>
#include <ctime>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <functional>
#include <string>
#include <vector>

#include "dns/error.h"
#include "dns/message.h"

namespace {

// CPU time of this process rather than wall-clock time, so that other programs on the machine
// disturb the numbers less.
struct Clock {
    using time_point = double;
    static time_point now()
    {
        timespec t{};
        clock_gettime(CLOCK_PROCESS_CPUTIME_ID, &t);
        return static_cast<double>(t.tv_sec) + static_cast<double>(t.tv_nsec) * 1e-9;
    }
};

// A response in the shape of a busy resolver's answer: many names that share suffixes, so that
// compression and decompression both have work to do.
dns::Message sampleResponse()
{
    dns::Message m = dns::Message::responseTo(dns::Message::query("www.example.com", dns::Type::ANY, 0x1234));
    m.header.aa = true;
    m.header.ra = true;
    auto add = [&](std::vector<dns::Record>& section, const std::string& name, dns::Type type, dns::RData data) {
        section.push_back({name, type, dns::Class::IN, 300, std::move(data)});
    };
    add(m.answers, "www.example.com", dns::Type::CNAME, dns::rdata::Domain{"web.cdn.example.com"});
    add(m.answers, "web.cdn.example.com", dns::Type::A, dns::rdata::A{{192, 0, 2, 1}});
    add(m.answers, "web.cdn.example.com", dns::Type::A, dns::rdata::A{{192, 0, 2, 2}});
    add(m.answers, "web.cdn.example.com", dns::Type::AAAA,
        dns::rdata::AAAA{{0x20, 0x01, 0x0d, 0xb8, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1}});
    add(m.answers, "example.com", dns::Type::MX, dns::rdata::MX{10, "mail1.mx.example.com"});
    add(m.answers, "example.com", dns::Type::MX, dns::rdata::MX{20, "mail2.mx.example.com"});
    add(m.answers, "example.com", dns::Type::TXT, dns::rdata::TXT{{"v=spf1 mx -all", "hello world"}});
    add(m.answers, "_sip._tcp.example.com", dns::Type::SRV, dns::rdata::SRV{1, 2, 5060, "sip.example.com"});
    for (const char* ns : {"ns1.example.com", "ns2.example.com", "ns3.example.net"})
        add(m.authority, "example.com", dns::Type::NS, dns::rdata::Domain{ns});
    add(m.authority, "example.com", dns::Type::SOA,
        dns::rdata::SOA{"ns1.example.com", "hostmaster.example.com", 2026120101, 7200, 900, 1209600, 300});
    add(m.additional, "ns1.example.com", dns::Type::A, dns::rdata::A{{192, 0, 2, 53}});
    add(m.additional, "ns2.example.com", dns::Type::A, dns::rdata::A{{192, 0, 2, 54}});
    add(m.additional, "mail1.mx.example.com", dns::Type::A, dns::rdata::A{{192, 0, 2, 25}});
    return m;
}

// A long name chain: 60 records whose names are suffixes of one 120-byte name.
dns::Message sampleLongNames()
{
    dns::Message m = dns::Message::responseTo(dns::Message::query("a.b.c.d.e.f.g.h.i.j.k.example.org", dns::Type::A));
    std::string name = "example.org";
    for (int i = 0; i < 60; ++i) {
        name = "label" + std::to_string(i) + "." + name;
        if (name.size() > 240)
            break;
        m.answers.push_back({name, dns::Type::A, dns::Class::IN, 60, dns::rdata::A{{10, 0, 0, static_cast<std::uint8_t>(i)}}});
    }
    return m;
}

double timeCase(const std::function<void()>& work, double seconds, int rounds, std::size_t& iterations)
{
    // calibrate the number of iterations unless the caller fixed it
    const bool fixed = iterations != 0;
    if (!fixed)
        iterations = 1;
    while (!fixed) {
        const auto start = Clock::now();
        for (std::size_t i = 0; i < iterations; ++i)
            work();
        const double elapsed = (Clock::now() - start);
        if (elapsed >= seconds / 5)
            break;
        iterations *= 2;
    }
    double best = 1e300;
    for (int round = 0; round < rounds; ++round) {
        const auto start = Clock::now();
        for (std::size_t i = 0; i < iterations; ++i)
            work();
        best = std::min(best, (Clock::now() - start));
    }
    return best * 1e9 / static_cast<double>(iterations);
}

}  // namespace

int main(int argc, char** argv)
{
    int rounds = 5;
    double seconds = 0.5;
    std::size_t fixedIterations = 0;
    for (int i = 1; i < argc; ++i) {
        if (std::strcmp(argv[i], "-n") == 0 && i + 1 < argc) {
            rounds = std::max(1, std::atoi(argv[++i]));
        } else if (std::strcmp(argv[i], "-c") == 0 && i + 1 < argc) {
            fixedIterations = static_cast<std::size_t>(std::max(1, std::atoi(argv[++i])));
            rounds = 1;
        } else if (std::strcmp(argv[i], "-t") == 0 && i + 1 < argc) {
            seconds = std::max(0.01, std::atof(argv[++i]));
        } else {
            std::fputs("usage: dnsbench [-n ROUNDS] [-t SECONDS] [-c ITERATIONS]\n", stderr);
            return std::strcmp(argv[i], "-h") == 0 || std::strcmp(argv[i], "--help") == 0 ? 0 : 2;
        }
    }

    struct Sample {
        const char* label;
        dns::Message message;
    };
    const Sample samples[] = {{"response", sampleResponse()}, {"long-names", sampleLongNames()}};

    std::printf("%-12s %-8s %6s %12s %10s\n", "message", "step", "bytes", "ns/message", "MB/s");
    volatile std::size_t sink = 0;  // keeps the optimiser from discarding the work
    for (const Sample& sample : samples) {
        const std::vector<std::uint8_t> wire = sample.message.encode();
        struct Step {
            const char* label;
            std::function<void()> work;
        };
        const Step steps[] = {
            {"decode", [&] { sink = sink + dns::Message::decode(wire).answers.size(); }},
            {"encode", [&] { sink = sink + sample.message.encode().size(); }},
            {"print", [&] { sink = sink + sample.message.toString().size(); }},
        };
        for (const Step& step : steps) {
            std::size_t iterations = fixedIterations;
            const double ns = timeCase(step.work, seconds, rounds, iterations);
            std::printf("%-12s %-8s %6zu %12.0f %10.1f\n", sample.label, step.label, wire.size(), ns,
                        static_cast<double>(wire.size()) / ns * 1e3);
        }
    }
    return 0;
}
