// SPDX-License-Identifier: MIT
// fakesrv: a tiny authoritative-for-everything DNS server over UDP, to show the library at work.
#include <arpa/inet.h>
#include <netinet/in.h>
#include <sys/socket.h>
#include <unistd.h>

#include <cerrno>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <string>
#include <vector>

#include "dns/error.h"
#include "dns/message.h"
#include "tools/responder.h"

namespace {

const char kUsage[] =
    "usage: fakesrv [-p PORT] [-b ADDRESS] [-4 IPV4] [-6 IPV6] [-t TTL] [-c COUNT] [-v]\n"
    "\n"
    "Answers DNS queries over UDP for any name:\n"
    "  A -> IPV4, AAAA -> IPV6, TXT -> \"served by fakesrv\", MX -> 10 <name> (address in ADDITIONAL),\n"
    "  ANY -> all four; other types get an empty answer with an SOA (NODATA);\n"
    "  names whose first label is \"nxdomain\" get NXDOMAIN; other opcodes NOTIMP,\n"
    "  classes other than IN REFUSED, undecodable queries FORMERR; answers over 512 bytes are truncated (TC).\n"
    "\n"
    "  -p PORT     UDP port (default 5300; 0 lets the system choose, the port is printed)\n"
    "  -b ADDRESS  IPv4 address to listen on (default 127.0.0.1)\n"
    "  -4 IPV4     address in A answers (default 192.0.2.1)\n"
    "  -6 IPV6     address in AAAA answers (default 2001:db8::1)\n"
    "  -t TTL      TTL of every record in seconds (default 60)\n"
    "  -c COUNT    exit after answering COUNT queries (default: run until killed)\n"
    "  -v          print every query and answer\n";

[[noreturn]] void usage(const char* problem)
{
    if (problem != nullptr)
        std::fprintf(stderr, "fakesrv: %s\n", problem);
    std::fputs(kUsage, stderr);
    std::exit(2);
}

unsigned long number(const char* text, unsigned long max, const char* what)
{
    char* end = nullptr;
    errno = 0;
    const unsigned long value = std::strtoul(text, &end, 10);
    if (errno != 0 || end == text || *end != '\0' || text[0] == '-' || value > max)
        usage((std::string("invalid ") + what + ": " + text).c_str());
    return value;
}

}  // namespace

int main(int argc, char** argv)
{
    fakesrv::Config config;
    unsigned long port = 5300;
    std::string bindAddress = "127.0.0.1";
    unsigned long remaining = 0;  // 0: unlimited
    bool verbose = false;

    for (int i = 1; i < argc; ++i) {
        const std::string option = argv[i];
        if (option == "-v") {
            verbose = true;
            continue;
        }
        if (option == "-h" || option == "--help")
            usage(nullptr);
        if (i + 1 >= argc)
            usage(("missing value after " + option).c_str());
        const char* value = argv[++i];
        if (option == "-p") {
            port = number(value, 65535, "port");
        } else if (option == "-b") {
            bindAddress = value;
        } else if (option == "-4") {
            if (!dns::parseIPv4(value, config.ipv4))
                usage("invalid IPv4 address");
        } else if (option == "-6") {
            if (!dns::parseIPv6(value, config.ipv6))
                usage("invalid IPv6 address");
        } else if (option == "-t") {
            config.ttl = static_cast<std::uint32_t>(number(value, 0x7FFFFFFF, "TTL"));
        } else if (option == "-c") {
            remaining = number(value, 1000000000, "count");
        } else {
            usage(("unknown option " + option).c_str());
        }
    }

    sockaddr_in local{};
    local.sin_family = AF_INET;
    local.sin_port = htons(static_cast<std::uint16_t>(port));
    if (inet_pton(AF_INET, bindAddress.c_str(), &local.sin_addr) != 1)
        usage("invalid listen address");

    const int sock = socket(AF_INET, SOCK_DGRAM, 0);
    if (sock < 0 || bind(sock, reinterpret_cast<const sockaddr*>(&local), sizeof local) != 0) {
        std::fprintf(stderr, "fakesrv: cannot listen on %s:%lu: %s\n", bindAddress.c_str(), port, std::strerror(errno));
        return 1;
    }
    socklen_t localLength = sizeof local;
    getsockname(sock, reinterpret_cast<sockaddr*>(&local), &localLength);
    std::printf("fakesrv listening on %s:%u\n", bindAddress.c_str(), static_cast<unsigned>(ntohs(local.sin_port)));
    std::fflush(stdout);

    std::vector<std::uint8_t> buffer(65535);
    for (unsigned long answered = 0; remaining == 0 || answered < remaining;) {
        sockaddr_in peer{};
        socklen_t peerLength = sizeof peer;
        const ssize_t received = recvfrom(sock, buffer.data(), buffer.size(), 0, reinterpret_cast<sockaddr*>(&peer),
                                          &peerLength);
        if (received < 0) {
            if (errno == EINTR)
                continue;
            std::fprintf(stderr, "fakesrv: recvfrom: %s\n", std::strerror(errno));
            return 1;
        }
        const auto size = static_cast<std::size_t>(received);
        const auto datagram = fakesrv::reply(buffer.data(), size, config);
        if (!datagram)
            continue;
        sendto(sock, datagram->data(), datagram->size(), 0, reinterpret_cast<const sockaddr*>(&peer), peerLength);
        ++answered;

        if (verbose) {
            char peerText[INET_ADDRSTRLEN] = "?";
            inet_ntop(AF_INET, &peer.sin_addr, peerText, sizeof peerText);
            std::printf(";; from %s:%u, %zu bytes\n", peerText, static_cast<unsigned>(ntohs(peer.sin_port)), size);
            try {
                std::printf("%s", dns::Message::decode(buffer.data(), size).toString().c_str());
            } catch (const dns::Error& e) {
                std::printf(";; undecodable query: %s\n", e.what());
            }
            std::printf(";; answer, %zu bytes\n%s\n", datagram->size(),
                        dns::Message::decode(*datagram).toString().c_str());
            std::fflush(stdout);
        }
    }
    close(sock);
    return 0;
}
