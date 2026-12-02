/* SPDX-License-Identifier: MIT
 * bignum.h: another name for bigint.h (unsigned big integers). The type is `bigint`, also available
 * as `bignum`; the functions are bi_add, bi_sub, bi_mul, bi_divmod, bi_modexp, bi_from_dec, ... */
#ifndef CC_BIGNUM_H
#define CC_BIGNUM_H

#include "bigint.h"

typedef bigint bignum;

#endif
