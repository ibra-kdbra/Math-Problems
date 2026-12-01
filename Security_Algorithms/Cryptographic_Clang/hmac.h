#ifndef __HMAC_H__
#define __HMAC_H__

#include <stddef.h>
#include <stdint.h>

/* HMAC-SHA256 (RFC 2104, test vectors in RFC 4231): writes the 32-byte MAC of `length` bytes of
   `data` under a key of any length to mac_value. */
void hmac_sha256(const void *data, size_t length, const void *key, size_t keylen, uint8_t *mac_value);

#endif
