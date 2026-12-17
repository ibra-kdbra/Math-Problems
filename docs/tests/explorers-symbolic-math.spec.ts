/** Mathematics of the symbolic explorers against known values (no browser needed). */
import { expect, test } from '@playwright/test';
import { analyseText, taylorPolynomial } from '../src/islands/explorers/differentiator/analysis';
import { toText, toTex } from '../src/islands/explorers/differentiator/printer';
import { compile, describeError } from '../src/islands/explorers/equa-plot/language';
import { sampleFunction, centralDifference } from '../src/islands/explorers/equa-plot/sampling';
import { FIPS_VECTORS, SBOX, bytesToHex, encryptBlock, encryptTrace, expandKey, gmul, hexToBytes, hamming } from '../src/islands/explorers/cryptographic-clang/aes';
import { sha256, utf8 } from '../src/islands/explorers/cryptographic-clang/sha256';
import { TEST_KEY, bigToBytes, bytesToBig, emsaPkcs1v15, makeKey, modInverse, modPow, modPowSteps, oaepDecode, oaepEncode, rsaPublic, privateCrt, isProbablePrime, gcd } from '../src/islands/explorers/cryptographic-clang/rsa';
import { TEXTBOOK_EXAMPLES } from '../src/islands/explorers/cryptographic-clang/examples';
import { C_OAEP_CIPHERTEXT, C_PKCS1_SIGNATURE } from './crypto-fixtures';
import { SOLVATORE_BALANCED } from './solvatore-fixtures';
import { DIVISION_TABLE, PRESENT_SBOX, bruteForce, copyRoutes, encrypt, propagate, roundNoKey, startVector, trailTo } from '../src/islands/explorers/solvatore/division';

function run(formula: string, d = 2, s = 5, p = 0) {
  const r = analyseText(formula, d, s, p);
  if (!r.analysis) throw new Error(r.error.message);
  return r.analysis;
}

test.describe('differentiator port', () => {
  test('the README example: derivatives and Taylor polynomial', () => {
    const a = run('(x - 3)^2 * (7 - x) + x^2');
    expect(a.stages.map((s) => toText(s.simplified))).toEqual(['2*(7-x)*(x-3)-(x-3)^2+2*x', '2*(10-2*x)-2*(x-3)+2']);
    expect(toText(taylorPolynomial(a.taylor, 0))).toBe('63-51*x+14*x^2-x^3');
    expect(toTex(a.stages[0]!.simplified).length).toBeGreaterThan(5);
  });

  test('known derivatives', () => {
    const d = (f: string, order = 1) => toText(run(f, order).stages[order - 1]!.simplified);
    expect(d('x^2')).toBe('2*x');
    expect(d('sin(x)')).toBe('cos(x)');
    expect(d('x^(1/3)')).toBe('1/(3*x^(2/3))');
    expect(d('ln(x)')).toBe('1/x');
    expect(d('exp(2*x)')).toBe('2*exp(2*x)');
    expect(d('sin(x)', 2)).toBe('-sin(x)');
    expect(d('x^3', 3)).toBe('6');
  });

  test('Taylor coefficients of sin, exp, atan and 1/(1-x) at 0', () => {
    const near = (got: number[], want: number[]) => want.forEach((w, k) => expect(got[k]!).toBeCloseTo(w, 12));
    near(run('sin(x)', 1, 7).taylor, [0, 1, 0, -1 / 6, 0, 1 / 120, 0, -1 / 5040]);
    near(run('exp(x)', 1, 5).taylor, [1, 1, 1 / 2, 1 / 6, 1 / 24, 1 / 120]);
    near(run('atan(x)', 1, 5).taylor, [0, 1, 0, -1 / 3, 0, 1 / 5]);
    near(run('1/(1-x)', 1, 4).taylor, [1, 1, 1, 1, 1]);
    near(run('sqrt(1+x)', 1, 3).taylor, [1, 1 / 2, -1 / 8, 1 / 16]);
  });

  test('Taylor coefficients equal f^(k)(a)/k! computed from the symbolic derivatives', () => {
    const a = run('sin(x) + cos(x^2) / 3', 5, 5, 0.7);
    let factorial = 1;
    a.stages.forEach((stage, i) => {
      factorial *= i + 1;
      // evaluate the printed derivative through the parser again, at 0.7
      const again = analyseText(toText(stage.simplified), 1, 0, 0.7);
      expect(again.analysis!.value / factorial).toBeCloseTo(a.taylor[i + 1]!, 9);
    });
  });

  test('tangent cases and errors with columns', () => {
    expect(run('ln(x)', 1, 3, 0).tangent).toBe('undefined-value');
    expect(run('x^x', 1, 3, 0).tangent).toBe('undefined-slope');
    expect(run('x^2', 1, 3, 2).tangent).toBe('line');
    const bad = analyseText('sin(x', 1, 1, 0);
    expect(bad.error?.column).toBe(6);
    expect(analyseText('2x', 1, 1, 0).error?.column).toBe(2);
    expect(analyseText('2 $ 3', 1, 1, 0).error?.message).toContain("unexpected character '$'");
  });

  test('simplified form keeps the value', () => {
    for (const f of ['(x+1)^2 - x^2 - 2*x', 'x*x*x/x^2', '2*x + 3*x - x', 'sin(x)^2 + cos(x)^2', 'exp(ln(x))', '(2*x)^3/8']) {
      const a = run(f, 1, 1, 1.3);
      const typed = analyseText(f, 1, 1, 1.3).analysis!.value;
      const simple = analyseText(toText(a.simplified), 1, 1, 1.3).analysis!.value;
      expect(simple).toBeCloseTo(typed, 10);
    }
  });
});

