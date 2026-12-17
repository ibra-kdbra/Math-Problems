/**
 * The textbook RSA presets. Each one must make a valid key (p and q prime, e coprime to lambda(n)) with
 * m < n: tests/explorers-symbolic-math.spec.ts checks them.
 */
export const TEXTBOOK_EXAMPLES = [
  { id: 'readme', label: 'p = 61, q = 53', hint: 'The README example.', p: '61', q: '53', e: '17', m: '65' },
  { id: 'large', label: 'Larger primes', hint: 'e = 65537, as in practice.', p: '104729', q: '1299709', e: '65537', m: '123456789' },
  // q - 1 must not be a multiple of 3 for e = 3 (10009 failed: 3 divides 10008).
  { id: 'small', label: 'Small message', hint: 'm^e is below n: no key needed to break it.', p: '10007', q: '10037', e: '3', m: '40' },
] as const;
