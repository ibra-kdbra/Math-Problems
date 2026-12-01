"""Building blocks shared by the cipher models: finite-field matrices and cell permutations.

Cells (nibbles, bytes) are stored least significant bit first: cell ``j`` of ``b`` bits occupies
positions ``offset + b*j .. offset + b*j + b - 1``. Field elements of GF(2^b) are integers whose
bit ``k`` is the coefficient of ``x^k``; ``modulus`` is the reduction polynomial including its
leading term (``0x13`` is x^4 + x + 1, ``0x11B`` is the AES polynomial).
"""

from __future__ import annotations

from collections.abc import Sequence
from itertools import combinations

from .primitive import Primitive


def gf_multiply(a: int, b: int, modulus: int) -> int:
    degree = modulus.bit_length() - 1
    product = 0
    while b:
        if b & 1:
            product ^= a
        b >>= 1
        a <<= 1
        if a >> degree & 1:
            a ^= modulus
    return product


def gf_inverse(a: int, modulus: int) -> int:
    """Multiplicative inverse (0 maps to 0)."""
    degree = modulus.bit_length() - 1
    for candidate in range(1, 1 << degree):
        if gf_multiply(a, candidate, modulus) == 1:
            return candidate
    return 0


def gf_matrix_product(left: Sequence[Sequence[int]], right: Sequence[Sequence[int]], modulus: int) -> list[list[int]]:
    size, inner, columns = len(left), len(right), len(right[0])
    result = [[0] * columns for _ in range(size)]
    for i in range(size):
        for j in range(columns):
            for k in range(inner):
                result[i][j] ^= gf_multiply(left[i][k], right[k][j], modulus)
    return result


def gf_matrix_power(matrix: Sequence[Sequence[int]], exponent: int, modulus: int) -> list[list[int]]:
    result = [[int(i == j) for j in range(len(matrix))] for i in range(len(matrix))]
    for _ in range(exponent):
        result = gf_matrix_product(result, matrix, modulus)
    return result


def serial_matrix(last_row: Sequence[int]) -> list[list[int]]:
    """Companion-style matrix: row ``i < d-1`` selects cell ``i+1``, the last row is given."""
    d = len(last_row)
    rows = [[int(j == i + 1) for j in range(d)] for i in range(d - 1)]
    return rows + [list(last_row)]


def gf_determinant(matrix: Sequence[Sequence[int]], modulus: int) -> int:
    """Determinant over GF(2^b) by Gaussian elimination."""
    rows = [list(r) for r in matrix]
    n = len(rows)
    determinant = 1
    for column in range(n):
        pivot = next((i for i in range(column, n) if rows[i][column]), None)
        if pivot is None:
            return 0
        rows[column], rows[pivot] = rows[pivot], rows[column]
        determinant = gf_multiply(determinant, rows[column][column], modulus)
        inverse = gf_inverse(rows[column][column], modulus)
        for i in range(column + 1, n):
            if rows[i][column]:
                factor = gf_multiply(rows[i][column], inverse, modulus)
                rows[i] = [x ^ gf_multiply(factor, y, modulus) for x, y in zip(rows[i], rows[column], strict=False)]
    return determinant


def is_mds(matrix: Sequence[Sequence[int]], modulus: int) -> bool:
    """A matrix is MDS when every square sub-matrix is non-singular."""
    n = len(matrix)
    for k in range(1, n + 1):
        for rows in combinations(range(n), k):
            for columns in combinations(range(n), k):
                sub = [[matrix[r][c] for c in columns] for r in rows]
                if gf_determinant(sub, modulus) == 0:
                    return False
    return True


def binary_rows(matrix: Sequence[Sequence[int]], cell_bits: int, modulus: int | None) -> list[int]:
    """The GF(2)-linear map of ``matrix`` acting on a column of cells, as row bit masks over the
    ``len(matrix) * cell_bits`` bits of the column. With ``modulus=None`` the entries must be 0/1
    and mean "copy the cell" (a binary matrix on cells)."""
    rows = []
    for _i, row in enumerate(matrix):
        for k in range(cell_bits):              # output bit k of cell i
            mask = 0
            for j, entry in enumerate(row):
                for m in range(cell_bits):      # input bit m of cell j
                    if modulus is None:
                        image = entry << m if entry in (0, 1) else None
                        if image is None:
                            raise ValueError("binary cell matrices take entries 0 and 1")
                    else:
                        image = gf_multiply(entry, 1 << m, modulus)
                    if image >> k & 1:
                        mask |= 1 << (cell_bits * j + m)
            rows.append(mask)
    return rows


def cell_mapping(order: Sequence[int], cell_bits: int, offset: int = 0) -> dict[int, int]:
    """Bit mapping of a cell permutation in which new cell ``i`` is old cell ``order[i]``."""
    mapping = {}
    for new_cell, old_cell in enumerate(order):
        for k in range(cell_bits):
            mapping[offset + cell_bits * old_cell + k] = offset + cell_bits * new_cell + k
    return mapping


def apply_columns(cipher: Primitive, rows: Sequence[int], columns: Sequence[Sequence[int]], cell_bits: int) -> None:
    """Apply the same linear map (``rows`` from :func:`binary_rows`) to several columns, each given
    as its list of cell indices."""
    for cells in columns:
        positions = [cell_bits * c + k for c in cells for k in range(cell_bits)]
        cipher.linear_rows(rows, positions)


def word_rotation_rows(width: int, rotations: Sequence[int], keep: bool = False) -> list[int]:
    """Rows of ``x -> (x <<< r1) ^ (x <<< r2) ^ ...`` (``^ x`` when ``keep``), left rotations."""
    rows = []
    for i in range(width):
        mask = 1 << i if keep else 0
        for r in rotations:
            mask ^= 1 << ((i - r) % width)
        rows.append(mask)
    return rows


def rotation_circulant_rows(exponents: Sequence[int], cell_bits: int) -> list[int]:
    """Rows of the map on a column of ``len(exponents)`` cells given by the circulant matrix whose
    first row holds ``rho^e`` for each exponent ``e`` (``0`` means a zero entry) and where ``rho``
    rotates a ``cell_bits``-bit cell left by one bit. Entry ``(i, j)`` is
    ``exponents[(j - i) % len(exponents)]``."""
    n = len(exponents)
    rows = []
    for i in range(n):
        for k in range(cell_bits):              # output bit k of cell i
            mask = 0
            for j in range(n):
                e = exponents[(j - i) % n]
                if e:
                    mask |= 1 << (cell_bits * j + (k - e) % cell_bits)
            rows.append(mask)
    return rows
