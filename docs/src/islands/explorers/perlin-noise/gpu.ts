/**
 * The noise lab renderer: the same gradient noise as noise.ts, evaluated per pixel in a fragment
 * shader (WebGL2) so that the z slice can be animated at full resolution. The permutation is a
 * 256 x 1 texture; gradients, fade curve, octave sums, modes and palettes follow noise_image.hpp.
 */
import { bindTexture, drawFullscreen, FULLSCREEN_VS, makeProgram, makeTexture, type Program } from '../_dynamics/gl';
import type { GLRenderer } from '../_dynamics/useGL2';
import { MODES, RAMPS, type Mode, type PaletteId, type Settings } from './noise';

export const MAX_OCTAVES = 12;
const MAX_STOPS = 9;

const FS = `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
uniform sampler2D uPerm;
uniform vec2 uCanvas;
uniform int uRepeat;
uniform float uFreq;
uniform int uOct;
uniform float uPers;
uniform float uLac;
uniform int uMode;
uniform int uSlice;
uniform float uZ;
uniform int uTile;
uniform int uShade;
uniform vec4 uStops[${MAX_STOPS}];
uniform int uNStops;
out vec4 outColor;

const vec2 G2[8] = vec2[8](vec2(1.0, 1.0), vec2(-1.0, 1.0), vec2(1.0, -1.0), vec2(-1.0, -1.0), vec2(1.41421356237, 0.0), vec2(-1.41421356237, 0.0), vec2(0.0, 1.41421356237), vec2(0.0, -1.41421356237));
const vec3 G3[16] = vec3[16](
  vec3(1.0, 1.0, 0.0), vec3(-1.0, 1.0, 0.0), vec3(1.0, -1.0, 0.0), vec3(-1.0, -1.0, 0.0),
  vec3(1.0, 0.0, 1.0), vec3(-1.0, 0.0, 1.0), vec3(1.0, 0.0, -1.0), vec3(-1.0, 0.0, -1.0),
  vec3(0.0, 1.0, 1.0), vec3(0.0, -1.0, 1.0), vec3(0.0, 1.0, -1.0), vec3(0.0, -1.0, -1.0),
  vec3(1.0, 1.0, 0.0), vec3(0.0, -1.0, 1.0), vec3(-1.0, 1.0, 0.0), vec3(0.0, -1.0, -1.0));

int P(int i) { return int(texelFetch(uPerm, ivec2(i & 255, 0), 0).r * 255.0 + 0.5); }
float fadef(float t) { return t * t * t * (t * (t * 6.0 - 15.0) + 10.0); }
float pl(int h, float dx, float dy) { vec2 g = G2[h & 7]; return g.x * dx + g.y * dy; }
float sp(int h, float dx, float dy, float dz) { vec3 g = G3[h & 15]; return g.x * dx + g.y * dy + g.z * dz; }

float noise2cell(int i, int i1, int j, int j1, float fx, float fy) {
  float u = fadef(fx);
  float v = fadef(fy);
  float gx = fx - 1.0;
  float gy = fy - 1.0;
  int a = P(i);
  int b = P(i1);
  float bottom = mix(pl(P(a + j), fx, fy), pl(P(b + j), gx, fy), u);
  float top = mix(pl(P(a + j1), fx, gy), pl(P(b + j1), gx, gy), u);
  return mix(bottom, top, v);
}

float noise2(vec2 p) {
  vec2 fl = floor(p);
  vec2 f = p - fl;
  int i = int(fl.x) & 255;
  int j = int(fl.y) & 255;
  return noise2cell(i, (i + 1) & 255, j, (j + 1) & 255, f.x, f.y);
}

float noise3(vec3 p) {
  vec3 fl = floor(p);
  vec3 f = p - fl;
  int i = int(fl.x) & 255;
  int j = int(fl.y) & 255;
  int k = int(fl.z) & 255;
  int i1 = (i + 1) & 255;
  int j1 = (j + 1) & 255;
  int k1 = (k + 1) & 255;
  float u = fadef(f.x);
  float v = fadef(f.y);
  float w = fadef(f.z);
  float gx = f.x - 1.0;
  float gy = f.y - 1.0;
  float gz = f.z - 1.0;
  int a = P(i);
  int b = P(i1);
  int a0 = P(a + j);
  int a1 = P(a + j1);
  int b0 = P(b + j);
  int b1 = P(b + j1);
  float nb = mix(sp(P(a0 + k), f.x, f.y, f.z), sp(P(b0 + k), gx, f.y, f.z), u);
  float nt = mix(sp(P(a1 + k), f.x, gy, f.z), sp(P(b1 + k), gx, gy, f.z), u);
  float fb = mix(sp(P(a0 + k1), f.x, f.y, gz), sp(P(b0 + k1), gx, f.y, gz), u);
  float ft = mix(sp(P(a1 + k1), f.x, gy, gz), sp(P(b1 + k1), gx, gy, gz), u);
  return mix(mix(nb, nt, v), mix(fb, ft, v), w);
}

float noiseTiled(vec2 p, float px, float py) {
  vec2 fl = floor(p);
  vec2 f = p - fl;
  float wx = fl.x - px * floor(fl.x / px);
  float wy = fl.y - py * floor(fl.y / py);
  float nx = (wx + 1.0 >= px) ? 0.0 : wx + 1.0;
  float ny = (wy + 1.0 >= py) ? 0.0 : wy + 1.0;
  return noise2cell(int(wx) & 255, int(nx) & 255, int(wy) & 255, int(ny) & 255, f.x, f.y);
}

float crest(float n) { float r = 1.0 - abs(n); return r * r; }

float amplitudeSum() {
  float sum = 0.0;
  float a = 1.0;
  for (int k = 0; k < ${MAX_OCTAVES}; k++) {
    if (k >= uOct) break;
    sum += a;
    a *= uPers;
  }
  return sum > 0.0 ? sum : 1.0;
}

// kind 0: fbm, 1: turbulence, 2: ridged
float octaves(vec2 p, int kind, float freq) {
  float sum = 0.0;
  float amp = 1.0;
  float f = 1.0;
  float period = floor(freq);
  float lacInt = max(1.0, floor(uLac + 0.5));
  for (int k = 0; k < ${MAX_OCTAVES}; k++) {
    if (k >= uOct) break;
    float n;
    if (uTile == 1) {
      float per = min(period * f, 16777216.0);
      n = noiseTiled(p * f, per, per);
    } else if (uSlice == 1) {
      n = noise3(vec3(p * f, uZ * f));
    } else {
      n = noise2(p * f);
    }
    if (kind == 1) n = abs(n);
    else if (kind == 2) n = crest(n);
    sum += amp * n;
    amp *= uPers;
    f = (uTile == 1) ? min(f * lacInt, 16777216.0) : f * uLac;
  }
  return sum;
}

float field(vec2 pix, float size) {
  float freq = uTile == 1 ? max(1.0, floor(uFreq + 0.5)) : uFreq;
  vec2 p = (pix + 0.5) * (freq / size);
  float amplitude = amplitudeSum();
  if (uMode == 0 || uMode == 4) return clamp(0.5 * (octaves(p, 0, freq) + 1.0), 0.0, 1.0);
  if (uMode == 1) return min(1.0, 1.8 * octaves(p, 1, freq) / amplitude);
  if (uMode == 2) return min(1.0, octaves(p, 2, freq) / amplitude);
  float t = octaves(p, 1, freq);
  float phase = 3.0 * (pix.x + 0.5) / size;
  return 0.5 + 0.5 * sin(6.283185307179586 * phase + 7.0 * t / amplitude);
}

vec3 palette(float v) {
  v = clamp(v, 0.0, 1.0);
  int k = 1;
  for (int i = 1; i < ${MAX_STOPS} - 1; i++) {
    if (i + 1 < uNStops && v > uStops[k].x) k++;
  }
  vec4 lo = uStops[k - 1];
  vec4 hi = uStops[k];
  float t = clamp((v - lo.x) / (hi.x - lo.x), 0.0, 1.0);
  return mix(lo.yzw, hi.yzw, t);
}

float clampedField(vec2 pix, float size) {
  if (uTile == 1) pix = mod(pix + size, size);
  else pix = clamp(pix, vec2(0.0), vec2(size - 1.0));
  return field(pix, size);
}

void main() {
  float tile = floor(uCanvas.x / float(uRepeat));
  vec2 pix = vec2(floor(mod(gl_FragCoord.x, tile)), floor(mod(uCanvas.y - gl_FragCoord.y, tile)));
  float v = field(pix, tile);
  vec3 c = palette(v);
  if (uShade == 1) {
    float relief = 14.0 * tile / 256.0 * 0.5;
    float gx = (clampedField(pix + vec2(1.0, 0.0), tile) - clampedField(pix - vec2(1.0, 0.0), tile)) * relief;
    float gy = (clampedField(pix + vec2(0.0, 1.0), tile) - clampedField(pix - vec2(0.0, 1.0), tile)) * relief;
    float d = 0.7071 * gx + 0.7071 * gy;
    c *= clamp(1.0 + 0.35 * tanh(d), 0.55, 1.35);
  }
  outColor = vec4(clamp(c, 0.0, 1.0), 1.0);
}`;

