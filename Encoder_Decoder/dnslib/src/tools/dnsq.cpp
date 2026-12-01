// SPDX-License-Identifier: MIT
// dnsq: send one query over UDP and print the decoded answer.
#include <arpa/inet.h>
#include <netinet/in.h>
#include <poll.h>
#include <sys/socket.h>
#include <unistd.h>

#include <cerrno>
#include <chrono>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <random>
#include <string>
#include <vector>

#include "dns/error.h"
#include "dns/message.h"
#include "dns/name.h"

namespace {

const char kUsage[] =
    "usage: dnsq [-s SERVER] [-p PORT] [-t TYPE] [-w SECONDS] [-n] NAME\n"
    "\n"
    "  -s SERVER   IPv4 address of the server (default 127.0.0.1)\n"
    "  -p PORT     UDP port (default 5300, where fakesrv listens; a real resolver uses 53)\n"
    "  -t TYPE     query type: A, AAAA, MX, TXT, ANY, TYPE65280, ... (default A)\n"
    "  -w SECONDS  how long to wait for the answer (default 3)\n"
    "  -n          clear the RD (recursion desired) flag\n"
    "\n"
    "Exit status: 0 when a matching answer arrived (whatever its RCODE), 1 otherwise, 2 for bad usage.\n";

[[noreturn]] void usage(const std::string& problem)
{
    if (!problem.empty())
        std::fprintf(stderr, "dnsq: %s\n", problem.c_str());
    std::fputs(kUsage, stderr);
    std::exit(2);
}

unsigned long number(const char* text, unsigned long max, const char* what)
{
    char* end = nullptr;
    errno = 0;
    const unsigned long value = std::strtoul(text, &end, 10);
    if (errno != 0 || end == text || *end != '\0' || text[0] == '-' || value > max)
        usage(std::string("invalid ") + what + ": " + text);
    return value;
}

}  // namespace

int main(int argc, char** argv)
{
    std::string server = "127.0.0.1";
    unsigned long port = 5300;
    dns::Type type = dns::Type::A;
    unsigned long waitSeconds = 3;
    bool recursion = true;
    std::string name;

    for (int i = 1; i < argc; ++i) {
        const std::string option = argv[i];
        if (option == "-h" || option == "--help")
            usage("");
        if (option == "-n") {
            recursion = false;
        } else if (option.size() == 2 && option[0] == '-' && i + 1 < argc) {
            const char* value = argv[++i];
            if (option == "-s") {
                server = value;
            } else if (option == "-p") {
                port = number(value, 65535, "port");
            } else if (option == "-w") {
                waitSeconds = number(value, 3600, "wait time");
            } else if (option == "-t") {
                const auto parsed = dns::parseType(value);
                if (!parsed)
                    usage(std::string("unknown type ") + value);
                type = *parsed;
            } else {
                usage("unknown option " + option);
            }
        } else if (name.empty() && option[0] != '-') {
            name = option;
        } else {
            usage("unexpected argument " + option);
        }
    }
    if (name.empty())
        usage("no name given");

    std::random_device entropy;
    dns::Message query = dns::Message::query(name, type, static_cast<std::uint16_t>(entropy()));
    query.header.rd = recursion;
    std::vector<std::uint8_t> wire;
    try {
        wire = query.encode(512);
    } catch (const dns::Error& e) {
        usage(std::string("cannot encode the query: ") + e.what());
    }

    sockaddr_in remote{};
    remote.sin_family = AF_INET;
    remote.sin_port = htons(static_cast<std::uint16_t>(port));
    if (inet_pton(AF_INET, server.c_str(), &remote.sin_addr) != 1)
        usage("invalid server address " + server);

    const int sock = socket(AF_INET, SOCK_DGRAM, 0);
    // connect() makes the kernel drop datagrams from any other address and port
    if (sock < 0 || connect(sock, reinterpret_cast<const sockaddr*>(&remote), sizeof remote) != 0 ||
        send(sock, wire.data(), wire.size(), 0) < 0) {
        std::fprintf(stderr, "dnsq: cannot send to %s:%lu: %s\n", server.c_str(), port, std::strerror(errno));
        return 1;
    }

    const auto deadline = std::chrono::steady_clock::now() + std::chrono::seconds(waitSeconds);
    std::vector<std::uint8_t> buffer(65535);
    for (;;) {
        const auto left = std::chrono::duration_cast<std::chrono::milliseconds>(deadline -
                                                                                std::chrono::steady_clock::now());
        pollfd waiting{sock, POLLIN, 0};
        if (left.count() <= 0 || poll(&waiting, 1, static_cast<int>(left.count())) <= 0) {
            std::fprintf(stderr, "dnsq: no answer from %s:%lu within %lu s\n", server.c_str(), port, waitSeconds);
            return 1;
        }
        const ssize_t received = recv(sock, buffer.data(), buffer.size(), 0);
        if (received < 0) {
            std::fprintf(stderr, "dnsq: %s\n", std::strerror(errno));
            return 1;
        }
        try {
            const dns::Message response = dns::Message::decode(buffer.data(), static_cast<std::size_t>(received));
            // an answer must echo the id and the question; anything else is ignored (RFC 5452)
            if (!response.header.qr || response.header.id != query.header.id || response.questions.size() != 1 ||
                !dns::sameName(response.questions[0].name, name) || response.questions[0].type != type)
                continue;
            std::printf("%s", response.toString().c_str());
            std::printf(";; %zd bytes from %s:%lu\n", received, server.c_str(), port);
            return 0;
        } catch (const dns::Error& e) {
            std::fprintf(stderr, "dnsq: ignoring an undecodable datagram: %s\n", e.what());
        }
    }
}
