# Solvatore

Solvatore searches for integral distinguishers of block ciphers, permutations and stream ciphers.
A primitive is described as a list of bit operations; Solvatore turns that description into a SAT
problem for the bit-based division property and asks CryptoMiniSat (through `pycryptosat`) which
output bits are balanced. The catalogue holds 61 descriptions, from PRESENT, SKINNY and AES to
ChaCha, Keccak-f and Trivium.

```text
$ .venv/bin/python -m solvatore balanced present -r 9 -c 1
PRESENT, 9 rounds, 63 active bits: 4 balanced bits 0,4,8,12
```

If input bit 1 is fixed and the other 63 bits take all $2^{63}$ values, output bits 0, 4, 8 and 12
of nine PRESENT rounds XOR to zero over those inputs, whatever the key.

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
operation adds the clauses of its rule. The model for $R$ rounds is built once; the clauses of
round $r$ carry a guard literal, so a question about $t \le R$ rounds switches the later rounds off
through solver assumptions. A query fixes the input vector and the output vector with assumptions:
*unsatisfiable* means *balanced*.

Finding all balanced bits of one input set does not need one query per bit. Solvatore asks for a
trail to any unit vector $e_i$ with $i$ still a candidate (an "exactly one of the candidates"
constraint); each satisfiable answer names an unbalanced bit, which leaves the candidates, and the
first unsatisfiable answer proves all remaining candidates balanced at once.

## Install

Python 3.12 or 3.13; the requirements are pinned (`pycryptosat` 5.18.0 brings CryptoMiniSat with
it, `pytest` runs the tests):

```bash
python3 -m venv .venv
.venv/bin/pip install -r requirements.txt
```

## Command line

```bash
.venv/bin/python -m solvatore list                              # the catalogue
.venv/bin/python -m solvatore balanced present -r 9 -c 1        # balanced bits for one input set
.venv/bin/python -m solvatore balanced simon32 -r 12 -a 0-30    # ... given by its active bits
.venv/bin/python -m solvatore scan present -r 9                 # every choice of one constant bit
.venv/bin/python -m solvatore scan skinny64 -r 10 -k 4 -p 24-27 # four constant bits among 24..27
.venv/bin/python -m solvatore rounds hight -m 22                # longest distinguisher, one constant bit
.venv/bin/python -m solvatore grow hight -r 16 -s 0 -b 2 -l 3   # fix more bits while some stay balanced
```

| Command | Options | What it does |
| --- | --- | --- |
| `list` | | names and summaries of the catalogue |
| `balanced NAME -r R` | `-c BITS` constant bits or `-a BITS` active bits | the balanced bits after `R` rounds |
| `scan NAME -r R` | `-k K` constant bits (default 1), `-p BITS` positions to choose them from | every distinguisher with `K` constant bits |
| `rounds NAME` | `-m MAX` (default 20), `-k K` | increases the rounds until no input with `K` constant bits has a balanced bit |
| `grow NAME -r R` | `-s BITS` start set, `-b BEAM` (default 8), `-l LEVELS` | adds constant bits one at a time while some bit stays balanced, keeping the `BEAM` best sets per level: distinguishers that need fewer chosen inputs |

Bit lists are written `0-3,7,10-12`. Each command prints its time on standard error.

Results and times on one core of a 4-core cloud machine:

| Command | Result | Time |
| --- | --- | --- |
| `balanced present -r 9 -c 1` | 4 balanced bits: 0, 4, 8, 12 | 3 s |
| `scan present -r 9` | 28 constant-bit positions give a distinguisher: 0-19, 32-35, 48-51 | 1 min |
| `rounds present -m 12` | 9 rounds (none over 10 rounds for any constant bit) | 10 s |
| `rounds skinny64 -m 12` | 10 rounds | 1 min |
| `rounds gift64 -m 12` | 9 rounds | 1 min |
| `rounds rectangle -m 12` | 9 rounds | 35 s |
| `rounds hight -m 22` | 18 rounds | 16 s |
| `rounds simon32 -m 16` | 13 rounds | 2.5 min |
| `balanced skinny64 -r 10 -c 24-27` | no balanced bit | 2 s |
| `grow hight -r 16 -s 0 -b 2 -l 3` | constant bits 0-3 (60 active bits) still leave 10 balanced bits after 16 rounds | 1 min |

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
Its methods: `is_balanced(bit, active, rounds)`, `balanced_bits(active, rounds)`,
`trail_exists(start, end, rounds)` (both vectors given by the positions of their ones),
`distinguishers(rounds, constant_count, positions)` (a generator) and
`find_distinguisher(rounds, constant_count)`. `solvatore.analysis` adds
`longest_distinguisher(primitive, max_rounds)` and `grow_constants(search, rounds)`.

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

