#include <stdio.h>
#include <stdint.h>
#include <stdlib.h>
#include <string.h>

#include "sha256.h"
#include "hmac.h"
#include "rsa.h"
#include "bignum.h"
#include "sign.h"


char message[] = "If someone loves a flower, of which just one single blossom \
grows in all the millions and millions of stars, it is enough to make him \
happy just to look at the stars. He can say to himself, \"Somewhere, my \
flower is there...\" But if the sheep eats the flower, in one moment all his \
stars will be darkened... And you think that is not important!";



void print_hex(uint8_t *ptr, int len)
{
    int i;
    for (i = 0; i < len; i++)
        printf("%2.2x", ptr[i]);
    printf("\n");
}

void sha256_test()
{
    int len;
    uint8_t hash[SHA256_HASH_LEN];
    sha256_ctx_t ctx;
    sha256_init(&ctx);

    len = strlen(message);

    sha256_update(&ctx, message, len);
    sha256_finish(&ctx, hash);

    printf("************SHA-256*************\n");
    printf("message:\n%s\n", message);
    printf("digest:\n");
    print_hex(hash, SHA256_HASH_LEN);
}

void hmac_sha256_test()
{
    uint8_t key[] = "secretkey";
    uint8_t mac[SHA256_HASH_LEN];
    int keylen, msglen;

    keylen = strlen(key);
    msglen = strlen(message);

    printf("************HMAC-SHA-256*************\n");
    hmac_sha256(message, msglen, key, keylen, mac);
    print_hex(mac, SHA256_HASH_LEN);
}

// Generates a fresh 2048-bit key pair; no key material is stored in the source.
void rsa_key_gen_test(char *n, char *d, char *e)
{
    printf("************RSA_KEY_GEN*************\n");
    rsa_generate_key_pair(n, d, e, NULL, 128);
    printf("n=%s\nd=%s\ne=%s\n",n,d,e);
}

// Signs the message with the generated private key and verifies it with the public key; a
// modified message must not verify.
void rsa_signature_test(char *n, char *d, char *e)
{
    char *signature;
    puts("************RSA Signature*************");
    signature = sign(message, strlen(message), n, d);
    puts(verify(message, strlen(message), n, e, signature) ? "match!" : "no match!");

    message[0] ^= 1;  // tamper with one bit
    puts(verify(message, strlen(message), n, e, signature) ? "tampered message: match (unexpected!)"
                                                           : "tampered message: no match (as expected)");
    message[0] ^= 1;
    free(signature);
}

int main()
{
    static char n[2048], d[2048], e[2048];
    sha256_test();
    hmac_sha256_test();
    rsa_key_gen_test(n, d, e);
    rsa_signature_test(n, d, e);
    return 0;
}
