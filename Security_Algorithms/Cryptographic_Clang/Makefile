# Cryptography in C: AES (CBC, CMAC), SHA-256, HMAC-SHA-256, big integers and RSA.
#
#   make                   build the demos ./aes_client and ./signature_client
#   make test              build and run all tests under AddressSanitizer and UndefinedBehaviorSanitizer
#   make test SANITIZE=0   the same without sanitizers
#   make bench             build and run the benchmarks (not part of `make test`)
#   make clean             remove every build output
#
# The test programs also answer to the names test_mac (CMAC and HMAC), test_aes_cbc, test_bignum and
# bignum_test (big integers): `make test_mac` builds and runs just those.

CC ?= cc
CFLAGS ?= -O2 -g
WARNINGS := -std=c11 -Wall -Wextra -Wpedantic -Wshadow -Wconversion -Wstrict-prototypes \
            -Wmissing-prototypes -Wcast-qual -Wformat=2
SANITIZE ?= 1

LIBRARY := util random aes cbc cmac sha256 hmac bigint rsa oaep textbook sign
TESTS := test_aes test_cbc test_cmac test_sha256 test_hmac test_bigint test_rsa test_oaep test_textbook
DEMOS := aes_client signature_client

ifeq ($(SANITIZE),0)
TEST_DIR := build/test
TEST_FLAGS :=
else
TEST_DIR := build/test-sanitize
TEST_FLAGS := -fsanitize=address,undefined -fno-sanitize-recover=all -fno-omit-frame-pointer
endif

RELEASE_OBJS := $(LIBRARY:%=build/release/%.o)
TEST_OBJS := $(LIBRARY:%=$(TEST_DIR)/%.o)

.PHONY: all test clean bench test_mac test_aes_cbc test_bignum bignum_test
.SECONDARY:

all: $(DEMOS)

# --- demos --------------------------------------------------------------------------------------
$(DEMOS): %: build/release/demo_%.o $(RELEASE_OBJS)
	$(CC) $(CFLAGS) $^ -o $@

build/release/%.o: src/%.c
	@mkdir -p $(@D)
	$(CC) $(CFLAGS) $(WARNINGS) -MMD -MP -c $< -o $@

build/release/demo_%.o: demos/%.c
	@mkdir -p $(@D)
	$(CC) $(CFLAGS) $(WARNINGS) -MMD -MP -c $< -o $@

# --- tests --------------------------------------------------------------------------------------
$(TEST_DIR)/%.o: src/%.c
	@mkdir -p $(@D)
	$(CC) $(CFLAGS) $(TEST_FLAGS) $(WARNINGS) -MMD -MP -c $< -o $@

$(TEST_DIR)/%.o: tests/%.c
	@mkdir -p $(@D)
	$(CC) $(CFLAGS) $(TEST_FLAGS) $(WARNINGS) -MMD -MP -c $< -o $@

$(TEST_DIR)/demo_%.o: demos/%.c
	@mkdir -p $(@D)
	$(CC) $(CFLAGS) $(TEST_FLAGS) $(WARNINGS) -MMD -MP -c $< -o $@

$(TESTS:%=$(TEST_DIR)/%) $(TEST_DIR)/crypto_tool: %: %.o $(TEST_OBJS)
	$(CC) $(CFLAGS) $(TEST_FLAGS) $^ -o $@

$(DEMOS:%=$(TEST_DIR)/%): $(TEST_DIR)/%: $(TEST_DIR)/demo_%.o $(TEST_OBJS)
	$(CC) $(CFLAGS) $(TEST_FLAGS) $^ -o $@

test: $(TESTS:%=$(TEST_DIR)/%) $(TEST_DIR)/crypto_tool $(DEMOS:%=$(TEST_DIR)/%)
	@status=0; \
	for t in $(TESTS); do \
		echo "== $$t"; ./$(TEST_DIR)/$$t || status=1; \
	done; \
	echo "== aes_client"; ./$(TEST_DIR)/aes_client > /dev/null && echo "ok   aes_client runs and its checks pass" || status=1; \
	echo "== differential tests against Python"; \
	if command -v python3 > /dev/null; then python3 tests/crosscheck.py $(TEST_DIR)/crypto_tool || status=1; \
	else echo "skipped: python3 not found"; fi; \
	echo "== OpenSSL interoperability"; \
	sh tests/openssl_interop.sh $(TEST_DIR)/crypto_tool $(TEST_DIR)/signature_client || status=1; \
	if [ $$status -eq 0 ]; then echo "ALL TESTS PASSED"; else echo "SOME TESTS FAILED"; fi; \
	exit $$status

# --- benchmarks ---------------------------------------------------------------------------------
bench: build/release/bench
	./build/release/bench

build/release/bench: build/release/bench.o $(RELEASE_OBJS)
	$(CC) $(CFLAGS) $^ -o $@

build/release/bench.o: tests/bench.c
	@mkdir -p $(@D)
	$(CC) $(CFLAGS) $(WARNINGS) -MMD -MP -c $< -o $@

# --- the shorter test names ---------------------------------------------------------------------
define run_tests
@status=0; for t in $(1); do echo "== $$t"; ./$(TEST_DIR)/$$t || status=1; done; exit $$status
endef

test_mac: $(TEST_DIR)/test_cmac $(TEST_DIR)/test_hmac
	$(call run_tests,test_cmac test_hmac)
test_aes_cbc: $(TEST_DIR)/test_cbc
	$(call run_tests,test_cbc)
test_bignum bignum_test: $(TEST_DIR)/test_bigint
	$(call run_tests,test_bigint)

clean:
	rm -rf build $(DEMOS)

-include $(wildcard build/*/*.d)
