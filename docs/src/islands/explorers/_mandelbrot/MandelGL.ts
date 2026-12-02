/**
 * WebGL2 renderer of the Mandelbrot set (by perturbation from a reference orbit, so that views down
 * to radius 1e-13 stay sharp in float32) and of Julia sets. One fragment shader, one full-screen
 * triangle. The colouring repeats mandelbrot.ts: the palettes of the Python explorer (a 256 row
 * texture) and the six schemes of the C++ viewer.
 */
import { FULLSCREEN_VS, FrameFence, getGL2, linkProgram, uniformMap } from '../_gl/gl';
import { CYCLE, MODE } from './mandelbrot';

export { MODE };

const REF_WIDTH = 2048;
/** Longest reference orbit (and so iteration limit) supported. */
export const MAX_ITERATIONS = REF_WIDTH * 16 - 1;

const FRAGMENT = `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;

uniform vec2 uRes;        // framebuffer size in pixels
uniform float uPix;       // complex units per framebuffer pixel
uniform vec2 uCentre;     // the view centre as float32 (only for the bulb shortcut and Julia)
uniform int uMaxIter;
uniform int uRefLen;      // number of reference points Z_0 .. Z_{len-1}
uniform int uSamples;     // supersampling: samples x samples per pixel
uniform int uShortcut;    // 1: test the main cardioid and the period-2 disc first
uniform int uJulia;       // 1: Julia set of uJuliaC, else Mandelbrot by perturbation
uniform vec2 uJuliaC;
uniform int uScheme;
uniform sampler2D uRef;
uniform sampler2D uPal;
out vec4 outColor;

vec2 refPoint(int i) { return texelFetch(uRef, ivec2(i & ${REF_WIDTH - 1}, i >> 11), 0).xy; }
vec3 palRow(int i) { return texelFetch(uPal, ivec2(i, 0), 0).rgb; }

// x: escape count (first n with |z| > 2), y: continuous count, z: 1 when the point is taken to be inside
vec3 mandelbrot(vec2 dc) {
  if (uShortcut == 1) {
    vec2 c = uCentre + dc;
    float s = c.x - 0.25;
    float q = s * s + c.y * c.y;
    if (q * (q + s) <= 0.25 * c.y * c.y || (c.x + 1.0) * (c.x + 1.0) + c.y * c.y <= 0.0625) return vec3(float(uMaxIter), float(uMaxIter), 1.0);
  }
  vec2 d = vec2(0.0);
  int n = 0;
  float count = -1.0;
  float r2 = 0.0;
  for (int k = 0; k < uMaxIter; k++) {
    vec2 Z = refPoint(n);
    vec2 z = Z + d;
    r2 = dot(z, z);
    if (count < 0.0 && r2 > 4.0) count = float(k);
    if (r2 > 65536.0) return vec3(count, float(k) - log2(0.5 * log(r2)), 0.0);
    if (r2 < dot(d, d) || n >= uRefLen - 1) { d = z; n = 0; Z = vec2(0.0); }
    d = vec2(2.0 * (Z.x * d.x - Z.y * d.y) + d.x * d.x - d.y * d.y, 2.0 * (Z.x * d.y + Z.y * d.x) + 2.0 * d.x * d.y) + dc;
    n++;
  }
  if (count >= 0.0) return vec3(count, clamp(float(uMaxIter) - log2(0.5 * log(max(r2, 4.0))), 0.0, float(uMaxIter - 1)), 0.0);
  return vec3(float(uMaxIter), float(uMaxIter), 1.0);
}

vec3 julia(vec2 p) {
  vec2 z = p;
  float count = -1.0;
  float r2 = 0.0;
  for (int k = 1; k <= uMaxIter; k++) {
    z = vec2(z.x * z.x - z.y * z.y, 2.0 * z.x * z.y) + uJuliaC;
    r2 = dot(z, z);
    if (count < 0.0 && r2 > 4.0) count = float(k);
    if (r2 > 65536.0) return vec3(count, float(k) - log2(0.5 * log(r2)), 0.0);
  }
  if (count >= 0.0) return vec3(count, clamp(float(uMaxIter) - log2(0.5 * log(max(r2, 4.0))), 0.0, float(uMaxIter - 1)), 0.0);
  return vec3(float(uMaxIter), float(uMaxIter), 1.0);
}

// ---- colour schemes of the C++ viewer --------------------------------------------------------
vec3 hsv(float hue, float s, float v) {
  float h = mod(hue, 360.0);
  vec3 n = vec3(5.0, 3.0, 1.0);
  vec3 k = mod(n + h / 60.0, 6.0);
  return v - v * s * max(vec3(0.0), min(min(k, 4.0 - k), 1.0));
}
vec3 stops8(int i) {
  if (i == 0) return vec3(0.0);
  if (i == 1) return vec3(128.0, 0.0, 0.0) / 255.0;
  if (i == 2) return vec3(255.0, 80.0, 0.0) / 255.0;
  if (i == 3) return vec3(255.0, 220.0, 40.0) / 255.0;
  if (i == 4) return vec3(1.0);
  if (i == 5) return vec3(255.0, 160.0, 40.0) / 255.0;
  if (i == 6) return vec3(150.0, 20.0, 0.0) / 255.0;
  return vec3(0.0);
}
vec3 stops7(int i) {
  if (i == 0) return vec3(2.0, 6.0, 40.0) / 255.0;
  if (i == 1) return vec3(10.0, 60.0, 160.0) / 255.0;
  if (i == 2) return vec3(60.0, 170.0, 230.0) / 255.0;
  if (i == 3) return vec3(230.0, 250.0, 255.0) / 255.0;
  if (i == 4) return vec3(60.0, 170.0, 230.0) / 255.0;
  if (i == 5) return vec3(10.0, 60.0, 160.0) / 255.0;
  return vec3(2.0, 6.0, 40.0) / 255.0;
}
float turnOf(float v, float period) { return fract(v / period); }
vec3 fire(float t) {
  float s = t * 7.0; int i = min(6, int(s)); return mix(stops8(i), stops8(i + 1), s - float(i));
}
vec3 ice(float t) {
  float s = t * 6.0; int i = min(5, int(s)); return mix(stops7(i), stops7(i + 1), s - float(i));
}

vec3 colourOf(vec3 e) {
  if (e.z > 0.5) return vec3(0.0);
  float nu = max(0.0, e.y);
  if (uScheme == ${MODE.paletteSmooth}) {
    float pos = mod(nu - 1.0, ${CYCLE}.0);
    int lo = int(floor(pos));
    return mix(palRow(lo), palRow((lo + 1) % ${CYCLE}), pos - float(lo));
  }
  if (uScheme == ${MODE.paletteBands}) return palRow(int(mod(e.x - 1.0, ${CYCLE}.0)));
  if (uScheme == ${MODE.bands}) return hsv(mod(e.x, 360.0), 0.8, 1.0);
  if (uScheme == ${MODE.smooth}) return hsv(mod(nu, 360.0), 0.8, 1.0);
  if (uScheme == ${MODE.rainbow}) return hsv(nu * 8.0, 0.85, 1.0);
  if (uScheme == ${MODE.fire}) return fire(turnOf(nu, 64.0));
  if (uScheme == ${MODE.ice}) return ice(turnOf(nu, 64.0));
  float t = turnOf(nu, 32.0);
  return vec3(t < 0.5 ? 2.0 * t : 2.0 - 2.0 * t);
}

void main() {
  vec3 sum = vec3(0.0);
  float n = float(uSamples);
  for (int sy = 0; sy < uSamples; sy++) {
    for (int sx = 0; sx < uSamples; sx++) {
      vec2 sub = (vec2(float(sx), float(sy)) + 0.5) / n - 0.5;
      vec2 p = (gl_FragCoord.xy - 0.5 * uRes + sub) * uPix;
      vec3 e = uJulia == 1 ? julia(p) : mandelbrot(p);
      sum += colourOf(e);
    }
  }
  outColor = vec4(sum / (n * n), 1.0);
}`;

