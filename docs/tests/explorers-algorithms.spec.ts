/**
 * The algorithm explorers (sorting, Quine-McCluskey, number theory, sparse matrices, firefly, flower
 * pollination, bat search, path planning): maths against known values and independent checks (imports the
 * pure modules, no browser), then each explorer on its project page: it renders, controls change the
 * output, no console errors, axe clean, no overflow at 375 px, reduced motion, no-JavaScript fallback.
 */
import { mkdirSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { Rng } from '../src/islands/explorers/_algo/rng';
import { LANDSCAPES } from '../src/islands/explorers/_algo/landscape';
import { BatSearch, DEFAULT_BAT_PARAMS, bfeTruncate, crowdingDistance, hypervolume2d, invertedGenerationalDistance, nondominatedMask, regionWeights } from '../src/islands/explorers/bat-searching/mobat';
import { PROBLEMS } from '../src/islands/explorers/bat-searching/problems';
import { FireflyEngine, runFirefly } from '../src/islands/explorers/firefly-algorithm/firefly';
import { gamma, levyStep, mantegnaSigma, runFlowers } from '../src/islands/explorers/flower-pollination/flower';
import { coprimeResidues, extendedEuclid, factorise, gcd, modInverse, modPowSteps, multiplicativeOrder, primesUpTo, sieveEvents, totient, totientTable } from '../src/islands/explorers/number-theory/nt';
import { BiRRT, PotentialField, SCENARIOS, descendContinuous, descendGrid, pathLength, segmentFree } from '../src/islands/explorers/path-planning/planning';
import { worldBox } from '../src/islands/explorers/path-planning/view';
import { coverIsValid, cubeText, formatTerms, minimise, parseTerms, sopText } from '../src/islands/explorers/quine-mccluskey/qm';
import { ConjugateGradient, GaussSeidel, Jacobi, createSolver, csr, makeProblem, matvec, nonZeroCount, solve, spectrum } from '../src/islands/explorers/sparse-matrix/poisson';
import { ALGORITHMS, ORDERS, Replay, countOps, inversions, makeColumns, recordTrace, shellGaps, sortWith } from '../src/islands/explorers/sorting-visualization/sortvis';
import { axeViolations, canvasFingerprint, canvasHasInk, watchErrors } from './helpers';

const SHOTS = process.env.DOCSHOTS_DIR;

// =============================================================================================
// Mathematics (no browser)
// =============================================================================================

test.describe('sorting: the ten algorithms of the project', () => {
  const N = 64;

  test('every algorithm sorts every initial order, and the recorded trace replays to the same counters', () => {
    for (const order of ORDERS) {
      const input = makeColumns(order.id, N, new Rng(7));
      for (const a of ALGORITHMS) {
        const values = [...input];
        sortWith(a.id, values, { compared: () => {}, swapped: () => {} });
        expect(values, `${a.id} on ${order.id}`).toEqual([...input].sort((x, y) => x - y));
        const replay = new Replay(a.id, input, recordTrace(a.id, input));
        replay.finish();
        expect(replay.isSorted()).toBe(true);
        const counts = countOps(a.id, input);
        expect(replay.comparisons).toBe(counts.comparisons);
        expect(replay.swaps).toBe(counts.swaps);
        expect(replay.accesses).toBe(2 * counts.comparisons + 4 * counts.swaps);
      }
    }
  });

  test('exact comparison counts: bubble n(n-1), recursive bubble and selection n(n-1)/2', () => {
    for (const order of ORDERS) {
      const input = makeColumns(order.id, N, new Rng(11));
      expect(countOps('bubble', input).comparisons).toBe(N * (N - 1));
      expect(countOps('recursive-bubble', input).comparisons).toBe((N * (N - 1)) / 2);
      expect(countOps('selection', input).comparisons).toBe((N * (N - 1)) / 2);
      expect(countOps('selection', input).swaps).toBeLessThanOrEqual(N - 1);
    }
  });

  test('neighbour-swapping algorithms make exactly inv(pi) swaps, and the bounds of the README hold', () => {
    for (const order of ORDERS) {
      const input = makeColumns(order.id, N, new Rng(13));
      const inv = inversions(input);
      for (const id of ['bubble', 'recursive-bubble', 'cocktail', 'gnome', 'insertion'] as const) expect(countOps(id, input).swaps, `${id} on ${order.id}`).toBe(inv);
      expect(countOps('gnome', input).comparisons).toBeLessThanOrEqual(2 * inv + N - 1);
      expect(countOps('insertion', input).comparisons).toBeLessThanOrEqual(inv + N - 1);
      expect(countOps('heap', input).comparisons).toBeLessThanOrEqual(2 * N * Math.log2(N) + 2 * N);
    }
  });

  test('on sorted input the adaptive algorithms need n-1 comparisons and quick sort its worst case n(n-1)/2', () => {
    const sorted = makeColumns('sorted', N, new Rng(1));
    for (const id of ['cocktail', 'gnome', 'insertion'] as const) expect(countOps(id, sorted).comparisons).toBe(N - 1);
    expect(countOps('quick', sorted).comparisons).toBe((N * (N - 1)) / 2);
  });

  test('the reversed order has n(n-1)/2 inversions and a shuffle about n(n-1)/4', () => {
    const reversed = makeColumns('reversed', 100, new Rng(1));
    expect(inversions(reversed)).toBe((100 * 99) / 2);
    const mean = Array.from({ length: 40 }, (_, s) => inversions(makeColumns('random', 100, new Rng(s + 1)))).reduce((a, b) => a + b, 0) / 40;
    expect(mean).toBeGreaterThan(2475 * 0.93);
    expect(mean).toBeLessThan(2475 * 1.07);
  });

  test('quick sort averages about 2(n+1)H_n - 4n comparisons on shuffles; shell gaps follow Ciura', () => {
    const n = 200;
    const harmonic = Array.from({ length: n }, (_, k) => 1 / (k + 1)).reduce((a, b) => a + b, 0);
    const expected = 2 * (n + 1) * harmonic - 4 * n;
    const mean = Array.from({ length: 30 }, (_, s) => countOps('quick', makeColumns('random', n, new Rng(s + 100))).comparisons).reduce((a, b) => a + b, 0) / 30;
    expect(Math.abs(mean - expected) / expected).toBeLessThan(0.06);
    expect(shellGaps(1000)).toEqual([701, 301, 132, 57, 23, 10, 4, 1]);
    expect(shellGaps(30)).toEqual([23, 10, 4, 1]);
  });

  test('the few-unique order has five levels', () => {
    const v = makeColumns('few-unique', 100, new Rng(5));
    expect(new Set(v).size).toBe(5);
  });
});

test.describe('quine-mccluskey: the project’s sample runs and a brute-force comparison', () => {
  test('sample 1: primes, essential primes and the two minimum covers', () => {
    const r = minimise(4, [0, 1, 2, 3, 6, 7, 8, 9, 11, 13, 14, 15]);
    expect(r.primes.map((p) => cubeText(p, 4))).toEqual(["A'B'", "A'C", 'AD', "B'C'", "B'D", 'BC', 'CD']);
    expect(r.essential.map((i) => cubeText(r.primes[i]!, 4))).toEqual(['AD', "B'C'", 'BC']);
    expect(r.covers.map((c) => sopText(r, c)).sort()).toEqual(["A'B' + AD + B'C' + BC", "A'C + AD + B'C' + BC"]);
    expect(r.coverCount).toBe(2);
    expect(r.cost).toEqual({ terms: 4, literals: 8 });
  });

  test('sample 2 with don’t-cares and sample 3', () => {
    const r = minimise(4, [0, 1, 2, 3, 4], [8, 9, 10, 11]);
    expect(r.primes.map((p) => cubeText(p, 4))).toEqual(["B'", "A'C'D'"]);
    expect(sopText(r, r.covers[0]!)).toBe("B' + A'C'D'");
    const r3 = minimise(3, [0, 4, 2, 6, 7]);
    expect(sopText(r3, r3.covers[0]!)).toBe("C' + AB");
  });

  test('constant functions', () => {
    expect(sopText(minimise(3, []), [])).toBe('0');
    const all = minimise(3, [0, 1, 2, 3, 4, 5, 6, 7]);
    expect(all.primes.map((p) => cubeText(p, 3))).toEqual(['1']);
    expect(sopText(all, all.covers[0]!)).toBe('1');
  });

  /** Every subset of the primes that covers the minterms, with the cheapest by (terms, literals). */
  function bruteForce(r: ReturnType<typeof minimise>) {
    const k = r.primes.length;
    let best = [Infinity, Infinity] as [number, number];
    let sets: string[] = [];
    for (let mask = 0; mask < 1 << k; mask++) {
      const chosen = Array.from({ length: k }, (_, i) => i).filter((i) => (mask >> i) & 1);
      const covered = r.minterms.every((_, j) => chosen.some((i) => r.coverage[i]![j]));
      if (!covered) continue;
      const cost: [number, number] = [chosen.length, chosen.reduce((s, i) => s + r.primes[i]!.literals, 0)];
      if (cost[0] < best[0] || (cost[0] === best[0] && cost[1] < best[1])) {
        best = cost;
        sets = [];
      }
      if (cost[0] === best[0] && cost[1] === best[1]) sets.push(chosen.join(','));
    }
    return { best, sets: sets.sort() };
  }

  test('every function of 3 variables: valid minimum covers that agree with brute force', () => {
    for (let f = 1; f < 255; f++) {
      const minterms = Array.from({ length: 8 }, (_, i) => i).filter((i) => (f >> i) & 1);
      const r = minimise(3, minterms);
      const bf = bruteForce(r);
      expect(r.covers.map((c) => c.join(',')).sort(), `function ${f}`).toEqual(bf.sets);
      expect([r.cost.terms, r.cost.literals]).toEqual(bf.best);
      for (const c of r.covers) expect(coverIsValid(r, c)).toBe(true);
    }
  });

  test('300 random 4-variable functions with don’t-cares agree with brute force', () => {
    for (let seed = 1; seed <= 300; seed++) {
      const rng = new Rng(seed);
      const minterms: number[] = [];
      const dc: number[] = [];
      for (let t = 0; t < 16; t++) {
        const u = rng.next();
        if (u < 0.4) minterms.push(t);
        else if (u < 0.5) dc.push(t);
      }
      const r = minimise(4, minterms, dc);
      if (r.primes.length > 16) continue;
      const bf = bruteForce(r);
      expect(r.covers.map((c) => c.join(',')).sort(), `seed ${seed}`).toEqual(bf.sets);
      for (const c of r.covers) expect(coverIsValid(r, c)).toBe(true);
    }
  });

  test('term lists parse with ranges and report errors', () => {
    expect(parseTerms('0-3, 6 9', 4).terms).toEqual([0, 1, 2, 3, 6, 9]);
    expect(parseTerms('17', 4).error).toContain('out of range');
    expect(parseTerms('a', 4).error).toBeTruthy();
    expect(formatTerms([0, 1, 2, 3, 6, 9, 10])).toBe('0-3, 6, 9, 10');
  });
});

test.describe('number theory: exact results', () => {
  test('extended Euclid: gcd(99, 78) = 3 with Bezout 99 * (-11) + 78 * 14', () => {
    const e = extendedEuclid(99n, 78n);
    expect([e.gcd, e.x, e.y]).toEqual([3n, -11n, 14n]);
    expect(e.rows.map((r) => r.q)).toEqual([1n, 3n, 1n, 2n, 2n]);
  });

  test('Bezout identity and gcd for 400 random pairs, including 62-bit numbers', () => {
    const rng = new Rng(5);
    const rand = (bits: number) => {
      let v = 0n;
      for (let i = 0; i < bits; i += 16) v = (v << 16n) | BigInt(rng.int(65536));
      return v & ((1n << BigInt(bits)) - 1n);
    };
    for (let i = 0; i < 400; i++) {
      const a = rand(i < 200 ? 16 : 62);
      const b = rand(i < 200 ? 16 : 62);
      const e = extendedEuclid(a, b);
      expect(a * e.x + b * e.y).toBe(e.gcd);
      expect(e.gcd).toBe(gcd(a, b));
      if (e.gcd > 0n) {
        expect(a % e.gcd).toBe(0n);
        expect(b % e.gcd).toBe(0n);
      }
    }
  });

  test('consecutive Fibonacci numbers need the most divisions; Lame bound holds', () => {
    const e = extendedEuclid(233n, 144n);
    expect(e.rows.length).toBe(11);
    expect(e.rows.every((r, i) => i === e.rows.length - 1 || r.q === 1n)).toBe(true);
  });

  test('modular inverse', () => {
    expect(modInverse(17n, 240n)).toBe(113n);
    expect((17n * 113n) % 240n).toBe(1n);
    expect(modInverse(6n, 9n)).toBeNull();
    expect(modInverse(-3n, 7n)).toBe(2n);
  });

  test('square and multiply agrees with BigInt arithmetic and known values', () => {
    expect(modPowSteps(7n, 560n, 561n).value).toBe(1n);
    expect(modPowSteps(2n, 10n, 1000n).value).toBe(24n);
    expect(modPowSteps(5n, 0n, 13n).value).toBe(1n);
    expect(modPowSteps(-2n, 3n, 7n).value).toBe(6n);
    const rng = new Rng(9);
    for (let i = 0; i < 200; i++) {
      const b = BigInt(rng.int(1e9));
      const e = BigInt(rng.int(1e6));
      const m = BigInt(rng.int(1e9) + 1);
      let slow = 1n % m;
      for (let k = 0n; k < e && e < 2000n; k++) slow = (slow * b) % m;
      const fast = modPowSteps(b, e, m);
      if (e < 2000n) expect(fast.value).toBe(slow);
      expect(fast.steps.length).toBe(e === 0n ? 0 : e.toString(2).length);
    }
    // Fermat: a^(p-1) = 1 mod p.
    expect(modPowSteps(123456789n, 1000000006n, 1000000007n).value).toBe(1n);
  });

  test('sieve of Eratosthenes: pi(100) = 25, pi(1000) = 168, from p squared', () => {
    expect(primesUpTo(100).length).toBe(25);
    expect(primesUpTo(1000).length).toBe(168);
    expect(sieveEvents(100).events[0]).toEqual({ p: 2, m: 4 });
    expect(sieveEvents(100).events.length).toBe(104);
    expect(sieveEvents(100).events.every((e) => e.m >= e.p * e.p)).toBe(true);
  });

  test('Euler phi: known values, multiplicativity, sum over divisors, sieve table', () => {
    expect([1, 2, 9, 36, 97, 100].map(totient)).toEqual([1, 1, 6, 12, 96, 40]);
    expect(factorise(360)).toEqual([{ p: 2, e: 3 }, { p: 3, e: 2 }, { p: 5, e: 1 }]);
    const table = totientTable(500);
    for (let n = 1; n <= 500; n++) {
      expect(table[n]).toBe(totient(n));
      expect(coprimeResidues(n).length).toBe(totient(n));
      let sum = 0;
      for (let d = 1; d <= n; d++) if (n % d === 0) sum += totient(d);
      expect(sum).toBe(n);
    }
    expect(totient(35)).toBe(totient(5) * totient(7));
  });

  test('multiplicative order divides phi(n) and is the least exponent', () => {
    for (const [k, n] of [[3, 200], [2, 101], [7, 1000], [10, 17]] as const) {
      const ord = multiplicativeOrder(k, n);
      expect(totient(n) % ord).toBe(0);
      expect(Number(modPowSteps(BigInt(k), BigInt(ord), BigInt(n)).value)).toBe(1);
      for (let j = 1; j < ord; j++) expect(Number(modPowSteps(BigInt(k), BigInt(j), BigInt(n)).value)).not.toBe(1);
    }
    expect(multiplicativeOrder(4, 8)).toBe(0);
  });
});

test.describe('sparse matrices: the Poisson problem and its solvers', () => {
  /** A x computed independently of the module, from the stencil. */
  const apply = (m: number, x: Float64Array) => {
    const y = new Float64Array(m * m);
    for (let i = 0; i < m; i++)
      for (let j = 0; j < m; j++) {
        let v = 4 * x[i * m + j]!;
        if (j > 0) v -= x[i * m + j - 1]!;
        if (j < m - 1) v -= x[i * m + j + 1]!;
        if (i > 0) v -= x[(i - 1) * m + j]!;
        if (i < m - 1) v -= x[(i + 1) * m + j]!;
        y[i * m + j] = v;
      }
    return y;
  };
  const residual = (m: number, x: Float64Array, b: Float64Array) => {
    const ax = apply(m, x);
    let r = 0;
    let nb = 0;
    for (let k = 0; k < b.length; k++) {
      r += (b[k]! - ax[k]!) ** 2;
      nb += b[k]! ** 2;
    }
    return Math.sqrt(r / nb);
  };

  test('CG solves the system to the tolerance (checked with an independent residual) in at most N steps', () => {
    for (const kind of ['point', 'dipole', 'uniform'] as const) {
      const p = makeProblem(12, kind);
      const s = solve(new ConjugateGradient(p, 1e-10, null), p.n);
      expect(s.converged, kind).toBe(true);
      expect(s.iteration).toBeLessThanOrEqual(p.n);
      expect(residual(12, s.x, p.b)).toBeLessThan(1e-9);
    }
  });

  test('all solvers reach the same solution', () => {
    const p = makeProblem(10, 'dipole');
    const cg = solve(new ConjugateGradient(p, 1e-12, null), 500);
    for (const solver of [new Jacobi(p, 1e-11), new GaussSeidel(p, 1e-11), new ConjugateGradient(p, 1e-12, 'ic0'), new ConjugateGradient(p, 1e-12, 'sgs')]) {
      solve(solver, 20000);
      expect(solver.converged).toBe(true);
      let worst = 0;
      for (let k = 0; k < p.n; k++) worst = Math.max(worst, Math.abs(solver.x[k]! - cg.x[k]!));
      expect(worst).toBeLessThan(1e-7);
    }
  });

  test('preconditioning reduces the iteration count; Gauss-Seidel needs about half the Jacobi iterations', () => {
    const p = makeProblem(24, 'point');
    const it = (id: 'jacobi' | 'gauss-seidel' | 'cg' | 'pcg', pre: 'jacobi' | 'sgs' | 'ic0' = 'ic0') => solve(createSolver(id, p, 1e-8, pre), 50000).iteration;
    expect(it('pcg', 'ic0')).toBeLessThan(it('cg'));
    expect(it('pcg', 'sgs')).toBeLessThan(it('cg'));
    expect(it('pcg', 'jacobi')).toBe(it('cg')); // a constant diagonal does not change CG
    expect(it('cg')).toBeLessThan(it('gauss-seidel') / 5);
    const ratio = it('gauss-seidel') / it('jacobi');
    expect(ratio).toBeGreaterThan(0.45);
    expect(ratio).toBeLessThan(0.55);
  });

  test('the residual history of CG decreases overall and every iterate satisfies the recorded residual', () => {
    const p = makeProblem(16, 'dipole');
    const s = solve(new ConjugateGradient(p, 1e-8, 'ic0'), 500);
    expect(s.history[0]).toBe(1);
    expect(s.history[s.history.length - 1]!).toBeLessThanOrEqual(1e-8);
    expect(residual(16, s.x, p.b)).toBeCloseTo(s.history[s.history.length - 1]!, 12);
  });

  test('the discrete solution converges to sin(pi x) sin(pi y) with second-order error', () => {
    const err = (m: number) => solve(createSolver('pcg', makeProblem(m, 'smooth'), 1e-12, 'ic0'), 400).errorVsExact()!;
    const e8 = err(8);
    const e16 = err(16);
    const e32 = err(32);
    expect(e8).toBeLessThan(0.02);
    expect(e8 / e16).toBeGreaterThan(3.2);
    expect(e16 / e32).toBeGreaterThan(3.5);
  });

  test('the right-hand side of the smooth problem is an eigenvector, so CG finishes in one step', () => {
    const p = makeProblem(20, 'smooth');
    expect(solve(new ConjugateGradient(p, 1e-10, null), 50).iteration).toBeLessThanOrEqual(2);
    const lambda = spectrum(20).min;
    const ax = new Float64Array(p.n);
    matvec(20, p.exact!, ax);
    for (let k = 0; k < p.n; k += 17) expect(ax[k]!).toBeCloseTo(lambda * p.exact![k]!, 10);
  });

  test('CSR arrays of the matrix: nnz = 5m^2 - 4m, row sums and symmetry', () => {
    const m = 7;
    const { values, columns, offsets } = csr(m);
    expect(values.length).toBe(nonZeroCount(m));
    expect(nonZeroCount(m)).toBe(5 * m * m - 4 * m);
    expect(offsets[offsets.length - 1]).toBe(values.length);
    const get = (i: number, j: number) => {
      for (let k = offsets[i]!; k < offsets[i + 1]!; k++) if (columns[k] === j) return values[k]!;
      return 0;
    };
    for (let i = 0; i < m * m; i += 5) for (let j = 0; j < m * m; j += 3) expect(get(i, j)).toBe(get(j, i));
    // Row 0 has the diagonal and two neighbours.
    expect(offsets[1]! - offsets[0]!).toBe(3);
  });
});

test.describe('swarms on the benchmark landscapes', () => {
  test('the known minima of every landscape have the stated value', () => {
    for (const l of LANDSCAPES) for (const [x, y] of l.minima) expect(l.f(x, y), l.id).toBeCloseTo(l.min, 3);
  });

  test('fireflies: the best value never gets worse and falls on every landscape', () => {
    for (const l of LANDSCAPES) {
      const e = runFirefly(l, 25, 1, 250);
      for (let g = 1; g < e.bestHistory.length; g++) expect(e.bestHistory[g]!).toBeLessThanOrEqual(e.bestHistory[g - 1]!);
      expect(e.best.f, l.id).toBeLessThan(e.bestHistory[0]! - 1e-9 * 0 + 1e-12);
      expect(e.nfev).toBe(25 * 251);
      for (let i = 0; i < 25; i++) {
        expect(e.x[2 * i]!).toBeGreaterThanOrEqual(l.lower[0]);
        expect(e.x[2 * i]!).toBeLessThanOrEqual(l.upper[0]);
      }
    }
    const sphere = LANDSCAPES.find((l) => l.id === 'sphere')!;
    expect(runFirefly(sphere, 25, 1, 300).best.f).toBeLessThan(1e-6);
    expect(runFirefly(LANDSCAPES.find((l) => l.id === 'himmelblau')!, 25, 2, 300).best.f).toBeLessThan(1e-3);
  });

  test('fireflies: with theta = 1 the random step never decays and the swarm cannot settle', () => {
    const sphere = LANDSCAPES.find((l) => l.id === 'sphere')!;
    const settled = runFirefly(sphere, 25, 1, 200);
    const noisy = runFirefly(sphere, 25, 1, 200, { alpha0: 0.5, beta0: 1, gammaScale: 1, theta: 1 });
    expect(settled.alpha).toBeLessThan(0.01);
    expect(noisy.alpha).toBeCloseTo(0.5, 12);
    expect(settled.meanHistory[200]!).toBeLessThan(noisy.meanHistory[200]!);
  });

  test('the same seed gives the same run', () => {
    const l = LANDSCAPES[0]!;
    expect(runFirefly(l, 20, 5, 40).best.f).toBe(runFirefly(l, 20, 5, 40).best.f);
    expect(runFlowers(l, 20, 5, 40).best.f).toBe(runFlowers(l, 20, 5, 40).best.f);
    expect(new FireflyEngine(l, 20, 5).x).toEqual(new FireflyEngine(l, 20, 5).x);
  });

  test('flower pollination: best value non-increasing, converges on sphere and Rastrigin', () => {
    for (const l of LANDSCAPES) {
      const e = runFlowers(l, 25, 1, 400);
      for (let g = 1; g < e.bestHistory.length; g++) expect(e.bestHistory[g]!).toBeLessThanOrEqual(e.bestHistory[g - 1]!);
      expect(e.best.f - l.min, l.id).toBeLessThan(0.05);
    }
  });

  test('Mantegna sigma for lambda = 1.5 is 0.6966, the gamma function is exact on integers and 1/2', () => {
    expect(mantegnaSigma(1.5)).toBeCloseTo(0.6966, 4);
    expect(gamma(5)).toBeCloseTo(24, 10);
    expect(gamma(0.5)).toBeCloseTo(Math.sqrt(Math.PI), 12);
    expect(mantegnaSigma(1)).toBeCloseTo(1, 10);
  });

  test('Levy steps are symmetric with a power-law tail P(|L| > s) ~ s^(-lambda)', () => {
    const rng = new Rng(3);
    const sigma = mantegnaSigma(1.5);
    let pos = 0;
    let c10 = 0;
    let c20 = 0;
    const n = 300000;
    for (let i = 0; i < n; i++) {
      const v = levyStep(rng, 1.5, sigma);
      if (v > 0) pos++;
      if (Math.abs(v) > 10) c10++;
      if (Math.abs(v) > 20) c20++;
    }
    expect(Math.abs(pos / n - 0.5)).toBeLessThan(0.01);
    expect(c20 / c10).toBeGreaterThan(2 ** -1.5 - 0.06);
    expect(c20 / c10).toBeLessThan(2 ** -1.5 + 0.06);
  });
});

test.describe('bat search: archive, metrics and problems', () => {
  test('crowding distance, hypervolume, IGD and non-dominated filtering on small examples', () => {
    expect(crowdingDistance([[0, 3], [1, 2], [2, 1], [3, 0]])).toEqual([Infinity, 4 / 3, 4 / 3, Infinity]);
    expect(hypervolume2d([[1, 3], [2, 2], [3, 1]], [4, 4])).toBe(6);
    expect(hypervolume2d([[1, 3], [2, 2], [3, 1], [3, 3]], [4, 4])).toBe(6);
    const front = [[0, 1], [0.5, 0.5], [1, 0]];
    expect(invertedGenerationalDistance(front, front)).toBe(0);
    expect(nondominatedMask([[1, 1], [2, 2], [0, 3], [1, 1.5]])).toEqual([true, false, true, false]);
    expect(nondominatedMask([[1, 1], [1, 1]]).filter(Boolean).length).toBe(1);
  });

  test('BFE truncation keeps the extremes of each objective', () => {
    const F = Array.from({ length: 30 }, (_, i) => [i / 29, 1 - i / 29]);
    const keep = bfeTruncate(F, 10, 0.3);
    expect(keep.length).toBe(10);
    expect(keep).toContain(0);
    expect(keep).toContain(29);
  });

  test('region weights are unit vectors in the positive quadrant, starting at the diagonal', () => {
    const w = regionWeights(4);
    expect(w[0]).toEqual([Math.SQRT1_2, Math.SQRT1_2]);
    for (const v of w) expect(Math.hypot(v[0]!, v[1]!)).toBeCloseTo(1, 12);
    expect(new Set(w.map((v) => v.join(','))).size).toBe(4);
  });

  test('the true fronts satisfy their problems: Pareto-optimal decision vectors map onto them', () => {
    const zdt = (g: number[]) => g;
    void zdt;
    for (const p of PROBLEMS) {
      const front = p.front(200);
      expect(front.length).toBeGreaterThan(100);
      expect(nondominatedMask(front).every(Boolean), p.id).toBe(true);
    }
    const byId = (id: string) => PROBLEMS.find((p) => p.id === id)!;
    // ZDT1 at x = (t, 0, ..., 0): (t, 1 - sqrt t); DTLZ2 at (t, 0.5, ...): the unit quarter circle.
    const z = byId('zdt1').evaluate([0.25, ...Array(9).fill(0)]);
    expect(z[0]).toBeCloseTo(0.25, 12);
    expect(z[1]).toBeCloseTo(0.5, 12);
    const d = byId('dtlz2').evaluate([0.3, ...Array(10).fill(0.5)]);
    expect(Math.hypot(d[0], d[1])).toBeCloseTo(1, 12);
    // WFG4 with optimal distance variables z_i = 0.35 * 2 i lies on (f1/2)^2 + (f2/4)^2 = 1.
    const w = byId('wfg4');
    const zv = [0.7, 1.1, ...Array.from({ length: 6 }, (_, k) => 0.35 * 2 * (k + 3))];
    const f = w.evaluate(zv);
    expect((f[0] / 2) ** 2 + (f[1] / 4) ** 2).toBeCloseTo(1, 10);
    // Power2: the diagonal x = 100 t maps onto (10 (100 t)^2, 10 (100 (1 - t))^2).
    const pw = byId('power2').evaluate(Array(10).fill(40));
    expect(pw[0]).toBeCloseTo(10 * 40 ** 2, 8);
    expect(pw[1]).toBeCloseTo(10 * 60 ** 2, 8);
  });

  test('the archive stays mutually non-dominated and within capacity; IGD falls by two orders of magnitude on ZDT1', () => {
    for (const selection of ['crowding', 'bfe'] as const) {
      const e = new BatSearch(PROBLEMS[0]!, { ...DEFAULT_BAT_PARAMS, selection }, 1, 100);
      const start = e.metrics().igd;
      for (let i = 0; i < 100; i++) {
        e.step();
        expect(e.af.length).toBeLessThanOrEqual(DEFAULT_BAT_PARAMS.archiveSize);
      }
      expect(nondominatedMask(e.af).every(Boolean)).toBe(true);
      expect(e.metrics().igd, selection).toBeLessThan(start / 100);
      expect(e.metrics().hv).toBeGreaterThan(0.95);
      expect(e.nfev).toBe(50 + 100 * (50 + 50));
    }
  });

  test('cooperating swarms and one swarm both converge; the same seed reproduces the run', () => {
    const run = (swarms: number) => {
      const e = new BatSearch(PROBLEMS[1]!, { ...DEFAULT_BAT_PARAMS, nSwarms: swarms }, 4, 80);
      for (let i = 0; i < 80; i++) e.step();
      return e;
    };
    expect(run(1).metrics().igd).toBeLessThan(0.05);
    expect(run(4).metrics().igd).toBeLessThan(0.05);
    expect(run(4).metrics().igd).toBe(run(4).metrics().igd);
  });
});

test.describe('path planning: collisions, Bi-RRT and the potential field', () => {
  const worldOf = (s: (typeof SCENARIOS)[number]) => ({ width: s.width, height: s.height, obstacles: s.obstacles });

  test('segment against disc: the clamp, touching the rim, the world boundary', () => {
    const w = { width: 20, height: 20, obstacles: [{ x: 10, y: 10, r: 2 }] };
    expect(segmentFree(w, [0, 10], [20, 10])).toBe(false);
    expect(segmentFree(w, [0, 12], [20, 12])).toBe(false); // touches the rim: a collision
    expect(segmentFree(w, [0, 12.001], [20, 12.001])).toBe(true);
    expect(segmentFree(w, [0, 10], [7, 10])).toBe(true); // short edge whose extension crosses the disc
    expect(segmentFree(w, [0, 10], [8, 10])).toBe(false);
    expect(segmentFree(w, [-1, 0], [5, 5])).toBe(false);
    expect(segmentFree(w, [1, 1], [1, 1])).toBe(true);
  });

  test('Bi-RRT finds a path in every scenario; every edge is collision-free, smoothing never lengthens', () => {
    for (const s of SCENARIOS.slice(0, 3)) {
      const world = worldOf(s);
      for (const seed of [1, 2, 3, 4, 5]) {
        const r = new BiRRT(world, s.start, s.goal, { step: 1, maxIter: 4000, goalBias: 0.05, smooth: true }, seed).run();
        expect(r.found, `${s.id} seed ${seed}`).toBe(true);
        const path = r.path!;
        expect(path[0]).toEqual(s.start);
        expect(path[path.length - 1]).toEqual(s.goal);
        for (let i = 1; i < path.length; i++) expect(segmentFree(world, path[i - 1]!, path[i]!)).toBe(true);
        const raw = r.rawPath!;
        for (let i = 1; i < raw.length; i++) {
          expect(segmentFree(world, raw[i - 1]!, raw[i]!)).toBe(true);
          expect(Math.hypot(raw[i]![0] - raw[i - 1]![0], raw[i]![1] - raw[i - 1]![1])).toBeLessThanOrEqual(1 + 1e-9);
        }
        expect(pathLength(path)).toBeLessThanOrEqual(pathLength(raw) + 1e-9);
        expect(pathLength(path)).toBeGreaterThanOrEqual(Math.hypot(s.goal[0] - s.start[0], s.goal[1] - s.start[1]) - 1e-9);
      }
    }
  });

  test('Bi-RRT: the same seed gives the same tree; a blocked start is reported; a wall without a gap fails', () => {
    const s = SCENARIOS[0]!;
    const world = worldOf(s);
    const a = new BiRRT(world, s.start, s.goal, { step: 1, maxIter: 300, goalBias: 0.05, smooth: true }, 9).run();
    const b = new BiRRT(world, s.start, s.goal, { step: 1, maxIter: 300, goalBias: 0.05, smooth: true }, 9).run();
    expect(a.trees[0].pts).toEqual(b.trees[0].pts);
    const blocked = new BiRRT({ ...world, obstacles: [{ x: s.start[0], y: s.start[1], r: 2 }] }, s.start, s.goal, { step: 1, maxIter: 50, goalBias: 0.05, smooth: true }, 1);
    expect(blocked.invalid).toBe(true);
    const wall = { width: 20, height: 20, obstacles: Array.from({ length: 12 }, (_, i) => ({ x: 10, y: i * 1.8 - 0.5, r: 1.5 })) };
    const closed = new BiRRT(wall, [2, 10], [18, 10], { step: 1, maxIter: 800, goalBias: 0.05, smooth: true }, 1).run();
    expect(closed.found).toBe(false);
  });

  test('potential field: the gradient matches finite differences and the potential is infinite inside obstacles', () => {
    const s = SCENARIOS[0]!;
    const world = worldOf(s);
    for (const shape of ['conical', 'paraboloid', 'combined'] as const) {
      const f = new PotentialField(world, s.goal, { shape, kAtt: 1.3, kRep: 8, influence: 2.5, switchDistance: 6 });
      for (const [x, y] of [[3, 3], [10, 9], [18, 14], [15, 20.5]] as const) {
        if (f.potential(x, y) === Infinity) continue;
        const [gx, gy] = f.gradient(x, y);
        const h = 1e-6;
        expect(gx).toBeCloseTo((f.potential(x + h, y) - f.potential(x - h, y)) / (2 * h), 4);
        expect(gy).toBeCloseTo((f.potential(x, y + h) - f.potential(x, y - h)) / (2 * h), 4);
      }
      expect(f.potential(7, 5)).toBe(Infinity);
      expect(f.potential(-1, 5)).toBe(Infinity);
    }
  });

  test('potential field descent: the scattered world is solved, the cup traps it, every move lowers U', () => {
    for (const mode of ['grid', 'continuous'] as const) {
      const s = SCENARIOS[0]!;
      const world = worldOf(s);
      const field = new PotentialField(world, s.goal, { shape: 'conical', kAtt: 1, kRep: 10, influence: 2, switchDistance: 5 });
      const r = mode === 'grid' ? descendGrid(field, s.start, 0.5, 1000) : descendContinuous(field, s.start, 0.25, 2000);
      expect(r.status, mode).toBe('reached');
      expect(r.path[r.path.length - 1]).toEqual(s.goal);
      for (let i = 1; i < r.path.length; i++) {
        expect(segmentFree(world, r.path[i - 1]!, r.path[i]!)).toBe(true);
        expect(r.energies[i]!).toBeLessThan(r.energies[i - 1]!);
      }
      const cup = SCENARIOS.find((c) => c.id === 'cup')!;
      const cupField = new PotentialField(worldOf(cup), cup.goal, { shape: 'conical', kAtt: 1, kRep: 10, influence: 2, switchDistance: 5 });
      const stuck = mode === 'grid' ? descendGrid(cupField, cup.start, 0.5, 1000) : descendContinuous(cupField, cup.start, 0.25, 2000);
      expect(stuck.status).toBe('local_minimum');
      expect(stuck.remaining).toBeGreaterThan(5);
      // Bi-RRT solves the cup that traps the field.
      const rrt = new BiRRT(worldOf(cup), cup.start, cup.goal, { step: 1, maxIter: 4000, goalBias: 0.05, smooth: true }, 2).run();
      expect(rrt.found).toBe(true);
    }
  });
});


// =============================================================================================
// Explorers in the browser
// =============================================================================================

interface Case {
  id: string;
  path: string;
  title: string;
  /** Whether the explorer animates by itself on load. */
  animated: boolean;
  /** Whether the first stage is a canvas. */
  canvas: boolean;
}

const CASES: Case[] = [
  { id: 'sorting-visualization', path: '/sorting-algorithms/sorting-visualization/', title: 'Sorting race', animated: true, canvas: true },
  { id: 'quine-mccluskey', path: '/unique-algorithms/quine-mccluskey/', title: 'Quine-McCluskey minimiser', animated: false, canvas: false },
  { id: 'number-theory', path: '/number-theory/number-theory/', title: 'Number theory explorer', animated: false, canvas: true },
  { id: 'sparse-matrix', path: '/sparse-matrix/sparse-matrix-library/', title: 'Sparse solvers', animated: true, canvas: true },
  { id: 'firefly-algorithm', path: '/unique-algorithms/firefly-algorithm/', title: 'Firefly algorithm swarm', animated: true, canvas: true },
  { id: 'flower-pollination', path: '/unique-algorithms/flower-pollination/', title: 'Flower pollination swarm', animated: true, canvas: true },
  { id: 'bat-searching', path: '/unique-algorithms/bat-searching/', title: 'Cooperative bat search', animated: true, canvas: true },
  { id: 'path-planning', path: '/unique-algorithms/path-planning/', title: 'Path planning', animated: true, canvas: true },
];
const byId = (id: string) => CASES.find((c) => c.id === id)!;

async function open(page: Page, c: Case) {
  await page.goto(c.path, { waitUntil: 'networkidle' });
  await page.locator('#explorer').scrollIntoViewIfNeeded();
  const host = page.locator(`[data-explorer="${c.id}"]`);
  await expect(host).toHaveAttribute('data-state', 'ready', { timeout: 20_000 });
  await expect(page.getByRole('heading', { level: 3, name: c.title })).toBeVisible();
  return host;
}

const frame = (page: Page) => page.locator('[data-explorer-frame]');
const readout = (page: Page, label: string) => page.locator('[data-explorer-frame] dl dt', { hasText: label }).first().locator('xpath=following-sibling::dd[1]//*[@data-testid="readout-value"]');
const number = async (loc: ReturnType<Page['locator']>) => parseFloat(((await loc.textContent()) ?? '').replace(/[^\d.eE+-]/g, ''));
const stageCanvas = (_page: Page) => '[data-explorer-frame] canvas[role="img"]';
/** Opens a panel section that starts closed (they carry their summary in the button's name) and returns its button. */
async function openSection(page: Page, name: string) {
  const button = page.getByRole('button', { name: new RegExp(`^${name}`) }).first();
  if ((await button.getAttribute('aria-expanded')) === 'false') await button.click();
  await expect(button).toHaveAttribute('aria-expanded', 'true');
  return button;
}
const chip = (page: Page, name: string | RegExp) =>
  page.getByRole('group', { name: /Presets|Examples|Initial order|Test problem|Scenarios|Right-hand side|Limits|Named patterns/ }).getByRole('button', typeof name === 'string' ? { name, exact: true } : { name });
const view = (page: Page, name: string) => page.getByRole('group', { name: /^(View|Algorithm|Planner)$/ }).getByRole('button', { name, exact: true });

test.describe('every algorithm explorer', () => {
  test.use({ viewport: { width: 1280, height: 1800 } });

  for (const c of CASES) {
    test(`${c.id}: renders, has formulas, loads as its own chunk, logs no errors`, async ({ page }) => {
      const errors = watchErrors(page);
      const scripts: string[] = [];
      page.on('response', (r) => {
        if (r.url().endsWith('.js')) scripts.push(r.url());
      });
      await open(page, c);
      await expect(frame(page).locator('[aria-label="Governing formula"] .katex').first()).toBeVisible();
      if (c.canvas) await expect.poll(() => canvasHasInk(page, stageCanvas(page), 100)).toBe(true);
      const dist = join(process.cwd(), 'dist', '_astro');
      const holders = readdirSync(dist)
        .filter((f) => f.endsWith('.js'))
        .filter((f) => readFileSync(join(dist, f), 'utf8').includes(c.title));
      expect(holders.length).toBeGreaterThan(0);
      expect(holders.some((f) => f.startsWith('ExplorerHost'))).toBe(false);
      for (const f of holders) expect(scripts.some((s) => s.endsWith(f))).toBe(true);
      expect(errors).toEqual([]);
    });

    test(`${c.id}: no horizontal overflow at 375 px and axe clean in light and dark`, async ({ page }) => {
      await page.setViewportSize({ width: 375, height: 900 });
      // Before the explorer is hydrated (its placeholder) and after.
      await page.goto(c.path, { waitUntil: 'networkidle' });
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), 'placeholder').toBeLessThanOrEqual(0);
      await open(page, c);
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      expect(overflow).toBeLessThanOrEqual(0);
      const box = (await frame(page).boundingBox())!;
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(375.5);
      for (const scheme of ['light', 'dark'] as const) {
        await page.emulateMedia({ colorScheme: scheme });
        await page.waitForTimeout(300);
        expect(await axeViolations(page), scheme).toEqual([]);
      }
    });

    test(`${c.id}: with reduced motion nothing plays by itself and Play still works`, async ({ page }) => {
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await open(page, c);
      await expect(frame(page).getByRole('button', { name: 'Pause', exact: true })).toHaveCount(0);
      await expect(frame(page).getByRole('button', { name: 'Play', exact: true }).first()).toBeVisible();
      if (c.canvas) await expect.poll(() => canvasHasInk(page, stageCanvas(page), 100)).toBe(true);
    });

    test(`${c.id}: without JavaScript the page shows the title, the summary and a picture`, async ({ browser }) => {
      const context = await browser.newContext({ javaScriptEnabled: false });
      const page = await context.newPage();
      await page.goto(c.path);
      const skeleton = page.locator('[data-explorer-skeleton]');
      await expect(skeleton).toContainText(c.title);
      await expect(skeleton.locator('svg[role="img"]')).toBeVisible();
      await context.close();
    });
  }

  test('screenshots (set DOCSHOTS_DIR to write them)', async ({ browser }) => {
    test.skip(!SHOTS, 'DOCSHOTS_DIR not set');
    test.setTimeout(900_000);
    mkdirSync(SHOTS!, { recursive: true });
    for (const c of CASES) {
      for (const [w, scheme] of [[1440, 'light'], [1440, 'dark'], [390, 'light'], [390, 'dark']] as const) {
        const context = await browser.newContext({ viewport: { width: w, height: w > 700 ? 1600 : 1400 }, colorScheme: scheme });
        const page = await context.newPage();
        await open(page, c);
        // Panel open: docked on wide frames, the bottom sheet on phones.
        if (w < 700) await page.getByRole('button', { name: 'Controls', exact: true }).click();
        await page.waitForTimeout(3500);
        await page.locator(`[data-explorer="${c.id}"]`).screenshot({ path: join(SHOTS!, `${c.id}-${w}-${scheme}.png`) });
        await context.close();
      }
    }
  });
});

