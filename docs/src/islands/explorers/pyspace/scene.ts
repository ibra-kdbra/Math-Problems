/**
 * A small version of PySpace's scene language: a fractal is an ordered list of space folds, orbit traps
 * and shapes. The same description is (1) evaluated in TypeScript, for the tests and the readouts, and (2)
 * compiled to GLSL, exactly as PySpace compiles its Python objects for the ray marcher. A point carries a
 * scale as p = (x, y, z, w) with w starting at 1; a shape reports sd(p.xyz) / p.w.
 */

export type Vec3 = [number, number, number];

export type Angle = number | { base: number; alt: number };

export type Op =
  | { t: 'abs' }
  | { t: 'menger' }
  | { t: 'sierpinski' }
  | { t: 'box'; r: number }
  | { t: 'sphere'; min: number; fixed: number }
  | { t: 'plane'; n: Vec3; d: number }
  | { t: 'scaleTranslate'; s: number; off: Vec3 }
  | { t: 'scaleOrigin'; s: number | 'live' }
  | { t: 'rotate'; axis: 'x' | 'y' | 'z'; a: Angle }
  | { t: 'orbit'; scale: Vec3 }
  | { t: 'shape'; shape: Shape };

export type Shape =
  | { k: 'box'; half: Vec3; centre: Vec3; colour: Vec3 | 'orbit' }
  | { k: 'sphere'; r: number; centre: Vec3; colour: Vec3 | 'orbit' }
  | { k: 'tetra'; r: number; colour: Vec3 | 'orbit' }
  | { k: 'floor'; y: number; colour: Vec3 };

export interface LiveParam {
  label: string;
  tex: string;
  min: number;
  max: number;
  step: number;
  value: number;
}

export interface Scene {
  id: string;
  name: string;
  summary: string;
  /** Shapes in world space, tested before any fold. */
  world: Shape[];
  /** Folds before the loop. */
  pre: Op[];
  /** The body repeated `passes` times (stage n of the iterated function system). */
  loop: Op[];
  passes: { value: number; max: number; label: string };
  /** Shapes after the loop. */
  post: Shape[];
  live?: LiveParam;
  camera: { eye: Vec3; target: Vec3 };
  /** Render options: the project's overrides for the example. */
  options: { shadows: number; occlusion: number; fog: number; stepScale: number; maxDistance: number };
  /** TeX of the idea in one line. */
  tex: string;
}

const box = (half: number | Vec3, colour: Vec3 | 'orbit', centre: Vec3 = [0, 0, 0]): Shape => ({ k: 'box', half: typeof half === 'number' ? [half, half, half] : half, centre, colour });
const sphere = (r: number, colour: Vec3 | 'orbit', centre: Vec3 = [0, 0, 0]): Shape => ({ k: 'sphere', r, centre, colour });

/** Menger sponge of side 6: each pass keeps the 20 of 27 sub-cubes (examples.py `menger`). */
const MENGER: Scene = {
  id: 'menger',
  name: 'Menger sponge',
  summary: 'Fold |p|, sort the coordinates, scale by 3 about the corner of the kept wedge, mirror z across −1. Eight passes make stage 8 of the sponge.',
  world: [],
  pre: [{ t: 'scaleTranslate', s: 1 / 3, off: [0, 0, 0] }],
  loop: [
    { t: 'abs' },
    { t: 'menger' },
    { t: 'scaleTranslate', s: 3, off: [-2, -2, -2] },
    { t: 'plane', n: [0, 0, 1], d: -1 },
    { t: 'orbit', scale: [0.12, 0.09, 0.06] },
  ],
  passes: { value: 5, max: 8, label: 'Fold passes (stage of the sponge)' },
  post: [box(1, 'orbit')],
  camera: { eye: [5, 3.5, 8], target: [0, 0, 0] },
  options: { shadows: 0, occlusion: 0.015, fog: 0, stepScale: 1, maxDistance: 60 },
  tex: String.raw`\begin{aligned} p &\mapsto 3\,\mathrm{sort}(|p|) - (2,2,2) \\ z < -1 &\Rightarrow z \mapsto -2 - z \end{aligned}`,
};

