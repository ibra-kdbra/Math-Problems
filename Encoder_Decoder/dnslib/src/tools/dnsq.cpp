// SPDX-License-Identifier: MIT
// dnsq: send one query over UDP or TCP and print the decoded answer, in the style of dig.
// Also installed under the name fakecli.
#include <arpa/inet.h>
#include <netdb.h>
#include <netinet/in.h>
#include <poll.h>
#include <sys/socket.h>
#include <unistd.h>

#include <cerrno>
#include <chrono>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <ctime>
#include <memory>
#include <random>
#include <string>
#include <vector>

#include "dns/dns.h"

namespace {

using Clock = std::chrono::steady_clock;
using Bytes = std::vector<std::uint8_t>;

const char kUsage[] =
    "usage: %s [options] NAME\n"
    "       %s [options] -x ADDRESS\n"
    "\n"
    "Sends one query and prints the answer in the layout of dig.\n"
    "\n"
    "  -s SERVER   server: an IPv4 or IPv6 address or a host name (default 127.0.0.1)\n"
    "  -p PORT     port (default 5300, where fakesrv listens; a real resolver uses 53)\n"
    "  -t TYPE     query type: A, AAAA, MX, TXT, SOA, NS, ANY, DNSKEY, TYPE65280, ... (default A)\n"
    "  -c CLASS    query class: IN, CH, HS, ANY or CLASS<n> (default IN)\n"
    "  -x ADDRESS  reverse lookup: PTR query for an IPv4 or IPv6 address\n"
    "  -w SECONDS  how long to wait for the answer (default 3)\n"
    "  -n          clear the RD (recursion desired) flag\n"
    "  -T          use TCP instead of UDP (a truncated UDP answer is retried over TCP anyway)\n"
    "  -U          UDP only: do not retry over TCP when the answer is truncated\n"
    "  -b SIZE     add an EDNS(0) OPT record offering a UDP payload of SIZE bytes (512..65535)\n"
    "  -D          set the DO (DNSSEC OK) bit; implies EDNS with 1232 bytes\n"
    "  -S          short output: only the data of the answer records, one per line\n"
    "  -C          compact output: header line and one line per record\n"
    "  -h, --help  show this text\n"
    "\n"
    "Exit status: 0 when a matching answer arrived (whatever its RCODE), 1 otherwise, 2 for bad usage.\n"
    "\n"
    "Examples:\n"
    "  %s -t MX example.test              ask a fakesrv on the local machine\n"
    "  %s -s 9.9.9.9 -p 53 -D -t DNSKEY .   ask a public resolver for the root keys\n"
    "  %s -x 2001:db8::1 -T               reverse lookup over TCP\n";

std::string g_program = "dnsq";

[[noreturn]] void usage(const std::string& problem)
{
    if (!problem.empty())
        std::fprintf(stderr, "%s: %s\n", g_program.c_str(), problem.c_str());
    const char* p = g_program.c_str();
    std::fprintf(problem.empty() ? stdout : stderr, kUsage, p, p, p, p, p);
    std::exit(problem.empty() ? 0 : 2);
}

unsigned long number(const char* text, unsigned long min, unsigned long max, const char* what)
{
    char* end = nullptr;
    errno = 0;
    const unsigned long value = std::strtoul(text, &end, 10);
    if (errno != 0 || end == text || *end != '\0' || text[0] == '-' || value < min || value > max)
        usage(std::string("invalid ") + what + ": " + text);
    return value;
}

// "1.2.3.4" -> "4.3.2.1.in-addr.arpa", an IPv6 address -> its 32 nibbles reversed under ip6.arpa
std::string reverseName(const std::string& address)
{
    dns::IPv4 v4;
    if (dns::parseIPv4(address, v4))
        return std::to_string(v4[3]) + "." + std::to_string(v4[2]) + "." + std::to_string(v4[1]) + "." +
               std::to_string(v4[0]) + ".in-addr.arpa";
    dns::IPv6 v6;
    if (!dns::parseIPv6(address, v6))
        usage("not an IP address: " + address);
    static const char digits[] = "0123456789abcdef";
    std::string name;
    for (int i = 15; i >= 0; --i) {
        name.push_back(digits[v6[static_cast<std::size_t>(i)] & 15]);
        name.push_back('.');
        name.push_back(digits[v6[static_cast<std::size_t>(i)] >> 4]);
        name.push_back('.');
    }
    return name + "ip6.arpa";
}

struct Server {
    sockaddr_storage address{};
    socklen_t length = 0;
    std::string text;  // for messages: "127.0.0.1#5300"
};

Server resolve(const std::string& host, unsigned long port)
{
    addrinfo hints{};
    hints.ai_family = AF_UNSPEC;
    hints.ai_socktype = SOCK_DGRAM;
    addrinfo* found = nullptr;
    const int status = getaddrinfo(host.c_str(), std::to_string(port).c_str(), &hints, &found);
    if (status != 0 || found == nullptr) {
        std::fprintf(stderr, "%s: cannot resolve %s: %s\n", g_program.c_str(), host.c_str(), gai_strerror(status));
        std::exit(1);
    }
    const std::unique_ptr<addrinfo, decltype(&freeaddrinfo)> guard(found, freeaddrinfo);
    Server server;
    std::memcpy(&server.address, found->ai_addr, found->ai_addrlen);
    server.length = found->ai_addrlen;
    char text[INET6_ADDRSTRLEN] = "?";
    if (found->ai_family == AF_INET)
        inet_ntop(AF_INET, &reinterpret_cast<sockaddr_in*>(found->ai_addr)->sin_addr, text, sizeof text);
    else
        inet_ntop(AF_INET6, &reinterpret_cast<sockaddr_in6*>(found->ai_addr)->sin6_addr, text, sizeof text);
    server.text = std::string(text) + "#" + std::to_string(port);
    return server;
}

// Closes the descriptor when it goes out of scope.
struct Socket {
    int fd;
    explicit Socket(int descriptor) : fd(descriptor) {}
    Socket(const Socket&) = delete;
    Socket& operator=(const Socket&) = delete;
    ~Socket()
    {
        if (fd >= 0)
            close(fd);
    }
};

[[noreturn]] void fail(const std::string& what)
{
    std::fprintf(stderr, "%s: %s\n", g_program.c_str(), what.c_str());
    std::exit(1);
}

int millisecondsLeft(Clock::time_point deadline)
{
    const auto left = std::chrono::duration_cast<std::chrono::milliseconds>(deadline - Clock::now()).count();
    return left < 0 ? 0 : static_cast<int>(left);
}

// An answer must echo the id and the question; anything else is ignored (RFC 5452).
bool matches(const dns::Message& response, const dns::Message& query)
{
    return response.header.qr && response.header.id == query.header.id && response.questions.size() == 1 &&
           dns::sameName(response.questions[0].name, query.questions[0].name) &&
           response.questions[0].type == query.questions[0].type &&
           response.questions[0].qclass == query.questions[0].qclass;
}

dns::Message askUdp(const Server& server, const dns::Message& query, const Bytes& wire, int seconds, std::size_t& size)
{
    Socket sock(socket(server.address.ss_family, SOCK_DGRAM, 0));
    // connect() makes the kernel drop datagrams from any other address and port
    if (sock.fd < 0 || connect(sock.fd, reinterpret_cast<const sockaddr*>(&server.address), server.length) != 0 ||
        send(sock.fd, wire.data(), wire.size(), 0) < 0)
        fail("cannot send to " + server.text + ": " + std::strerror(errno));

    const auto deadline = Clock::now() + std::chrono::seconds(seconds);
    Bytes buffer(65535);
    for (;;) {
        pollfd waiting{sock.fd, POLLIN, 0};
        if (poll(&waiting, 1, millisecondsLeft(deadline)) <= 0)
            fail("no answer from " + server.text + " within " + std::to_string(seconds) + " s");
        const ssize_t received = recv(sock.fd, buffer.data(), buffer.size(), 0);
        if (received < 0)
            fail(std::strerror(errno));
        try {
            dns::Message response = dns::Message::decode(buffer.data(), static_cast<std::size_t>(received));
            if (!matches(response, query))
                continue;
            size = static_cast<std::size_t>(received);
            return response;
        } catch (const dns::Error& e) {
            std::fprintf(stderr, "%s: ignoring an undecodable datagram: %s\n", g_program.c_str(), e.what());
        }
    }
}

dns::Message askTcp(const Server& server, const dns::Message& query, const Bytes& wire, int seconds, std::size_t& size)
{
    Socket sock(socket(server.address.ss_family, SOCK_STREAM, 0));
    const auto deadline = Clock::now() + std::chrono::seconds(seconds);
    if (sock.fd < 0 || connect(sock.fd, reinterpret_cast<const sockaddr*>(&server.address), server.length) != 0)
        fail("cannot connect to " + server.text + " over TCP: " + std::strerror(errno));
    const Bytes framed = dns::tcpFrame(wire);
    for (std::size_t sent = 0; sent < framed.size();) {
        const ssize_t n = send(sock.fd, framed.data() + sent, framed.size() - sent, MSG_NOSIGNAL);
        if (n <= 0)
            fail("cannot send to " + server.text + ": " + std::strerror(errno));
        sent += static_cast<std::size_t>(n);
    }

    dns::TcpDeframer deframer;
    Bytes buffer(4096);
    for (;;) {
        while (const auto message = deframer.next()) {
            try {
                dns::Message response = dns::Message::decode(*message);
                if (!matches(response, query))
                    continue;
                size = message->size();
                return response;
            } catch (const dns::Error& e) {
                fail(std::string("undecodable answer: ") + e.what());
            }
        }
        pollfd waiting{sock.fd, POLLIN, 0};
        if (poll(&waiting, 1, millisecondsLeft(deadline)) <= 0)
            fail("no answer from " + server.text + " within " + std::to_string(seconds) + " s");
        const ssize_t received = recv(sock.fd, buffer.data(), buffer.size(), 0);
        if (received <= 0)
            fail("connection to " + server.text + " closed before the answer arrived");
        deframer.feed(buffer.data(), static_cast<std::size_t>(received));
    }
}

}  // namespace

