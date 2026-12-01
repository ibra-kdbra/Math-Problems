/* SPDX-License-Identifier: MIT
 * Random bytes from the operating system (/dev/urandom), for keys, IVs and prime candidates. */
#ifndef CC_RANDOM_H
#define CC_RANDOM_H

#include <stddef.h>

/* Fills buf with n random bytes. Returns 0 on success, -1 if the system source cannot be read. */
int random_bytes(void *buf, size_t n);

#endif
