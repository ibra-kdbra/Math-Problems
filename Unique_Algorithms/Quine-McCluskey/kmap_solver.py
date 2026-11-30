"""Quine-McCluskey minimisation of Boolean functions.

Implicants are strings over ``0``, ``1`` and ``-`` (one character per variable,
``A`` first), for example ``"1-0"`` is ``AC'``.  Internally an implicant is the
pair ``(value, mask)``: ``mask`` has a 1 for every ``-`` and ``value`` holds the
fixed bits (0 at the ``-`` positions).

A minimum sum of products is a cover of the minterms by prime implicants with
the fewest terms and, among those, the fewest literals.
"""

import math

MAX_VARIABLES = 26  # one letter per variable, A to Z


class KMap:
    def __init__(self, num_of_vars: int, minterms: set, dont_cares: set):
        """
        Initializes the KMap object
        """
        if not 1 <= num_of_vars <= MAX_VARIABLES:
            raise ValueError(
                f"number of variables must be between 1 and {MAX_VARIABLES}, got {num_of_vars}"
            )
        self.num_of_vars = num_of_vars
        limit = 2**num_of_vars
        minterms, dont_cares = set(map(int, minterms)), set(map(int, dont_cares))
        out_of_range = sorted(t for t in minterms | dont_cares if not 0 <= t < limit)
        if out_of_range:
            raise ValueError(
                f"terms must be between 0 and {limit - 1} for {num_of_vars} variables: {out_of_range}"
            )
        if minterms & dont_cares:
            raise ValueError(
                f"minterms and dont_cares are not disjoint {sorted(minterms & dont_cares)}"
            )
        # minterms and dont cares are converted to binary
        self.minterms = set(map(self.to_binary, minterms))
        self.dont_cares = set(map(self.to_binary, dont_cares))
        self.minterms_and_dont_cares = self.minterms.union(self.dont_cares)
        self.prime_implicants = self.get_prime_implicants()
        self.implicant_to_minterms, self.minterm_to_implicants = (
            self.get_coverage_dicts()
        )
        self.essential_prime_implicants = self.get_essential_prime_implicants()
        self._solutions = None

    def to_binary(self, num) -> str:
        """
        Returns the binary representation of the number in str format
        """
        return format(int(num), "b").zfill(self.num_of_vars)

    def differ_by_one_bit(self, minterm1, minterm2):
        """
        Returns the implicant that differs by one bit from minterm1 and minterm2
        """
        differ_count = 0
        final_num = ""
        for bit1, bit2 in zip(minterm1, minterm2):
            if bit1 != bit2:
                differ_count += 1
                final_num = final_num + "-"
            else:
                final_num += bit1
        return final_num if differ_count == 1 else None

    def translate_implicant(self, implicant):
        """
        input: implicant in binary form of any length
        output: the implicant as a literal form in string format
        Ex:
            1-1 -> AC
            01-- -> A'B
            1--01 -> AD'E
        """
        # if it covers all the minterms
        if implicant.count("-") == len(implicant):
            return "1"
        returned_implicant = ""
        for i, bit in enumerate(implicant):
            if bit == "0":
                returned_implicant += chr(ord("A") + i) + "'"
            elif bit == "1":
                returned_implicant += chr(ord("A") + i)
        return returned_implicant

    def translate_sop(self, sop):
        """
        Returns a sum of products as text; the empty sum (no minterms) is "0"
        """
        if not sop:
            return "0"
        return " + ".join(map(self.translate_implicant, sop))

    def count_literals(self, sop):
        """
        Returns the number of literals in the sop
        """
        return sum([(len(implicant) - implicant.count("-")) for implicant in sop])

    def is_covered(self, minterm, implicant):
        """
        Returns true if the minterm is covered by the implicant
        """
        is_covered = True
        for minterm_bit, implicant_bit in zip(minterm, implicant):
            if implicant_bit == "-":
                continue
            elif implicant_bit != minterm_bit:
                is_covered = False
                break
        return is_covered

    def _sort_key(self, implicant):
        """Deterministic display order: fewer literals first, then alphabetical."""
        return (self.count_literals([implicant]), self.translate_implicant(implicant))

    def _sorted(self, implicants):
        return sorted(implicants, key=self._sort_key)

    @staticmethod
    def _to_cube(implicant):
        """'1-0' -> (value, mask) = (0b100, 0b010)"""
        value = int(implicant.replace("-", "0"), 2)
        mask = int("".join("1" if bit == "-" else "0" for bit in implicant), 2)
        return value, mask

    def _from_cube(self, value, mask):
        bits = []
        for i in range(self.num_of_vars - 1, -1, -1):
            if mask >> i & 1:
                bits.append("-")
            else:
                bits.append("1" if value >> i & 1 else "0")
        return "".join(bits)

    def get_coverage_dicts(self):
        """
        Returns a two dictionaries of the form:
            {prime_implicant: [minterms_covered]}
            {minterm: [prime implicants that cover it]}
        """
        # {prime implicant : minterms that are covered by it}
        implicant_to_minterms = {
            implicant: set() for implicant in self.prime_implicants
        }
        # {minterm : set of implicants that cover it}
        minterm_to_implicants = {minterm: set() for minterm in self.minterms}
        minterm_values = {int(minterm, 2): minterm for minterm in self.minterms}
        for implicant in self.prime_implicants:
            value, mask = self._to_cube(implicant)
            if 2 ** implicant.count("-") <= len(minterm_values):
                # walk the points of the cube
                sub = mask
                while True:
                    minterm = minterm_values.get(value | sub)
                    if minterm is not None:
                        implicant_to_minterms[implicant].add(minterm)
                        minterm_to_implicants[minterm].add(implicant)
                    if sub == 0:
                        break
                    sub = (sub - 1) & mask
            else:
                # the cube is larger than the on-set: scan the on-set instead
                for number, minterm in minterm_values.items():
                    if number & ~mask == value:
                        implicant_to_minterms[implicant].add(minterm)
                        minterm_to_implicants[minterm].add(implicant)
        return implicant_to_minterms, minterm_to_implicants

    def get_prime_implicants(self):
        """
        Returns the prime implicants (sorted).

        Cubes of one size are merged into cubes of twice the size when they have
        the same '-' positions and differ in exactly one fixed bit; cubes that
        never merge are prime.  The partner of a cube is found by setting one of
        its 0 bits and looking it up, so each pass is linear in the number of
        cubes instead of quadratic.
        """
        full = (1 << self.num_of_vars) - 1
        current = {
            (int(term, 2), 0) for term in self.minterms_and_dont_cares
        }
        primes = set()
        while current:
            merged = set()
            used = set()
            for value, mask in current:
                zeros = ~(value | mask) & full
                while zeros:
                    bit = zeros & -zeros
                    zeros ^= bit
                    partner = (value | bit, mask)
                    if partner in current:
                        merged.add((value, mask | bit))
                        used.add((value, mask))
                        used.add(partner)
            # Cannot be expanded further, i.e. Prime Implicant
            primes |= current - used
            current = merged
        return self._sorted(self._from_cube(value, mask) for value, mask in primes)

    def get_essential_prime_implicants(self):
        """
        Returns the essential prime implicants
        given the prime implicants and minterms without dont cares
        """
        essential_prime_implicants = set()
        for prime_implicants in self.minterm_to_implicants.values():
            # If the minterm is covered by only one prime implicant, it is essential
            if len(prime_implicants) == 1:
                essential_prime_implicants = essential_prime_implicants.union(
                    prime_implicants
                )

        return self._sorted(essential_prime_implicants)

    def is_covering_all_minterms(self, possible_min_sop):
        """
        Returns true if the possible_min_sop covers all the minterms
        """
        covered_minterms = set()
        for implicant in possible_min_sop:
            for minterm in self.minterms:
                if self.is_covered(minterm, implicant):
                    covered_minterms.add(minterm)
        return covered_minterms == self.minterms

    def get_all_min_sop_forms(self):
        """
        Returns every minimum sum of products: the essential prime implicants
        plus each cheapest way, by (terms, literals), of covering the minterms
        they leave uncovered.  A function without minterms returns [[]] (F = 0).
        """
        return list(self.iter_min_sop_forms())

    def iter_min_sop_forms(self):
        """Yields the minimum sums of products one at a time, in a fixed order."""
        candidates, forced, solutions = self._cover_solutions()
        for choice in _expand(solutions):
            yield list(self.essential_prime_implicants) + [
                candidates[c] for c in sorted(forced + choice)
            ]

    def count_min_sop_forms(self):
        """Number of minimum sums of products, without listing them."""
        return _count(self._cover_solutions()[2])

    def _cover_solutions(self):
        """
        (candidates, forced, solutions): the primes that can cover what the
        essential primes leave, the ones every minimum cover needs, and a tree
        of the remaining choices (see _expand).
        """
        if self._solutions is not None:
            return self._solutions
        uncovered = set(self.minterms)
        for essential_prime_implicant in self.essential_prime_implicants:
            uncovered -= self.implicant_to_minterms[essential_prime_implicant]

        remaining = sorted(uncovered)
        index = {minterm: i for i, minterm in enumerate(remaining)}
        candidates = self._sorted(
            {pi for minterm in remaining for pi in self.minterm_to_implicants[minterm]}
        )
        # cover table: bit i of covers[c] is set when candidate c covers remaining[i]
        covers = [
            sum(1 << index[m] for m in self.implicant_to_minterms[pi] if m in index)
            for pi in candidates
        ]
        literals = [self.count_literals([pi]) for pi in candidates]
        forced, solutions = self._minimum_covers(covers, literals, len(remaining))
        self._solutions = (candidates, tuple(forced), solutions)
        return self._solutions

    @staticmethod
    def _minimum_covers(covers, literals, num_rows):
        """
        Every set of candidate indices that covers all rows with the minimum
        (terms, literals), as (forced, tree): the candidates in all of them and
        a tree of the other choices (see _expand).

        First the table is reduced without losing any optimal cover: a
        candidate whose rows are a subset of another candidate's rows and which
        has strictly more literals is never optimal (swapping it is cheaper); a
        row whose candidates include all candidates of another row is covered
        whenever that row is; a row left with one candidate forces it.  The
        rest is searched by _CoverSearch.
        """
        rows = (1 << num_rows) - 1
        columns = set(range(len(covers)))
        forced = []
        changed = True
        while changed and rows:
            changed = False
            columns = {c for c in columns if covers[c] & rows}
            row_candidates = {}
            pending = rows
            while pending:
                low = pending & -pending
                pending ^= low
                row_candidates[low] = frozenset(c for c in columns if covers[c] & low)
            for row, cands in row_candidates.items():
                if len(cands) == 1:
                    (c,) = cands
                    forced.append(c)
                    rows &= ~covers[c]
                    columns.discard(c)
                    changed = True
                    break
            if changed:
                continue
            for a in sorted(columns):
                cover_a = covers[a] & rows
                for b in columns:
                    if (
                        b != a
                        and literals[a] > literals[b]
                        and cover_a & ~covers[b] == 0
                    ):
                        columns.discard(a)
                        changed = True
                        break
            if changed:
                continue
            ordered = sorted(row_candidates.items(), key=lambda item: (len(item[1]), item[0]))
            for i, (row, cands) in enumerate(ordered):
                if not rows & row:
                    continue
                for other, other_cands in ordered[i + 1:]:
                    if rows & other and cands <= other_cands:
                        rows &= ~other
                        changed = True

        _, solutions = _CoverSearch(covers, literals).solve(
            rows, frozenset(range(len(covers))) - columns, (math.inf, math.inf)
        )
        return forced, solutions