export interface NoiseDraw extends Settings {
  palette: PaletteId;
  /** The image is shown repeated repeat x repeat times (a tiling preview). */
  repeat: number;
}

export class NoiseGPU implements GLRenderer {
  private gl: WebGL2RenderingContext;
  private prog: Program<'uPerm' | 'uCanvas' | 'uRepeat' | 'uFreq' | 'uOct' | 'uPers' | 'uLac' | 'uMode' | 'uSlice' | 'uZ' | 'uTile' | 'uShade' | 'uStops' | 'uNStops'>;
  private vao: WebGLVertexArrayObject;
  private perm: WebGLTexture | null = null;

  constructor(gl: WebGL2RenderingContext) {
    this.gl = gl;
    this.prog = makeProgram(gl, FULLSCREEN_VS, FS, ['uPerm', 'uCanvas', 'uRepeat', 'uFreq', 'uOct', 'uPers', 'uLac', 'uMode', 'uSlice', 'uZ', 'uTile', 'uShade', 'uStops', 'uNStops']);
    const vao = gl.createVertexArray();
    if (!vao) throw new Error('could not create a vertex array');
    this.vao = vao;
  }

  setPermutation(table: ArrayLike<number>) {
    const { gl } = this;
    if (this.perm) gl.deleteTexture(this.perm);
    this.perm = makeTexture(gl, 256, 1, 'r8', { data: Uint8Array.from(table) });
  }