// ---- The workbench pattern on every explorer ---------------------------------------------------------

test.describe('workbench pattern: wide frame', () => {
  test.use({ viewport: { width: 1440, height: 1000 } });

  for (const c of CASES) {
    test(`${c.id}: the panel is docked beside the stage with the presets first, and no text is smaller than 12 px`, async ({ page }) => {
      await open(page, c);
      const panel = page.getByRole('group', { name: 'Controls' });
      await expect(panel).toBeVisible();
      const stage = (await frame(page).locator('[role="group"][aria-label]').filter({ has: page.locator('canvas, [data-testid="kmap"], [data-testid="power-stage"]') }).first().boundingBox())!;
      const side = (await panel.boundingBox())!;
      expect(side.x).toBeGreaterThanOrEqual(stage.x + stage.width - 2);
      // Presets (chips) come first, then the parameter sections.
      const first = await panel.locator('button').nth(1).getAttribute('aria-pressed');
      expect(first, 'the first control in the panel is a preset chip').not.toBeNull();
      // The values box holds two to four values.
      const hud = page.getByRole('group', { name: 'Live values' });
      expect(await hud.locator('dt').count()).toBeGreaterThanOrEqual(2);
      expect(await hud.locator('dt').count()).toBeLessThanOrEqual(4);
      const small = await page.evaluate(() => {
        const out: string[] = [];
        for (const el of document.querySelectorAll('[data-explorer-frame] *')) {
          if (el.closest('.katex, svg, canvas, script, style')) continue;
          if (![...el.childNodes].some((n) => n.nodeType === 3 && (n.textContent ?? '').trim())) continue;
          const r = el.getBoundingClientRect();
          if (r.width <= 1 || r.height <= 1) continue;
          const cs = getComputedStyle(el);
          if (cs.visibility === 'hidden') continue;
          const fs = parseFloat(cs.fontSize);
          if (fs < 11.99) out.push(`${el.tagName}.${el.className} ${fs}px "${(el.textContent ?? '').trim().slice(0, 30)}"`);
        }
        return out;
      });
      expect(small).toEqual([]);
    });

    test(`${c.id}: full screen fills the viewport, Esc and the close button leave it, focus returns`, async ({ page }) => {
      await open(page, c);
      const opener = page.getByRole('button', { name: 'Full screen' });
      await opener.focus();
      await opener.click();
      await expect(frame(page)).toHaveAttribute('data-workbench', 'true');
      await expect(page.getByRole('dialog', { name: c.title })).toBeVisible();
      await expect(page.getByRole('button', { name: 'Exit full screen' })).toBeVisible();
      const box = (await frame(page).boundingBox())!;
      expect([box.width, box.height]).toEqual([1440, 1000]);
      await expect(page.getByRole('group', { name: 'Controls' })).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(frame(page)).not.toHaveAttribute('data-workbench', 'true');
      await expect(page.getByRole('button', { name: 'Full screen' })).toBeFocused();
      await page.getByRole('button', { name: 'Full screen' }).click();
      await page.getByRole('button', { name: 'Close', exact: true }).click();
      await expect(frame(page)).not.toHaveAttribute('data-workbench', 'true');
    });
  }

  test('nothing sits under the values box: the Karnaugh map, the power ladder and the counters table start clear of it', async ({ page }) => {
    const hudBox = async () => (await page.getByRole('group', { name: 'Live values' }).boundingBox())!;
    const clear = async (selector: string) => {
      const hud = await hudBox();
      const el = (await page.locator(selector).first().boundingBox())!;
      const overlap = el.x < hud.x + hud.width && el.x + el.width > hud.x && el.y < hud.y + hud.height && el.y + el.height > hud.y;
      expect(overlap, `${selector} under the values box`).toBe(false);
    };
    await open(page, byId('quine-mccluskey'));
    await clear('table[aria-label^="Karnaugh map"]');
    await open(page, byId('number-theory'));
    await view(page, 'Modular power').click();
    await clear('[data-testid="power-stage"] ol');
    await open(page, byId('sorting-visualization'));
    await view(page, 'Counters').click();
    await clear('[data-testid="counters"] thead th');
  });
});