/** The Mandelbox z -> s * sphere_fold(box_fold(z)) + c (examples.py `mandelbox`). */
const MANDELBOX: Scene = {
  id: 'mandelbox',
  name: 'Mandelbox',
  summary: 'Box fold, sphere fold, then scale by s about the origin and add the point itself, with the running derivative in w. The scale s is live parameter 0.',
  world: [],
  pre: [],
  loop: [
    { t: 'box', r: 1 },
    { t: 'sphere', min: 0.5, fixed: 1 },
    { t: 'scaleOrigin', s: 'live' },
    { t: 'orbit', scale: [0.03, 0.022, 0.015] },
  ],
  passes: { value: 10, max: 16, label: 'Fold passes (iterations of the map)' },
  post: [sphere(0, 'orbit')],
  live: { label: 'Mandelbox scale', tex: 's', min: -3, max: 3, step: 0.01, value: 2 },
  camera: { eye: [9, 7, 15], target: [0, 0, 0] },
  options: { shadows: 0, occlusion: 0.008, fog: 0, stepScale: 0.9, maxDistance: 60 },
  tex: String.raw`\begin{aligned} z &\mapsto s\cdot\mathrm{sphere}(\mathrm{box}(z)) + c \\ w &\mapsto |s|\,k\,w + 1 \end{aligned}`,
};

/** Sierpinski tetrahedron (examples.py `sierpinski_tetrahedron`). */
const SIERPINSKI: Scene = {
  id: 'sierpinski',
  name: 'Sierpinski tetrahedron',
  summary: 'Three mirrors fold space towards the vertex (1, 1, 1); p ↦ 2p − (1, 1, 1) undoes the contraction towards it. Twelve passes.',
  world: [],
  pre: [{ t: 'scaleTranslate', s: 1 / 3, off: [0, 0, 0] }],
  loop: [{ t: 'sierpinski' }, { t: 'scaleTranslate', s: 2, off: [-1, -1, -1] }, { t: 'orbit', scale: [0.07, 0.05, 0.02] }],
  passes: { value: 9, max: 12, label: 'Fold passes (stage of the tetrahedron)' },
  post: [{ k: 'tetra', r: 1, colour: 'orbit' }],
  camera: { eye: [3, 2, 8], target: [0, 0, 0] },
  options: { shadows: 0, occlusion: 0.015, fog: 0, stepScale: 1, maxDistance: 60 },
  tex: String.raw`p \mapsto 2\,\mathrm{fold}_{(1,1,1)}(p) - (1,1,1)`,
};

/** A single branching tree built from folds (examples.py `_tree`), on a floor. */
const TREE: Scene = {
  id: 'tree',
  name: 'Folding tree',
  summary: 'Each level draws a trunk segment, then mirrors x and z (four quadrants), turns the diagonal onto the x axis, tilts the branch by 0.5 rad and scales by 1/0.68: four children per branch.',
  world: [{ k: 'floor', y: 0, colour: [0.42, 0.55, 0.28] }],
  pre: [],
  loop: [
    { t: 'shape', shape: box([0.07, 0.5, 0.07], [0.4, 0.27, 0.15], [0, 0.5, 0]) },
    { t: 'scaleTranslate', s: 1, off: [0, -0.95, 0] },
    { t: 'plane', n: [1, 0, 0], d: 0 },
    { t: 'plane', n: [0, 0, 1], d: 0 },
    { t: 'rotate', axis: 'y', a: { base: Math.PI / 4, alt: 0.3 } },
    { t: 'rotate', axis: 'z', a: 0.5 },
    { t: 'scaleTranslate', s: 1 / 0.68, off: [0, 0, 0] },
  ],
  passes: { value: 6, max: 8, label: 'Branching levels' },
  post: [sphere(0.6, [0.25, 0.6, 0.2], [0, 0.4, 0])],
  camera: { eye: [3.2, 2.2, 5.5], target: [0, 1.5, 0] },
  options: { shadows: 16, occlusion: 0.01, fog: 0.01, stepScale: 0.9, maxDistance: 60 },
  tex: String.raw`\begin{aligned} p &\mapsto 1.47\,R_z(0.5)\,R_y(\tfrac\pi4 + 0.3\,[\text{odd}])\,q \\ q &= (|x|,\ y - 0.95,\ |z|) \end{aligned}`,
};