# Solution trees: the minimum covers of a table can be far too many to list
# (the choices of independent parts multiply), so the search returns them as
# a tree: ("all", parts) combines one choice from each part, ("any", options)
# is one of the options, ("pick", c, rest) adds candidate c to each of rest.
_EMPTY = ("all", ())


def _expand(tree):
    """Yields each cover of a solution tree as a tuple of candidate indices."""
    kind = tree[0]
    if kind == "pick":
        for rest in _expand(tree[2]):
            yield rest + (tree[1],)
    elif kind == "any":
        for option in tree[1]:
            yield from _expand(option)
    else:
        yield from _combine(tree[1])


def _combine(parts):
    if not parts:
        yield ()
        return
    for head in _expand(parts[0]):
        for tail in _combine(parts[1:]):
            yield head + tail


def _count(tree):
    kind = tree[0]
    if kind == "pick":
        return _count(tree[2])
    if kind == "any":
        return sum(map(_count, tree[1]))
    return math.prod(map(_count, tree[1]))


class _CoverSearch:
    """
    Branch and bound for every minimum (terms, literals) cover of a table.

    solve() picks the open row with the fewest usable candidates and tries
    each of them; the k-th branch also forbids the candidates tried before
    it, so no set is produced twice.  A branch is cut when a lower bound on
    its cost exceeds the budget (the best cost found so far; ties are kept).
    When the open rows fall apart into groups that share no usable
    candidate, each group is solved on its own and the answers are combined.
    """

    def __init__(self, covers, literals):
        self.covers = covers
        self.literals = literals
        self.options = {}  # row bit -> candidates covering it
        for c, cover in enumerate(covers):
            pending = cover
            while pending:
                row = pending & -pending
                pending ^= row
                self.options.setdefault(row, []).append(c)

    def candidates(self, rows, forbidden):
        """{row bit: usable candidates covering it}, or None if a row has none."""
        table = {}
        pending = rows
        while pending:
            row = pending & -pending
            pending ^= row
            usable = [c for c in self.options[row] if c not in forbidden]
            if not usable:
                return None
            table[row] = usable
        return table

    def lower_bound(self, rows, table):
        """
        (terms, literals) that covering `rows` costs at least:
        (a) rows that share no usable candidate need distinct terms;
        (b) a row can at best share a term with the other rows that term
            covers, so it needs at least 1/size of a term and literals/size
            literals of its best candidate.
        """
        size = {}
        taken = set()
        disjoint_terms = disjoint_lits = 0
        share_terms = share_lits = 0.0
        for usable in sorted(table.values(), key=len):
            if taken.isdisjoint(usable):
                disjoint_terms += 1
                disjoint_lits += min(self.literals[c] for c in usable)
                taken.update(usable)
            widest = 0
            cheapest = math.inf
            for c in usable:
                n = size.get(c)
                if n is None:
                    n = size[c] = (self.covers[c] & rows).bit_count()
                widest = max(widest, n)
                cheapest = min(cheapest, self.literals[c] / n)
            share_terms += 1 / widest
            share_lits += cheapest
        return (
            max(disjoint_terms, math.ceil(share_terms - 1e-9)),
            max(disjoint_lits, math.ceil(share_lits - 1e-9)),
        )

    def groups(self, rows, table):
        """Split `rows` into groups joined by shared usable candidates."""
        found = []
        unassigned = rows
        while unassigned:
            group = unassigned & -unassigned
            frontier = group
            while frontier:
                row = frontier & -frontier
                frontier ^= row
                for c in table[row]:
                    new = self.covers[c] & rows & ~group
                    group |= new
                    frontier |= new
            unassigned &= ~group
            found.append(group)
        return found

    def solve(self, rows, forbidden, budget):
        """(cost, tree) of every cheapest cover of `rows` if it costs <= budget, else (None, None)."""
        if not rows:
            return ((0, 0), _EMPTY) if (0, 0) <= budget else (None, None)
        table = self.candidates(rows, forbidden)
        if table is None:
            return None, None
        groups = self.groups(rows, table)
        if len(groups) > 1:
            bounds = [self.lower_bound(g, {r: table[r] for r in table if r & g}) for g in groups]
            total = (sum(b[0] for b in bounds), sum(b[1] for b in bounds))
            if total > budget:
                return None, None
            cost, parts = (0, 0), []
            for group, bound in zip(groups, bounds):
                total = (total[0] - bound[0], total[1] - bound[1])
                group_budget = (budget[0] - cost[0] - total[0], budget[1] - cost[1] - total[1])
                group_cost, group_tree = self.solve(group, forbidden, group_budget)
                if group_cost is None:
                    return None, None
                cost = (cost[0] + group_cost[0], cost[1] + group_cost[1])
                parts.append(group_tree)
            return cost, ("all", tuple(parts))

        if self.lower_bound(rows, table) > budget:
            return None, None
        best, options = None, []
        row = min(table, key=lambda r: (len(table[r]), r))
        # widest candidates first, so that a cheap cover is found early
        order = sorted(
            table[row],
            key=lambda c: (-(self.covers[c] & rows).bit_count(), self.literals[c], c),
        )
        forbidden = set(forbidden)
        for c in order:
            step = (1, self.literals[c])
            sub_cost, sub_tree = self.solve(
                rows & ~self.covers[c],
                forbidden,
                (budget[0] - step[0], budget[1] - step[1]),
            )
            forbidden.add(c)
            if sub_cost is None:
                continue
            cost = (sub_cost[0] + step[0], sub_cost[1] + step[1])
            if best is None or cost < best:
                best, options = cost, []
                budget = cost
            options.append(("pick", c, sub_tree))
        if best is None:
            return None, None
        return best, ("any", tuple(options))
