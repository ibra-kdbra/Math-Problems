# Solvatore

Solvatore searches for integral distinguishers of block ciphers, permutations and stream ciphers.
A primitive is described as a list of bit operations; Solvatore turns that description into a SAT
problem for the bit-based division property and asks CryptoMiniSat (through `pycryptosat`) which
output bits are balanced. The catalogue holds 69 descriptions, from PRESENT, SKINNY, QARMA and AES to
ChaCha, Keccak-f, ACORN and Trivium.

```text
$ .venv/bin/python -m solvatore balanced present -r 9 -c 1
PRESENT, 9 rounds, 63 active bits: 4 balanced bits 0,4,8,12
```

If input bit 1 is fixed and the other 63 bits take all $2^{63}$ values, output bits 0, 4, 8 and 12
of nine PRESENT rounds XOR to zero over those inputs, whatever the key.

## Quick start

```bash
python3 -m venv .venv
.venv/bin/pip install -r requirements.txt
.venv/bin/python -m solvatore list                       # the catalogue with metadata
.venv/bin/python -m solvatore balanced present -r 9 -c 1 # which bits are balanced?
.venv/bin/python -m solvatore scan present -r 9 -j 0     # try every constant bit on all cores
.venv/bin/python -m pytest tests                         # the tests
```

## The mathematics

### Integral property

Take a set $X$ of inputs in which the *active* bits take all values and the other bits are
constant. An output bit is *balanced* when its XOR over all of $f(X)$ is 0 for every key. A good
cipher should have no balanced bit after enough rounds; a balanced bit distinguishes it from a
random permutation and is the starting point of integral (square) attacks.

### Bit-based division property

For vectors $x, u \in \mathbb{F}_2^n$ write $x^u = \prod_{i:\,u_i = 1} x_i$. A multiset $X$ has the
division property $D_K$, for a set $K$ of vectors, when for every $u$

$$
\bigoplus_{x \in X} x^u = 0 \quad \text{unless } u \succeq k \text{ for some } k \in K
$$

($u \succeq k$: $u_i \ge k_i$ for all $i$). The input set above has $D_{\{k\}}$ with $k_i = 1$
exactly for the active bits. A round maps the property of its input to a property of its output,
and the propagation can be followed one vector at a time: a *division trail* is a sequence
$k = k^0 \to k^1 \to \dots \to k^R$ in which every step is allowed by the rules below. Output bit
$i$ is balanced after $R$ rounds when no trail ends in the unit vector $e_i$.

The rules for the basic operations (Xiang, Zhang, Bao and Lin; Sun, Wang and Wang), with every
value in $\{0, 1\}$:

| Operation | Allowed step |
| --- | --- |
| COPY $a \to (b_1, \dots, b_m)$ | $a = b_1 + \dots + b_m$ (so at most one $b_j$ is 1) |
| XOR $(a_1, \dots, a_m) \to b$ | $b = a_1 + \dots + a_m$ |
| AND $(a_1, a_2) \to b$ | $b = a_1 \lor a_2$ |
| XOR with a key or a constant | no change |

A linear map $y = Mx$ copies every $x_j$ to the rows that use it and XORs the copies of each row.
A modular addition $s = a + b \bmod 2^w$ is expanded into its ripple-carry circuit
$s_i = a_i \oplus b_i \oplus c_i$, $c_{i+1} = ((a_i \oplus c_i) \wedge (b_i \oplus c_i)) \oplus c_i$.
Adding a key word modulo $2^w$ is the same circuit with a second operand of division value 0.
An AND with a bit that is known to be zero is the zero function: a division value 1 cannot
disappear into it, so the other operand is forced to 0.

### S-boxes

For an S-box $S$ the step $u \to v$ is allowed when the algebraic normal form of
$S(x)^v = \prod_{i:\,v_i=1} S(x)_i$ contains a monomial $x^w$ with $w \succeq u$. Solvatore computes
the normal forms with the Möbius transform, keeps for every $u$ only the minimal $v$ (a larger $v$
is implied by a smaller one), and so obtains the division trail table of the S-box. For the SAT
solver the table becomes clauses over the $n + m$ bits of $(u, v)$: every pair that is not in the
table must be excluded, and the excluded points are covered by cubes, each grown from an uncovered
point by freeing one coordinate at a time while the cube still avoids every allowed pair. Each cube
is one clause. PRESENT's S-box needs 35 clauses, the AES S-box 280.