  render(width: number, height: number, o: NoiseDraw) {
    const { gl, prog } = this;
    if (!this.perm) return;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, width, height);
    gl.disable(gl.BLEND);
    gl.bindVertexArray(this.vao);
    gl.useProgram(prog.program);
    bindTexture(gl, 0, this.perm);
    gl.uniform1i(prog.u.uPerm, 0);
    gl.uniform2f(prog.u.uCanvas, width, height);
    gl.uniform1i(prog.u.uRepeat, Math.max(1, o.repeat));
    gl.uniform1f(prog.u.uFreq, o.frequency);
    gl.uniform1i(prog.u.uOct, Math.min(MAX_OCTAVES, o.octaves));
    gl.uniform1f(prog.u.uPers, o.persistence);
    gl.uniform1f(prog.u.uLac, o.lacunarity);
    gl.uniform1i(prog.u.uMode, MODES.indexOf(o.mode as Mode));
    gl.uniform1i(prog.u.uSlice, o.slice ? 1 : 0);
    gl.uniform1f(prog.u.uZ, o.z);
    gl.uniform1i(prog.u.uTile, o.tile ? 1 : 0);
    gl.uniform1i(prog.u.uShade, o.shade ? 1 : 0);
    const stops = RAMPS[o.palette];
    const flat = new Float32Array(4 * MAX_STOPS);
    stops.forEach((s, i) => flat.set([s.at, ...s.rgb], 4 * i));
    gl.uniform4fv(prog.u.uStops, flat);
    gl.uniform1i(prog.u.uNStops, stops.length);
    drawFullscreen(gl);
  }

  dispose() {
    const { gl } = this;
    if (this.perm) gl.deleteTexture(this.perm);
    gl.deleteProgram(this.prog.program);
    gl.deleteVertexArray(this.vao);
  }
}
