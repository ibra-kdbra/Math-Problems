/** WebGL2 renderer of the three pictures: one fragment shader on a triangle that covers the canvas. Repeats newton.ts. */
import { FULLSCREEN_VS, FrameFence, getGL2, linkProgram, uniformMap } from '../_gl/gl';
import { halfLight, MOST_POINTS, NEAR, NOWHERE, PLAIN, ROOT_COLOURS, type Func, type Method, type Rgb } from './newton';
import type { View } from '../_mandelbrot/mandelbrot';

export type Show = 'basins' | 'function' | 'cubics';
export interface Scene {
  show: Show;
  func: Func;
  method: Method;
  /** Most steps. */
  limit: number;
  /** The picture after this many steps; -1: all of them. */
  after: number;
}

const vec3 = (c: Rgb) => `vec3(${c.map((x) => (x / 255).toFixed(6)).join(', ')})`;

const FRAGMENT = `#version 300 es
precision highp float;
precision highp int;

uniform vec2 uRes;
uniform float uPix;                  // plane units per pixel
uniform int uSamples;                // samples x samples points per pixel
uniform int uShow;                   // 0 basins, 1 function, 2 all cubics
uniform vec2 uCentre;
uniform vec2 uPoint[${MOST_POINTS}];             // roots, then poles, seen from the centre of the view
uniform int uRoots;
uniform int uCount;
uniform bool uHalley;
uniform float uFactor;
uniform int uLimit;
uniform int uSteps;                  // steps to take, at most uLimit
uniform float uHalf;
out vec4 outColor;

const vec3 COLOURS[${ROOT_COLOURS.length}] = vec3[](${ROOT_COLOURS.map(vec3).join(', ')});
const vec3 NOWHERE = ${vec3(NOWHERE)};

vec2 mul(vec2 a, vec2 b) { return vec2(a.x * b.x - a.y * b.y, a.x * b.y + a.y * b.x); }
vec2 div(vec2 a, vec2 b) { return vec2(a.x * b.x + a.y * b.y, a.y * b.x - a.x * b.y) / dot(b, b); }

void sums(vec2 point[${MOST_POINTS}], int roots, int count, vec2 z, out vec2 first, out vec2 second) {
  first = second = vec2(0.0);
  for (int k = 0; k < count; k++) {
    vec2 d = z - point[k];
    vec2 t = vec2(d.x, -d.y) / max(dot(d, d), 1e-30);
    if (k >= roots) { first -= t; second -= mul(t, t); } else { first += t; second += mul(t, t); }
  }
}

vec3 basin(vec2 point[${MOST_POINTS}], int roots, int count, bool halley, float factor, vec2 z) {
  vec2 before = z;
  for (int n = 0; n <= uSteps; n++) {
    if (!(dot(z, z) < 1e30)) return NOWHERE;
    int root = -1;
    float least = 1e38;
    for (int k = 0; k < roots; k++) {
      vec2 d = z - point[k];
      float r = dot(d, d);
      if (r < least) { least = r; root = k; }
    }
    if (root < 0) return NOWHERE;
    float steps = float(n);
    bool arrived = least < ${(NEAR * NEAR).toExponential(1)};
    if (arrived && n > 0) {
      float from = -log(min(0.9, distance(before, point[root])));
      float to = -0.5 * log(max(least, 1e-24));
      steps += -1.0 + log(${(-Math.log(NEAR)).toFixed(6)} / from) / log(to / from);
    }
    if (arrived || n == uSteps) {
      if (!arrived && n == uLimit) return NOWHERE;
      float t = steps / uHalf;
      return mix(NOWHERE, COLOURS[root], 1.0 / (1.0 + t * t));
    }
    vec2 first, second;
    sums(point, roots, count, z, first, second);
    before = z;
    z -= factor * (halley ? div(2.0 * first, mul(first, first) + second) : div(vec2(1.0, 0.0), first));
  }
  return NOWHERE;
}

vec3 oklch(float lightness, float chroma, float hue) {
  float a = chroma * cos(hue), b = chroma * sin(hue);
  vec3 k = lightness + vec3(0.3963377774 * a + 0.2158037573 * b, -0.1055613458 * a - 0.0638541728 * b, -0.0894841775 * a - 1.2914855480 * b);
  k = k * k * k;
  vec3 c = clamp(vec3(dot(k, vec3(4.0767416621, -3.3077115913, 0.2309699292)), dot(k, vec3(-1.2684380046, 2.6097574011, -0.3413193965)), dot(k, vec3(-0.0041960863, -0.7034186147, 1.7076147010))), 0.0, 1.0);
  return mix(1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, 12.92 * c, lessThanEqual(c, vec3(0.0031308)));
}

vec3 function(vec2 z) {
  vec2 top = vec2(1.0, 0.0), bottom = vec2(1.0, 0.0);
  for (int k = 0; k < uCount; k++) {
    if (k < uRoots) top = mul(top, z - uPoint[k]); else bottom = mul(bottom, z - uPoint[k]);
  }
  if (dot(top, top) == 0.0) return vec3(0.0);
  if (dot(bottom, bottom) == 0.0) return vec3(1.0);
  vec2 v = mul(top, vec2(bottom.x, -bottom.y));
  float turns = 0.5 * (log2(dot(top, top)) - log2(dot(bottom, bottom)));
  vec2 first, second;
  sums(uPoint, uRoots, uCount, z, first, second);
  float strength = clamp(1.5 - 6.0 * length(first) * uPix / 0.6931472, 0.0, 1.0);
  return oklch(0.72 + 0.16 * turns / (6.0 + abs(turns)) + 0.16 * strength * (fract(turns) - 0.5), 0.125, atan(v.y, v.x) + 0.5);
}

void main() {
  vec3 sum = vec3(0.0);
  float n = float(uSamples);
  for (int i = 0; i < uSamples * uSamples; i++) {
    vec2 sub = (vec2(float(i % uSamples), float(i / uSamples)) + 0.5) / n - 0.5;
    vec2 z = (gl_FragCoord.xy + sub - 0.5 * uRes) * uPix;
    if (uShow == 0) sum += basin(uPoint, uRoots, uCount, uHalley, uFactor, z);
    else if (uShow == 1) sum += function(z);
    else {
      vec2 point[${MOST_POINTS}];
      point[0] = vec2(-1.0, 0.0);
      point[1] = vec2(1.0, 0.0);
      point[2] = uCentre + z;
      sum += basin(point, 3, 3, false, 1.0, point[2] / 3.0);
    }
  }
  outColor = vec4(sum / (n * n), 1.0);
}`;