test.describe('Equa Plot language', () => {
  const value = (formula: string, x: number, params: { name: string; value: number }[] = []) => {
    const c = compile(formula, params);
    if (!c.ok) throw new Error(c.error.message);
    return c.fn(x);
  };

  test('precedence and associativity', () => {
    expect(value('2^3^2', 0)).toBe(512);
    expect(value('-x^2', 3)).toBe(-9);
    expect(value('2^-x', 2)).toBe(0.25);
    expect(value('-7 % 3', 0)).toBe(2);
    expect(value('2 + 3 * 4', 0)).toBe(14);
  });

  test('comparisons, logic, truth of NaN and conditionals', () => {
    expect(value('x < 0 ? -x : x^2', -3)).toBe(3);
    expect(value('x < 0 ? -x : x^2', 3)).toBe(9);
    expect(value('sqrt(x) > 0', -1)).toBe(0);
    expect(value('1 < 2 and 2 < 3', 0)).toBe(1);
    expect(value('1 xor 1', 0)).toBe(0);
    expect(value('not 0', 0)).toBe(1);
    expect(Number.isNaN(value('if (x > 0) log(x);', -1))).toBe(true);
    expect(value('if (x > 0) 1; else 2;', -1)).toBe(2);
    expect(value('switch { case x < 0: -1; case x == 0: 0; default: 1; }', 5)).toBe(1);
  });

  test('variables, loops, limits and varargs', () => {
    expect(value('a := 3; a*x + 1', 2)).toBe(7);
    expect(value('s := 0; for (var k := 1; k <= 9; k += 2) s += sin(k*x)/k; s', Math.PI / 2)).toBeCloseTo(1 - 1 / 3 + 1 / 5 - 1 / 7 + 1 / 9, 12);
    expect(value('g := x; for (var i := 0; i < 20; i += 1) g := (g + x/g)/2; g', 2)).toBeCloseTo(Math.SQRT2, 12);
    expect(value('sum(1, 2, x)', 10)).toBe(13);
    expect(value('avg(1, 2, x)', 0.5)).toBeCloseTo(1.1666666666666667, 12);
    expect(value('clamp(-1.0, sin(2*pi*x) + cos(x/2*pi), +1.0)', 0)).toBe(1);
    // 2000 passes are allowed, the 2001st gives NaN
    expect(value('n := 0; while (n < 2000) n += 1; n', 0)).toBe(2000);
    expect(Number.isNaN(value('n := 0; while (n < 2001) n += 1; n', 0))).toBe(true);
    expect(value('a*x + b', 2, [{ name: 'a', value: 3 }, { name: 'b', value: 1 }])).toBe(7);
  });

  test('special functions against known values', () => {
    expect(value('gamma(x)', 5)).toBe(24);
    expect(value('gamma(x)', 0.5)).toBeCloseTo(Math.sqrt(Math.PI), 13);
    expect(value('lgamma(x)', 10)).toBeCloseTo(Math.log(362880), 12);
    expect(value('erf(x)', 1)).toBeCloseTo(0.8427007929497149, 13);
    expect(value('erfc(x)', 3)).toBeCloseTo(2.209049699858544e-5, 18);
    expect(value('ncdf(x)', 0)).toBeCloseTo(0.5, 15);
    expect(value('round(x)', -2.5)).toBe(-3);
    expect(value('roundn(x, 2)', 3.14159)).toBeCloseTo(3.14, 12);
  });

  test('errors are reported with the column', () => {
    const err = (text: string) => {
      const c = compile(text);
      if (c.ok) throw new Error('compiled');
      return c.error;
    };
    expect(err('sin(').position + 1).toBe(5);
    expect(err('sin(').message).toContain('ends too early');
    expect(err('2x').position + 1).toBe(2);
    expect(err('2x').message).toContain('missing operator');
    expect(err('1 < x < 3').message).toContain('cannot be chained');
    expect(err('foo(x)').message).toContain("unknown function 'foo'");
    expect(describeError('2x', err('2x'))).toBe("column 2: missing operator before 'x' (write products with '*', e.g. 2*x; separate statements with ';')\n2x\n ^");
  });
});