### The SAT model

Every bit of every intermediate state gets a Boolean variable, its division value, and every
operation adds the clauses of its rule. The clauses are stored per round, so a question about
$t \le R$ rounds uses only the first $t$ rounds. A query fixes the input vector and constrains the
output: *unsatisfiable* means *balanced*.

Finding all balanced bits of one input set does not need one query per bit. Solvatore asks for a
trail to any unit vector $e_i$ with $i$ still a candidate (an "exactly one of the candidates"
constraint); each satisfiable answer names an unbalanced bit, which leaves the candidates, and the
first unsatisfiable answer proves all remaining candidates balanced at once.

For such a question the clauses of the first $t$ rounds and the input vector, as unit clauses, go
to a *new* solver: CryptoMiniSat simplifies the instance (unit propagation, variable elimination,
probing) before it searches, which makes the run two to five times faster than assuming the input
vector on a long-lived solver (measurements below). Single trail queries (`trail_exists`,
`is_balanced`) use one incremental solver in which every round carries a guard literal that
assumptions switch on and off.

### Symmetries

If a bit permutation $\sigma$ commutes with the round (keys and constants ignored), output bit $b$
is balanced for the constant bits $C$ exactly when $\sigma(b)$ is balanced for $\sigma(C)$. Simon and
Simeck commute with the rotation of both words, Keccak-f and Ascon with the rotation of every lane
or word by one bit. A scan then asks one question per orbit of constant-bit choices and derives the
others: the 32 constant-bit positions of Simon32 form 2 orbits, so `scan simon32 -r 12` asks 2
questions instead of 32. Declared symmetries are checked on random states when the primitive is
built; `--no-symmetry` turns the reduction off.

### How exact is the model?

The SAT model follows the two-subset bit-based division property exactly, one round at a time. For
a small Simon-like round the model gives the same balanced bits as the transitions of the whole
round computed from its algebraic normal form, for every constant bit and every round count up to
the point where nothing is balanced (a test checks this). For Simon32 the model finds 12 rounds with
every output bit balanced and 13 rounds with the 16 bits of the right word balanced when one bit
of the left word is constant; there is no balanced bit after 14 rounds. The literature reports a
14-round integral distinguisher of Simon32 (15 with the three-subset division property). An
exhaustive computation over the $2^{31}$ inputs with random keys confirms that a 14-round
distinguisher exists: with input bit 20 constant, output bits 3, 5, 10, 12 and 25 XOR to zero after
14 rounds for every key tried, and bits 3, 5, 10, 12 of the left word are balanced after 13 rounds
as well. These cancellations are not visible to the two-subset rules (the three-subset property,
which counts trails modulo 2, is the tool that captures this kind of cancellation), so the model
reports a lower bound:
**a bit the model calls balanced is balanced, but a bit it calls unbalanced may be balanced anyway.**
`tests/test_simon.py` pins the 12 and 13 round results, the agreement with the exact round
relation, and a small Simon-like round (4-bit words) in which every output bit XORs to zero for 200
random keys after 5 and 6 rounds although the model certifies only some of them.

## Install

Python 3.12 or 3.13; the requirements are pinned (`pycryptosat` 5.18.0 brings CryptoMiniSat with
it, `pytest` runs the tests, `ruff` checks the code):

```bash
python3 -m venv .venv
.venv/bin/pip install -r requirements.txt
```

## Command line

```bash
.venv/bin/python -m solvatore list --family Feistel             # the catalogue, filtered
.venv/bin/python -m solvatore info present                      # metadata and model size
.venv/bin/python -m solvatore balanced present -r 9 -c 1        # balanced bits for one input set
.venv/bin/python -m solvatore balanced simon32 -r 12 -a 0-30    # ... given by its active bits
.venv/bin/python -m solvatore reach present -r 2 --start 0-62 --end 5   # is there a division trail?
.venv/bin/python -m solvatore scan present -r 9 -j 0            # every choice of one constant bit, all cores
.venv/bin/python -m solvatore scan skinny64 -r 10 -k 4 -p 24-27 # four constant bits among 24..27
.venv/bin/python -m solvatore rounds hight -m 22                # longest distinguisher, one constant bit
.venv/bin/python -m solvatore grow hight -r 16 -s 0 -b 2 -l 3   # fix more bits while some stay balanced
.venv/bin/python -m solvatore scan present -r 9 --json -o scan.json   # JSON lines + a report file
```

