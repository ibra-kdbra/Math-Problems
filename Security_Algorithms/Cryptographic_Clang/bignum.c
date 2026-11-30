#include "bignum.h"

//initial capacity for a bignum structure.
#define BIGNUM_DEFAULT_CAPACITY 20
#define RADIX 4294967296UL
#define HALFRADIX 2147483648UL

#define MAX(a,b) ((a) > (b) ? (a) : (b))
#define MIN(a,b) ((a) > (b) ? (b) : (a))

//some constants
static uint32_t DATA0[1] = {0};
static uint32_t DATA1[1] = {1};
static uint32_t DATA2[1] = {2};
static uint32_t DATA3[1] = {3};
static uint32_t DATA4[1] = {4};
static uint32_t DATA5[1] = {5};
static uint32_t DATA6[1] = {6};
static uint32_t DATA7[1] = {7};
static uint32_t DATA8[1] = {8};
static uint32_t DATA9[1] = {9};
static uint32_t DATA10[1] = {10};

bignum NUMS[11] = {{1, 1, DATA0},{1, 1, DATA1},{1, 1, DATA2},
                   {1, 1, DATA3},{1, 1, DATA4},{1, 1, DATA5},
                   {1, 1, DATA6},{1, 1, DATA7},{1, 1, DATA8},
                   {1, 1, DATA9},{1, 1, DATA10}};

//allocate memory and initialize a bignum, return a pointer
bignum * bignum_alloc()
{
	bignum* b = malloc(sizeof(bignum));
	b->length = 0;
	b->capacity = BIGNUM_DEFAULT_CAPACITY;
	b->data = calloc(BIGNUM_DEFAULT_CAPACITY, sizeof(uint32_t));
	return b;
}

//Free memory used by a bignum.
void bignum_free(bignum* b)
{
	free(b->data);
	free(b);
}

int bignum_iszero(bignum* b)
{
	return b->length == 0 || (b->length == 1 && b->data[0] == 0);
}

int bignum_isodd(bignum *b)
{
    if (b->length == 0)
        return 0;
    return (b->data[0] & 1);
}

int bignum_isequal(bignum* b1, bignum* b2)
{
	int i;
	if(bignum_iszero(b1) && bignum_iszero(b2)) return 1;
	else if(bignum_iszero(b1)) return 0;
	else if(bignum_iszero(b2)) return 0;
	else if(b1->length != b2->length) return 0;
	for(i = 0; i < b1->length; i ++)
		if(b1->data[i] != b2->data[i])
            return 0;
	return 1;
}

int bignum_isgreater(bignum* b1, bignum* b2)
{
	int i;
	if(bignum_iszero(b1) && bignum_iszero(b2)) return 0;
	else if(bignum_iszero(b1)) return 0;
	else if(bignum_iszero(b2)) return 1;
	else if(b1->length != b2->length)
        return b1->length > b2->length;
	for(i = b1->length - 1; i >= 0; i--)
    {
		if(b1->data[i] != b2->data[i])
            return b1->data[i] > b2->data[i];
	}
	return 0;
}

int bignum_isless(bignum* b1, bignum* b2)
{
	int i;
	if(bignum_iszero(b1) && bignum_iszero(b2)) return 0;
	else if(bignum_iszero(b1)) return 1;
	else if(bignum_iszero(b2)) return 0;
	else if(b1->length != b2->length)
        return b1->length < b2->length;
	for(i = b1->length - 1; i >= 0; i--)
    {
		if(b1->data[i] != b2->data[i])
            return b1->data[i] < b2->data[i];
	}
	return 0;
}

int bignum_isgeq(bignum* b1, bignum* b2)
{
	return !bignum_isless(b1, b2);
}

int bignum_isleq(bignum* b1, bignum* b2)
{
	return !bignum_isgreater(b1, b2);
}

// fill buf with len bytes from the operating system's cryptographically secure generator
static void secure_random_bytes(void *buf, size_t len)
{
    FILE *f = fopen("/dev/urandom", "rb");
    if(f == NULL || fread(buf, 1, len, f) != len)
    {
        fprintf(stderr, "bignum_random: cannot read /dev/urandom\n");
        abort();
    }
    fclose(f);
}

//generate a random number of given bytes (from the OS CSPRNG, never rand())
void bignum_random(int bytes, bignum *result)
{
    result->length = bytes / 4;
    if(result->capacity < bytes / 4)
    {
        result->capacity = bytes / 4;
        result->data = realloc(result->data, sizeof(uint32_t) * result->capacity);
    }
    secure_random_bytes(result->data, sizeof(uint32_t) * (size_t)(bytes / 4));
    // keep the representation normalised: no leading zero limbs
    while(result->length > 1 && result->data[result->length - 1] == 0)
        result->length--;
}