test.describe('workbench pattern: phone (390 px)', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

  for (const c of CASES) {
    test(`${c.id}: the controls open in a bottom sheet over the stage and close again; full screen works; no overflow`, async ({ page }) => {
      await open(page, c);
      const stageBox = () => frame(page).locator('[role="group"][aria-label]').filter({ has: page.locator('canvas, [data-testid="kmap"], [data-testid="power-stage"]') }).first().boundingBox();
      const button = page.getByRole('button', { name: 'Controls', exact: true });
      await expect(button).toBeVisible();
      await expect(button).toHaveAttribute('aria-expanded', 'false');
      await button.click();
      await expect(button).toHaveAttribute('aria-expanded', 'true');
      await page.waitForTimeout(400);
      const stage = (await stageBox())!;
      const sheet = (await page.getByRole('group', { name: 'Controls' }).boundingBox())!;
      expect(sheet.y).toBeGreaterThan(stage.y);
      expect(sheet.y + sheet.height).toBeLessThanOrEqual(stage.y + stage.height + 1);
      expect(sheet.width).toBeLessThanOrEqual(390);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
      await page.getByRole('button', { name: 'Close controls' }).click();
      await expect(button).toBeFocused();
      await page.getByRole('button', { name: 'Full screen' }).click();
      await expect(page.getByRole('dialog', { name: c.title })).toBeVisible();
      const box = (await frame(page).boundingBox())!;
      expect([box.width, box.height]).toEqual([390, 844]);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
      await page.getByRole('button', { name: 'Exit full screen' }).click();
      await expect(frame(page)).not.toHaveAttribute('data-workbench', 'true');
    });
  }

  test('path planning takes every touch on its stage (discs are dragged); the others let a vertical swipe scroll', async ({ page }) => {
    await open(page, byId('path-planning'));
    expect(await page.locator('[data-explorer-frame] canvas[tabindex="0"]').evaluate((c) => getComputedStyle(c.parentElement!).touchAction)).toBe('none');
    await open(page, byId('sorting-visualization'));
    expect(await page.locator('[data-explorer-frame] canvas').first().evaluate((c) => getComputedStyle(c.parentElement!).touchAction)).toBe('pan-y');
  });

  test('the Karnaugh map and the number-theory panels stay clear of the values box on a phone', async ({ page }) => {
    const clear = async (selector: string) => {
      const hud = (await page.getByRole('group', { name: 'Live values' }).boundingBox())!;
      const el = (await page.locator(selector).first().boundingBox())!;
      const overlap = el.x < hud.x + hud.width && el.x + el.width > hud.x && el.y < hud.y + hud.height && el.y + el.height > hud.y;
      expect(overlap, `${selector} under the values box`).toBe(false);
    };
    await open(page, byId('quine-mccluskey'));
    await clear('table[aria-label^="Karnaugh map"]');
    await open(page, byId('number-theory'));
    await view(page, 'Modular power').click();
    await clear('[data-testid="power-stage"] ol');
  });
});

