# Solvatore

Solvatore is a tool to help with the cryptanalysis of cryptographic primitives and enables a simply way to find integral distinguishers (for more details on the theory and cryptanalytic results see the paper [1]). It is based on the bit-based division property introduced in [2] and makes the process of carrying out this type of analysis very simple for many commonly used design strategies.

The main goal of this analysis is to find a distinguisher, which allows us to distinguish the primitive from a random function which can often be used to further construct a key-recovery attack. For any good cryptographic primitive such distinguishers should not exist and it is therefore important to evaluate this property.

The idea behind these integral distinguishers is that we have a set of inputs to the function **a1, a2, ...** which are all different in some positions, which we refer to as *active* bits, and the property we are looking for is that some the output bits **f(a1), f(a2), ...** are *balanced*. What we mean by balanced here is that if we sum up (XOR) all the outputs then the *balanced* bits will sum to 0 with a probability of 1.

## Install

Solvatore needs Python 3.9 or newer and the pycryptosat package (the Python bindings of
[CryptoMiniSat](https://github.com/msoos/cryptominisat)); `requirements.txt` also lists pytest for the tests:

```bash
python3 -m venv .venv
.venv/bin/pip install -r requirements.txt
```

This copy has been ported to Python 3 and tested with Python 3.13 and pycryptosat 5.18.0. The original
upstream code was only tested with Python 2 and does not work on Python 3 (every bit was reported as
unbalanced, and several cipher models failed to import).

## Running the analyses

Run the scripts from this directory, with the virtual environment active (`source .venv/bin/activate`):

| Script | What it does | Time (one core, 2.1 GHz Xeon) |
| --- | --- | --- |
| `python3 analysis_present.py` | 9-round PRESENT, every choice of one constant input bit | about 1.5 minutes |
| `python3 analysis_mibs.py` | 6-round MIBS, every choice of one constant input bit | about 70 minutes (most queries prove a bit balanced, which is slow) |
| `python3 analysis_skinny.py` | 10-round SKINNY-64 with input bits 24-27 constant | about 25 seconds; this nibble gives no distinguisher |
| `python3 analysis_optimal.py` | starts from all one-constant-bit 18-round HIGHT distinguishers and combines their constant bits while bits stay balanced | about 20 seconds |

`analysis_present.py` prints one block per constant bit that gives a distinguisher, for example

```
Found distinguisher!
Constant Bits:  1 (1,)
Balanced Bits:  4 [0, 4, 8, 12]
```

which means: if bit 1 of the input is fixed and the other 63 bits take all 2^63 values, then bits 0, 4,
8 and 12 of the state after 9 rounds XOR to zero over those inputs, whatever the key. Bits are numbered
as in the cipher description (`s0` ... `s63`).

## Tests

```bash
.venv/bin/python -m pytest tests                       # about 2 minutes
SOLVATORE_SLOW=1 .venv/bin/python -m pytest tests      # adds full scans, much longer
```

The tests import every cipher model and build a one-round SAT model of each, pin the 9-round PRESENT
distinguishers (balanced bits `[0, 4, 8, 12]` for constant bit 1, 28 balanced bits for constant bit 0)
and the absence of a 10-round one, check the PRESENT S-box against the specification, and cover the
solver API (`is_bit_balanced` with any iterable of active bits, reloading a cipher,
`distinguisher_exists`, `is_reachable`).

## Description of a cryptographic primitive

In the following we will look how to write a cipher description in order to carry out any further cryptanalysis. As an example we choose the lightweight block cipher [`PRESENT`](ciphers/present.py). For the bit-based division property we can ignore the details of the key schedule and only need to consider the update of the internal state.

We first define the S-box and bit-permutation (in cycle notation) which are used in PRESENT:

```python
from cipher_description import CipherDescription


present_sbox = [0xC, 0x5, 0x6, 0xB, 0x9, 0x0, 0xA, 0xD,
                0x3, 0xE, 0xF, 0x8, 0x4, 0x7, 0x1, 0x2]

present_permutations = present_permutations = [\
  ['s1', 's16', 's4'], ....
```

Next we have to define the state of the block cipher:

```python
present = CipherDescription(64)
```

We have a 64-bit block cipher, so we need 64 bits to represent the internal state. These bits will be represented as "s0,...,s63" internally. The next step is to define how the state is updated in a single round. In the case of the S-box we can simply add it to the `present` object and apply the S-box to the corresponding bits of the state.

```python
present.add_sbox('S-box', present_sbox)
for i in range(16):
    bits = ["s{}".format(4*i + 0),
            "s{}".format(4*i + 1),
            "s{}".format(4*i + 2),
            "s{}".format(4*i + 3)]
present.apply_sbox('S-box', bits, bits)
```

In a similar way we can simply apply each bit-permutation to the state:

```python
for p in present_permutations:
  present.apply_permutation(p)
```

Solvatore supports most of the operations which are used in the design of cryptographic primitives like S-boxes, permutations, modular addition or matrix multiplications.

## Cryptanalysis of the cipher

Now that we have a cipher description, we can use it to analysis PRESENT. We first have to include solvatore, the cipher description and create the `present` object:

```python
from itertools import combinations
from solvatore import Solvatore
from cipher_description import CipherDescription
from ciphers import present

cipher = present.present
rounds = 9
```

The next step is to setup solvatore and initialize it with the parameters:

```python
solver = Solvatore()
solver.load_cipher(cipher)
solver.set_rounds(rounds)
```

We are now ready to find bit-based division property distinguishers for PRESENT. All we have to do is to define a set of *active* bits and then we can use Solvatore to check if a bit after 9 rounds is *balanced*. A simple way to check if any distinguisher exists is to only have a single bit constant and test all possible position for this constant bit:

```python
for bits in combinations(range(64), 1):
    constant_bits = bits
    active_bits = {i for i in range(64) if i not in constant_bits}
```

Next, we will test for each position whether the bit is *balanced* after 9 rounds. If at least one of the bits is balanced we have found a distinguisher:

```python
    balanced_bits = []
    for i in range(cipher.state_size):
        if solver.is_bit_balanced(i, rounds, active_bits):
            balanced_bits.append(i)

    if len(balanced_bits) > 0:
        print("Found distinguisher!")
```

### References

[1] [Finding Integral Distinguishers with Ease](https://eprint.iacr.org/2018/688.pdf)

[2] [Bit-Based Division Property and Application to Simon Family](https://eprint.iacr.org/2016/285)

### Origin and licence

Solvatore was written by Zahra Eskandari, Andreas Brasen Kidmose, Stefan Kölbl and Tyge Tiessen, the
authors of [1]. This directory is [kste/solvatore](https://github.com/kste/solvatore), reformatted, and is
included under the MIT licence in [`LICENSE`](LICENSE).
