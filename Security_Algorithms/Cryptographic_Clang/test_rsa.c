/* RSA tests: RSASSA-PKCS1-v1_5 / SHA-256 known answers, textbook RSA against Python's pow(),
   big-endian byte conversion, input validation and a small generated key.
   Build and run with `make test`.

   The 2048-bit key was generated with `openssl genpkey -algorithm RSA -pkeyopt rsa_keygen_bits:2048`
   and the expected signatures with `openssl dgst -sha256 -sign key.pem` (OpenSSL 3.0.13). PKCS#1 v1.5
   signatures are deterministic, so sign() must reproduce them byte for byte. The key exists only as a
   test vector. */
#include <stdio.h>
#include <stdint.h>
#include <stdlib.h>
#include <string.h>
#include "bignum.h"
#include "rsa.h"
#include "sign.h"

static int failures = 0;
#define CHECK(cond, name) do { int ok_ = (cond); printf("%s %s\n", ok_ ? "ok  " : "FAIL", name); failures += !ok_; } while (0)

static const char *N =
    "215042229921323313387307418254078070678630132507476304492545474298868563794471456745635924652626"
    "081289154118134241478735866351184111361302145154271944488791978108535433387067294384310306258562"
    "614144867455101600570031678062714827569139774338322323701441982066297369746638923215646325616342"
    "348653895244140478824059419587280106829549412159723273117465422573951664255006408631152951476338"
    "716826546766376107471568428049315752572404353320210847336502765022368507657957200229102873982260"
    "826334790699498459299738339784704068387753686873347236139274647492657019050784445700719436948755"
    "87524169645078159185308028143231187579357";
static const char *D =
    "122357214302854057344899730330875249944399616113093235798511081322074686724992609091730833426864"
    "619547317653618961269848489498079794813051512776031872224652530077166887575014715467460080876173"
    "762629691737503069796549754718077359660241118529625088893705410855733843750128407566892770224963"
    "092318900066435730278159974890990058368075958434431510350326893996835444075695247589618986989354"
    "599135461869596704391470183944616607654021283658255698830160678246601285317785756616061561143107"
    "977695460402778012492593235680097828298684584055870512304197017533962678730238281901221400796252"
    "7284758206724285320812787154919654625345";
static const char *E = "65537";

/* openssl dgst -sha256 -sign key.pem of "abc" and of "The quick brown fox jumps over the lazy dog" */
static const char *SIG_ABC =
    "6acd6b714f5c4266df7ecc428378c08ecaaae77ae3953f635df61faee799a714775a7018009e24f6db72254efcf1c4d3"
    "5fc94b76109a32549a32a3404888b75c8fd1122ad4bf0c4166ec3ab60658533d0caaefc51b944d58232ad9231b20523e"
    "dc34c31d2a04767c964c05dfbd088b24508c05a28b797269207302c556f74fffcde3f22558ad1295b075bad14782ca5c"
    "1faec962a8e6d75a8b2e0f609f54adf295efdfd7e533628ffdee14067d856974b65fe9af7916a020bf0374a3903c86f9"
    "099011372ddeb0c2afb970a63dd554378a67f4efdd2f20e1b0f4394edfd8f3eca38bcea188eb4115f49b761a66cc8640"
    "053566d2fd8a8aacd1fd4559bc115759";
static const char *SIG_FOX =
    "7cd2cd76d7e8ddcbe454c75c0c06e1e48a03a05eccb0ffb3e1edbe469cbc8c0ad0b1efebb117209ff2e28fcee678657e"
    "0c7d5b2b90e719606ebade6d694d6fadf96918fa54ebef1ab7c14fdb0db2776f0b108ca9250e604de72d0704f19a9498"
    "1646e0002ef63bddc57cc5d023e53194838bca31944b9be9654fd96a3cb7214a0c71ee0b4533982bb47aa8a05daa4b5a"
    "ac446555dcf8ddbd0619edd84522da4fc0066dbb8949133f7a96c58eab24bb51813deef5047fcb535b098a8e31c326b6"
    "2f3164b795c7bd2151ebdede49591ad299886b141a6601c3d58798348ac91babfd00a1bace9bad0ea52078dbd1d45e6d"
    "8f51a736392efac50d14d2cba58cf72a";

/* textbook RSA: Python pow(123456789012345678901234567890, 65537, N) */
static const char *TEXTBOOK_M = "123456789012345678901234567890";
static const char *TEXTBOOK_C =
    "211374112743289774316092563185052119231909491226486532969055182204688959466092339975494414082310"
    "325024859200604934509181354409117500583826468591637864067085496803378448002259496722007487405718"
    "255462096167674145665356591236582159123457170971119664193503685696556985409599219278625602032252"
    "937400613370858388288245056781769764257485005098408985793463818997808853594266075115954111521437"
    "420198730326815838048739606031815404107107168803790178512343698492045618848324150575846114837888"
    "086040143562749057929939789311783927998043888143260970428342242359291831947786024226729368865834"
    "38511177470619221404014536072011320971882";

static void hex(const char *s, uint8_t *out)
{
    size_t i;
    for (i = 0; s[2 * i]; i++)
        sscanf(s + 2 * i, "%2hhx", &out[i]);
}

