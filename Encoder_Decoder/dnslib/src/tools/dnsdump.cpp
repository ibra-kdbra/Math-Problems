// SPDX-License-Identifier: MIT
// dnsdump: decode DNS messages from files (or hex lines) and print them.
#include <cstdio>
#include <cstring>
#include <fstream>
#include <iostream>
#include <iterator>
#include <string>
#include <vector>

#include "dns/error.h"
#include "dns/message.h"

namespace {

const char kUsage[] =
    "usage: dnsdump [-x] [-e] [-d] [FILE...]\n"
    "\n"
    "Decodes each FILE as one binary DNS message and prints it.\n"
    "  -x  the input is hexadecimal text, one message per line (from the FILEs or standard input)\n"
    "  -e  also print the message encoded again by the library, as a ';; wire <hex>' line\n"
    "  -d  print in the layout of dig instead of the compact form\n"
    "  -h  show this text\n"
    "\n"
    "Every message is followed by an empty line; a message that cannot be decoded prints\n"
    "';; error: <reason>'. Exit status 1 if any message failed to decode.\n";

int hexDigit(char c)
{
    if (c >= '0' && c <= '9')
        return c - '0';
    if (c >= 'a' && c <= 'f')
        return c - 'a' + 10;
    if (c >= 'A' && c <= 'F')
        return c - 'A' + 10;
    return -1;
}

bool fromHex(const std::string& text, std::vector<std::uint8_t>& out)
{
    out.clear();
    int high = -1;
    for (char c : text) {
        if (c == ' ' || c == '\t' || c == '\r')
            continue;
        const int digit = hexDigit(c);
        if (digit < 0)
            return false;
        if (high < 0) {
            high = digit;
        } else {
            out.push_back(static_cast<std::uint8_t>(high << 4 | digit));
            high = -1;
        }
    }
    return high < 0;
}

std::string toHex(const std::vector<std::uint8_t>& data)
{
    static const char digits[] = "0123456789abcdef";
    std::string text;
    for (std::uint8_t byte : data) {
        text.push_back(digits[byte >> 4]);
        text.push_back(digits[byte & 15]);
    }
    return text;
}

// Prints one message; returns false if it could not be decoded.
bool dump(const std::vector<std::uint8_t>& wire, bool reencode, bool dig)
{
    try {
        const dns::Message message = dns::Message::decode(wire);
        std::cout << (dig ? message.toDig() : message.toString());
        if (reencode)
            std::cout << ";; wire " << toHex(message.encode()) << "\n";
        std::cout << "\n";
        return true;
    } catch (const dns::Error& e) {
        std::cout << ";; error: " << e.what() << "\n\n";
        return false;
    }
}

bool dumpHexLines(std::istream& in, bool reencode, bool dig)
{
    bool allGood = true;
    std::string line;
    std::vector<std::uint8_t> wire;
    while (std::getline(in, line)) {
        if (line.find_first_not_of(" \t\r") == std::string::npos)
            continue;
        if (!fromHex(line, wire)) {
            std::cout << ";; error: not a hexadecimal line\n\n";
            allGood = false;
            continue;
        }
        allGood = dump(wire, reencode, dig) && allGood;
    }
    return allGood;
}

}  // namespace

int main(int argc, char** argv)
{
    bool hexInput = false;
    bool reencode = false;
    bool dig = false;
    std::vector<std::string> files;
    for (int i = 1; i < argc; ++i) {
        if (std::strcmp(argv[i], "-x") == 0) {
            hexInput = true;
        } else if (std::strcmp(argv[i], "-e") == 0) {
            reencode = true;
        } else if (std::strcmp(argv[i], "-d") == 0) {
            dig = true;
        } else if (std::strcmp(argv[i], "-h") == 0 || std::strcmp(argv[i], "--help") == 0) {
            std::fputs(kUsage, stdout);
            return 0;
        } else if (argv[i][0] == '-' && argv[i][1] != '\0') {
            std::fputs(kUsage, stderr);
            return 2;
        } else {
            files.emplace_back(argv[i]);
        }
    }
    if (files.empty() && !hexInput) {
        std::fputs(kUsage, stderr);
        return 2;
    }

    bool allGood = true;
    if (files.empty())
        return dumpHexLines(std::cin, reencode, dig) ? 0 : 1;
    for (const std::string& path : files) {
        std::ifstream file(path, std::ios::binary);
        if (!file) {
            std::fprintf(stderr, "dnsdump: cannot open %s\n", path.c_str());
            allGood = false;
            continue;
        }
        if (hexInput) {
            allGood = dumpHexLines(file, reencode, dig) && allGood;
        } else {
            const std::vector<std::uint8_t> wire((std::istreambuf_iterator<char>(file)), std::istreambuf_iterator<char>());
            std::cout << ";; " << path << "\n";
            allGood = dump(wire, reencode, dig) && allGood;
        }
    }
    return allGood ? 0 : 1;
}