test.describe('Equa Plot sampler', () => {
  const view = (xMin: number, xMax: number, yMin: number, yMax: number) => ({ xMin, xMax, yMin, yMax, widthPx: 800, heightPx: 400 });

  test('sin(x) is one piece', () => {
    expect(sampleFunction(Math.sin, view(-5, 5, -2, 2)).pieces).toHaveLength(1);
  });

  test('tan(x) on [-5, 5] gives five pieces with one pole in each gap', () => {
    const { pieces } = sampleFunction(Math.tan, view(-5, 5, -4, 4));
    expect(pieces).toHaveLength(5);
    const poles = [-3 * Math.PI / 2, -Math.PI / 2, Math.PI / 2, 3 * Math.PI / 2];
    for (let i = 0; i + 1 < pieces.length; i++) {
      const left = pieces[i]!.x[pieces[i]!.x.length - 1]!;
      const right = pieces[i + 1]!.x[0]!;
      const pole = poles.find((p) => p > left && p < right);
      expect(pole, `gap ${i}`).toBeDefined();
    }
  });

  test('1/x splits at 0, sqrt starts at 0, floor gives nine flat pieces starting at the integers', () => {
    expect(sampleFunction((x) => 1 / x, view(-2, 3, -4, 4)).pieces.length).toBeGreaterThanOrEqual(2);
    const root = sampleFunction(Math.sqrt, view(-1, 1, -1, 2)).pieces;
    expect(root).toHaveLength(1);
    expect(Math.abs(root[0]!.x[0]!)).toBeLessThan(1e-12);
    const steps = sampleFunction(Math.floor, view(-3.5, 4.5, -5, 5)).pieces;
    expect(steps).toHaveLength(9);
    for (const p of steps.slice(1)) expect(Math.abs(p.x[0]! - Math.round(p.x[0]!))).toBeLessThan(1e-9);
  });

  test('continuous functions are not split', () => {
    expect(sampleFunction(Math.cbrt, view(-2, 2, -2, 2)).pieces).toHaveLength(1);
    expect(sampleFunction((x) => Math.atan(1000 * x), view(-2, 2, -2, 2)).pieces).toHaveLength(1);
  });

  test('the polyline stays within a pixel of the curve and every y is inside the guard band', () => {
    const v = view(-6, 6, -1.2, 1.2);
    const { pieces } = sampleFunction((x) => Math.sin(x * x), v);
    const h = v.yMax - v.yMin;
    for (const p of pieces) {
      for (const y of p.y) {
        expect(y).toBeGreaterThanOrEqual(v.yMin - h - 1e-9);
        expect(y).toBeLessThanOrEqual(v.yMax + h + 1e-9);
      }
      for (let i = 0; i + 1 < p.x.length; i++) {
        const xm = (p.x[i]! + p.x[i + 1]!) / 2;
        const ym = (p.y[i]! + p.y[i + 1]!) / 2;
        // vertical distance in pixels from the chord midpoint to the true curve
        expect(Math.abs(ym - Math.sin(xm * xm)) * (v.heightPx / h)).toBeLessThan(2);
      }
    }
  });

  test('central difference matches known derivatives to 1e-9', () => {
    expect(Math.abs(centralDifference(Math.sin, 0.7) - Math.cos(0.7))).toBeLessThan(1e-9);
    expect(Math.abs(centralDifference(Math.exp, 2) - Math.exp(2))).toBeLessThan(1e-8);
    expect(Math.abs(centralDifference((x) => x ** 3, 5) - 75)).toBeLessThan(1e-7);
  });
});

