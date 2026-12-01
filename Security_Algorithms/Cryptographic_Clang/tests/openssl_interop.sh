#!/bin/sh
# Interoperability with the openssl command-line tool (OpenSSL 3): SHA-256, HMAC-SHA-256, AES-CMAC and
# AES-CBC on random files of several sizes, then an RSA key and signature made by signature_client.
# usage: openssl_interop.sh CRYPTO_TOOL SIGNATURE_CLIENT     (skipped when openssl is not installed)
set -u
tool=$1
client=$2
if ! command -v openssl > /dev/null 2>&1; then
    echo "skipped: openssl not found"
    exit 0
fi
dir=$(mktemp -d)
trap 'rm -rf "$dir"' EXIT
failures=0

report() { # report OK DESCRIPTION
    if [ "$1" -eq 1 ]; then echo "ok   $2"; else echo "FAIL $2"; failures=$((failures + 1)); fi
}
lower() { tr 'A-F' 'a-f'; }
have_mac=0
openssl mac -help > /dev/null 2>&1 && have_mac=1

sha=1 hmac=1 cmac=1 cbc=1
for size in 0 1 15 16 17 63 64 1000 65537; do
    m="$dir/m$size"
    head -c "$size" /dev/urandom > "$m"

    [ "$("$tool" sha256 "$m")" = "$(openssl dgst -sha256 -r "$m" | cut -d' ' -f1)" ] || sha=0

    key=$(openssl rand -hex $((size % 100 + 1)))
    [ "$("$tool" hmac "$key" "$m")" = "$(openssl dgst -sha256 -mac HMAC -macopt "hexkey:$key" -r "$m" | cut -d' ' -f1)" ] || hmac=0

    for bytes in 16 24 32; do
        key=$(openssl rand -hex $bytes)
        iv=$(openssl rand -hex 16)
        if [ $have_mac -eq 1 ]; then
            theirs=$(openssl mac -cipher "AES-$((bytes * 8))-CBC" -macopt "hexkey:$key" -in "$m" CMAC | lower)
            [ "$("$tool" cmac "$key" "$m")" = "$theirs" ] || cmac=0
        fi
        openssl enc "-aes-$((bytes * 8))-cbc" -K "$key" -iv "$iv" -in "$m" -out "$dir/theirs"
        "$tool" cbc-encrypt "$key" "$iv" "$m" "$dir/ours" && cmp -s "$dir/ours" "$dir/theirs" || cbc=0
        "$tool" cbc-decrypt "$key" "$iv" "$dir/theirs" "$dir/back" && cmp -s "$dir/back" "$m" || cbc=0
    done
done
report $sha "SHA-256 equals openssl dgst -sha256 (files of 0 to 65537 bytes)"
report $hmac "HMAC-SHA-256 equals openssl dgst -mac HMAC (keys of 1 to 100 bytes)"
if [ $have_mac -eq 1 ]; then
    report $cmac "AES-CMAC equals openssl mac CMAC (128-, 192- and 256-bit keys)"
else
    echo "skipped: this openssl has no 'mac' command (CMAC)"
fi
report $cbc "AES-CBC equals openssl enc -aes-*-cbc in both directions (PKCS#7 padding)"

# RSA: our key and signature, checked and reproduced by OpenSSL
rsa="$dir/rsa"
if "$client" -b 1024 -m "interoperability test message" -o "$rsa" > "$dir/client.log"; then
    out=$(openssl dgst -sha256 -verify "$rsa/public.pem" -signature "$rsa/message.sig" "$rsa/message.txt" 2>&1)
    [ "$out" = "Verified OK" ] && v=1 || v=0
    report "$v" "openssl verifies the signature made by signature_client"
    openssl dgst -sha256 -sign "$rsa/private.pem" -out "$dir/openssl.sig" "$rsa/message.txt" &&
        cmp -s "$dir/openssl.sig" "$rsa/message.sig" && v=1 || v=0
    report "$v" "openssl signs with the exported private key and gets the same bytes"
    out=$(openssl rsa -in "$rsa/private.pem" -check -noout 2>&1)
    [ "$out" = "RSA key ok" ] && v=1 || v=0
    report "$v" "openssl rsa -check accepts the generated key (p, q prime, d, CRT values consistent)"
    openssl pkey -in "$rsa/private.pem" -pubout -out "$dir/derived.pem" && cmp -s "$dir/derived.pem" "$rsa/public.pem" &&
        v=1 || v=0
    report "$v" "the exported public key equals the one openssl derives from the private key"
else
    report 0 "signature_client -o"
    cat "$dir/client.log"
fi

if [ $failures -eq 0 ]; then echo "OpenSSL interoperability: all checks passed"; else echo "OpenSSL interoperability: $failures failed"; fi
[ $failures -eq 0 ]