//add two bignums in place
void bignum_iadd(bignum* source, bignum* add)
{
	bignum* temp = bignum_alloc();
	bignum_add(temp, source, add);
	bignum_copy(temp, source);
	bignum_free(temp);
}

//source += 2
void bignum_iadd_2(bignum* source)
{
    bignum_iadd(source, &NUMS[2]);
}

//result = b1 + b2
void bignum_add(bignum* result, bignum* b1, bignum* b2) {
	uint64_t sum, carry = 0;
	int i;
	int n = MAX(b1->length, b2->length);
	if(n + 1 > result->capacity)
	{
		result->capacity = n + 1;
		result->data = realloc(result->data, result->capacity * sizeof(uint32_t));
	}
	/* Add limb by limb in 64 bits so the carry is exact, also when a limb is 0xFFFFFFFF. */
	for(i = 0; i < n; i++)
	{
		sum = carry;
		if(i < b1->length) sum += b1->data[i];
		if(i < b2->length) sum += b2->data[i];
		result->data[i] = (uint32_t)sum;
		carry = sum >> 32;
	}
	if(carry)
	{
		result->length = n + 1;
		result->data[n] = 1;
	}
	else
		result->length = n;
}

//inplace substract
void bignum_isubtract(bignum* source, bignum* sub)
{
	bignum* temp = bignum_alloc();
	bignum_subtract(temp, source, sub);
	bignum_copy(temp, source);
	bignum_free(temp);
}

//result = b1-b2
void bignum_subtract(bignum* result, bignum* b1, bignum* b2)
{
	int length, i;
	uint32_t carry, diff, temp;

    length = carry = 0;
	if(b1->length > result->capacity)
    {
		result->capacity = b1->length;
		result->data = realloc(result->data, result->capacity * sizeof(uint32_t));
	}

	/* Subtract limb by limb in 64 bits so the borrow is exact, also when a limb of b2 is 0xFFFFFFFF
	 * (carry + 0xFFFFFFFF used to wrap to 0 in 32 bits and lose the borrow). Requires b1 >= b2. */
	for(i = 0; i < b1->length; i++)
    {
		const uint64_t sub = (uint64_t)carry + (i < b2->length ? b2->data[i] : 0);
		const uint64_t limb = b1->data[i];
		diff = (uint32_t)(limb - sub);
		carry = sub > limb ? 1 : 0;
		result->data[i] = diff;
		if(result->data[i] != 0)
            length = i + 1;
	}
	(void)temp;
	result->length = length;
}

void bignum_imultiply(bignum* source, bignum* mult)
{
	bignum* temp = bignum_alloc();
	bignum_multiply(temp, source, mult);
	bignum_copy(temp, source);
	bignum_free(temp);
}

void bignum_multiply(bignum* result, bignum* b1, bignum* b2)
{
	int i, j, k;
	uint32_t carry, temp;
	uint64_t prod; //intermediate product
	if(b1->length + b2->length > result->capacity)
    {
		result->capacity = b1->length + b2->length;
		result->data = realloc(result->data, result->capacity * sizeof(uint32_t));
	}
	for(i = 0; i < b1->length + b2->length; i++)
        result->data[i] = 0;

	for(i = 0; i < b1->length; i++)
    {
		for(j = 0; j < b2->length; j++)
        {
			prod = (b1->data[i] * (uint64_t)b2->data[j]) + (uint64_t)(result->data[i+j]);
			carry = (uint32_t)(prod / RADIX);

			/* Add carry to the next uint32_t over, but this may cause further overflow.. propogate */
			k = 1;
			while(carry > 0)
            {
				temp = result->data[i+j+k] + carry;
				if(temp < result->data[i+j+k]) carry = 1;
				else carry = 0;
				result->data[i+j+k] = temp; /* Already wrapped in unsigned arithmetic */
				k++;
			}

			prod = (result->data[i+j] + b1->data[i] * (uint64_t)b2->data[j]) % RADIX; /* Again, should not overflow... */
			result->data[i+j] = prod; /* Add */
		}
	}
	/* Drop every leading zero limb (a zero operand leaves several); comparisons rely on it. */
	result->length = b1->length + b2->length;
	while(result->length > 0 && result->data[result->length - 1] == 0)
        result->length--;
}