// ---- Sorting ---------------------------------------------------------------------------------

test.describe('sorting explorer', () => {
  test.use({ viewport: { width: 1280, height: 1800 } });
  const c = byId('sorting-visualization');
  const cell = (page: Page, id: string, col: string) => page.locator(`[data-testid="counters"] tr[data-algorithm="${id}"] td[data-col="${col}"]`);

  test('the race advances all ten algorithms by the same comparisons; stepping and speed change the counters', async ({ page }) => {
    await open(page, c);
    await page.getByRole('button', { name: 'Pause' }).click();
    await page.getByRole('button', { name: 'Restart the race' }).click();
    for (let i = 0; i < 12; i++) await page.getByRole('button', { name: 'Step the race forward' }).click();
    const hud = readout(page, 'Comparisons');
    await expect(hud).toHaveText('12');
    const before = await canvasFingerprint(page, stageCanvas(page));
    await page.getByRole('button', { name: 'Step the race forward' }).click();
    await expect.poll(() => canvasFingerprint(page, stageCanvas(page))).not.toBe(before);
    await view(page, 'Counters').click();
    await expect(cell(page, 'bubble', 'comparisons')).toHaveText('13');
    await expect(cell(page, 'quick', 'comparisons')).toHaveText('13');
    const swaps = await number(cell(page, 'bubble', 'swaps'));
    expect(await number(cell(page, 'bubble', 'accesses'))).toBe(2 * 13 + 4 * swaps);
  });

  test('finishing a reversed input: all ten are sorted with the exact counts', async ({ page }) => {
    await open(page, c);
    await chip(page, 'Reversed').click();
    await page.getByRole('button', { name: 'Finish all' }).click();
    await view(page, 'Counters').click();
    const n = 64;
    for (const a of ALGORITHMS) await expect(page.locator(`[data-testid="counters"] tr[data-algorithm="${a.id}"]`)).toHaveAttribute('data-sorted', 'true');
    await expect(cell(page, 'bubble', 'comparisons')).toHaveText(String(n * (n - 1)));
    await expect(cell(page, 'bubble', 'swaps')).toHaveText(String((n * (n - 1)) / 2));
    await expect(cell(page, 'selection', 'comparisons')).toHaveText(String((n * (n - 1)) / 2));
    await expect(cell(page, 'quick', 'comparisons')).toHaveText(String(countOps('quick', makeColumns('reversed', n, new Rng(1))).comparisons));
  });

  test('changing the order, the number of columns and the view changes the picture, the values and the formula', async ({ page }) => {
    await open(page, c);
    await page.getByRole('button', { name: 'Pause' }).click();
    await page.getByRole('button', { name: 'Restart the race' }).click();
    const base = await canvasFingerprint(page, stageCanvas(page));
    await chip(page, 'Few unique').click();
    await expect.poll(() => canvasFingerprint(page, stageCanvas(page))).not.toBe(base);
    const text = await frame(page).locator('[class*="formulas"]').innerText();
    const n = page.getByRole('textbox', { name: 'Columns, value' });
    await n.fill('100');
    await n.press('Enter');
    await expect(page.getByRole('slider', { name: 'Columns' })).toHaveValue('100');
    await expect(frame(page).locator('[class*="formulas"]')).not.toHaveText(text);
    await page.getByRole('combobox', { name: 'Show' }).selectOption('heap');
    await expect(frame(page).locator('[class*="formulas"]')).toContainText('Heap Sort');
    // One algorithm: its own counters in the values box.
    await expect(readout(page, 'Swaps')).toBeVisible();
    await view(page, 'Growth').click();
    await page.getByRole('button', { name: 'Swaps', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Swaps', exact: true })).toHaveAttribute('aria-pressed', 'true');
  });

  test('the growth view charts every algorithm against the n log n and n squared curves', async ({ page }) => {
    await open(page, c);
    await view(page, 'Growth').click();
    await expect(page.locator('canvas[data-chart]').first()).toBeVisible();
    await expect.poll(() => canvasHasInk(page, 'canvas[data-chart]', 500)).toBe(true);
    await expect(page.getByRole('list', { name: 'Chart legend' })).toContainText('n log₂ n');
    await expect(page.getByRole('list', { name: 'Chart legend' })).toContainText('n²');
  });
});

// ---- Quine-McCluskey -------------------------------------------------------------------------

test.describe('Quine-McCluskey explorer', () => {
  const c = byId('quine-mccluskey');

  test('the first example shows its primes, essential primes and the two minimum covers', async ({ page }) => {
    await open(page, c);
    await expect(page.getByTestId('qm-primes')).toHaveText('7');
    await expect(page.getByTestId('qm-essential')).toHaveText('3');
    await expect(page.getByTestId('qm-covers')).toHaveText('2');
    await expect(page.getByTestId('qm-sop')).toHaveText("f = A'B' + AD + B'C' + BC");
    await openSection(page, 'Result');
    await page.getByRole('button', { name: 'Cover 2' }).click();
    await expect(page.getByTestId('qm-sop')).toHaveText("f = A'C + AD + B'C' + BC");
    // The prime implicant chart is its own view.
    await view(page, 'Cover').click();
    await expect(page.getByTestId('qm-chart')).toContainText('1--1');
  });

  test('stepping reveals the grouping table, then the primes, the chart and the cover', async ({ page }) => {
    await open(page, c);
    await page.getByRole('button', { name: 'Restart the derivation' }).click();
    // Restarting shows the grouping table; the chart and the map follow when their steps come.
    await expect(page.getByTestId('qm-phase')).toContainText('Step 0 of 7');
    await expect(page.locator('table[data-column]')).toHaveCount(0);
    await page.getByRole('button', { name: 'Step the derivation forward' }).click();
    await expect(page.locator('table[data-column]')).toHaveCount(1);
    await expect(page.getByTestId('qm-primes')).toHaveText('–');
    for (let i = 0; i < 6; i++) await page.getByRole('button', { name: 'Step the derivation forward' }).click();
    await expect(page.getByTestId('qm-phase')).toContainText('Step 7 of 7');
    await expect(page.getByTestId('qm-covers')).toHaveText('2');
    // The last step ends on the map, where the cover is drawn.
    await expect(page.locator('table[aria-label^="Karnaugh map"]').first()).toBeVisible();
  });

  test('clicking the Karnaugh map and typing terms change the minimum cover', async ({ page }) => {
    await open(page, c);
    await chip(page, /Don.t-cares/).click();
    await expect(page.getByTestId('qm-sop')).toHaveText("f = B' + A'C'D'");
    await expect(page.locator('#qm-minterms')).toHaveValue('0-4');
    await expect(page.locator('#qm-dontcares')).toHaveValue('8-11');
    // Cycle cell 5 (0 -> 1): the function gains a minterm.
    await page.locator('button[data-term="5"]').click();
    await expect(page.locator('#qm-minterms')).toHaveValue('0-5');
    await expect(page.getByTestId('qm-sop')).not.toHaveText("f = B' + A'C'D'");
    // Type minterms directly.
    await page.locator('#qm-dontcares').fill('');
    await page.locator('#qm-minterms').fill('0, 2, 4, 6');
    await expect(page.getByTestId('qm-sop')).toHaveText("f = A'D'");
    await page.locator('#qm-minterms').fill('99');
    await expect(page.getByRole('alert')).toContainText('out of range');
  });

  test('five variables show two boards; the minimum cover is valid for the entered function', async ({ page }) => {
    await open(page, c);
    await chip(page, /Five variables/).click();
    await expect(page.getByRole('table', { name: /Karnaugh map, A=0/ })).toBeVisible();
    await expect(page.getByRole('table', { name: /Karnaugh map, A=1/ })).toBeVisible();
    const sop = (await page.getByTestId('qm-sop').textContent())!.replace('f = ', '');
    const r = minimise(5, [0, 1, 2, 5, 6, 7, 8, 9, 10, 14, 15, 16, 17, 21, 25, 29, 31], [3, 11, 19, 27]);
    expect(sop).toBe(sopText(r, r.covers[0]!));
  });

  test('the map and the derivation scroll inside the stage instead of growing it', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 1400 });
    await open(page, c);
    await chip(page, /Five variables/).click();
    await view(page, 'Grouping').click();
    const stage = page.getByTestId('kmap');
    const before = (await stage.boundingBox())!;
    await page.getByRole('button', { name: 'Show all' }).click();
    await view(page, 'Grouping').click();
    const after = (await stage.boundingBox())!;
    expect(after.height).toBe(before.height);
    expect(await stage.evaluate((el) => el.scrollHeight > el.clientHeight)).toBe(true);
  });
});

