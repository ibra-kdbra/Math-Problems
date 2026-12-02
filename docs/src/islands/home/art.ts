/**
 * A stand-in picture for a project without an image of its own: a Lissajous curve seeded by the
 * project id, so a project always gets the same one. Path data in a 100 x 62 box.
 */
function hash(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return h >>> 0;
}

export function artPath(id: string): string {
  const h = hash(id);
  const a = 2 + (h % 4);
  const b = 3 + ((h >>> 3) % 5);
  const phase = (((h >>> 7) % 100) / 100) * Math.PI;
  const n = 160;
  let d = '';
  for (let i = 0; i <= n; i++) {
    const t = (i / n) * Math.PI * 2;
    d += `${i ? 'L' : 'M'}${(50 + 40 * Math.sin(a * t + phase)).toFixed(1)} ${(31 + 24 * Math.sin(b * t)).toFixed(1)}`;
  }
  return d;
}