//source = source / div
void bignum_idivide(bignum *source, bignum *div)
{
	bignum *q = bignum_alloc();
    bignum *r = bignum_alloc();
	bignum_divide(q, r, source, div);
	bignum_copy(q, source);
	bignum_free(q);
	bignum_free(r);
}

//source /= 2
void bignum_idivide_2(bignum *source)
{
    bignum_idivide(source, &NUMS[2]);
}


//remainder = source % div
void bignum_mod(bignum* source, bignum *div, bignum* remainder)
{
	bignum *q = bignum_alloc();
	bignum_divide(q, remainder, source, div);
	bignum_free(q);
}

//source = source/div. remainder = source - source/div
void bignum_idivider(bignum* source, bignum* div, bignum* rem)
{
	bignum *q = bignum_alloc();
	bignum_divide(q, rem, source, div);
	bignum_copy(q, source);
	bignum_free(q);
}

//source = source % modulus
void bignum_imod(bignum* source, bignum* modulus) {
	bignum *q = bignum_alloc();
    bignum *r = bignum_alloc();
	bignum_divide(q, r, source, modulus);
	bignum_copy(r, source);
	bignum_free(q);
	bignum_free(r);
}

/* Knuth, TAOCP vol. 2, section 4.3.1, Algorithm D: divides u (m limbs) by v (n limbs, n >= 2,
 * v[n-1] != 0, m >= n), little-endian 32-bit limbs. Writes m - n + 1 quotient limbs to q and n
 * remainder limbs to r. */
static void divide_limbs(const uint32_t *u, int m, const uint32_t *v, int n, uint32_t *q, uint32_t *r)
{
	const uint64_t b = RADIX;
	uint32_t *un = malloc((size_t)(m + 1) * sizeof(uint32_t));
	uint32_t *vn = malloc((size_t)n * sizeof(uint32_t));
	int i, j;

	/* D1: normalise so that the divisor's top limb has its high bit set. */
	const int s = __builtin_clz(v[n - 1]);
	for(i = n - 1; i > 0; i--)
		vn[i] = (uint32_t)((v[i] << s) | (s ? (uint64_t)v[i - 1] >> (32 - s) : 0));
	vn[0] = v[0] << s;
	un[m] = s ? (uint32_t)((uint64_t)u[m - 1] >> (32 - s)) : 0;
	for(i = m - 1; i > 0; i--)
		un[i] = (uint32_t)((u[i] << s) | (s ? (uint64_t)u[i - 1] >> (32 - s) : 0));
	un[0] = u[0] << s;

	for(j = m - n; j >= 0; j--)
	{
		/* D3: estimate the quotient digit from the top two limbs, then refine it with the third so
		 * that it is at most one too large. */
		const uint64_t top = ((uint64_t)un[j + n] << 32) | un[j + n - 1];
		uint64_t qhat = top / vn[n - 1];
		uint64_t rhat = top - qhat * vn[n - 1];
		while(qhat >= b || qhat * vn[n - 2] > ((rhat << 32) | un[j + n - 2]))
		{
			qhat--;
			rhat += vn[n - 1];
			if(rhat >= b)
				break;
		}

		/* D4: multiply and subtract qhat * vn from the current window of un. */
		int64_t borrow = 0, t;
		for(i = 0; i < n; i++)
		{
			const uint64_t p = qhat * vn[i];
			t = (int64_t)un[i + j] - borrow - (int64_t)(p & 0xFFFFFFFFu);
			un[i + j] = (uint32_t)t;
			borrow = (int64_t)(p >> 32) - (t >> 32);
		}
		t = (int64_t)un[j + n] - borrow;
		un[j + n] = (uint32_t)t;

		/* D5/D6: if the subtraction went negative, qhat was one too large; add v back. */
		q[j] = (uint32_t)qhat;
		if(t < 0)
		{
			uint64_t carry = 0;
			q[j]--;
			for(i = 0; i < n; i++)
			{
				carry += (uint64_t)un[i + j] + vn[i];
				un[i + j] = (uint32_t)carry;
				carry >>= 32;
			}
			un[j + n] = (uint32_t)(un[j + n] + carry);
		}
	}

	/* D8: unnormalise the remainder. */
	for(i = 0; i < n - 1; i++)
		r[i] = (uint32_t)((un[i] >> s) | (s ? (uint64_t)un[i + 1] << (32 - s) : 0));
	r[n - 1] = un[n - 1] >> s;

	free(un);
	free(vn);
}

