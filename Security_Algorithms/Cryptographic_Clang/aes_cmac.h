#ifndef __AES_CMAC_H__
#define __AES_CMAC_H__

#include <stdint.h>
#include <string.h>
#include <stdlib.h>

/* AES-CMAC (RFC 4493, NIST SP 800-38B) with a 16-byte key: writes the 16-byte MAC of `length`
   bytes of input to mac_value. */
void aes_cmac(const uint8_t *input, unsigned long length, const uint8_t *key, uint8_t *mac_value);

#endif
