#!/usr/bin/env bash
# Starts fakesrv on a free port, sends it four queries with dnsq over UDP and checks the answers.
# usage: udp_smoke.sh path/to/fakesrv path/to/dnsq
set -euo pipefail

fakesrv=$1
dnsq=$2
log=$(mktemp)
trap 'kill "$server" 2>/dev/null || true; rm -f "$log"' EXIT

"$fakesrv" -p 0 -c 4 -4 198.51.100.7 >"$log" &
server=$!

# the server prints "fakesrv listening on 127.0.0.1:PORT" once the socket is bound
port=""
for _ in $(seq 100); do
    port=$(sed -n 's/^fakesrv listening on 127\.0\.0\.1:\([0-9]*\)$/\1/p' "$log")
    [ -n "$port" ] && break
    sleep 0.05
done
[ -n "$port" ] || { echo "fakesrv did not start"; exit 1; }

expect() {  # expect DESCRIPTION PATTERN -- dnsq arguments
    local what=$1 pattern=$2
    shift 3
    local out
    out=$("$dnsq" -p "$port" -w 5 "$@")
    if grep -q -- "$pattern" <<<"$out"; then
        echo "ok   $what"
    else
        echo "FAIL $what: no line matching '$pattern' in"
        echo "$out"
        exit 1
    fi
}

expect "A answer" '^www\.example\.test\. 60 IN A 198\.51\.100\.7$' -- -t A www.example.test
expect "AAAA answer" '^www\.example\.test\. 60 IN AAAA 2001:db8::1$' -- -t AAAA www.example.test
expect "MX answer" '^mail\.test\. 60 IN MX 10 mail\.test\.$' -- -t MX mail.test
expect "NXDOMAIN" 'rcode NXDOMAIN' -- nxdomain.example.test

wait "$server"
echo "fakesrv exited after four answers"
