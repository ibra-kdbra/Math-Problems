#ifndef __SECURE_ZERO_H__
#define __SECURE_ZERO_H__

#include <stddef.h>

/* Overwrite len bytes at p with zeros. The stores go through a volatile pointer, so the compiler
   cannot drop them as dead stores the way it may drop a memset() just before free(). Call it on key
   material (key schedules, HMAC pads, private-key bignums) before the memory is released. */
static inline void secure_zero(void *p, size_t len)
{
    volatile unsigned char *v = (volatile unsigned char *)p;
    while (len--)
        *v++ = 0;
}

#endif