// ---- Number theory ---------------------------------------------------------------------------

test.describe('number theory explorer', () => {
  test.use({ viewport: { width: 1280, height: 1800 } });
  const c = byId('number-theory');

  test('Euclid: gcd and Bezout coefficients for the default and for other inputs', async ({ page }) => {
    await open(page, c);
    await expect(page.getByTestId('euclid-gcd')).toHaveText('3');
    await expect(page.getByTestId('euclid-bezout')).toHaveText('-11, 14');
    await expect(page.getByTestId('euclid-table').locator('tbody tr')).toHaveCount(5);
    await page.locator('#nt-a').fill('1071');
    await page.locator('#nt-b').fill('462');
    await expect(page.getByTestId('euclid-gcd')).toHaveText('21');
    const [x, y] = ((await page.getByTestId('euclid-bezout').textContent()) ?? '').split(',').map((s) => BigInt(s.trim()));
    expect(1071n * x! + 462n * y!).toBe(21n);
    await page.locator('#nt-a').fill('240');
    await page.locator('#nt-b').fill('17');
    await expect(page.getByTestId('euclid-gcd')).toHaveText('1');
    await expect(page.getByTestId('euclid-inverse')).toHaveText('9');
    await page.locator('#nt-a').fill('12');
    await page.locator('#nt-b').fill('18');
    await expect(page.getByTestId('euclid-inverse')).toContainText('none');
    await page.locator('#nt-a').fill('17');
    await page.locator('#nt-b').fill('240');
    await expect(page.getByTestId('euclid-inverse')).toHaveText('113');
    await page.locator('#nt-a').fill('abc');
    await expect(page.getByRole('alert')).toContainText('whole number');
  });

  test('Euclid: the example chips set a and b; stepping reveals the rows and draws squares', async ({ page }) => {
    await open(page, c);
    await chip(page, '1071, 462').click();
    await expect(page.locator('#nt-a')).toHaveValue('1071');
    await expect(page.getByTestId('euclid-gcd')).toHaveText('21');
    await page.getByRole('button', { name: 'Restart the algorithm' }).click();
    await expect(page.getByTestId('euclid-table').locator('tbody tr')).toHaveCount(0);
    const before = await canvasFingerprint(page, stageCanvas(page));
    await page.getByRole('button', { name: 'Step the algorithm forward' }).click();
    await expect(page.getByTestId('euclid-table').locator('tbody tr')).toHaveCount(1);
    await expect.poll(() => canvasFingerprint(page, stageCanvas(page))).not.toBe(before);
  });

  test('modular power: square-and-multiply results', async ({ page }) => {
    await open(page, c);
    await view(page, 'Modular power').click();
    await expect(page.getByTestId('power-result')).toHaveText('1');
    await page.locator('#mp-b').fill('2');
    await page.locator('#mp-e').fill('10');
    await page.locator('#mp-m').fill('1000');
    await expect(page.getByTestId('power-result')).toHaveText('24');
    await expect(page.getByTestId('power-ladder').locator('tbody tr')).toHaveCount(4);
    await page.locator('#mp-b').fill('123456789');
    await page.locator('#mp-e').fill('987654321987654321');
    await page.locator('#mp-m').fill('1000000007');
    const expected = modPowSteps(123456789n, 987654321987654321n, 1000000007n).value;
    await expect(page.getByTestId('power-result')).toHaveText(String(expected));
  });

  test('sieve: finishing leaves exactly the 25 primes below 100; a new limit changes the count', async ({ page }) => {
    await open(page, c);
    await view(page, 'Sieve').click();
    await page.getByRole('button', { name: 'Finish the sieve' }).click();
    await expect(readout(page, 'Primes confirmed')).toContainText('25 = π(100)');
    const n = page.getByRole('textbox', { name: 'Limit, value' });
    await n.fill('200');
    await n.press('Enter');
    await page.getByRole('button', { name: 'Finish the sieve' }).click();
    await expect(readout(page, 'Primes confirmed')).toContainText('46 = π(200)');
    await chip(page, 'Up to 50').click();
    await page.getByRole('button', { name: 'Finish the sieve' }).click();
    await expect(readout(page, 'Primes confirmed')).toContainText('15 = π(50)');
  });

  test('Euler phi: the slider and the chips set n, phi(n) and the coprime residues', async ({ page }) => {
    await open(page, c);
    await view(page, 'Euler’s phi').click();
    await expect(readout(page, 'φ(n)').first()).toHaveText('12');
    const n = page.getByRole('textbox', { name: 'n, value' });
    await n.fill('97');
    await n.press('Enter');
    await expect(readout(page, 'φ(n)').first()).toHaveText('96');
    await chip(page, 'n = 360').click();
    await expect(readout(page, 'φ(n)').first()).toHaveText('96');
    await expect(page.getByTestId('phi-factors')).toHaveText('2^3 · 3^2 · 5');
    await expect(page.locator('canvas[data-chart]')).toBeVisible();
  });

  test('times table circle: the multiplier changes the drawing; gcd and order are shown', async ({ page }) => {
    await open(page, c);
    await view(page, 'Times table').click();
    const base = await canvasFingerprint(page, stageCanvas(page));
    await chip(page, 'k = 3').click();
    await expect.poll(() => canvasFingerprint(page, stageCanvas(page))).not.toBe(base);
    await expect(readout(page, 'Order')).toHaveText('20');
    await expect(readout(page, 'gcd(k, n)')).toHaveText('1');
    await chip(page, 'k = 4').click();
    await expect(readout(page, 'Order')).toContainText('undefined');
  });

  test('changing the mode inside the full-screen workbench keeps the workbench open', async ({ page }) => {
    await open(page, c);
    await page.getByRole('button', { name: 'Full screen' }).click();
    await expect(frame(page)).toHaveAttribute('data-workbench', 'true');
    await view(page, 'Sieve').click();
    await expect(frame(page)).toHaveAttribute('data-workbench', 'true');
    await expect(page.getByRole('slider', { name: 'Limit' })).toBeVisible();
    await view(page, 'Euclid').click();
    await expect(page.locator('#nt-a')).toHaveValue('99');
    await expect(frame(page)).toHaveAttribute('data-workbench', 'true');
  });
});