export const SCENES: readonly Scene[] = [MENGER, MANDELBOX, SIERPINSKI, TREE];

// ---- TeX of each fold, for the list under the picture -------------------------------------------------------------

export function opTex(op: Op, live = 2): { name: string; tex: string } {
  switch (op.t) {
    case 'abs':
      return { name: 'FoldAbs', tex: String.raw`p \mapsto |p|` };
    case 'menger':
      return { name: 'FoldMenger', tex: String.raw`\text{sort so that } x \ge y \ge z` };
    case 'sierpinski':
      return { name: 'FoldSierpinski', tex: String.raw`\text{mirror } x{+}y,\ x{+}z,\ y{+}z \text{ to the side of } (1,1,1)` };
    case 'box':
      return { name: `FoldBox(${op.r})`, tex: String.raw`p \mapsto 2\,\mathrm{clamp}(p, -${op.r}, ${op.r}) - p` };
    case 'sphere':
      return { name: `FoldSphere(${op.min}, ${op.fixed})`, tex: String.raw`p \mapsto k\,p,\ k = \mathrm{clamp}\bigl(\tfrac{${op.fixed ** 2}}{|p|^2},\,1,\,${(op.fixed ** 2) / op.min ** 2}\bigr)` };
    case 'plane':
      return { name: 'FoldPlane', tex: String.raw`p\cdot\hat n < ${op.d} \Rightarrow p \mapsto p - 2(p\cdot\hat n - ${op.d})\hat n,\ \hat n = (${op.n.join(',')})` };
    case 'scaleTranslate':
      return { name: 'FoldScaleTranslate', tex: String.raw`p \mapsto ${Number(op.s.toFixed(4))}\,p + (${op.off.join(',')}),\ \ w \mapsto ${Number(Math.abs(op.s).toFixed(4))}\,w` };
    case 'scaleOrigin':
      return { name: 'FoldScaleOrigin', tex: String.raw`p \mapsto ${op.s === 'live' ? live : op.s}\,p + c,\ \ w \mapsto |s|\,w + 1` };
    case 'rotate':
    {
      const angle = typeof op.a === 'number' ? String(op.a) : String.raw`${op.a.base.toFixed(3)} + ${op.a.alt}\,[\text{odd}]`;
      return { name: `FoldRotate${op.axis.toUpperCase()}`, tex: String.raw`\text{rotate about the } ${op.axis}\text{ axis by } ${angle}\text{ rad}` };
    }
    case 'orbit':
      return { name: 'OrbitSumAbs', tex: String.raw`\mathrm{orbit} \mathrel{+}= |p \odot (${op.scale.join(',')})|` };
    case 'shape':
      return { name: op.shape.k === 'box' ? 'Box' : op.shape.k, tex: String.raw`d = \min(d,\ \mathrm{sd}(p)/w)` };
  }
}

// ---- Evaluation in TypeScript (the NumPy counterpart) ---------------------------------------------------------------

export type P4 = [number, number, number, number];