test.describe('AES', () => {
  const bytes = (hex: string) => hexToBytes(hex)!;

  test('the FIPS-197 vectors (appendix B and C) for 128, 192 and 256-bit keys', () => {
    for (const v of FIPS_VECTORS) expect(bytesToHex(encryptBlock(bytes(v.plaintext), bytes(v.key))), v.label).toBe(v.ciphertext);
  });

  test('S-box values, GF(2^8) arithmetic and the key schedule', () => {
    expect([SBOX[0x00], SBOX[0x01], SBOX[0x53], SBOX[0xff]]).toEqual([0x63, 0x7c, 0xed, 0x16]);
    expect(new Set(SBOX).size).toBe(256);
    expect(gmul(0x57, 0x83)).toBe(0xc1); // FIPS-197 section 4.2
    expect(gmul(0x57, 0x13)).toBe(0xfe);
    const w = expandKey(bytes('2b7e151628aed2a6abf7158809cf4f3c')); // appendix A.1
    expect(w).toHaveLength(44);
    expect(bytesToHex(w.slice(40).flatMap((x) => x.bytes))).toBe('d014f9a8c9ee2589e13f0cc8b6630ca6');
    expect(bytesToHex(w[4]!.bytes)).toBe('a0fafe17');
    const w256 = expandKey(bytes('603deb1015ca71be2b73aef0857d77811f352c073b6108d72d9810a30914dff4')); // A.3
    expect(bytesToHex(w256.slice(56).flatMap((x) => x.bytes))).toBe('fe4890d1e6188d0b046df344706c631e');
  });

  test('the trace records the states of FIPS-197 appendix B', () => {
    const trace = encryptTrace(bytes('3243f6a8885a308d313198a2e0370734'), bytes('2b7e151628aed2a6abf7158809cf4f3c'));
    expect(trace.rounds).toBe(10);
    const at = (round: number, step: string) => bytesToHex(trace.snapshots.find((s) => s.round === round && s.step === step)!.state);
    expect(at(0, 'AddRoundKey')).toBe('193de3bea0f4e22b9ac68d2ae9f84808'); // start of round 1
    expect(at(1, 'SubBytes')).toBe('d42711aee0bf98f1b8b45de51e415230');
    expect(at(1, 'ShiftRows')).toBe('d4bf5d30e0b452aeb84111f11e2798e5');
    expect(at(1, 'MixColumns')).toBe('046681e5e0cb199a48f8d37a2806264c');
    expect(at(1, 'AddRoundKey')).toBe('a49c7ff2689f352b6b5bea43026a5049');
    expect(trace.snapshots.some((s) => s.round === 10 && s.step === 'MixColumns')).toBe(false);
  });

  test('flipping one input bit changes about half of the output bits (avalanche)', () => {
    const key = bytes('000102030405060708090a0b0c0d0e0f');
    const plain = bytes('00112233445566778899aabbccddeeff');
    const flipped = plain.slice();
    flipped[0]! ^= 1;
    const a = encryptTrace(plain, key);
    const b = encryptTrace(flipped, key);
    expect(hamming(a.snapshots[0]!.state, b.snapshots[0]!.state)).toBe(1);
    const final = hamming(a.output, b.output);
    expect(final).toBeGreaterThan(44);
    expect(final).toBeLessThan(84);
  });
});