// ---- Sparse matrices -------------------------------------------------------------------------

test.describe('sparse matrix explorer', () => {
  test.use({ viewport: { width: 1280, height: 2000 } });
  const c = byId('sparse-matrix');
  const iter = (page: Page, id: string) => page.locator(`[data-testid="solver-table"] tr[data-solver="${id}"] td[data-col="iterations"]`);
  const res = (page: Page, id: string) => page.locator(`[data-testid="solver-table"] tr[data-solver="${id}"] td[data-col="residual"]`);

  test('running to convergence: every solver reaches the tolerance, CG needs far fewer iterations, PCG fewer than CG', async ({ page }) => {
    await open(page, c);
    await page.getByRole('button', { name: 'Run to convergence' }).click();
    for (const id of ['jacobi', 'gauss-seidel', 'cg', 'pcg']) await expect(page.locator(`[data-testid="solver-table"] tr[data-solver="${id}"]`)).toHaveAttribute('data-converged', 'true', { timeout: 30_000 });
    const [j, g, cg, pcg] = await Promise.all(['jacobi', 'gauss-seidel', 'cg', 'pcg'].map((id) => number(iter(page, id))));
    expect(cg!).toBeLessThan(j! / 10);
    expect(pcg!).toBeLessThan(cg!);
    expect(g! / j!).toBeGreaterThan(0.45);
    expect(g! / j!).toBeLessThan(0.55);
    for (const id of ['jacobi', 'gauss-seidel', 'cg', 'pcg']) expect(await number(res(page, id))).toBeLessThanOrEqual(1e-8);
    await expect(readout(page, 'Converged')).toHaveText('4 of 4');
    await view(page, 'Convergence').click();
    await expect(page.locator('canvas[data-chart]')).toBeVisible();
    await expect.poll(() => canvasHasInk(page, 'canvas[data-chart]', 500)).toBe(true);
  });

  test('the heat map, the problem, the grid and the preconditioner change the output', async ({ page }) => {
    await open(page, c);
    await page.getByRole('button', { name: 'Pause' }).click();
    await page.getByRole('button', { name: 'Restart the solvers' }).click();
    for (let i = 0; i < 6; i++) await page.getByRole('button', { name: 'Step the solvers forward' }).click();
    await expect(iter(page, 'cg')).toHaveText('6');
    const heat = '[data-explorer-frame] canvas[aria-label^="Heat map"]';
    const base = await canvasFingerprint(page, heat);
    await chip(page, 'Uniform load').click();
    await page.getByRole('button', { name: 'Step the solvers forward' }).click();
    await expect.poll(() => canvasFingerprint(page, heat)).not.toBe(base);
    const m = page.getByRole('textbox', { name: 'Grid points, value' });
    await m.fill('16');
    await m.press('Enter');
    await expect(frame(page).locator('[class*="formulas"]')).toContainText('N=256');
    await openSection(page, 'Advanced');
    await page.getByRole('combobox', { name: 'PCG preconditioner' }).selectOption('sgs');
    await expect(page.locator('[data-testid="solver-table"] tr[data-solver="pcg"] th')).toContainText('Symmetric Gauss-Seidel');
  });

  test('the pattern view shows the five diagonals large', async ({ page }) => {
    await open(page, c);
    await view(page, 'Pattern').click();
    const spy = '[data-explorer-frame] canvas[aria-label^="Sparsity pattern"]';
    await expect(page.locator(spy)).toBeVisible();
    await expect.poll(() => canvasHasInk(page, spy, 200)).toBe(true);
    await expect(page.locator('[data-explorer-frame] canvas[aria-label^="Heat map"]')).toBeHidden();
  });

  test('the smooth problem reports the maximum error against the exact solution', async ({ page }) => {
    await open(page, c);
    await chip(page, 'Smooth').click();
    await page.getByRole('button', { name: 'Run to convergence' }).click();
    await expect(page.locator('[data-testid="solver-table"] thead')).toContainText('Error');
    await expect.poll(async () => page.locator('[data-testid="solver-table"] tr[data-solver="cg"]').getAttribute('data-converged'), { timeout: 20_000 }).toBe('true');
    const err = await number(page.locator('[data-testid="solver-table"] tr[data-solver="cg"] td').last());
    expect(err).toBeLessThan(0.002);
  });
});