export interface Env {
  live: number;
  /** The world point being evaluated (for FoldScaleOrigin, the `+ c` of the Mandelbox). */
  origin: Vec3;
  level: number;
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

const MENGER_MIRRORS: Vec3[] = [[1, -1, 0], [1, 0, -1], [0, 1, -1]];
const SIERPINSKI_MIRRORS: Vec3[] = [[1, 1, 0], [1, 0, 1], [0, 1, 1]];

function mirrors(p: P4, ms: Vec3[]): P4 {
  const out: P4 = [...p];
  for (const m of ms) {
    const s = out[0] * m[0] + out[1] * m[1] + out[2] * m[2];
    if (s < 0) {
      out[0] -= s * m[0];
      out[1] -= s * m[1];
      out[2] -= s * m[2];
    }
  }
  return out;
}

const angleOf = (a: Angle, level: number) => (typeof a === 'number' ? a : a.base + a.alt * (level & 1));

/** Applies one fold to a point (the `fold` method of each PySpace Fold). Shapes and traps are handled by the caller. */
export function applyFold(op: Op, p: P4, env: Env): P4 {
  switch (op.t) {
    case 'abs':
      return [Math.abs(p[0]), Math.abs(p[1]), Math.abs(p[2]), p[3]];
    case 'menger':
      return mirrors(p, MENGER_MIRRORS);
    case 'sierpinski':
      return mirrors(p, SIERPINSKI_MIRRORS);
    case 'box':
      return [2 * clamp(p[0], -op.r, op.r) - p[0], 2 * clamp(p[1], -op.r, op.r) - p[1], 2 * clamp(p[2], -op.r, op.r) - p[2], p[3]];
    case 'sphere': {
      const f2 = op.fixed * op.fixed;
      const k = clamp(f2 / Math.max(p[0] * p[0] + p[1] * p[1] + p[2] * p[2], 1e-20), 1, f2 / (op.min * op.min));
      return [p[0] * k, p[1] * k, p[2] * k, p[3] * k];
    }
    case 'plane': {
      const len = Math.hypot(...op.n);
      const n = op.n.map((v) => v / len) as Vec3;
      const side = p[0] * n[0] + p[1] * n[1] + p[2] * n[2] - op.d;
      if (side >= 0) return p;
      return [p[0] - 2 * side * n[0], p[1] - 2 * side * n[1], p[2] - 2 * side * n[2], p[3]];
    }
    case 'scaleTranslate':
      return [p[0] * op.s + op.off[0], p[1] * op.s + op.off[1], p[2] * op.s + op.off[2], p[3] * Math.abs(op.s)];
    case 'scaleOrigin': {
      const s = op.s === 'live' ? env.live : op.s;
      return [p[0] * s + env.origin[0], p[1] * s + env.origin[1], p[2] * s + env.origin[2], p[3] * Math.abs(s) + 1];
    }
    case 'rotate': {
      const a = angleOf(op.a, env.level);
      const c = Math.cos(a);
      const s = Math.sin(a);
      const out: P4 = [...p];
      // x: (y, z), y: (z, x), z: (x, y); (a, b) -> (c a - s b, s a + c b) as in PySpace's _AxisRotation._turn
      const [i, j] = op.axis === 'x' ? [1, 2] : op.axis === 'y' ? [2, 0] : [0, 1];
      out[i] = c * p[i]! - s * p[j]!;
      out[j] = s * p[i]! + c * p[j]!;
      return out;
    }
    default:
      return p;
  }
}

/** Signed distance of a shape in folded coordinates, before dividing by w. */
export function shapeSd(shape: Shape, q: Vec3): number {
  switch (shape.k) {
    case 'box': {
      const e = [Math.abs(q[0] - shape.centre[0]) - shape.half[0], Math.abs(q[1] - shape.centre[1]) - shape.half[1], Math.abs(q[2] - shape.centre[2]) - shape.half[2]];
      return Math.hypot(Math.max(e[0]!, 0), Math.max(e[1]!, 0), Math.max(e[2]!, 0)) + Math.min(Math.max(e[0]!, e[1]!, e[2]!), 0);
    }
    case 'sphere':
      return Math.hypot(q[0] - shape.centre[0], q[1] - shape.centre[1], q[2] - shape.centre[2]) - shape.r;
    case 'tetra': {
      const m = Math.max(-q[0] - q[1] - q[2], -q[0] + q[1] + q[2], q[0] - q[1] + q[2], q[0] + q[1] - q[2]);
      return (m - shape.r) / Math.sqrt(3);
    }
    case 'floor':
      return q[1] - shape.y;
  }
}

export interface Evaluation {
  distance: number;
  colour: Vec3;
}

/** The distance estimate and colour of a scene at a world point (Object.distance and Object.colour). */
export function evaluate(scene: Scene, x: Vec3, passes: number = scene.passes.value, live: number = scene.live?.value ?? 0): Evaluation {
  let p: P4 = [x[0], x[1], x[2], 1];
  const orbit: Vec3 = [0, 0, 0];
  let best = 1e20;
  let colour: Vec3 = [0, 0, 0];
  const env: Env = { live, origin: x, level: 0 };
  const take = (shape: Shape) => {
    const d = shapeSd(shape, [p[0], p[1], p[2]]) / p[3];
    if (d < best) {
      best = d;
      const c = shape.colour;
      colour = c === 'orbit' ? [orbit[0], orbit[1], orbit[2]] : c;
    }
  };
  for (const s of scene.world) take(s);
  for (const op of scene.pre) p = applyFold(op, p, env);
  for (let i = 0; i < passes; i++) {
    env.level = i;
    for (const op of scene.loop) {
      if (op.t === 'orbit') {
        orbit[0] += Math.abs(p[0] * op.scale[0]);
        orbit[1] += Math.abs(p[1] * op.scale[1]);
        orbit[2] += Math.abs(p[2] * op.scale[2]);
      } else if (op.t === 'shape') take(op.shape);
      else p = applyFold(op, p, env);
    }
  }
  // The colour is a sum over the folds: with fewer than usual it is brought up to the usual brightness.
  const gain = Math.max(1, scene.passes.value / passes);
  orbit.forEach((v, i) => (orbit[i] = v * gain));
  for (const s of scene.post) take(s);
  return { distance: best, colour };
}

// ---- GLSL ------------------------------------------------------------------------------------------------------------

const f = (v: number) => {
  const s = Number.isInteger(v) ? v.toFixed(1) : String(Number(v.toPrecision(9)));
  return /e/.test(s) ? Number(s).toFixed(12) : s;
};
const v3 = (v: Vec3) => `vec3(${f(v[0])}, ${f(v[1])}, ${f(v[2])})`;

function shapeGlsl(shape: Shape): { sd: string; colour: string } {
  switch (shape.k) {
    case 'box':
      return { sd: `sd_box(p.xyz - ${v3(shape.centre)}, ${v3(shape.half)})`, colour: shape.colour === 'orbit' ? 'orbit' : v3(shape.colour) };
    case 'sphere':
      return { sd: `length(p.xyz - ${v3(shape.centre)}) - ${f(shape.r)}`, colour: shape.colour === 'orbit' ? 'orbit' : v3(shape.colour) };
    case 'tetra':
      return { sd: `sd_tetrahedron(p.xyz, ${f(shape.r)})`, colour: shape.colour === 'orbit' ? 'orbit' : v3(shape.colour) };
    case 'floor':
      return { sd: `p.y - ${f(shape.y)}`, colour: v3(shape.colour) };
  }
}

/** One fold as GLSL statements acting on `vec4 p` (the `glsl` method of each PySpace Fold). */
export function foldGlsl(op: Op): string {
  switch (op.t) {
    case 'abs':
      return 'p.xyz = abs(p.xyz);';
    case 'menger':
    case 'sierpinski': {
      const ms = op.t === 'menger' ? MENGER_MIRRORS : SIERPINSKI_MIRRORS;
      return ms.map((m) => `p.xyz -= min(dot(p.xyz, ${v3(m)}), 0.0) * ${v3(m)};`).join(' ');
    }
    case 'box':
      return `{ vec3 r = vec3(${f(op.r)}); p.xyz = clamp(p.xyz, -r, r) * 2.0 - p.xyz; }`;
    case 'sphere':
      return `{ float f2 = ${f(op.fixed)} * ${f(op.fixed)}; p *= clamp(f2 / max(dot(p.xyz, p.xyz), 1e-20), 1.0, f2 / (${f(op.min)} * ${f(op.min)})); }`;
    case 'plane': {
      const len = Math.hypot(...op.n);
      return `{ vec3 n = ${v3(op.n.map((v) => v / len) as Vec3)}; p.xyz -= 2.0 * min(dot(p.xyz, n) - ${f(op.d)}, 0.0) * n; }`;
    }
    case 'scaleTranslate': {
      let s = `p.xyz *= ${f(op.s)}; p.w *= ${f(Math.abs(op.s))};`;
      if (op.off.some((v) => v !== 0)) s += ` p.xyz += ${v3(op.off)};`;
      return s;
    }
    case 'scaleOrigin': {
      const s = op.s === 'live' ? 'uLive' : f(op.s);
      return `p = vec4(p.xyz * ${s} + origin, p.w * abs(${s}) + 1.0);`;
    }
    case 'rotate': {
      const sw = op.axis === 'x' ? 'yz' : op.axis === 'y' ? 'zx' : 'xy';
      const angle = typeof op.a === 'number' ? f(op.a) : `(${f(op.a.base)} + ${f(op.a.alt)} * float(level & 1))`;
      return `{ float a = ${angle}; float c = cos(a), s = sin(a); p.${sw} = mat2(c, s, -s, c) * p.${sw}; }`;
    }
    case 'orbit':
      return `orbit += abs(p.xyz * ${v3(op.scale)});`;
    case 'shape':
      return '';
  }
}

/**
 * GLSL defining `float scene_distance(vec3 x)` and `vec3 scene_colour(vec3 x)`; needs `sd_box`,
 * `sd_tetrahedron` and the uniforms `uIter` and `uLive`. The loop runs `uIter` times (at most `passes.max`).
 */
export function compileScene(scene: Scene): string {
  const sdfBody: string[] = ['vec4 p = vec4(x, 1.0);', 'vec3 origin = x;', 'float d = 1e20;'];
  const paintBody: string[] = ['vec4 p = vec4(x, 1.0);', 'vec3 origin = x;', 'vec3 orbit = vec3(0.0);', 'vec4 best = vec4(0.0, 0.0, 0.0, 1e20);'];
  const shape = (s: Shape) => {
    const g = shapeGlsl(s);
    sdfBody.push(`d = min(d, (${g.sd}) / p.w);`);
    paintBody.push(`{ float s = (${g.sd}) / p.w; if (s < best.w) best = vec4(${g.colour}, s); }`);
  };
  const op = (o: Op) => {
    if (o.t === 'shape') {
      shape(o.shape);
    } else if (o.t === 'orbit') {
      paintBody.push(foldGlsl(o));
    } else {
      const g = foldGlsl(o);
      sdfBody.push(g);
      paintBody.push(g);
    }
  };
  scene.world.forEach(shape);
  scene.pre.forEach(op);
  // The loop body is emitted twice (once per function) inside a for statement.
  const loopSdf: string[] = [];
  const loopPaint: string[] = [];
  for (const o of scene.loop) {
    if (o.t === 'shape') {
      const g = shapeGlsl(o.shape);
      loopSdf.push(`d = min(d, (${g.sd}) / p.w);`);
      loopPaint.push(`{ float s = (${g.sd}) / p.w; if (s < best.w) best = vec4(${g.colour}, s); }`);
    } else if (o.t === 'orbit') {
      loopPaint.push(foldGlsl(o));
    } else {
      const g = foldGlsl(o);
      loopSdf.push(g);
      loopPaint.push(g);
    }
  }
  sdfBody.push(`for (int level = 0; level < ${scene.passes.max}; ++level) {\n    if (level >= uIter) break;\n    ${loopSdf.join('\n    ')}\n  }`);
  paintBody.push(`for (int level = 0; level < ${scene.passes.max}; ++level) {\n    if (level >= uIter) break;\n    ${loopPaint.join('\n    ')}\n  }`);
  if (scene.loop.some((o) => o.t === 'orbit')) paintBody.push(`orbit *= max(1.0, ${f(scene.passes.value)} / float(uIter));`); // as in evaluate
  scene.post.forEach(shape);
  return [`float scene_distance(vec3 x) {\n  ${sdfBody.join('\n  ')}\n  return d;\n}`, `vec3 scene_colour(vec3 x) {\n  ${paintBody.join('\n  ')}\n  return best.rgb;\n}`].join('\n\n');
}

/** Sphere tracing: advance by the estimate until it drops below `eps` (the README's t_{k+1} = t_k + DE). Returns the distance travelled or -1. */
export function sphereTrace(scene: Scene, origin: Vec3, dir: Vec3, passes: number, live: number, maxSteps = 400, maxDistance = 60, eps = 1e-4): number {
  let t = 0;
  for (let i = 0; i < maxSteps; i++) {
    const d = evaluate(scene, [origin[0] + dir[0] * t, origin[1] + dir[1] * t, origin[2] + dir[2] * t], passes, live).distance;
    if (d < eps) return t;
    t += d;
    if (t > maxDistance) return -1;
  }
  return -1;
}

/** Scale that keeps the frame time near the target: sqrt(t_target / t_full), in steps of 0.05, never below 0.25 (adaptive.py). */
export function adaptiveScale(targetMs: number, fullMs: number): number {
  const wanted = Math.sqrt(targetMs / fullMs);
  const stepped = Math.round(Math.min(1, Math.max(0.25, wanted)) / 0.05) * 0.05;
  return Math.min(1, Math.max(0.25, stepped));
}