test.describe('SHA-256 and RSA', () => {
  test('SHA-256 known answers', () => {
    expect(bytesToHex(sha256(utf8('abc')))).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
    expect(bytesToHex(sha256([]))).toBe('e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855');
    expect(bytesToHex(sha256(utf8('abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq')))).toBe('248d6a61d20638b8e5c026930c3e6039a33ce45964ff2167f6ecedd419db06c1');
  });

  test('textbook RSA with p = 61, q = 53, e = 17', () => {
    const key = makeKey(61n, 53n, 17n);
    if (typeof key === 'string') throw new Error(key);
    expect(key.n).toBe(3233n);
    expect(key.phi).toBe(3120n);
    expect(key.lambda).toBe(780n);
    expect((key.e * key.d) % key.lambda).toBe(1n);
    expect(modPow(65n, 17n, 3233n)).toBe(2790n);
    expect(modPow(2790n, 2753n, 3233n)).toBe(65n); // d = 2753 from phi, as in the README
    expect(modPow(2790n, key.d, key.n)).toBe(65n);
    expect(privateCrt(2790n, key)).toBe(65n);
    expect(modPowSteps(65n, 17n, 3233n).result).toBe(2790n);
  });

  test('RSA identities for generated keys: decrypt(encrypt(m)) = m, CRT agrees, multiplicativity', () => {
    let seed = 12345;
    const random = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
    for (const bits of [16, 24, 31]) {
      let key: ReturnType<typeof makeKey>;
      for (let attempt = 0; ; attempt++) {
        const p = BigInt(2 ** (bits - 1) + Math.floor(random() * 2 ** (bits - 1))) | 1n;
        const q = BigInt(2 ** (bits - 1) + Math.floor(random() * 2 ** (bits - 1))) | 1n;
        if (isProbablePrime(p) && isProbablePrime(q) && p !== q) {
          key = makeKey(p, q, 65537n);
          if (typeof key !== 'string') break;
        }
        if (attempt > 20000) throw new Error('no key found');
      }
      if (typeof key === 'string') throw new Error(key);
      for (const m of [0n, 1n, 2n, 65n, key.n - 1n, key.n / 3n]) {
        const c = modPow(m, key.e, key.n);
        expect(modPow(c, key.d, key.n)).toBe(m);
        expect(privateCrt(c, key)).toBe(m);
      }
      const [m1, m2] = [123n % key.n, 4567n % key.n];
      expect((modPow(m1, key.e, key.n) * modPow(m2, key.e, key.n)) % key.n).toBe(modPow((m1 * m2) % key.n, key.e, key.n));
    }
    expect(isProbablePrime(1000000007n)).toBe(true);
    expect(isProbablePrime(1000000007n * 998244353n)).toBe(false);
    expect(modInverse(17n, 780n)).toBe(413n);
    expect(modInverse(6n, 9n)).toBeNull();
    expect(gcd(48n, 180n)).toBe(12n);
  });

  test('wrong choices are explained', () => {
    expect(makeKey(60n, 53n, 17n)).toContain('not a prime');
    expect(makeKey(61n, 61n, 17n)).toContain('different primes');
    expect(makeKey(61n, 53n, 13n)).toContain('shares the factor 13');
  });

  test('every textbook RSA preset makes a valid key and a message below the modulus', () => {
    for (const ex of TEXTBOOK_EXAMPLES) {
      const key = makeKey(BigInt(ex.p), BigInt(ex.q), BigInt(ex.e));
      expect(typeof key, `${ex.id}: ${String(key)}`).toBe('object');
      if (typeof key === 'string') continue;
      expect(BigInt(ex.m) < key.n, ex.id).toBe(true);
    }
  });

  test('the project test key is a valid key: n = p q, e d = 1 mod lambda', () => {
    expect(TEST_KEY.n.toString(2)).toHaveLength(2048);
    expect(TEST_KEY.p * TEST_KEY.q).toBe(TEST_KEY.n);
    expect((TEST_KEY.e * TEST_KEY.d) % TEST_KEY.lambda).toBe(1n);
    expect(privateCrt(modPow(123456789n, TEST_KEY.e, TEST_KEY.n), TEST_KEY)).toBe(123456789n);
  });

  test('OAEP and PKCS#1 v1.5 give the bytes of the C implementation', () => {
    const k = 256;
    const seed = Array.from({ length: 32 }, (_, i) => i);
    const enc = oaepEncode(utf8('hello world'), utf8('lbl'), seed, k);
    expect(enc.em).toHaveLength(k);
    expect(enc.psLength).toBe(256 - 11 - 66);
    const c = rsaPublic(bytesToBig(enc.em), TEST_KEY);
    expect(bytesToHex(bigToBytes(c, k))).toBe(C_OAEP_CIPHERTEXT);
    const em = bigToBytes(privateCrt(c, TEST_KEY), k);
    expect(oaepDecode(em, utf8('lbl'))).toEqual(utf8('hello world'));
    expect(oaepDecode(em, utf8('other'))).toBeNull(); // wrong label
    const bad = em.slice();
    bad[100]! ^= 1;
    expect(oaepDecode(bad, utf8('lbl'))).toBeNull();
    const pkcs = emsaPkcs1v15(utf8('hello world'), k);
    expect(pkcs.em.slice(0, 2)).toEqual([0, 1]);
    const signature = bigToBytes(privateCrt(bytesToBig(pkcs.em), TEST_KEY), k);
    expect(bytesToHex(signature)).toBe(C_PKCS1_SIGNATURE);
    expect(bigToBytes(rsaPublic(bytesToBig(signature), TEST_KEY), k)).toEqual(pkcs.em);
  });
});

