/* SPDX-License-Identifier: MIT
 * secure_zero(): overwrites secret bytes in a way the compiler cannot drop as a dead store. It is
 * secure_wipe() of util.h under a second name. */
#ifndef CC_SECURE_ZERO_H
#define CC_SECURE_ZERO_H

#include "util.h"

static inline void secure_zero(void *p, size_t n)
{
    secure_wipe(p, n);
}

#endif