| Command | Options | What it does |
| --- | --- | --- |
| `list` | `--family TEXT`, `--kind TEXT`, `--json` | name, state size, family and summary of the primitives |
| `info NAME` | `--json` | family, reference, how the description is checked, operations, symmetries, model size |
| `balanced NAME -r R` | `-c BITS` constant bits or `-a BITS` active bits | the balanced bits after `R` rounds |
| `reach NAME -r R` | `--start BITS --end BITS` | does a division trail from the first vector to the second exist? |
| `scan NAME -r R` | `-k K` constant bits (default 1), `-p BITS` positions, `-j N` processes (0 = all cores), `--no-symmetry`, `--progress` | every distinguisher with `K` constant bits |
| `rounds NAME` | `-m MAX` (default 20), `-k K`, `-j N`, `--no-symmetry` | increases the rounds until no input with `K` constant bits has a balanced bit |
| `grow NAME -r R` | `-s BITS` start set, `-b BEAM` (default 8), `-l LEVELS` | adds constant bits one at a time while some bit stays balanced, keeping the `BEAM` best sets per level: distinguishers that need fewer chosen inputs |

Every command except `list` and `info` also takes `--json` (one JSON object per line on standard output:
`distinguisher` records and a final `summary`) and `-o FILE` (all records as one JSON document,
written to a temporary file and renamed, so a crash never leaves half a report). Bit lists are
written `0-3,7,10-12`, positions are numbered as in the description of the primitive, S-box and
word bits least significant first. `scan` shows a progress line with the estimated time of arrival
on a terminal (`--progress` / `--no-progress` override); each command prints its time on standard
error. Primitive names are not case-sensitive, a misspelled name gets a suggestion, and short names
(`simon`, `gift`, `qarma`, `testcipher`, ...) are aliases, listed at the end of `list`.

Limits that keep a typo from eating the machine: at most 1000 rounds, at most 5 million choices of
constant bits in one scan, bit positions are checked against the state size, at most 256
processes, report files are never written into a directory that does not exist, and nothing from
the command line is evaluated as code.

### Results and times

CPU time (user + system, `resource.getrusage`) of each command on a shared 4-core cloud machine
whose load average stayed above 20, so the wall-clock times were three to four times longer:

| Command | Result | CPU time |
| --- | --- | --- |
| `balanced present -r 9 -c 1` | 4 balanced bits: 0, 4, 8, 12 | 1.0 s |
| `scan present -r 9` | 28 constant-bit positions give a distinguisher: 0-19, 32-35, 48-51 | 24 s |
| `rounds present -m 12` | 9 rounds (none over 10 rounds for any constant bit) | 4 s |
| `rounds skinny64 -m 12` | 10 rounds | 50 s |
| `rounds gift64 -m 12` | 9 rounds | 30 s |
| `rounds rectangle -m 12` | 9 rounds | 20 s |
| `rounds hight -m 22` | 18 rounds | 20 s |
| `rounds twine -m 18` | 16 rounds | 21 s |
| `rounds simon32 -m 16` | 13 rounds (see "How exact is the model?") | 4.7 s |
| `rounds simeck32 -m 20` | 14 rounds | 6.2 s |
| `rounds qarma64-s1 -m 8` | 6 rounds | 394 s |
| `balanced skinny64 -r 10 -c 24-27` | no balanced bit | 1.9 s |
| `grow hight -r 16 -s 0 -b 2 -l 3` | four constant bits (60 active bits) still leave 10 balanced bits after 16 rounds, e.g. bits 0-3 give 8-16 and 24 | 97 s |

Before and after the fresh-solver and symmetry changes, CPU time of the same questions:

| Question | Incremental solver, no symmetry | Now | Speed-up |
| --- | --- | --- | --- |
| PRESENT, 9 rounds, constant bit 1 | 3.79 s | 0.83 s | 4.6x |
| PRESENT, 9 rounds, constant bits 0-7 (8 queries) | 42.1 s | 11.9 s | 3.5x |
| `scan present -r 9` (64 queries) | 69.6 s | 24.2 s | 2.9x |
| `rounds present -m 12` | 10.3 s | 4.1 s | 2.5x |
| Simon32, 13 rounds, constant bit 16 | 3.4 s | 2.0 s | 1.7x |
| Simon32, scan of all 32 constant bits, 12 rounds | 82.7 s | 1.5 s (2 orbits) | 55x |
| `rounds simon32 -m 16` | 164.8 s | 4.7 s | 35x |

`-j N` spreads a scan over `N` processes (every worker builds its own model); it adds no CPU
work (the PRESENT scan used 27 s of CPU on 4 processes), so the wall-clock time falls with the
number of idle cores, which the shared machine did not have.

## Library

```python
from solvatore import IntegralSearch
from solvatore.ciphers import get

search = IntegralSearch(get("present"), rounds=9)   # builds the SAT model of 9 rounds
active = search.active_bits([1])                    # every input bit except bit 1
print(search.balanced_bits(active))                 # [0, 4, 8, 12]
print(search.is_balanced(0, active, rounds=9))      # True
print(search.find_distinguisher(rounds=9))          # Distinguisher(rounds=9, constant=(0,), balanced=(0, 1, ...))
```

`IntegralSearch(primitive, rounds)` models `rounds` rounds; every query may ask about fewer.
Its methods: `is_balanced(bit, active, rounds)`, `balanced_bits(active, rounds, fresh=True)`,
`trail_exists(start, end, rounds)` (both vectors given by the positions of their ones),
`distinguishers(rounds, constant_count, positions, symmetry=True)` (a generator),
`find_distinguisher(rounds, constant_count)`, `candidate_sets(...)` and `statistics()`.
`solvatore.parallel.scan(primitive, rounds, constant_count, positions, jobs)` is the multi-process
scan, `solvatore.analysis` adds `longest_distinguisher(primitive, max_rounds)` and
`grow_constants(search, rounds)`, and `solvatore.ciphers.get(name)` / `CATALOGUE` / `ALIASES`
give the descriptions and their metadata.

### Example scripts

`examples/` has three small scripts that use the library and print each distinguisher in a classic
three-line form (`Found distinguisher!`, `Constant Bits:`, `Balanced Bits:`):

```bash
.venv/bin/python examples/analysis_present.py   # 9-round PRESENT, every constant bit (28 distinguishers)
.venv/bin/python examples/analysis_skinny.py    # 10-round SKINNY-64, bits 24-27 constant: no distinguisher
.venv/bin/python examples/analysis_optimal.py   # HIGHT, 18 rounds: fix more bits while some stay balanced
```

### Script-style interface

`solvatore.compat` has `CipherDescription` and `Solvatore` for scripts that name the state bits
`"s0"` ... `"sN"`, register named S-boxes and write permutations in cycle notation:

```python
from solvatore.compat import CipherDescription, Solvatore

present = CipherDescription(64)
present.add_sbox("S-box", SBOX)
for i in range(16):
    bits = [f"s{4 * i + k}" for k in range(4)]
    present.apply_sbox("S-box", bits, bits)
present.apply_permutation(["s1", "s16", "s4"])        # s1 -> s16 -> s4 -> s1; one call per cycle

solver = Solvatore()
solver.load_cipher(present)                           # or a Primitive
solver.set_rounds(9)
solver.is_bit_balanced(0, 9, {i for i in range(64) if i != 1})
solver.is_reachable(start_bits, end_bits, 9)
solver.distinguisher_exists(9)                        # (True, (constant_bit, balanced_bit)) or (False, None)
```

## Describing a primitive

A `Primitive` describes one round over `size` state bits numbered from 0. A word is a list of
positions, least significant bit first; an S-box reads the integer $\sum_k \mathrm{bit}_k 2^k$ from
its input positions. PRESENT, for example:

```python
from solvatore import Primitive

SBOX = (0xC, 0x5, 0x6, 0xB, 0x9, 0x0, 0xA, 0xD, 0x3, 0xE, 0xF, 0x8, 0x4, 0x7, 0x1, 0x2)

present = Primitive("PRESENT", 64)
present.add_key()                                    # XOR of the round key: no effect on the property
present.sbox_layer(SBOX, 4)                          # nibble j is bits 4j..4j+3, bit 4j least significant
present.permute([63 if i == 63 else 16 * i % 63 for i in range(64)])   # bit i moves to 16 i mod 63
```

