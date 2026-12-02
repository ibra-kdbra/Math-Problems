/* SPDX-License-Identifier: MIT */
#include "util.h"

void secure_wipe(void *p, size_t n)
{
    /* writes through a volatile pointer are observable behaviour and cannot be optimised away */
    volatile uint8_t *bytes = (volatile uint8_t *)p;
    while (n--)
        *bytes++ = 0;
}

int ct_equal(const void *a, const void *b, size_t n)
{
    const uint8_t *x = (const uint8_t *)a, *y = (const uint8_t *)b;
    uint8_t diff = 0;
    for (size_t i = 0; i < n; i++)
        diff |= (uint8_t)(x[i] ^ y[i]);
    /* diff - 1 has its top bit set exactly when diff == 0 */
    return (int)((unsigned)(diff - 1) >> 8 & 1);
}
