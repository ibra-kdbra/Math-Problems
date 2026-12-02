/**
 * WebGL2 drawing of the chaos equations: the iterates of a frame are uploaded as (x, y, n) points
 * and drawn into a persistent image that is faded every frame (multiplied by 0.80 or 0.96, then one
 * colour level subtracted, as in the C++ viewer), then copied to the canvas on a dark plate.
 */
import { bindTarget, bindTexture, deleteTarget, drawFullscreen, FULLSCREEN_VS, makeProgram, makeTarget, type Program, type Target } from '../_dynamics/gl';
import type { GLRenderer } from '../_dynamics/useGL2';
import { GOLDEN_CONJUGATE } from './chaos';

const POINT_VS = `#version 300 es
layout(location = 0) in vec3 aDot;
uniform vec2 uView;
uniform float uSize;
uniform float uHue;
out vec3 vColor;
vec3 hsv(float h, float s, float v) {
  vec3 c = clamp(abs(mod(h * 6.0 + vec3(0.0, 4.0, 2.0), 6.0) - 3.0) - 1.0, 0.0, 1.0);
  return v * mix(vec3(1.0), c, s);
}
void main() {
  vColor = hsv(fract(uHue + aDot.z * ${GOLDEN_CONJUGATE.toFixed(10)}), 0.75, 1.0);
  vec2 clip = vec2(aDot.x / uView.x * 2.0 - 1.0, 1.0 - aDot.y / uView.y * 2.0);
  gl_Position = vec4(clip, 0.0, 1.0);
  gl_PointSize = uSize;
}`;

const POINT_FS = `#version 300 es
precision mediump float;
in vec3 vColor;
uniform float uAlpha;
uniform float uRound;
out vec4 outColor;
void main() {
  float a = 1.0;
  if (uRound > 0.5) {
    float d = length(gl_PointCoord - 0.5) * 2.0;
    a = 1.0 - smoothstep(0.78, 1.0, d);
    if (a <= 0.0) discard;
  }
  outColor = vec4(vColor, uAlpha * a);
}`;

const FLAT_FS = `#version 300 es
precision mediump float;
uniform float uValue;
out vec4 outColor;
void main() { outColor = vec4(uValue); }`;

const PRESENT_FS = `#version 300 es
precision mediump float;
in vec2 vUv;
uniform sampler2D uTex;
uniform vec3 uBg;
out vec4 outColor;
void main() {
  vec3 c = texture(uTex, vUv).rgb;
  outColor = vec4(uBg + c * (1.0 - uBg), 1.0);
}`;

export interface DrawOptions {
  /** Window size in CSS pixels (the coordinates of the dots). */
  width: number;
  height: number;
  /** Device pixels per CSS pixel. */
  dpr: number;
  /** Dot diameter in CSS pixels. */
  dotSize: number;
  round: boolean;
  glow: boolean;
  /** Multiplier of the fade; 1 keeps everything (permanent trails), 0 clears. */
  fade: number;
  hue: number;
  bg: [number, number, number];
}

export const POINT_ALPHA = 110 / 255;
export const GLOW_ALPHA = 22 / 255;

export class ChaosRenderer implements GLRenderer {
  private points: Program<'uView' | 'uSize' | 'uHue' | 'uAlpha' | 'uRound'>;
  private flat: Program<'uValue'>;
  private present: Program<'uTex' | 'uBg'>;
  private vao: WebGLVertexArrayObject;
  private emptyVao: WebGLVertexArrayObject;
  private buffer: WebGLBuffer;
  private capacity = 0;
  private trail: Target | null = null;