| Method | Operation |
| --- | --- |
| `sbox(table, inputs, outputs=None)`, `sbox_layer(table, bits, positions=None)` | S-boxes, in place or onto other positions (DES's 6 to 4 bits) |
| `permute(mapping)`, `rotate_left(word, r)`, `rotate_right`, `swap(a, b)` | bit permutations; a dict moves only the bits it names |
| `xor(target, *sources)`, `xor_word(target, source)` | XOR, keeping the sources (`consume=True` empties them) |
| `and_xor(target, a, b)` | `target ^= a & b` |
| `modular_add(target, source)`, `modular_subtract` | words modulo $2^w$ |
| `linear(matrix, positions)`, `linear_rows(rows, positions)` | an invertible binary matrix |
| `scratch(n)`, `clear(positions)` | temporary bits inside a round (zero at its start and end), and discarding values |
| `add_key(positions, modular=False)`, `add_constant(positions, value)` | key material and constants |
| `add_symmetry(permutation)` | declares (and checks) a bit permutation that commutes with the round |

The same description runs on concrete bits: `primitive.evaluate(state_bits, rounds, keys)` applies
the rounds with the key material of each round, which is how the tests compare the descriptions
with published test vectors. `solvatore.layers` has helpers for finite-field matrices (MixColumns
over GF($2^b$) as a binary matrix), circulant matrices of cell rotations (QARMA) and cell permutations.

## Catalogue

`python -m solvatore list` prints the names. Each describes one round to be iterated, except where
noted.

| Family | Names |
| --- | --- |
| SPN, bit permutations | `present`, `gift64`, `gift128`, `rectangle`, `spongent88` ... `spongent272` |
| SPN, cells | `skinny64`, `skinny128`, `midori64`, `mantis` (forward round), `led`, `prince` (forward round), `aes`, `qarma64-s0`, `qarma64-s1`, `qarma64-s2` (forward round, S-boxes $\sigma_0, \sigma_1, \sigma_2$), `photon100` ... `photon288`, `toy` (a 16-bit example) |
| Feistel and generalised Feistel | `simon32` ... `simon128`, `simeck32`, `simeck48`, `simeck64`, `twine`, `lblock`, `des` (without IP and FP), `sm4`, `skipjack-a`, `skipjack-b` (rules A and B), `misty1` (two rounds of the 8-round cipher with the FL layer in front), `misty1-fo` (two rounds, FO only) |
| ARX | `speck32` ... `speck128`, `lea`, `hight`, `belt`, `chaskey`, `chacha` and `salsa20` (one double round), `norx32`, `norx64` |
| Sponge permutations | `keccak25` ... `keccak1600`, `ascon`, `gimli` (four rounds, one period of the swaps) |
| Stream ciphers (one initialisation clock) | `trivium`, `bivium`, `kreyvium`, `grain128a`, `acorn` (with $c_a = c_b = 1$, the message bit enters as key material), `acorn-iv` (the message bit is the first bit of a 128-bit IV register, so IV bits can be active) |

The functions in `solvatore.ciphers` also build non-iterated variants, for example
`spn.prince(forward, backward)`, `spn.mantis(r)`, `spn.qarma(sigma)`, `arx.chacha(rounds)`,
`permutations.gimli(rounds, first_round)` and `spn.aes(mix_columns=False)`.

The descriptions of PRESENT, GIFT-64, GIFT-128, SKINNY-64, SKINNY-128, LED, PRINCE, AES, QARMA-64,
Simon, Simeck, Speck, MISTY1, TWINE, LBlock, DES, SM4, Skipjack, BelT, HIGHT, LEA, ChaCha20, Salsa20,
Keccak-f[1600], Ascon and Gimli reproduce published test vectors when the tests supply the key
schedules (MISTY1: the ECB and CBC examples of RFC 2994 through four steps and the final FL layer, with the S-boxes read from the RFC text; QARMA-64: the three vectors of the specification for $\sigma_0, \sigma_1, \sigma_2$
through the complete cipher with its reflector). RECTANGLE, Midori64, MANTIS, PHOTON, SPONGENT,
NORX, Chaskey, Trivium, Bivium, Kreyvium, Grain-128a and ACORN are compared with independent
word-level implementations of their round functions (`info NAME` shows which kind of check each
description has).

### MISTY1

`misty1` models FL, FO and FI of RFC 2994 on bits: FI's 7-bit and 9-bit S-boxes S7 and S9 (read
from the RFC text into `solvatore/ciphers/misty_tables.py`), the FO network with its three FI calls,
and FL as `d1 ^= d0 & k1; d0 ^= d1 | k2` with the OR written as `a ^ k ^ (a & k)`. One search round is
a *step* of two cipher rounds, preceded by the FL layer that the cipher applies before every even
round: `D0 = FL(D0); D1 = FL(D1); D1 ^= FO(D0); D0 ^= FO(D1)`. Four steps are the eight rounds of
MISTY1; the keyed FL layer after round 8 is `misty.fl_layer()` and is not part of the step.
`misty1-fo` leaves FL out. State bits are the plaintext integer `D0 << 32 | D1`. The keys of FL
are operands of an AND and an OR, so the model loads them as key variables of division value 0
(`Primitive.load_key`), which lets the AND pass the other operand's division value on; XORs with
key material change nothing. The S-box clause sets are large (S9 has 9-bit inputs and outputs), so
a step is 186,000 clauses and the first model takes about 15 s to build (the S-box tables are cached).

