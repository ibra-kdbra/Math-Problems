/** Canonical URL helpers. Every internal URL ends with a slash, matching the built directories. */

export function withSlash(path: string): string {
  if (/[?#]/.test(path)) {
    const [, base = '', rest = ''] = path.match(/^([^?#]*)(.*)$/) ?? [];
    return withSlash(base) + rest;
  }
  if (path === '' || path === '/') return '/';
  if (/\.[a-z0-9]+$/i.test(path)) return path; // a file such as /graph.json
  return path.endsWith('/') ? path : `${path}/`;
}

/** URL of a docs entry, e.g. `math-chaos/lorenz-attractor` -> `/math-chaos/lorenz-attractor/`. */
export function docUrl(id: string): string {
  return id === 'index' ? '/' : `/${id.replace(/\/index$/, '')}/`;
}

export function conceptUrl(id: string): string {
  return `/concepts/${id}/`;
}

export function domainUrl(id: string): string {
  return `/domains/${id}/`;
}

/** Strip a trailing slash for comparisons (except the root). */
export function normalisePath(path: string): string {
  const clean = path.replace(/index\.html$/, '');
  return clean.length > 1 ? clean.replace(/\/+$/, '') : clean;
}