export interface DrawParams {
  /** Complex units per framebuffer pixel. */
  pix: number;
  centre: [number, number];
  maxIter: number;
  samples: number;
  mode: number;
  /** Julia set instead of the Mandelbrot set. */
  julia?: [number, number];
  /** Test the main bulbs first (valid only where float32 can place a pixel, that is at shallow zoom). */
  shortcut?: boolean;
}

const UNIFORMS = ['uRes', 'uPix', 'uCentre', 'uMaxIter', 'uRefLen', 'uSamples', 'uShortcut', 'uJulia', 'uJuliaC', 'uScheme', 'uRef', 'uPal'] as const;

export class MandelGL {
  readonly gl: WebGL2RenderingContext;
  private program: WebGLProgram;
  private u: Record<string, WebGLUniformLocation | null>;
  private refTexture: WebGLTexture;
  private palTexture: WebGLTexture;
  private refLength = 1;
  private refRows = 0;
  lost = false;
  readonly fence: FrameFence;

  constructor(readonly canvas: HTMLCanvasElement) {
    const gl = getGL2(canvas, { preserveDrawingBuffer: true });
    if (!gl) throw new Error('WebGL2 is not available');
    this.gl = gl;
    this.fence = new FrameFence(gl);
    this.program = linkProgram(gl, FULLSCREEN_VS, FRAGMENT);
    this.u = uniformMap(gl, this.program, UNIFORMS);
    this.refTexture = this.makeTexture();
    this.palTexture = this.makeTexture();
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.refTexture);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, REF_WIDTH, 16, 0, gl.RGBA, gl.FLOAT, null);
    canvas.addEventListener('webglcontextlost', (e) => {
      e.preventDefault();
      this.lost = true;
    });
    this.setReference(new Float32Array(2));
  }

  private makeTexture(): WebGLTexture {
    const gl = this.gl;
    const tex = gl.createTexture();
    if (!tex) throw new Error('could not create a texture');
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return tex;
  }

  /** The 256 rows of a palette (RGBA bytes, 1024 of them). */
  setPalette(rgba: Uint8Array) {
    const gl = this.gl;
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.palTexture);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, CYCLE, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, rgba);
  }

  /** The reference orbit as interleaved re, im float32 pairs. */
  setReference(points: Float32Array) {
    const gl = this.gl;
    const count = Math.min(points.length / 2, MAX_ITERATIONS + 1);
    const rows = Math.ceil(count / REF_WIDTH);
    const padded = new Float32Array(rows * REF_WIDTH * 4);
    for (let i = 0; i < count; i++) {
      padded[i * 4] = points[2 * i]!;
      padded[i * 4 + 1] = points[2 * i + 1]!;
    }
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.refTexture);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, REF_WIDTH, rows, gl.RGBA, gl.FLOAT, padded);
    this.refLength = count;
    this.refRows = rows;
  }

  draw(p: DrawParams) {
    const gl = this.gl;
    if (this.lost) return;
    const { width, height } = this.canvas;
    gl.viewport(0, 0, width, height);
    gl.useProgram(this.program);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.refTexture);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.palTexture);
    const u = this.u;
    gl.uniform2f(u.uRes!, width, height);
    gl.uniform1f(u.uPix!, p.pix);
    gl.uniform2f(u.uCentre!, p.centre[0], p.centre[1]);
    gl.uniform1i(u.uMaxIter!, p.maxIter);
    gl.uniform1i(u.uRefLen!, this.refLength);
    gl.uniform1i(u.uSamples!, p.samples);
    gl.uniform1i(u.uShortcut!, p.shortcut ? 1 : 0);
    gl.uniform1i(u.uJulia!, p.julia ? 1 : 0);
    gl.uniform2f(u.uJuliaC!, p.julia?.[0] ?? 0, p.julia?.[1] ?? 0);
    gl.uniform1i(u.uScheme!, p.mode);
    gl.uniform1i(u.uRef!, 0);
    gl.uniform1i(u.uPal!, 1);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    this.fence.begin();
  }

  /** The pixel at (x, y) of the framebuffer, origin bottom left (reads back; for tests and probes). */
  readPixel(x: number, y: number): [number, number, number] {
    const out = new Uint8Array(4);
    this.gl.readPixels(x, y, 1, 1, this.gl.RGBA, this.gl.UNSIGNED_BYTE, out);
    return [out[0]!, out[1]!, out[2]!];
  }

  destroy() {
    const gl = this.gl;
    gl.deleteProgram(this.program);
    gl.deleteTexture(this.refTexture);
    gl.deleteTexture(this.palTexture);
    gl.getExtension('WEBGL_lose_context')?.loseContext();
  }

  get referenceRows() {
    return this.refRows;
  }
}
