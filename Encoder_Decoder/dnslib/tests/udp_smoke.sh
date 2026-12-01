#!/usr/bin/env bash
# Starts fakesrv on a free port and queries it with dnsq over UDP and TCP, checking the answers.
# usage: udp_smoke.sh path/to/fakesrv path/to/dnsq
set -euo pipefail

fakesrv=$1
dnsq=$2
queries=12
log=$(mktemp)
trap 'kill "$server" 2>/dev/null || true; rm -f "$log"' EXIT

"$fakesrv" -p 0 -c "$queries" -4 198.51.100.7 >"$log" &
server=$!

# the server prints "fakesrv listening on 127.0.0.1:PORT" once the sockets are bound
port=""
for _ in $(seq 100); do
    port=$(sed -n 's/^fakesrv listening on 127\.0\.0\.1:\([0-9]*\)$/\1/p' "$log")
    [ -n "$port" ] && break
    sleep 0.05
done
[ -n "$port" ] || { echo "fakesrv did not start"; exit 1; }

client=$dnsq
expect() {  # expect DESCRIPTION PATTERN -- client arguments
    local what=$1 pattern=$2
    shift 3
    local out
    out=$("$client" -p "$port" -w 5 "$@")
    if grep -q -- "$pattern" <<<"$out"; then
        echo "ok   $what"
    else
        echo "FAIL $what: no line matching '$pattern' in"
        echo "$out"
        exit 1
    fi
}

# compact output (-C)
expect "A answer" '^www\.example\.test\. 60 IN A 198\.51\.100\.7$' -- -C -t A www.example.test
expect "AAAA answer" '^www\.example\.test\. 60 IN AAAA 2001:db8::1$' -- -C -t AAAA www.example.test
expect "MX answer" '^mail\.test\. 60 IN MX 10 mail\.test\.$' -- -C -t MX mail.test
expect "NXDOMAIN" 'rcode NXDOMAIN' -- -C nxdomain.example.test

# the default output is laid out like dig's
expect "dig header" '^;; ->>HEADER<<- opcode: QUERY, status: NOERROR, id: ' -- mail.test
expect "dig flags" '^;; flags: qr aa rd; QUERY: 1, ANSWER: 1, AUTHORITY: 0, ADDITIONAL: 0$' -- www.example.test
expect "dig answer" $'^www\\.example\\.test\\.\t60\tIN\tA\t198\\.51\\.100\\.7$' -- www.example.test
expect "dig statistics" '^;; SERVER: 127\.0\.0\.1#'"$port"' (UDP)$' -- www.example.test

# short output, TCP, EDNS and the older program name
expect "short output" '^198\.51\.100\.7$' -- -S www.example.test
expect "TCP" '^;; SERVER: 127\.0\.0\.1#'"$port"' (TCP)$' -- -T www.example.test
expect "EDNS answer" '^; EDNS: version: 0, flags:; udp: 1232$' -- -D www.example.test
fakecli=$(dirname "$dnsq")/fakecli
if [ -x "$fakecli" ]; then
    client=$fakecli
    expect "fakecli alias" '^198\.51\.100\.7$' -- -S www.example.test
    client=$dnsq
else
    # keep the number of queries the server waits for
    "$dnsq" -p "$port" -w 5 -S www.example.test >/dev/null
fi

wait "$server"
echo "fakesrv exited after $queries answers"