  constructor(private gl: WebGL2RenderingContext) {
    this.points = makeProgram(gl, POINT_VS, POINT_FS, ['uView', 'uSize', 'uHue', 'uAlpha', 'uRound']);
    this.flat = makeProgram(gl, FULLSCREEN_VS, FLAT_FS, ['uValue']);
    this.present = makeProgram(gl, FULLSCREEN_VS, PRESENT_FS, ['uTex', 'uBg']);
    const vao = gl.createVertexArray();
    const emptyVao = gl.createVertexArray();
    const buffer = gl.createBuffer();
    if (!vao || !emptyVao || !buffer) throw new Error('could not create buffers');
    this.vao = vao;
    this.emptyVao = emptyVao;
    this.buffer = buffer;
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 12, 0);
    gl.bindVertexArray(null);
  }

  /** (Re)creates the trail image for a canvas of the given size in device pixels, cleared. */
  resize(pixelWidth: number, pixelHeight: number) {
    const { gl } = this;
    if (this.trail && this.trail.width === pixelWidth && this.trail.height === pixelHeight) return;
    deleteTarget(gl, this.trail);
    this.trail = makeTarget(gl, pixelWidth, pixelHeight, 'rgba8');
    this.clear();
  }

  clear() {
    const { gl, trail } = this;
    if (!trail) return;
    bindTarget(gl, trail);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
  }

  /** Fades the image, draws the dots into it and copies it to the canvas. */
  frame(dots: Float32Array, count: number, o: DrawOptions) {
    const { gl, trail } = this;
    if (!trail) return;
    bindTarget(gl, trail);
    gl.bindVertexArray(this.emptyVao);

    if (o.fade < 1) {
      gl.enable(gl.BLEND);
      gl.useProgram(this.flat.program);
      if (o.fade <= 0) {
        gl.clearColor(0, 0, 0, 0);
        gl.clear(gl.COLOR_BUFFER_BIT);
      } else {
        gl.blendFunc(gl.ZERO, gl.SRC_COLOR);
        gl.uniform1f(this.flat.u.uValue, o.fade);
        drawFullscreen(gl);
        gl.blendEquation(gl.FUNC_REVERSE_SUBTRACT);
        gl.blendFunc(gl.ONE, gl.ONE);
        gl.uniform1f(this.flat.u.uValue, 1 / 255);
        drawFullscreen(gl);
        gl.blendEquation(gl.FUNC_ADD);
      }
    }

    if (count > 0) {
      gl.bindVertexArray(this.vao);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.buffer);
      if (count * 3 > this.capacity) {
        this.capacity = Math.max(count * 3, this.capacity * 2);
        gl.bufferData(gl.ARRAY_BUFFER, this.capacity * 4, gl.DYNAMIC_DRAW);
      }
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, dots, 0, count * 3);
      gl.enable(gl.BLEND);
      if (o.glow) gl.blendFunc(gl.SRC_ALPHA, gl.ONE);
      else gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      gl.useProgram(this.points.program);
      gl.uniform2f(this.points.u.uView, o.width, o.height);
      gl.uniform1f(this.points.u.uSize, Math.max(1, o.dotSize * o.dpr));
      gl.uniform1f(this.points.u.uHue, o.hue);
      gl.uniform1f(this.points.u.uAlpha, o.glow ? GLOW_ALPHA : POINT_ALPHA);
      gl.uniform1f(this.points.u.uRound, o.round && o.dotSize > 1 ? 1 : 0);
      gl.drawArrays(gl.POINTS, 0, count);
    }
    this.show(o.bg);
  }

  /** Copies the trail image to the canvas without changing it. */
  show(bg: [number, number, number]) {
    const { gl, trail } = this;
    if (!trail) return;
    bindTarget(gl, null, trail.width, trail.height);
    gl.disable(gl.BLEND);
    gl.bindVertexArray(this.emptyVao);
    gl.useProgram(this.present.program);
    bindTexture(gl, 0, trail.tex);
    gl.uniform1i(this.present.u.uTex, 0);
    gl.uniform3f(this.present.u.uBg, bg[0], bg[1], bg[2]);
    drawFullscreen(gl);
  }

  dispose() {
    const { gl } = this;
    deleteTarget(gl, this.trail);
    gl.deleteProgram(this.points.program);
    gl.deleteProgram(this.flat.program);
    gl.deleteProgram(this.present.program);
    gl.deleteBuffer(this.buffer);
    gl.deleteVertexArray(this.vao);
    gl.deleteVertexArray(this.emptyVao);
  }
}
