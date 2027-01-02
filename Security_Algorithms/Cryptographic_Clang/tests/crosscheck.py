#!/usr/bin/env python3
"""Differential tests of the C library against Python.

Always: SHA-256 against hashlib, HMAC-SHA-256 against hmac, big-integer arithmetic against Python's
integers, Miller-Rabin against a deterministic Python test, and RSA key generation, PKCS#1 v1.5
signatures (with and without the CRT parameters), RSA-OAEP and textbook RSA on decimal strings
against direct Python implementations of RFC 8017. Files: encrypting and decrypting one gives it back, and
the files written are private.
When the `cryptography` package is installed (pip install -r tests/requirements.txt): AES-CBC with
PKCS#7, AES-CMAC and RSA signatures against it as well.

usage: crosscheck.py path/to/crypto_tool [--seed N]
"""

import argparse
import hashlib
import hmac
import math
import os
import random
import stat
import subprocess
import sys
import tempfile

DIGEST_INFO_SHA256 = bytes.fromhex("3031300d060960864801650304020105000420")


class Tool:
    """Runs crypto_tool once in batch mode for a list of command lines."""

    def __init__(self, path):
        self.path = path

    def run(self, lines):
        result = subprocess.run([self.path, "batch"], input="\n".join(lines) + "\n", capture_output=True,
                                text=True, check=False)
        if result.returncode != 0:
            raise RuntimeError(f"crypto_tool exited with status {result.returncode}:\n{result.stderr}")
        out = result.stdout.splitlines()
        if len(out) != len(lines):
            raise RuntimeError(f"expected {len(lines)} results, got {len(out)}:\n{result.stderr}")
        return out


failures = 0


def report(ok, text):
    global failures
    print(("ok   " if ok else "FAIL ") + text)
    failures += not ok


def h(data):
    return data.hex() if data else "-"


def biased_number(rng, limbs):
    """Limbs biased towards 0, 1, 2^31 and 2^32 - 1, where carries and estimates go wrong."""
    value = 0
    for _ in range(limbs):
        pick = rng.randrange(8)
        limb = [0xFFFFFFFF, 0, 1, 0x80000000][pick] if pick < 4 else rng.getrandbits(32)
        value = value << 32 | limb
    return value


def is_prime(n):
    """Miller-Rabin with the first 20 primes as bases: exact below 3.3 * 10^24, and for larger n a
    composite passes with negligible probability."""
    if n < 2:
        return False
    small = [2, 3, 5, 7, 11, 13, 17, 19, 23, 29, 31, 37, 41, 43, 47, 53, 59, 61, 67, 71]
    for p in small:
        if n % p == 0:
            return n == p
    d, s = n - 1, 0
    while d % 2 == 0:
        d, s = d // 2, s + 1
    for a in small:
        x = pow(a, d, n)
        if x in (1, n - 1):
            continue
        for _ in range(s - 1):
            x = x * x % n
            if x == n - 1:
                break
        else:
            return False
    return True


def pkcs1_sign(n, d, message):
    """RSASSA-PKCS1-v1_5 with SHA-256, written out from RFC 8017 sections 8.2.1 and 9.2."""
    k = (n.bit_length() + 7) // 8
    t = DIGEST_INFO_SHA256 + hashlib.sha256(message).digest()
    em = b"\x00\x01" + b"\xff" * (k - len(t) - 3) + b"\x00" + t
    return pow(int.from_bytes(em, "big"), d, n).to_bytes(k, "big")


