# Educational cryptography in C: AES (ECB block, CBC, CMAC), SHA-256, HMAC-SHA256 and RSA.
#
#   make              build the demos aes_client and signature_client
#   make test         build and run the known-answer and unit tests under AddressSanitizer and
#                     UndefinedBehaviorSanitizer (SANITIZE=0 builds them without sanitizers)
#   make clean        remove everything the build creates

CC = gcc
CFLAGS = -std=c11 -O2 -Wall -Wextra
DEPFLAGS = -MMD -MP

SANITIZE ?= 1
ifeq ($(SANITIZE),1)
  SANITIZE_FLAGS = -fsanitize=address,undefined -fno-sanitize-recover=undefined -fno-omit-frame-pointer
else ifeq ($(SANITIZE),0)
  SANITIZE_FLAGS =
else
  SANITIZE_FLAGS = $(SANITIZE)
endif
TEST_CFLAGS = -std=c11 -g -O1 -Wall -Wextra $(SANITIZE_FLAGS)

AES_OBJS = aes_client.o aes.o aes_cbc.o aes_cmac.o
SIGNATURE_OBJS = signature_client.o sha256.o hmac.o bignum.o rsa.o sign.o

# each test program and the library sources it is linked with
TESTS = test_aes test_aes_cbc test_mac test_sha256 test_bignum bignum_test test_rsa
test_aes_SRCS = aes.c
test_aes_cbc_SRCS = aes.c aes_cbc.c
test_mac_SRCS = aes.c aes_cmac.c hmac.c sha256.c
test_sha256_SRCS = sha256.c
test_bignum_SRCS = bignum.c
bignum_test_SRCS = bignum.c
test_rsa_SRCS = bignum.c rsa.c sign.c sha256.c

LIB_SRCS = aes.c aes_cbc.c aes_cmac.c sha256.c hmac.c bignum.c rsa.c sign.c
HEADERS = $(wildcard *.h)

.PHONY: all aes signature test clean

all: aes_client signature_client

# old target names
aes: aes_client
signature: signature_client

aes_client: $(AES_OBJS)
	$(CC) $(LDFLAGS) $^ -o $@

signature_client: $(SIGNATURE_OBJS)
	$(CC) $(LDFLAGS) $^ -o $@

%.o: %.c
	$(CC) $(CFLAGS) $(DEPFLAGS) -c $< -o $@

$(TESTS): %: %.c $(LIB_SRCS) $(HEADERS) Makefile
	$(CC) $(TEST_CFLAGS) $< $($@_SRCS) -o $@

test: $(TESTS)
	@set -e; for t in $(TESTS); do echo "== $$t"; ./$$t; done

clean:
	rm -f *.o *.d aes_client signature_client $(TESTS)

-include $(wildcard *.d)