int main(int argc, char** argv)
{
    if (argc > 0) {
        const char* slash = std::strrchr(argv[0], '/');
        g_program = slash != nullptr ? slash + 1 : argv[0];
    }

    std::string host = "127.0.0.1";
    unsigned long port = 5300;
    unsigned long waitSeconds = 3;
    dns::Type type = dns::Type::A;
    dns::Class qclass = dns::Class::IN;
    bool recursion = true;
    bool useTcp = false;
    bool fallback = true;
    bool shortOutput = false;
    bool compact = false;
    bool dnssec = false;
    unsigned long ednsSize = 0;
    bool haveType = false;
    std::string name;
    std::string reverse;

    for (int i = 1; i < argc; ++i) {
        const std::string option = argv[i];
        if (option == "-h" || option == "--help")
            usage("");
        if (option == "-n") {
            recursion = false;
        } else if (option == "-T") {
            useTcp = true;
        } else if (option == "-U") {
            fallback = false;
        } else if (option == "-D") {
            dnssec = true;
        } else if (option == "-S") {
            shortOutput = true;
        } else if (option == "-C") {
            compact = true;
        } else if (option.size() == 2 && option[0] == '-') {
            if (i + 1 >= argc)
                usage("missing value after " + option);
            const char* value = argv[++i];
            if (option == "-s") {
                host = value;
            } else if (option == "-p") {
                port = number(value, 0, 65535, "port");
            } else if (option == "-w") {
                waitSeconds = number(value, 1, 3600, "wait time");
            } else if (option == "-b") {
                ednsSize = number(value, 512, 65535, "EDNS payload size");
            } else if (option == "-x") {
                reverse = value;
            } else if (option == "-t") {
                const auto parsed = dns::parseType(value);
                if (!parsed)
                    usage(std::string("unknown type ") + value);
                type = *parsed;
                haveType = true;
            } else if (option == "-c") {
                const auto parsed = dns::parseClass(value);
                if (!parsed)
                    usage(std::string("unknown class ") + value);
                qclass = *parsed;
            } else {
                usage("unknown option " + option);
            }
        } else if (name.empty() && option[0] != '-') {
            name = option;
        } else {
            usage("unexpected argument " + option);
        }
    }
    if (!reverse.empty()) {
        if (!name.empty())
            usage("give either a NAME or -x ADDRESS");
        name = reverseName(reverse);
        if (!haveType)
            type = dns::Type::PTR;
    }
    if (name.empty())
        usage("no name given");

    std::random_device entropy;
    dns::Message query = dns::Message::query(name, type, static_cast<std::uint16_t>(entropy()), qclass);
    query.header.rd = recursion;
    if (dnssec || ednsSize != 0) {
        dns::Edns edns;
        edns.udpSize = static_cast<std::uint16_t>(ednsSize != 0 ? ednsSize : 1232);
        edns.dnssecOk = dnssec;
        query.setEdns(edns);
    }
    Bytes wire;
    try {
        wire = query.encode(512);
    } catch (const dns::Error& e) {
        usage(std::string("cannot encode the query: ") + e.what());
    }

    const Server server = resolve(host, port);
    const auto started = Clock::now();
    std::size_t size = 0;
    dns::Message response;
    bool overTcp = useTcp;
    if (useTcp) {
        response = askTcp(server, query, wire, static_cast<int>(waitSeconds), size);
    } else {
        response = askUdp(server, query, wire, static_cast<int>(waitSeconds), size);
        if (response.header.tc && fallback) {
            std::fprintf(stderr, ";; Truncated, retrying in TCP mode.\n");
            response = askTcp(server, query, wire, static_cast<int>(waitSeconds), size);
            overTcp = true;
        }
    }
    const auto milliseconds = std::chrono::duration_cast<std::chrono::milliseconds>(Clock::now() - started).count();

    if (shortOutput) {
        for (const dns::Record& rr : response.answers)
            std::printf("%s\n", dns::toString(rr.data).c_str());
    } else if (compact) {
        std::printf("%s", response.toString().c_str());
    } else {
        std::printf("%s", response.toDig().c_str());
        const std::time_t now = std::time(nullptr);
        char when[64] = "?";
        std::tm local{};
        if (localtime_r(&now, &local) != nullptr)
            std::strftime(when, sizeof when, "%a %b %e %H:%M:%S %Y", &local);
        std::printf("\n;; Query time: %lld msec\n;; SERVER: %s (%s)\n;; WHEN: %s\n;; MSG SIZE  rcvd: %zu\n",
                    static_cast<long long>(milliseconds), server.text.c_str(), overTcp ? "TCP" : "UDP", when, size);
    }
    return 0;
}