def mgf1(seed, length):
    """MGF1 with SHA-256 (RFC 8017, B.2.1)."""
    out = b"".join(hashlib.sha256(seed + counter.to_bytes(4, "big")).digest()
                   for counter in range((length + 31) // 32))
    return out[:length]


def oaep_encrypt(n, e, message, label, seed):
    """RSAES-OAEP encryption with SHA-256, written out from RFC 8017 section 7.1.1."""
    k = (n.bit_length() + 7) // 8
    lhash = hashlib.sha256(label).digest()
    db = lhash + b"\x00" * (k - len(message) - 66) + b"\x01" + message
    masked_db = bytes(a ^ b for a, b in zip(db, mgf1(seed, len(db))))
    masked_seed = bytes(a ^ b for a, b in zip(seed, mgf1(masked_db, 32)))
    em = b"\x00" + masked_seed + masked_db
    return pow(int.from_bytes(em, "big"), e, n).to_bytes(k, "big")


def check_hashes(tool, rng):
    messages = [rng.randbytes(rng.choice([0, 1, 55, 56, 63, 64, 65, rng.randrange(300), 1000]))
                for _ in range(300)]
    out = tool.run([f"sha256 {h(m)}" for m in messages])
    wrong = sum(o != hashlib.sha256(m).hexdigest() for o, m in zip(out, messages))
    report(wrong == 0, f"SHA-256 of {len(messages)} random messages equals hashlib ({wrong} wrong)")

    keys = [rng.randbytes(rng.choice([0, 1, 32, 63, 64, 65, rng.randrange(200)])) for _ in messages]
    out = tool.run([f"hmac {h(k)} {h(m)}" for k, m in zip(keys, messages)])
    wrong = sum(o != hmac.new(k, m, hashlib.sha256).hexdigest() for o, k, m in zip(out, keys, messages))
    report(wrong == 0, f"HMAC-SHA-256 with {len(keys)} random keys equals Python's hmac ({wrong} wrong)")


def check_bigint(tool, rng):
    lines, expected = [], []
    for _ in range(3000):
        a = biased_number(rng, rng.randint(1, 16))
        b = biased_number(rng, rng.randint(1, 10)) or 1
        s = rng.randrange(130)
        lines += [f"add {a:x} {b:x}", f"sub {a:x} {b:x}", f"mul {a:x} {b:x}", f"div {a:x} {b:x}",
                  f"shl {a:x} {s}", f"shr {a:x} {s}", f"gcd {a:x} {b:x}", f"dec {a:x}"]
        expected += [f"{a + b:x}", f"{a - b:x}" if a >= b else "negative", f"{a * b:x}",
                     f"{a // b:x} {a % b:x}", f"{a << s:x}", f"{a >> s:x}", f"{math.gcd(a, b):x}", f"{a}"]
        m = b | 1 if b > 2 else 7
        try:
            inverse = f"{pow(a, -1, m):x}"
        except ValueError:
            inverse = "none"
        lines.append(f"modinv {a:x} {m:x}")
        expected.append(inverse)
    out = tool.run(lines)
    wrong = [(l, o, e) for l, o, e in zip(lines, out, expected) if o != e]
    report(not wrong, f"{len(lines)} add/sub/mul/div/shift/gcd/inverse/decimal results equal Python's integers "
                      f"({len(wrong)} wrong)")
    for l, o, e in wrong[:3]:
        print(f"     {l}\n     got      {o}\n     expected {e}")

    lines, expected = [], []
    for _ in range(60):
        m = biased_number(rng, rng.randint(1, 32)) | 1
        if m < 3:
            m = 3
        base = biased_number(rng, rng.randint(1, 40))
        e = biased_number(rng, rng.randint(1, 32))
        for op in ("modexp", "modexps"):
            lines.append(f"{op} {base:x} {e:x} {m:x}")
            expected.append(f"{pow(base, e, m):x}")
    out = tool.run(lines)
    wrong = sum(o != e for o, e in zip(out, expected))
    report(wrong == 0, f"{len(lines)} modular exponentiations (moduli up to 1024 bits, both methods) "
                       f"equal pow() ({wrong} wrong)")

    candidates = [rng.getrandbits(rng.choice([16, 32, 64, 80])) | 1 for _ in range(400)]
    candidates += [p * q for p, q in [(1000003, 1000033), (2 ** 31 - 1, 2 ** 61 - 1), (3215031751, 1)]]
    out = tool.run([f"prime {c:x}" for c in candidates])
    wrong = sum(o != str(int(is_prime(c))) for o, c in zip(out, candidates))
    report(wrong == 0, f"primality of {len(candidates)} numbers equals a deterministic Miller-Rabin ({wrong} wrong)")


def check_rsa(tool, rng):
    keys = [tool.run([f"keygen {bits}"])[0].split() for bits in (512, 768, 1024)]
    good = True
    for n, e, d, p, q in ([int(x, 16) for x in key] for key in keys):
        lam = (p - 1) * (q - 1) // math.gcd(p - 1, q - 1)
        good &= n == p * q and e == 65537 and e * d % lam == 1 and is_prime(p) and is_prime(q) and p != q
    report(good, "generated keys (512, 768, 1024 bits): n = p q, p and q prime, e d = 1 mod lambda(n)")

    lines, expected = [], []
    for n, e, d, _, _ in ([int(x, 16) for x in key] for key in keys):
        for _ in range(10):
            message = rng.randbytes(rng.randrange(200))
            lines.append(f"sign {n:x} {d:x} {h(message)}")
            expected.append(pkcs1_sign(n, d, message).hex())
            forged = bytearray(pkcs1_sign(n, d, message + b"!"))
            lines.append(f"verify {n:x} {e:x} {h(message)} {forged.hex()}")
            expected.append("0")
            lines.append(f"verify {n:x} {e:x} {h(message)} {expected[-2]}")
            expected.append("1")
    out = tool.run(lines)
    wrong = sum(o != x for o, x in zip(out, expected))
    report(wrong == 0, f"{len(lines)} PKCS#1 v1.5 signatures and verifications equal a Python RFC 8017 "
                       f"implementation ({wrong} wrong)")

    # the same signatures through the CRT path (p and q given), which must agree bit for bit
    lines, expected = [], []
    for n, e, d, p, q in ([int(x, 16) for x in key] for key in keys):
        for _ in range(10):
            message = rng.randbytes(rng.randrange(100))
            lines.append(f"signcrt {n:x} {d:x} {p:x} {q:x} {h(message)}")
            expected.append(pkcs1_sign(n, d, message).hex())
    out = tool.run(lines)
    wrong = sum(o != x for o, x in zip(out, expected))
    report(wrong == 0, f"{len(lines)} signatures through the CRT path with blinding equal the Python ones "
                       f"({wrong} wrong)")
    return [[int(x, 16) for x in key] for key in keys]


def check_oaep(tool, rng, keys):
    lines, expected = [], []
    for n, e, d, p, q in keys:
        k = (n.bit_length() + 7) // 8
        if k < 66:
            continue  # a 512-bit modulus cannot hold the OAEP padding
        for _ in range(12):
            message = rng.randbytes(rng.choice([0, 1, 16, rng.randrange(k - 65)]))
            label = rng.randbytes(rng.choice([0, 0, 1, 20]))
            seed = rng.randbytes(32)
            cipher = oaep_encrypt(n, e, message, label, seed)
            lines.append(f"oaepenc {n:x} {e:x} {h(message)} {h(label)} {seed.hex()}")
            expected.append(cipher.hex())
            lines.append(f"oaepdec {n:x} {e:x} {d:x} {cipher.hex()} {h(label)}")
            expected.append(h(message))
            lines.append(f"oaepdeccrt {n:x} {e:x} {d:x} {p:x} {q:x} {cipher.hex()} {h(label)}")
            expected.append(h(message))
            flipped = bytearray(cipher)
            flipped[rng.randrange(k)] ^= 1 << rng.randrange(8)
            lines.append(f"oaepdec {n:x} {e:x} {d:x} {bytes(flipped).hex()} {h(label)}")
            expected.append("error")
            lines.append(f"oaepdec {n:x} {e:x} {d:x} {cipher.hex()} {label.hex() + '00'}")
            expected.append("error")
        too_long = rng.randbytes(k - 65)
        lines.append(f"oaepenc {n:x} {e:x} {too_long.hex()} - {rng.randbytes(32).hex()}")
        expected.append("error")
    for length in (0, 1, 31, 32, 33, 100):
        seed = rng.randbytes(rng.randrange(1, 40))
        lines.append(f"mgf1 {seed.hex()} {length}")
        expected.append(h(mgf1(seed, length)))
    out = tool.run(lines)
    wrong = [(l, o, x) for l, o, x in zip(lines, out, expected) if o != x]
    report(not wrong, f"{len(lines)} RSA-OAEP encryptions (given seeds), decryptions with and without the CRT "
                      f"parameters, damaged ciphertexts and MGF1 masks equal a Python RFC 8017 implementation "
                      f"({len(wrong)} wrong)")
    for l, o, x in wrong[:3]:
        print(f"     {l[:100]}\n     got      {o[:80]}\n     expected {x[:80]}")


def check_textbook(tool, rng, keys):
    lines, expected = [], []
    for n, e, d, _, _ in keys:
        for _ in range(8):
            m = rng.randrange(n)
            c = pow(m, e, n)
            lines += [f"textenc {m} {n} {e}", f"textdec {c} {n} {d}"]
            expected += [str(c), str(m)]
        lines += [f"textenc {n} {n} {e}", f"textenc {n + 5} {n} {e}", f"textenc 5 {n} 0", f"textenc 5 {n + 1} {e}"]
        expected += ["too-large", "too-large", "error", "error"]
    for n, e, d in ((3233, 17, 2753), (2 ** 127 - 1, 65537, pow(65537, -1, 2 ** 127 - 2))):
        m = rng.randrange(n)
        lines += [f"textenc {m} {n} {e}", f"textdec {pow(m, e, n)} {n} {d}"]
        expected += [str(pow(m, e, n)), str(m)]
    out = tool.run(lines)
    wrong = sum(o != x for o, x in zip(out, expected))
    report(wrong == 0, f"{len(lines)} textbook RSA operations on decimal strings equal Python's pow() and "
                       f"refuse bad input ({wrong} wrong)")


def check_with_cryptography(tool, rng):
    try:
        from cryptography.hazmat.primitives import hashes, padding
        from cryptography.hazmat.primitives.asymmetric import padding as rsa_padding
        from cryptography.hazmat.primitives.asymmetric import rsa
        from cryptography.hazmat.primitives.ciphers import Cipher, algorithms, modes
        from cryptography.hazmat.primitives.cmac import CMAC
    except ImportError:
        print("skipped: the cryptography package is not installed (AES-CBC, CMAC and RSA cross-checks)")
        return

    lines, expected = [], []
    for _ in range(200):
        key = rng.randbytes(rng.choice([16, 24, 32]))
        iv = rng.randbytes(16)
        message = rng.randbytes(rng.choice([0, 1, 15, 16, 17, rng.randrange(200)]))
        padder = padding.PKCS7(128).padder()
        encryptor = Cipher(algorithms.AES(key), modes.CBC(iv)).encryptor()
        cipher = encryptor.update(padder.update(message) + padder.finalize()) + encryptor.finalize()
        lines += [f"cbcenc {h(key)} {h(iv)} {h(message)}", f"cbcdec {h(key)} {h(iv)} {h(cipher)}"]
        expected += [cipher.hex(), h(message)]
        mac = CMAC(algorithms.AES(key))
        mac.update(message)
        lines.append(f"cmac {h(key)} {h(message)}")
        expected.append(mac.finalize().hex())
    out = tool.run(lines)
    wrong = sum(o != x for o, x in zip(out, expected))
    report(wrong == 0, f"{len(lines)} AES-CBC encryptions, decryptions and AES-CMAC tags equal the cryptography "
                       f"package ({wrong} wrong)")

    lines, expected = [], []
    for bits in (1024, 2048, 3072):
        key = rsa.generate_private_key(public_exponent=65537, key_size=bits)
        numbers = key.private_numbers()
        n, d = numbers.public_numbers.n, numbers.d
        for _ in range(3):
            message = rng.randbytes(rng.randrange(100))
            signature = key.sign(message, rsa_padding.PKCS1v15(), hashes.SHA256())
            lines += [f"sign {n:x} {d:x} {h(message)}", f"verify {n:x} 10001 {h(message)} {signature.hex()}"]
            expected += [signature.hex(), "1"]
    # OAEP: ciphertexts made by OpenSSL (through the package) decrypt here, in both key forms
    for bits in (1024, 2048, 3072):
        key = rsa.generate_private_key(public_exponent=65537, key_size=bits)
        numbers = key.private_numbers()
        n, e, d, p, q = numbers.public_numbers.n, 65537, numbers.d, numbers.p, numbers.q
        for _ in range(3):
            message = rng.randbytes(rng.randrange(bits // 8 - 66))
            label = rng.choice([b"", b"label"])
            oaep = rsa_padding.OAEP(mgf=rsa_padding.MGF1(hashes.SHA256()), algorithm=hashes.SHA256(),
                                    label=label or None)
            cipher = key.public_key().encrypt(message, oaep)
            lines += [f"oaepdec {n:x} {e:x} {d:x} {cipher.hex()} {h(label)}",
                      f"oaepdeccrt {n:x} {e:x} {d:x} {p:x} {q:x} {cipher.hex()} {h(label)}"]
            expected += [h(message), h(message)]
            # and ours decrypts in OpenSSL
            ours = tool.run([f"oaepenc {n:x} {e:x} {h(message)} {h(label)} {rng.randbytes(32).hex()}"])[0]
            lines.append("sha256 -")  # keeps the line counts of lines and expected equal
            expected.append(hashlib.sha256(b"").hexdigest() if key.decrypt(bytes.fromhex(ours), oaep) == message
                            else "OpenSSL could not decrypt")
    out = tool.run(lines)
    wrong = sum(o != x for o, x in zip(out, expected))
    report(wrong == 0, f"RSA signatures and OAEP ciphertexts with keys from the cryptography package (1024 to "
                       f"3072 bits) are identical, verify and decrypt, in both directions ({wrong} wrong)")


def check_files(tool, rng):
    key, iv, message = rng.randbytes(32).hex(), rng.randbytes(16).hex(), rng.randbytes(1000)
    with tempfile.TemporaryDirectory() as folder:
        plain, secret, back = (os.path.join(folder, name) for name in ("plain", "secret", "back"))
        with open(plain, "wb") as f:
            f.write(message)
        mask = os.umask(0)  # with the loosest umask only the program itself can keep a file private
        try:
            for command, source, target in (("cbc-encrypt", plain, secret), ("cbc-decrypt", secret, back)):
                subprocess.run([tool.path, command, key, iv, source, target], check=True)
        finally:
            os.umask(mask)
        with open(back, "rb") as f:
            report(f.read() == message, "file encrypted and decrypted again")
        report(all(stat.S_IMODE(os.stat(f).st_mode) == 0o600 for f in (secret, back)), "files written are private (0600)")


def main():
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("tool")
    parser.add_argument("--seed", type=int, default=4231)
    args = parser.parse_args()
    rng = random.Random(args.seed)
    tool = Tool(args.tool)
    check_hashes(tool, rng)
    check_bigint(tool, rng)
    keys = check_rsa(tool, rng)
    check_oaep(tool, rng, keys)
    check_textbook(tool, rng, keys)
    check_files(tool, rng)
    check_with_cryptography(tool, rng)
    print("differential tests: " + ("all passed" if failures == 0 else f"{failures} failed"))
    return 1 if failures else 0


if __name__ == "__main__":
    sys.exit(main())
