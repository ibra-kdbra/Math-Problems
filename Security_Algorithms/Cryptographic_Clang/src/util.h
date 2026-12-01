/* SPDX-License-Identifier: MIT
 * Small helpers shared by every module: wiping secrets, constant-time comparison and big-endian
 * loads and stores. */
#ifndef CC_UTIL_H
#define CC_UTIL_H

#include <stddef.h>
#include <stdint.h>

/* Overwrites n bytes with zeros in a way the compiler may not remove as a "dead store". Every module
 * calls it on keys, round keys, pads and intermediate values before they go out of scope. */
void secure_wipe(void *p, size_t n);

/* 1 if the n bytes at a and b are equal, 0 otherwise. The running time depends only on n, not on
 * where the first difference is, so it is safe for comparing MACs and signatures. */
int ct_equal(const void *a, const void *b, size_t n);

static inline uint32_t load_be32(const uint8_t *p)
{
    return (uint32_t)p[0] << 24 | (uint32_t)p[1] << 16 | (uint32_t)p[2] << 8 | (uint32_t)p[3];
}

static inline void store_be32(uint8_t *p, uint32_t v)
{
    p[0] = (uint8_t)(v >> 24);
    p[1] = (uint8_t)(v >> 16);
    p[2] = (uint8_t)(v >> 8);
    p[3] = (uint8_t)v;
}

static inline void store_be64(uint8_t *p, uint64_t v)
{
    store_be32(p, (uint32_t)(v >> 32));
    store_be32(p + 4, (uint32_t)v);
}

#endif