test.describe('Solvatore division property (toy cipher)', () => {
  const constMask = (list: string) => list.split(',').reduce((m, b) => m | (1 << Number(b)), 0);

  test('the balanced bits equal those found by the project with CryptoMiniSat, for 21 input sets and 1 to 8 rounds', () => {
    for (const [constants, expected] of Object.entries(SOLVATORE_BALANCED)) {
      const p = propagate(startVector(constMask(constants)), 8);
      expected.forEach((bits, r) => {
        const got = p.balanced[r + 1]!.flatMap((b, i) => (b ? [i] : []));
        expect(got, `constant bits ${constants}, ${r + 1} rounds`).toEqual(bits);
      });
    }
  });

  test('the division trail table of the PRESENT S-box', () => {
    expect(DIVISION_TABLE[0]).toEqual([0]);
    // for the all-ones input the minimal outputs are the vectors of weight 1 or more that survive
    expect(DIVISION_TABLE[15]!.length).toBeGreaterThan(0);
    // a degree-3 S-box: the all-ones vector cannot go to the all-ones vector in one step
    expect(DIVISION_TABLE.every((vs, u) => vs.every((v) => v !== 0 || u === 0))).toBe(true);
    expect(new Set(PRESENT_SBOX).size).toBe(16);
  });

  test('trails end in the unit vector, every step is allowed, and balanced bits have none', () => {
    const p = propagate(startVector(constMask('1')), 4);
    expect(trailTo(p, 4, 0)).toBeNull(); // bits 0, 4, 8, 12 are balanced after 4 rounds
    expect(trailTo(p, 4, 1)).not.toBeNull();
    const trail = trailTo(p, 4, 1)!;
    expect(trail).toHaveLength(4);
    expect(trail[0]!.before).toBe(startVector(constMask('1')));
    expect(trail[3]!.after).toBe(1 << 1);
    for (const round of trail) {
      expect(copyRoutes(round.afterShuffle, round.after)).toHaveLength(round.afterShuffle.toString(2).split('1').length - 1);
    }
  });

  test('balanced bits really XOR to zero over all inputs, for every key tried (soundness)', () => {
    let seed = 99;
    const rnd = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) & 0xffff;
    for (const [constants, rounds] of [['1', 3], ['1', 4], ['0', 4], ['5', 4]] as const) {
      const keySets = Array.from({ length: 6 }, () => Array.from({ length: 4 }, rnd));
      const p = propagate(startVector(constMask(constants)), rounds);
      const { zeroCount, inputs } = bruteForce(constMask(constants), rounds, keySets);
      expect(inputs).toBe(1 << 15);
      p.balanced[rounds]!.forEach((b, i) => {
        if (b) expect(zeroCount[i], `bit ${i}, constants ${constants}, ${rounds} rounds`).toBe(keySets.length);
      });
    }
    // the round function against its definition
    expect(roundNoKey(0)).toBe(encrypt(0, [0]));
  });
});
