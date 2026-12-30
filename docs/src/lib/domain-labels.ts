/**
 * Short names and one-line descriptions of the twelve mathematical domains, keyed by domain id
 * (knowledge/concepts.yaml). The full names are long ("Logic, discrete mathematics and algorithms");
 * tight UI such as filter rows, tile labels and chips uses these instead.
 */
export const DOMAIN_LABELS: Record<string, string> = {
  'dynamical-systems': 'Dynamical systems',
  fractals: 'Fractals',
  'complex-systems': 'Complex systems',
  'numerical-methods': 'Numerical methods',
  'number-theory': 'Number theory',
  cryptography: 'Cryptography',
  optimisation: 'Optimisation',
  'discrete-maths': 'Discrete maths',
  calculus: 'Calculus',
  'geometry-graphics': 'Geometry & graphics',
  'signals-coding': 'Signals & coding',
  probability: 'Probability',
};

/** One line on what a domain is about, shown above the tiles when a single area is selected. */
export const DOMAIN_BLURBS: Record<string, string> = {
  'dynamical-systems': 'Systems that evolve in time: attractors, bifurcations and the sensitivity behind chaos.',
  fractals: 'Shapes with detail at every scale, from the Mandelbrot set to iterated function systems.',
  'complex-systems': 'Simple local rules that add up to life-like behaviour.',
  'numerical-methods': 'Computing with matrices and approximations, and knowing how far to trust the answer.',
  'number-theory': 'Primes, factoring and modular arithmetic: the structure of the whole numbers.',
  cryptography: 'Ciphers, hashes and keys: the mathematics that keeps secrets.',
  optimisation: 'Searching enormous spaces of possibilities for the best answer.',
  'discrete-maths': 'Logic, sets and graphs, and the algorithms built on them.',
  calculus: 'Derivatives, integrals and algebra, worked out symbolically by the machine.',
  'geometry-graphics': 'Points, curves and surfaces, and how they become pictures.',
  'signals-coding': 'Waves, spectra and the codes that store and send information compactly.',
  probability: 'Chance, one step at a time, and the order that appears when there is a lot of it.',
};

export function domainLabel(id: string, fallback: string): string {
  return DOMAIN_LABELS[id] ?? fallback;
}