static void test_pkcs1_known_answers(void)
{
    const char *abc = "abc", *fox = "The quick brown fox jumps over the lazy dog";
    uint8_t expected_abc[256], expected_fox[256], sig[RSA_MAX_SIGNATURE_LEN];
    int len;
    hex(SIG_ABC, expected_abc);
    hex(SIG_FOX, expected_fox);

    len = sign(abc, strlen(abc), N, D, sig, sizeof sig);
    CHECK(len == 256 && memcmp(sig, expected_abc, 256) == 0, "sign(\"abc\") equals the OpenSSL signature");
    len = sign(fox, strlen(fox), N, D, sig, sizeof sig);
    CHECK(len == 256 && memcmp(sig, expected_fox, 256) == 0, "sign(fox) equals the OpenSSL signature");

    CHECK(verify(abc, strlen(abc), N, E, expected_abc, 256) == 1, "verify accepts the OpenSSL signature of \"abc\"");
    CHECK(verify(fox, strlen(fox), N, E, expected_fox, 256) == 1, "verify accepts the OpenSSL signature of fox");
    CHECK(verify(abc, strlen(abc), N, E, expected_fox, 256) == 0, "verify rejects the signature of another message");
    CHECK(verify(abc, 2, N, E, expected_abc, 256) == 0, "verify rejects a truncated message");

    memcpy(sig, expected_abc, 256);
    sig[100] ^= 0x10;
    CHECK(verify(abc, strlen(abc), N, E, sig, 256) == 0, "verify rejects a signature with one flipped bit");
    CHECK(verify(abc, strlen(abc), N, E, expected_abc, 255) == 0, "verify rejects a signature of the wrong length");
    memset(sig, 0xff, 256);
    CHECK(verify(abc, strlen(abc), N, E, sig, 256) == 0, "verify rejects a signature >= n");
    CHECK(sign(abc, strlen(abc), N, D, sig, 255) == -1, "sign refuses a buffer shorter than the modulus");
    CHECK(sign(abc, strlen(abc), "12x", D, sig, sizeof sig) == -1, "sign rejects a malformed modulus");
    CHECK(verify(abc, strlen(abc), N, "", expected_abc, 256) == 0, "verify rejects a malformed exponent");
}

static void test_textbook(void)
{
    static char c[1024], m[1024];
    CHECK(rsa_encrypt(c, TEXTBOOK_M, N, E) == 0 && strcmp(c, TEXTBOOK_C) == 0, "textbook encryption equals Python pow()");
    CHECK(rsa_decrypt(m, c, N, D) == 0 && strcmp(m, TEXTBOOK_M) == 0, "textbook decryption returns the message");
    CHECK(rsa_encrypt(c, "12a", N, E) == -1, "rsa_encrypt rejects non-digits");
    CHECK(rsa_encrypt(c, N, N, E) == -1, "rsa_encrypt rejects input >= n");
    CHECK(rsa_encrypt(c, "5", "0", E) == -1, "rsa_encrypt rejects a zero modulus");
}

static void test_byte_conversion(void)
{
    const uint8_t in[5] = {0x00, 0x01, 0x02, 0x03, 0x04};
    uint8_t out[8];
    bignum *b = bignum_alloc();
    char *s;

    bignum_from_bytes(b, in, sizeof in);
    s = bignum_tostring(b);
    CHECK(strcmp(s, "16909060") == 0, "OS2IP(00 01 02 03 04) = 0x01020304");
    free(s);
    CHECK(bignum_bits(b) == 25, "bit length of 0x01020304 is 25");

    memset(out, 0xee, sizeof out);
    CHECK(bignum_to_bytes(b, out, 6) == 0 && memcmp(out, "\x00\x00\x01\x02\x03\x04", 6) == 0 && out[6] == 0xee,
          "I2OSP pads with leading zeros and writes exactly len bytes");
    CHECK(bignum_to_bytes(b, out, 3) == -1, "I2OSP fails when the number needs more bytes");

    bignum_from_bytes(b, in, 0);
    CHECK(bignum_iszero(b), "OS2IP of no bytes is 0");
    bignum_free(b);
}

/* generates a 512-bit key (fast) and checks e * d = 1 mod phi and a sign/verify round trip */
static void test_generated_key(void)
{
    static char n[256], d[256], e[256], phi[256];
    uint8_t sig[RSA_MAX_SIGNATURE_LEN];
    bignum *bn_e = bignum_alloc(), *bn_d = bignum_alloc(), *bn_phi = bignum_alloc(), *t = bignum_alloc();
    char *s;
    int len;

    rsa_generate_key_pair(n, d, e, phi, 32);
    bignum_fromstring(bn_e, e);
    bignum_fromstring(bn_d, d);
    bignum_fromstring(bn_phi, phi);
    bignum_multiply(t, bn_e, bn_d);
    bignum_imod(t, bn_phi);
    s = bignum_tostring(t);
    CHECK(strcmp(e, "65537") == 0 && strcmp(s, "1") == 0, "generated key: e = 65537 and e * d = 1 mod phi");
    free(s);
    bignum_fromstring(t, n);
    CHECK(bignum_bits(t) == 512, "generated key: modulus has 512 bits");

    len = sign("hello", 5, n, d, sig, sizeof sig);
    CHECK(len == 64 && verify("hello", 5, n, e, sig, (size_t)len) == 1, "generated key: sign/verify round trip");

    bignum_free(bn_e); bignum_free(bn_d); bignum_free(bn_phi); bignum_free(t);
}

int main(void)
{
    test_pkcs1_known_answers();
    test_textbook();
    test_byte_conversion();
    test_generated_key();
    printf("%s (%d failure%s)\n", failures ? "FAILED" : "all RSA tests passed", failures, failures == 1 ? "" : "s");
    return failures ? 1 : 0;
}