/* Copies `len` limbs into b, dropping leading zero limbs (zero becomes the single limb 0). */
static void bignum_set_limbs(bignum *b, const uint32_t *limbs, int len)
{
	while(len > 1 && limbs[len - 1] == 0)
		len--;
	if(len < 1)
		len = 1;
	if(b->capacity < len)
	{
		b->capacity = len;
		b->data = realloc(b->data, (size_t)len * sizeof(uint32_t));
	}
	memmove(b->data, limbs, (size_t)len * sizeof(uint32_t));
	b->length = len;
	if(len == 1 && limbs[0] == 0)
		b->data[0] = 0;
}

//quotient = b1 // b2
//remainder = b1 % b2
void bignum_divide(bignum* quotient, bignum* remainder, bignum* b1, bignum* b2) {
	if(bignum_iszero(b2))
	{
		fprintf(stderr, "bignum_divide: division by zero\n");
		abort();
	}
	if(bignum_isless(b1, b2))
	{
		bignum_copy(b1, remainder);
		bignum_fromint(quotient, 0);
		return;
	}

	const int m = b1->length, n = b2->length;
	uint32_t *q = calloc((size_t)(m - n + 1 + 1), sizeof(uint32_t));
	uint32_t *r = calloc((size_t)n + 1, sizeof(uint32_t));
	if(n == 1)
	{
		/* single-limb divisor: schoolbook division */
		uint64_t rem = 0;
		int i;
		for(i = m - 1; i >= 0; i--)
		{
			const uint64_t cur = (rem << 32) | b1->data[i];
			q[i] = (uint32_t)(cur / b2->data[0]);
			rem = cur % b2->data[0];
		}
		r[0] = (uint32_t)rem;
		bignum_set_limbs(quotient, q, m);
		bignum_set_limbs(remainder, r, 1);
	}
	else
	{
		divide_limbs(b1->data, m, b2->data, n, q, r);
		bignum_set_limbs(quotient, q, m - n + 1);
		bignum_set_limbs(remainder, r, n);
	}
	free(q);
	free(r);
}

//dest = source
void bignum_copy(bignum* source, bignum* dest)
{
	dest->length = source->length;
	if(source->capacity > dest->capacity)
    {
		dest->capacity = source->capacity;
		dest->data = realloc(dest->data, dest->capacity * sizeof(uint32_t));
	}
	memcpy(dest->data, source->data, dest->length * sizeof(uint32_t));
}

//b = 0
void bignum_set_zero(bignum *b)
{
    int i;
    for(i = 0; i < b->length; i++)
        b->data[i] = 0;
    b->length = 0;
}

//load a bignum from an unsigned integer.
void bignum_fromint(bignum* b, uint32_t num)
{
    bignum_set_zero(b);
	b->length = 1;
	if(b->capacity < 1)
    {
		b->capacity = 1;
		b->data = realloc(b->data, sizeof(uint32_t));
	}
	b->data[0] = num;
}

//load bignum from a string ended with '\0'
void bignum_fromstring(bignum* b, char* string)
{
	int i, len = 0;
    len = strlen(string);
    bignum_set_zero(b);
	for(i = 0; i < len; i++)
    {
		if(i != 0)
            bignum_imultiply(b, &NUMS[10]);
		bignum_iadd(b, &NUMS[string[i] - '0']);
	}
}

//convert bignum to a string
char * bignum_tostring(bignum* b)
{
	int cap = 100;
    int len = 0;
    int i;
	char* buffer;
	bignum *copy;
    bignum *remainder;

    uint32_t tmp;

    buffer = malloc(cap * sizeof(char));
	if(bignum_iszero(b))
    {
        buffer[0] = '0';
        buffer[1] = '\0';
    }
	else
    {
        copy = bignum_alloc();
        remainder = bignum_alloc();

		bignum_copy(b, copy);
		while(!bignum_iszero(copy))
        {
			bignum_idivider(copy, &NUMS[10], remainder);
			buffer[len++] = remainder->data[0] + '0';
			if(len >= cap)
            {
				cap *= 2;
				buffer = realloc(buffer, cap * sizeof(char));
			}
		}
        //flip around
		for(i = 0; i < (len / 2); i++)
        {
            tmp = buffer[i];
            buffer[i] = buffer[len - i - 1];
            buffer[len - i - 1] = tmp;
        }
        buffer[len] = '\0';
        bignum_free(copy);
        bignum_free(remainder);
	}
    return buffer;
}