## Tests

```bash
.venv/bin/python -m pytest tests                    # a few minutes
SOLVATORE_SLOW=1 .venv/bin/python -m pytest tests   # adds the full 9-round PRESENT scan and Simon32 13/14 rounds
.venv/bin/ruff check .                              # style and pyflakes
```

* `test_present.py`: PRESENT's balanced bits after 9 rounds for constant bit 0 (28 bits) and
  constant bit 1 (bits 0, 4, 8, 12), the absence of a 10-round distinguisher for every constant bit,
  and (slow) which constant bits give a 9-round distinguisher;
* `test_search.py`: the query API, independence of queries, fresh and incremental solvers agree,
  the zero-operand rule of AND, and soundness by brute force: for toy primitives that use every
  kind of operation, every bit the model calls balanced must XOR to zero over the whole input set
  for random keys;
* `test_simon.py`: the model equals the exact round relation on small Simon-like rounds; the Simon32
  results (12 rounds all bits, 13 rounds the right word, none after 14);
* `test_symmetry.py`: symmetry groups, declared symmetries, the symmetric scan equals the full scan,
  the parallel scan equals the sequential one, limits;
* `test_division.py`: normal forms, division tables against their definition, and that the clauses
  exclude exactly the pairs outside the table;
* `test_vectors.py`, `test_new_primitives.py` and `test_references.py`: the descriptions against test
  vectors (including QARMA-64) and reference round functions (including ACORN), MDS checks of the
  LED, PHOTON and AES matrices;
* `test_examples.py`: the example scripts with few rounds;
* `test_catalogue.py`, `test_cli.py` and `test_compat.py`: every catalogue entry builds and answers a
  one-round query, metadata and aliases, the command line (output formats, report files, errors,
  limits), and the script-style interface.

## References

1. Y. Todo, *Structural Evaluation by Generalized Integral Property*, EUROCRYPT 2015.
2. Y. Todo and M. Morii, *Bit-Based Division Property and Application to Simon Family*, FSE 2016
   ([eprint 2016/285](https://eprint.iacr.org/2016/285)).
3. Z. Xiang, W. Zhang, Z. Bao and D. Lin, *Applying MILP Method to Searching Integral Distinguishers
   Based on Division Property for 6 Lightweight Block Ciphers*, ASIACRYPT 2016.
4. L. Sun, W. Wang and M. Wang, *Automatic Search of Bit-Based Division Property for ARX Ciphers and
   Word-Based Division Property*, ASIACRYPT 2017.
5. R. Avanzi, *The QARMA Block Cipher Family*, IACR Transactions on Symmetric Cryptology 2017(1).
6. H. Wu, *ACORN: A Lightweight Authenticated Cipher (v3)*, CAESAR competition submission.
