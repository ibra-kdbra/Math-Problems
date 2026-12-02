/**
 * WebGL2 drawing of the particle life world: points coloured by type into a half-float image that
 * is faded towards the background (I <- p I + (1 - p) B) when trails are on, then copied to the canvas.
 */
import { bindTarget, bindTexture, deleteTarget, drawFullscreen, FULLSCREEN_VS, makeProgram, makeTarget, type Program, type Target } from '../_dynamics/gl';
import type { GLRenderer } from '../_dynamics/useGL2';
import type { Rgb } from './life';

export const MAX_TYPES = 8;

const VS = `#version 300 es
layout(location = 0) in vec4 aMotion;
layout(location = 1) in float aType;
uniform vec2 uView;
uniform float uSize;
uniform vec3 uColors[${MAX_TYPES}];
uniform float uSpeedMode;
out vec3 vColor;
void main() {
  float s = min(uView.x, uView.y);
  vec2 p = (aMotion.xy - 0.5) * s / uView * 2.0;
  gl_Position = vec4(p.x, -p.y, 0.0, 1.0);
  gl_PointSize = uSize;
  vec3 c = uColors[int(aType + 0.5)];
  float speed = length(aMotion.zw);
  vColor = mix(c, mix(c * 0.55, vec3(1.0), smoothstep(0.0, 0.5, speed)), uSpeedMode);
}`;

const FS = `#version 300 es
precision mediump float;
in vec3 vColor;
uniform float uGlow;
out vec4 outColor;
void main() {
  float d = length(gl_PointCoord - 0.5) * 2.0;
  float a;
  if (uGlow > 0.5) a = exp(-3.5 * d * d) * 0.85;
  else a = 1.0 - smoothstep(0.7, 1.0, d);
  if (a <= 0.002) discard;
  outColor = vec4(vColor, a);
}`;

const FADE_FS = `#version 300 es
precision mediump float;
uniform vec4 uFade;
out vec4 outColor;
void main() { outColor = uFade; }`;

const PRESENT_FS = `#version 300 es
precision mediump float;
in vec2 vUv;
uniform sampler2D uTex;
out vec4 outColor;
void main() { outColor = vec4(texture(uTex, vUv).rgb, 1.0); }`;

export interface LifeDraw {
  width: number;
  height: number;
  dpr: number;
  /** Particle diameter in CSS pixels. */
  size: number;
  colors: Rgb[];
  bg: Rgb;
  /** Persistence of the trail image per frame, 0 for none. */
  persistence: number;
  glow: boolean;
  speedMode: boolean;
}

export class LifeRenderer implements GLRenderer {
  private gl: WebGL2RenderingContext;
  private points: Program<'uView' | 'uSize' | 'uColors' | 'uSpeedMode' | 'uGlow'>;
  private fade: Program<'uFade'>;
  private present: Program<'uTex'>;
  private vao: WebGLVertexArrayObject;
  private emptyVao: WebGLVertexArrayObject;
  private buffer: WebGLBuffer;
  private capacity = 0;
  private target: Target | null = null;
  private half: boolean;

  constructor(gl: WebGL2RenderingContext) {
    this.gl = gl;
    this.half = Boolean(gl.getExtension('EXT_color_buffer_float') || gl.getExtension('EXT_color_buffer_half_float'));
    this.points = makeProgram(gl, VS, FS, ['uView', 'uSize', 'uColors', 'uSpeedMode', 'uGlow']);
    this.fade = makeProgram(gl, FULLSCREEN_VS, FADE_FS, ['uFade']);
    this.present = makeProgram(gl, FULLSCREEN_VS, PRESENT_FS, ['uTex']);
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
    gl.vertexAttribPointer(0, 4, gl.FLOAT, false, 20, 0);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 1, gl.FLOAT, false, 20, 16);
    gl.bindVertexArray(null);
  }

  resize(pixelWidth: number, pixelHeight: number) {
    const { gl } = this;
    if (this.target && this.target.width === pixelWidth && this.target.height === pixelHeight) return;
    deleteTarget(gl, this.target);
    this.target = makeTarget(gl, pixelWidth, pixelHeight, this.half ? 'rgba16f' : 'rgba8', { filter: 'nearest' });
    this.clearTrails = true;
  }

  private clearTrails = true;
  /** Makes the next frame start from a clean background. */
  reset() {
    this.clearTrails = true;
  }

  draw(data: Float32Array, count: number, o: LifeDraw) {
    const { gl, target } = this;
    if (!target) return;
    bindTarget(gl, target);
    if (this.clearTrails || o.persistence <= 0) {
      gl.clearColor(o.bg[0], o.bg[1], o.bg[2], 1);
      gl.clear(gl.COLOR_BUFFER_BIT);
      this.clearTrails = false;
    } else {
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      gl.bindVertexArray(this.emptyVao);
      gl.useProgram(this.fade.program);
      gl.uniform4f(this.fade.u.uFade, o.bg[0], o.bg[1], o.bg[2], 1 - o.persistence);
      drawFullscreen(gl);
    }
    if (count > 0) {
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.SRC_ALPHA, o.glow ? gl.ONE : gl.ONE_MINUS_SRC_ALPHA);
      gl.bindVertexArray(this.vao);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.buffer);
      if (count * 5 > this.capacity) {
        this.capacity = Math.max(count * 5, this.capacity * 2);
        gl.bufferData(gl.ARRAY_BUFFER, this.capacity * 4, gl.DYNAMIC_DRAW);
      }
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, data, 0, count * 5);
      gl.useProgram(this.points.program);
      gl.uniform2f(this.points.u.uView, target.width, target.height);
      gl.uniform1f(this.points.u.uSize, Math.max(2, o.size * o.dpr));
      const flat = new Float32Array(3 * MAX_TYPES);
      o.colors.slice(0, MAX_TYPES).forEach((c, i) => flat.set(c, 3 * i));
      gl.uniform3fv(this.points.u.uColors, flat);
      gl.uniform1f(this.points.u.uSpeedMode, o.speedMode ? 1 : 0);
      gl.uniform1f(this.points.u.uGlow, o.glow ? 1 : 0);
      gl.drawArrays(gl.POINTS, 0, count);
    }
    this.show();
  }

  show() {
    const { gl, target } = this;
    if (!target) return;
    bindTarget(gl, null, target.width, target.height);
    gl.disable(gl.BLEND);
    gl.bindVertexArray(this.emptyVao);
    gl.useProgram(this.present.program);
    bindTexture(gl, 0, target.tex);
    gl.uniform1i(this.present.u.uTex, 0);
    drawFullscreen(gl);
  }

  dispose() {
    const { gl } = this;
    deleteTarget(gl, this.target);
    gl.deleteProgram(this.points.program);
    gl.deleteProgram(this.fade.program);
    gl.deleteProgram(this.present.program);
    gl.deleteBuffer(this.buffer);
    gl.deleteVertexArray(this.vao);
    gl.deleteVertexArray(this.emptyVao);
  }
}
