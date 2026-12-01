#!/bin/sh
# Interoperability with the openssl command-line tool (OpenSSL 3): SHA-256, HMAC-SHA-256, AES-CMAC and
# AES-CBC on random files of several sizes, then an RSA key, signature and OAEP encryption made with
# signature_client and crypto_tool, and OpenSSL's OAEP ciphertexts decrypted here.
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

    # RSA-OAEP with SHA-256 in both directions. The key numbers come from the DER of the PKCS#1 file:
    # asn1parse lists version, n, e, d, p, q, dp, dq and qinv as INTEGERs.
    ints=$(openssl asn1parse -in "$rsa/private.pem" | sed -n 's/.*INTEGER *:\([0-9A-Fa-f]*\)$/\1/p')
    n=$(echo "$ints" | sed -n 2p) e=$(echo "$ints" | sed -n 3p) d=$(echo "$ints" | sed -n 4p)
    p=$(echo "$ints" | sed -n 5p) q=$(echo "$ints" | sed -n 6p)
    ours_to_theirs=1 theirs_to_ours=1 crt_ok=1
    for size in 0 1 20 61; do
        head -c "$size" /dev/urandom > "$dir/oaep.msg"
        for label in - 6c6162656c; do
            label_opt="-pkeyopt rsa_oaep_label:$label"
            [ "$label" = "-" ] && label_opt=""
            # shellcheck disable=SC2086
            "$tool" oaep-encrypt "$n" "$e" "$label" "$dir/oaep.msg" "$dir/oaep.ct" &&
                openssl pkeyutl -decrypt -inkey "$rsa/private.pem" -pkeyopt rsa_padding_mode:oaep \
                    -pkeyopt rsa_oaep_md:sha256 -pkeyopt rsa_mgf1_md:sha256 $label_opt -in "$dir/oaep.ct" \
                    -out "$dir/oaep.back" 2> /dev/null && cmp -s "$dir/oaep.back" "$dir/oaep.msg" || ours_to_theirs=0
            # shellcheck disable=SC2086
            openssl pkeyutl -encrypt -pubin -inkey "$rsa/public.pem" -pkeyopt rsa_padding_mode:oaep \
                -pkeyopt rsa_oaep_md:sha256 -pkeyopt rsa_mgf1_md:sha256 $label_opt -in "$dir/oaep.msg" \
                -out "$dir/oaep.ct2" 2> /dev/null || theirs_to_ours=0
            "$tool" oaep-decrypt "$n" "$e" "$d" "$label" "$dir/oaep.ct2" "$dir/oaep.back2" &&
                cmp -s "$dir/oaep.back2" "$dir/oaep.msg" || theirs_to_ours=0
            "$tool" oaep-decrypt "$n" "$e" "$d" "$label" "$dir/oaep.ct2" "$dir/oaep.back3" "$p" "$q" &&
                cmp -s "$dir/oaep.back3" "$dir/oaep.msg" || crt_ok=0
        done
    done
    report $ours_to_theirs "openssl pkeyutl decrypts the RSA-OAEP ciphertexts made here (SHA-256, with and without a label)"
    report $theirs_to_ours "RSA-OAEP ciphertexts made by openssl pkeyutl decrypt here"
    report $crt_ok "the same through the CRT path (p and q given)"
else
    report 0 "signature_client -o"
    cat "$dir/client.log"
fi

if [ $failures -eq 0 ]; then echo "OpenSSL interoperability: all checks passed"; else echo "OpenSSL interoperability: $failures failed"; fi
[ $failures -eq 0 ]