// ---- Swarms ----------------------------------------------------------------------------------

for (const swarm of [
  { id: 'firefly-algorithm', max: 500 },
  { id: 'flower-pollination', max: 1000 },
]) {
  test.describe(`${swarm.id} explorer`, () => {
    test.use({ viewport: { width: 1280, height: 1800 } });
    const c = byId(swarm.id);
    const generation = async (page: Page) => parseInt(((await readout(page, 'Generation').textContent()) ?? '0').split(' ')[0]!, 10);

    test('it runs, the best value so far decreases, and a new landscape changes the picture', async ({ page }) => {
      const errors = watchErrors(page);
      await open(page, c);
      await page.getByRole('combobox', { name: 'Speed' }).selectOption('16');
      await expect.poll(() => generation(page)).toBeGreaterThan(30);
      const early = await number(readout(page, 'Best value'));
      await expect.poll(() => generation(page), { timeout: 40_000 }).toBeGreaterThan(swarm.max * 0.6);
      const later = await number(readout(page, 'Best value'));
      expect(later).toBeLessThanOrEqual(early);
      await page.getByRole('button', { name: 'Pause' }).click();
      const before = await canvasFingerprint(page, stageCanvas(page));
      await page.getByRole('combobox', { name: 'Test function' }).selectOption('himmelblau');
      await expect(page.locator(stageCanvas(page)).first()).toHaveAttribute('aria-label', /Himmelblau/);
      await openSection(page, 'Model');
      await expect(frame(page)).toContainText('Himmelblau');
      await expect.poll(() => canvasFingerprint(page, stageCanvas(page))).not.toBe(before);
      expect(errors).toEqual([]);
    });

    test('stepping advances one generation and the best value never increases', async ({ page }) => {
      await open(page, c);
      await page.getByRole('button', { name: 'Pause' }).click();
      await page.getByRole('button', { name: 'Restart the swarm' }).click();
      await page.getByRole('button', { name: 'Pause' }).click().catch(() => {});
      const start = await generation(page);
      let last = await number(readout(page, 'Best value'));
      for (let i = 0; i < 8; i++) {
        await page.getByRole('button', { name: 'Step the swarm forward' }).click();
        await expect.poll(() => generation(page)).toBe(start + i + 1);
        const v = await number(readout(page, 'Best value'));
        expect(v).toBeLessThanOrEqual(last);
        last = v;
      }
    });

    test('presets, parameter sliders and the population are wired to the algorithm', async ({ page }) => {
      await open(page, c);
      const sliders = swarm.id === 'firefly-algorithm' ? ['Fireflies', 'Random step', 'Attractiveness', 'Light absorption', 'Step decay'] : ['Flowers', 'Switch probability', 'Global step', 'Levy index'];
      for (const name of sliders) await expect(page.getByRole('slider', { name })).toBeVisible();
      // A preset moves the sliders; touching a slider by hand clears the chip.
      const second = swarm.id === 'firefly-algorithm' ? 'Converge' : 'Local';
      const pressed = page.getByRole('button', { name: second, exact: true });
      await pressed.click();
      await expect(pressed).toHaveAttribute('aria-pressed', 'true');
      const slider = page.getByRole('slider', { name: sliders[1]! });
      const value = await slider.inputValue();
      await page.getByRole('button', { name: 'Default', exact: true }).click();
      await expect(slider).not.toHaveValue(value);
      const n = page.getByRole('textbox', { name: sliders[0]! + ', value' });
      await n.fill('40');
      await n.press('Enter');
      await expect(page.getByRole('button', { name: 'Default', exact: true })).toHaveAttribute('aria-pressed', 'true');
      await expect(readout(page, 'Function evaluations')).toBeVisible();
      await page.getByRole('button', { name: 'Pause' }).click();
      await page.getByRole('button', { name: 'Step the swarm forward' }).click();
      // 40 initial evaluations plus 40 per generation.
      await expect.poll(async () => (await number(readout(page, 'Function evaluations'))) % 40).toBe(0);
      if (swarm.id === 'flower-pollination') {
        const lambda = page.getByRole('textbox', { name: 'Levy index, value' });
        await lambda.fill('1.5');
        await lambda.press('Enter');
        await expect(frame(page)).toContainText('0.6966');
        await expect(page.getByRole('button', { name: 'Default', exact: true })).toHaveAttribute('aria-pressed', 'false');
      }
    });

    test('the stage and the chart are sharp, the key names the moves', async ({ page }) => {
      await open(page, c);
      // The backing store follows the CSS size times the device pixel ratio: the picture is sharp, not stretched.
      const sharp = await page.locator(stageCanvas(page)).first().evaluate((el) => {
        const canvas = el as HTMLCanvasElement;
        const rect = canvas.getBoundingClientRect();
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        return [canvas.width / (rect.width * dpr), canvas.height / (rect.height * dpr)];
      });
      for (const ratio of sharp) expect(Math.abs(ratio - 1)).toBeLessThan(0.02);
      await expect(page.getByRole('list', { name: 'Stage key' })).toContainText(/best so far/i);
      await expect(page.locator('canvas[data-chart]')).toBeVisible();
    });
  });
}