The same description runs on concrete bits: `primitive.evaluate(state_bits, rounds, keys)` applies
the rounds with the key material of each round, which is how the tests compare the descriptions
with published test vectors. `solvatore.layers` has helpers for finite-field matrices (MixColumns
over GF($2^b$) as a binary matrix) and cell permutations.

## Catalogue

`python -m solvatore list` prints the names. Each describes one round to be iterated, except where
noted.

| Family | Names |
| --- | --- |
| SPN, bit permutations | `present`, `gift64`, `gift128`, `rectangle`, `spongent88` ... `spongent272` |
| SPN, cells | `skinny64`, `skinny128`, `midori64`, `mantis` (forward round), `led`, `prince` (forward round), `aes`, `photon100` ... `photon288` |
| Feistel and generalised Feistel | `simon32` ... `simon128`, `simeck32`, `simeck48`, `simeck64`, `twine`, `lblock`, `des` (without IP and FP), `sm4`, `skipjack-a`, `skipjack-b` (rules A and B) |
| ARX | `speck32` ... `speck128`, `lea`, `hight`, `belt`, `chaskey`, `chacha` and `salsa20` (one double round), `norx32`, `norx64` |
| Sponge permutations | `keccak25` ... `keccak1600`, `ascon`, `gimli` (four rounds, one period of the swaps) |
| Stream ciphers (one initialisation clock) | `trivium`, `bivium`, `kreyvium`, `grain128a` |

The functions in `solvatore.ciphers` also build non-iterated variants, for example
`spn.prince(forward, backward)`, `spn.mantis(r)`, `arx.chacha(rounds)`, `permutations.gimli(rounds, first_round)`
and `spn.aes(mix_columns=False)`.

The descriptions of PRESENT, GIFT-64, GIFT-128, SKINNY-64, SKINNY-128, LED, PRINCE, AES, Simon,
Simeck, Speck, TWINE, LBlock, DES, SM4, Skipjack, BelT, HIGHT, LEA, ChaCha20, Salsa20, Keccak-f[1600],
Ascon and Gimli reproduce published test vectors when the tests supply the key schedules. RECTANGLE,
Midori64, MANTIS, PHOTON, SPONGENT, NORX, Chaskey, Trivium, Bivium, Kreyvium and Grain-128a are
compared with independent word-level implementations of their round functions.

## Tests

```bash
.venv/bin/python -m pytest tests                    # about 1.5 minutes
SOLVATORE_SLOW=1 .venv/bin/python -m pytest tests   # adds the full 9-round PRESENT scan (1 minute more)
```

* `test_present.py`: PRESENT's balanced bits after 9 rounds for constant bit 0 (28 bits) and
  constant bit 1 (bits 0, 4, 8, 12), the absence of a 10-round distinguisher for every constant bit,
  and (slow) which constant bits give a 9-round distinguisher;
* `test_search.py`: the query API, independence of queries, and soundness by brute force: for toy
  primitives that use every kind of operation, every bit the model calls balanced must XOR to zero
  over the whole input set for random keys;
* `test_division.py`: normal forms, division tables against their definition, and that the clauses
  exclude exactly the pairs outside the table;
* `test_vectors.py` and `test_references.py`: the descriptions against test vectors and reference
  round functions, MDS checks of the LED, PHOTON and AES matrices;
* `test_catalogue.py` and `test_cli.py`: every catalogue entry builds and answers a one-round query,
  and the command line.

## References

1. Y. Todo, *Structural Evaluation by Generalized Integral Property*, EUROCRYPT 2015.
2. Y. Todo and M. Morii, *Bit-Based Division Property and Application to Simon Family*, FSE 2016
   ([eprint 2016/285](https://eprint.iacr.org/2016/285)).
3. Z. Xiang, W. Zhang, Z. Bao and D. Lin, *Applying MILP Method to Searching Integral Distinguishers
   Based on Division Property for 6 Lightweight Block Ciphers*, ASIACRYPT 2016.
4. L. Sun, W. Wang and M. Wang, *Automatic Search of Bit-Based Division Property for ARX Ciphers and
   Word-Based Division Property*, ASIACRYPT 2017.
