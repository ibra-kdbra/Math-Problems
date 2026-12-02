// SPDX-License-Identifier: MIT
// fakesrv: a tiny authoritative-for-everything DNS server over UDP and TCP, to show the library at work.
#include <arpa/inet.h>
#include <netinet/in.h>
#include <poll.h>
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
#include "dns/tcp.h"
#include "tools/responder.h"

namespace {

const char kUsage[] =
    "usage: fakesrv [-p PORT] [-b ADDRESS] [-4 IPV4] [-6 IPV6] [-t TTL] [-c COUNT] [-v] [--no-tcp]\n"
    "\n"
    "Answers DNS queries for any name over UDP and TCP (the same port):\n"
    "  A -> IPV4, AAAA -> IPV6, TXT -> \"served by fakesrv\", MX -> 10 <name> (address in ADDITIONAL),\n"
    "  ANY -> all four; other types get an empty answer with an SOA (NODATA);\n"
    "  names whose first label is \"nxdomain\" get NXDOMAIN; other opcodes NOTIMP,\n"
    "  classes other than IN REFUSED, undecodable queries FORMERR. A query with an EDNS OPT record\n"
    "  gets one back (unknown versions get BADVERS). Over UDP an answer larger than 512 bytes\n"
    "  (or than the size the client offers in EDNS, at most 1232) is sent truncated (TC).\n"
    "\n"
    "  -p PORT     port for UDP and TCP (default 5300; 0 lets the system choose, the port is printed)\n"
    "  -b ADDRESS  IPv4 address to listen on (default 127.0.0.1)\n"
    "  -4 IPV4     address in A answers (default 192.0.2.1)\n"
    "  -6 IPV6     address in AAAA answers (default 2001:db8::1)\n"
    "  -t TTL      TTL of every record in seconds (default 60)\n"
    "  -c COUNT    exit after answering COUNT queries (default: run until killed)\n"
    "  -v          print every query and answer\n"
    "  --no-tcp    do not listen on TCP\n"
    "  -h, --help  show this text\n";

[[noreturn]] void usage(const char* problem)
{
    if (problem != nullptr)
        std::fprintf(stderr, "fakesrv: %s\n", problem);
    std::fputs(kUsage, problem != nullptr ? stderr : stdout);
    std::exit(problem != nullptr ? 2 : 0);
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

struct Options {
    fakesrv::Config config;
    unsigned long port = 5300;
    std::string bindAddress = "127.0.0.1";
    unsigned long count = 0;  // 0: unlimited
    bool verbose = false;
    bool tcp = true;
};

void show(const char* what, const std::vector<std::uint8_t>& wire)
{
    try {
        std::printf("%s", dns::Message::decode(wire).toString().c_str());
    } catch (const dns::Error& e) {
        std::printf(";; undecodable %s: %s\n", what, e.what());
    }
}

// Waits until the socket is readable (or `milliseconds` pass); false on timeout or error.
bool readable(int fd, int milliseconds)
{
    pollfd waiting{fd, POLLIN, 0};
    return poll(&waiting, 1, milliseconds) > 0 && (waiting.revents & (POLLIN | POLLHUP)) != 0;
}

// Serves one TCP connection: any number of length-prefixed queries, until the peer closes the
// connection, sends nonsense or stays silent for a few seconds. Returns the number of answers.
unsigned long serveTcp(int connection, const Options& options)
{
    constexpr int kIdleMilliseconds = 5000;
    constexpr std::size_t kMaxQueriesPerConnection = 100;
    dns::TcpDeframer deframer;
    std::vector<std::uint8_t> buffer(4096);
    unsigned long answered = 0;
    while (answered < kMaxQueriesPerConnection) {
        if (const auto query = deframer.next()) {
            const auto response = fakesrv::reply(query->data(), query->size(), options.config, fakesrv::Transport::Tcp);
            if (!response)
                continue;
            const std::vector<std::uint8_t> framed = dns::tcpFrame(*response);
            for (std::size_t sent = 0; sent < framed.size();) {
                const ssize_t n = send(connection, framed.data() + sent, framed.size() - sent, MSG_NOSIGNAL);
                if (n <= 0)
                    return answered;
                sent += static_cast<std::size_t>(n);
            }
            ++answered;
            if (options.verbose) {
                std::printf(";; TCP query, %zu bytes\n", query->size());
                show("query", *query);
                std::printf(";; answer, %zu bytes\n", response->size());
                show("answer", *response);
                std::fflush(stdout);
            }
            continue;
        }
        if (!readable(connection, kIdleMilliseconds))
            break;
        const ssize_t received = recv(connection, buffer.data(), buffer.size(), 0);
        if (received <= 0)
            break;
        deframer.feed(buffer.data(), static_cast<std::size_t>(received));
    }
    return answered;
}

int listenSocket(int type, const sockaddr_in& address, unsigned long& port)
{
    const int fd = socket(AF_INET, type, 0);
    if (fd < 0)
        return -1;
    const int yes = 1;
    setsockopt(fd, SOL_SOCKET, SO_REUSEADDR, &yes, sizeof yes);
    sockaddr_in local = address;
    local.sin_port = htons(static_cast<std::uint16_t>(port));
    if (bind(fd, reinterpret_cast<const sockaddr*>(&local), sizeof local) != 0 ||
        (type == SOCK_STREAM && listen(fd, 16) != 0)) {
        close(fd);
        return -1;
    }
    socklen_t length = sizeof local;
    getsockname(fd, reinterpret_cast<sockaddr*>(&local), &length);
    port = ntohs(local.sin_port);
    return fd;
}

}  // namespace

int main(int argc, char** argv)
{
    Options options;
    for (int i = 1; i < argc; ++i) {
        const std::string option = argv[i];
        if (option == "-v") {
            options.verbose = true;
            continue;
        }
        if (option == "--no-tcp") {
            options.tcp = false;
            continue;
        }
        if (option == "-h" || option == "--help")
            usage(nullptr);
        if (i + 1 >= argc)
            usage(("missing value after " + option).c_str());
        const char* value = argv[++i];
        if (option == "-p") {
            options.port = number(value, 65535, "port");
        } else if (option == "-b") {
            options.bindAddress = value;
        } else if (option == "-4") {
            if (!dns::parseIPv4(value, options.config.ipv4))
                usage("invalid IPv4 address");
        } else if (option == "-6") {
            if (!dns::parseIPv6(value, options.config.ipv6))
                usage("invalid IPv6 address");
        } else if (option == "-t") {
            options.config.ttl = static_cast<std::uint32_t>(number(value, 0x7FFFFFFF, "TTL"));
        } else if (option == "-c") {
            options.count = number(value, 1000000000, "count");
        } else {
            usage(("unknown option " + option).c_str());
        }
    }

    sockaddr_in local{};
    local.sin_family = AF_INET;
    if (inet_pton(AF_INET, options.bindAddress.c_str(), &local.sin_addr) != 1)
        usage("invalid listen address");

    unsigned long port = options.port;
    const int udp = listenSocket(SOCK_DGRAM, local, port);
    if (udp < 0) {
        std::fprintf(stderr, "fakesrv: cannot listen on %s:%lu: %s\n", options.bindAddress.c_str(), options.port,
                     std::strerror(errno));
        return 1;
    }
    int tcp = -1;
    if (options.tcp) {
        unsigned long tcpPort = port;  // the same port number as UDP (the one the system chose for port 0)
        tcp = listenSocket(SOCK_STREAM, local, tcpPort);
        if (tcp < 0)
            std::fprintf(stderr, "fakesrv: no TCP on %s:%lu (%s); UDP only\n", options.bindAddress.c_str(), port,
                         std::strerror(errno));
    }
    std::printf("fakesrv listening on %s:%lu\n", options.bindAddress.c_str(), port);
    std::fflush(stdout);

    std::vector<std::uint8_t> buffer(65535);
    for (unsigned long answered = 0; options.count == 0 || answered < options.count;) {
        pollfd sockets[2] = {{udp, POLLIN, 0}, {tcp, POLLIN, 0}};  // a negative descriptor is ignored
        if (poll(sockets, 2, -1) < 0) {
            if (errno == EINTR)
                continue;
            std::fprintf(stderr, "fakesrv: poll: %s\n", std::strerror(errno));
            return 1;
        }

        if ((sockets[1].revents & POLLIN) != 0) {
            const int connection = accept(tcp, nullptr, nullptr);
            if (connection >= 0) {
                answered += serveTcp(connection, options);
                close(connection);
            }
        }
        if ((sockets[0].revents & POLLIN) == 0)
            continue;

        sockaddr_in peer{};
        socklen_t peerLength = sizeof peer;
        const ssize_t received = recvfrom(udp, buffer.data(), buffer.size(), 0, reinterpret_cast<sockaddr*>(&peer),
                                          &peerLength);
        if (received < 0) {
            if (errno == EINTR)
                continue;
            std::fprintf(stderr, "fakesrv: recvfrom: %s\n", std::strerror(errno));
            return 1;
        }
        const auto size = static_cast<std::size_t>(received);
        const auto datagram = fakesrv::reply(buffer.data(), size, options.config);
        if (!datagram)
            continue;
        sendto(udp, datagram->data(), datagram->size(), 0, reinterpret_cast<const sockaddr*>(&peer), peerLength);
        ++answered;

        if (options.verbose) {
            char peerText[INET_ADDRSTRLEN] = "?";
            inet_ntop(AF_INET, &peer.sin_addr, peerText, sizeof peerText);
            std::printf(";; from %s:%u, %zu bytes\n", peerText, static_cast<unsigned>(ntohs(peer.sin_port)), size);
            show("query", std::vector<std::uint8_t>(buffer.begin(), buffer.begin() + received));
            std::printf(";; answer, %zu bytes\n", datagram->size());
            show("answer", *datagram);
            std::fflush(stdout);
        }
    }
    close(udp);
    if (tcp >= 0)
        close(tcp);
    return 0;
}