const UNIFORMS = ['uRes', 'uPix', 'uSamples', 'uShow', 'uCentre', 'uPoint', 'uRoots', 'uCount', 'uHalley', 'uFactor', 'uLimit', 'uSteps', 'uHalf'] as const;

export class NewtonGL {
  readonly canvas: HTMLCanvasElement;
  readonly fence: FrameFence;
  private gl: WebGL2RenderingContext;
  private program: WebGLProgram;
  private u: Record<(typeof UNIFORMS)[number], WebGLUniformLocation | null>;
  lost = false;

  /** Throws when WebGL2 is not available. `onRestored` runs after the browser gave a lost context back. */
  constructor(onRestored: () => void) {
    this.canvas = document.createElement('canvas');
    const gl = getGL2(this.canvas, { preserveDrawingBuffer: true });
    if (!gl) throw new Error('WebGL2 is not available');
    this.gl = gl;
    this.fence = new FrameFence(gl);
    this.program = linkProgram(gl, FULLSCREEN_VS, FRAGMENT);
    this.u = uniformMap(gl, this.program, UNIFORMS);
    this.canvas.addEventListener('webglcontextlost', (e) => {
      e.preventDefault();
      this.lost = true;
    });
    this.canvas.addEventListener('webglcontextrestored', onRestored);
  }

  draw(scene: Scene, view: View, width: number, height: number, samples: number) {
    if (this.lost) return;
    const { gl, u, canvas } = this;
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }
    const cubics = scene.show === 'cubics';
    const points = new Float32Array(2 * MOST_POINTS);
    [...scene.func.roots, ...scene.func.poles].forEach((p, k) => points.set([p[0] - view.cx, p[1] - view.cy], 2 * k));
    gl.viewport(0, 0, width, height);
    gl.useProgram(this.program);
    gl.uniform2f(u.uRes, width, height);
    gl.uniform1f(u.uPix, (2 * view.r) / Math.min(width, height));
    gl.uniform1i(u.uSamples, samples);
    gl.uniform1i(u.uShow, cubics ? 2 : scene.show === 'function' ? 1 : 0);
    gl.uniform2f(u.uCentre, view.cx, view.cy);
    gl.uniform2fv(u.uPoint, points);
    gl.uniform1i(u.uRoots, scene.func.roots.length);
    gl.uniform1i(u.uCount, scene.func.roots.length + scene.func.poles.length);
    gl.uniform1i(u.uHalley, scene.method.rule === 'halley' ? 1 : 0);
    gl.uniform1f(u.uFactor, scene.method.factor);
    gl.uniform1i(u.uLimit, scene.limit);
    gl.uniform1i(u.uSteps, scene.after < 0 ? scene.limit : Math.min(scene.after, scene.limit));
    gl.uniform1f(u.uHalf, halfLight(cubics ? PLAIN : scene.method, scene.limit));
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    this.fence.begin();
  }

  destroy() {
    this.gl.deleteProgram(this.program);
    this.gl.getExtension('WEBGL_lose_context')?.loseContext();
  }
}