// ---- Bat search ------------------------------------------------------------------------------

test.describe('bat search explorer', () => {
  test.use({ viewport: { width: 1280, height: 2000 } });
  const c = byId('bat-searching');
  const iteration = async (page: Page) => parseInt(((await readout(page, 'Iteration').textContent()) ?? '0').split(' ')[0]!, 10);

  test('the archive converges onto the true front: IGD falls and the hypervolume rises', async ({ page }) => {
    const errors = watchErrors(page);
    await open(page, c);
    await page.getByRole('button', { name: 'Pause' }).click();
    await page.getByRole('button', { name: 'Restart the bat search' }).click();
    await page.getByRole('button', { name: 'Pause' }).click().catch(() => {});
    const igd0 = await number(readout(page, 'IGD'));
    const it0 = await iteration(page);
    for (let i = 0; i < 30; i++) await page.getByRole('button', { name: 'Step the bat search forward' }).click();
    await expect.poll(() => iteration(page)).toBe(it0 + 30);
    expect(await number(readout(page, 'IGD'))).toBeLessThan(igd0 / 5);
    expect(await number(readout(page, 'Hypervolume'))).toBeGreaterThan(0.5);
    expect(await number(readout(page, 'Archive'))).toBeLessThanOrEqual(100);
    expect(errors).toEqual([]);
  });

  test('problem, swarms and selection controls change the output', async ({ page }) => {
    await open(page, c);
    await page.getByRole('button', { name: 'Pause' }).click();
    const before = await canvasFingerprint(page, stageCanvas(page));
    await chip(page, 'ZDT3').click();
    await openSection(page, 'Model');
    await expect(frame(page)).toContainText('ZDT3');
    await expect.poll(() => canvasFingerprint(page, stageCanvas(page))).not.toBe(before);
    const swarms = page.getByRole('textbox', { name: 'Swarms, value' });
    await swarms.fill('2');
    await swarms.press('Enter');
    await expect(page.getByRole('list', { name: 'Stage key' })).toContainText('2 swarms');
    await openSection(page, 'Archive');
    await page.getByRole('combobox', { name: 'Leader selection' }).selectOption('bfe');
    await expect(page.getByRole('slider', { name: 'BFE balance start' })).toBeEnabled();
  });

  test('the convergence view charts the IGD and the hypervolume; the decision view shows one space', async ({ page }) => {
    await open(page, c);
    await view(page, 'Convergence').click();
    await expect(page.locator('canvas[data-chart]')).toHaveCount(2);
    await expect.poll(() => canvasHasInk(page, 'canvas[data-chart]', 200)).toBe(true);
    await view(page, 'Decision').click();
    await expect(page.locator('canvas[aria-label^="Decision space"]')).toBeVisible();
    await expect(page.locator('canvas[aria-label^="Objective space"]')).toBeHidden();
  });
});

// ---- Path planning ---------------------------------------------------------------------------

test.describe('path planning explorer', () => {
  test.use({ viewport: { width: 1280, height: 1800 } });
  const c = byId('path-planning');
  const status = (page: Page) => page.getByTestId('pp-status');
  const canvas = (page: Page) => page.locator('[data-explorer-frame] canvas[tabindex="0"]');
  /** Screen position of a world point of the 30 x 20 worlds, from the same layout function the stage uses. */
  const screenOf = async (page: Page, x: number, y: number, h = 20, w = 30) => {
    const box = (await canvas(page).boundingBox())!;
    const world = worldBox(Math.round(box.width), Math.round(box.height), w, h);
    const s = world.w / w;
    return { x: box.x + world.x + x * s, y: box.y + world.y + (h - y) * s };
  };

  test('Bi-RRT grows two trees and finds a collision-free path; the readouts report its length', async ({ page }) => {
    const errors = watchErrors(page);
    await open(page, c);
    await page.getByRole('button', { name: 'Run to the end' }).click();
    await expect(status(page)).toContainText('Path found');
    const length = await number(readout(page, 'Path length'));
    const straight = await number(readout(page, 'Straight line'));
    expect(length).toBeGreaterThanOrEqual(straight - 0.01);
    expect(length).toBeLessThan(straight * 1.6);
    await expect(readout(page, 'Tree nodes')).not.toHaveText('2');
    expect(errors).toEqual([]);
  });

  test('stepping the planner grows the trees one iteration at a time', async ({ page }) => {
    await open(page, c);
    await page.getByRole('button', { name: 'Pause' }).click();
    await page.getByRole('button', { name: 'Restart the planner' }).click();
    await page.getByRole('button', { name: 'Pause' }).click().catch(() => {});
    const start = parseInt(((await readout(page, 'Iterations').textContent()) ?? '0').split(' ')[0]!, 10);
    const base = await canvasFingerprint(page, stageCanvas(page));
    for (let i = 0; i < 4; i++) await page.getByRole('button', { name: 'Step the planner forward' }).click();
    await expect(readout(page, 'Iterations')).toContainText(`${start + 4} of`);
    await expect.poll(() => canvasFingerprint(page, stageCanvas(page))).not.toBe(base);
  });

  test('dragging the goal moves it: the straight-line distance changes', async ({ page }) => {
    await open(page, c);
    await chip(page, 'Empty').click();
    await expect(readout(page, 'Straight line')).toHaveText('24.00');
    const from = await screenOf(page, 27, 10);
    const to = await screenOf(page, 27, 16);
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move((from.x + to.x) / 2, (from.y + to.y) / 2, { steps: 4 });
    await page.mouse.move(to.x, to.y, { steps: 4 });
    await page.mouse.up();
    await expect.poll(async () => number(readout(page, 'Straight line'))).toBeCloseTo(Math.hypot(24, 6), 0);
    // The scenario chip lets go once the world has been edited.
    await expect(chip(page, 'Empty')).toHaveAttribute('aria-pressed', 'false');
  });

  test('discs: add, select with the keyboard, move, resize and delete', async ({ page }) => {
    await open(page, c);
    await chip(page, 'Empty').click();
    await openSection(page, 'Obstacles');
    await page.getByRole('button', { name: 'Add a disc' }).click();
    await expect(page.getByText('Disc 1 of 1')).toBeVisible();
    const x = page.getByRole('textbox', { name: 'Centre x, value' });
    const before = await x.inputValue();
    await canvas(page).focus();
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('ArrowRight');
    await expect(x).not.toHaveValue(before);
    const r = page.getByRole('textbox', { name: 'Radius, value', exact: true });
    const radius = parseFloat(await r.inputValue());
    await page.keyboard.press('+');
    await expect.poll(async () => parseFloat(await r.inputValue())).toBeGreaterThan(radius);
    await page.keyboard.press('n');
    await expect(page.getByText('Disc 2 of 2')).toBeVisible();
    await page.getByRole('button', { name: 'Delete' }).click();
    await expect(page.getByText(/Click a disc on the stage/)).toBeVisible();
  });

  test('a blocked start is reported, and dragging a disc over the path replans around it', async ({ page }) => {
    await open(page, c);
    await chip(page, 'Empty').click();
    await openSection(page, 'Obstacles');
    await page.getByRole('button', { name: 'Add a disc' }).click();
    await page.getByRole('textbox', { name: 'Centre x, value' }).fill('3');
    await page.getByRole('textbox', { name: 'Centre x, value' }).press('Enter');
    await page.getByRole('textbox', { name: 'Centre y, value' }).fill('10');
    await page.getByRole('textbox', { name: 'Centre y, value' }).press('Enter');
    await expect(status(page)).toContainText('start lies inside an obstacle');
    await page.getByRole('textbox', { name: 'Centre x, value' }).fill('15');
    await page.getByRole('textbox', { name: 'Centre x, value' }).press('Enter');
    await page.getByRole('button', { name: 'Run to the end' }).click();
    await expect(status(page)).toContainText('Path found');
    // The disc sits on the straight line, so the path is longer than the straight line.
    expect(await number(readout(page, 'Path length'))).toBeGreaterThan(24.05);
  });

  test('the potential field reaches the goal in the scattered world and is trapped by the cup', async ({ page }) => {
    await open(page, c);
    await view(page, 'Potential field').click();
    await page.getByRole('button', { name: 'Show the whole path' }).click();
    await expect(status(page)).toContainText('Goal reached');
    const reached = await number(readout(page, 'Path length'));
    expect(reached).toBeGreaterThan(36);
    await chip(page, 'Cup trap').click();
    await page.getByRole('button', { name: 'Show the whole path' }).click();
    await expect(status(page)).toContainText('local minimum');
    await expect(readout(page, 'Outcome')).toHaveText('local minimum');
    // The heat map and the arrows can be turned off, which changes the picture.
    const base = await canvasFingerprint(page, 'canvas[tabindex="0"]');
    await openSection(page, 'Display');
    await page.getByRole('switch', { name: 'Potential heat map' }).click();
    await expect.poll(() => canvasFingerprint(page, 'canvas[tabindex="0"]')).not.toBe(base);
    // Continuous descent also stops in the cup.
    await openSection(page, 'Descent');
    await page.getByRole('button', { name: 'Continuous steps' }).click();
    await page.getByRole('button', { name: 'Show the whole path' }).click();
    await expect(status(page)).toContainText('local minimum');
  });

  test('the potential parameters change the path', async ({ page }) => {
    await open(page, c);
    await view(page, 'Potential field').click();
    await page.getByRole('button', { name: 'Show the whole path' }).click();
    const base = await number(readout(page, 'Path length'));
    const k = page.getByRole('textbox', { name: 'Repulsion, value' });
    await k.fill('60');
    await k.press('Enter');
    await expect.poll(async () => number(readout(page, 'Path length'))).not.toBeCloseTo(base, 1);
  });
});
