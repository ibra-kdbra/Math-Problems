/** WebGL2 points for the gravity swarm: one upload of the interleaved state per frame. */
import type { GLRenderer } from '../_dynamics/useGL2';
import { makeProgram, type Program } from '../_dynamics/gl';
import { WORLD } from './gravity';

const VS = `#version 300 es
layout(location = 0) in vec4 aState;
uniform vec2 uView;
uniform float uWorld;
uniform float uSize;
uniform float uSpeedMode;
uniform vec3 uInk;
uniform vec3 uSlow;
uniform vec3 uFast;
out vec3 vColor;
void main() {
  float s = min(uView.x, uView.y);
  vec2 p = (aState.xy / uWorld - 0.5) * s / uView * 2.0;
  gl_Position = vec4(p.x, -p.y, 0.0, 1.0);
  gl_PointSize = uSize;
  float speed = length(aState.zw);
  vColor = mix(uInk, mix(uSlow, uFast, smoothstep(0.0, 6.0, speed)), uSpeedMode);
}`;

const FS = `#version 300 es
precision mediump float;
in vec3 vColor;
uniform float uAlpha;
uniform float uRing;
out vec4 outColor;
void main() {
  float a = uAlpha;
  if (uRing > 0.5) {
    float d = length(gl_PointCoord - 0.5) * 2.0;
    a = smoothstep(0.55, 0.7, d) * (1.0 - smoothstep(0.88, 1.0, d));
    if (a <= 0.0) discard;
  }
  outColor = vec4(vColor * a, a);
}`;

export interface SwarmDraw {
  width: number;
  height: number;
  dpr: number;
  dotSize: number;
  alpha: number;
  glow: boolean;
  speedMode: boolean;
  ink: [number, number, number];
  slow: [number, number, number];
  fast: [number, number, number];
  marker: [number, number] | null;
}

export class SwarmRenderer implements GLRenderer {
  private gl: WebGL2RenderingContext;
  private prog: Program<'uView' | 'uWorld' | 'uSize' | 'uSpeedMode' | 'uInk' | 'uSlow' | 'uFast' | 'uAlpha' | 'uRing'>;
  private vao: WebGLVertexArrayObject;
  private markerVao: WebGLVertexArrayObject;
  private buffer: WebGLBuffer;
  private capacity = 0;

  constructor(gl: WebGL2RenderingContext) {
    this.gl = gl;
    this.prog = makeProgram(gl, VS, FS, ['uView', 'uWorld', 'uSize', 'uSpeedMode', 'uInk', 'uSlow', 'uFast', 'uAlpha', 'uRing']);
    const vao = gl.createVertexArray();
    const markerVao = gl.createVertexArray();
    const buffer = gl.createBuffer();
    if (!vao || !markerVao || !buffer) throw new Error('could not create buffers');
    this.vao = vao;
    this.markerVao = markerVao;
    this.buffer = buffer;
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 4, gl.FLOAT, false, 16, 0);
    gl.bindVertexArray(markerVao);
    gl.disableVertexAttribArray(0);
    gl.bindVertexArray(null);
  }

  draw(state: Float32Array, count: number, o: SwarmDraw) {
    const { gl, prog } = this;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.useProgram(prog.program);
    gl.uniform2f(prog.u.uView, gl.drawingBufferWidth, gl.drawingBufferHeight);
    gl.uniform1f(prog.u.uWorld, WORLD);
    gl.uniform1f(prog.u.uSpeedMode, o.speedMode ? 1 : 0);
    gl.uniform3f(prog.u.uInk, ...o.ink);
    gl.uniform3f(prog.u.uSlow, ...o.slow);
    gl.uniform3f(prog.u.uFast, ...o.fast);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, o.glow ? gl.ONE : gl.ONE_MINUS_SRC_ALPHA);
    // Particles
    gl.bindVertexArray(this.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buffer);
    if (count * 4 > this.capacity) {
      this.capacity = Math.max(count * 4, this.capacity * 2);
      gl.bufferData(gl.ARRAY_BUFFER, this.capacity * 4, gl.DYNAMIC_DRAW);
    }
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, state, 0, count * 4);
    gl.uniform1f(prog.u.uSize, Math.max(1, o.dotSize * o.dpr));
    gl.uniform1f(prog.u.uAlpha, o.alpha);
    gl.uniform1f(prog.u.uRing, 0);
    gl.drawArrays(gl.POINTS, 0, count);
    // The attractor as a ring
    if (o.marker) {
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      gl.bindVertexArray(this.markerVao);
      gl.vertexAttrib4f(0, o.marker[0], o.marker[1], 0, 0);
      gl.uniform1f(prog.u.uSize, 26 * o.dpr);
      gl.uniform1f(prog.u.uAlpha, 0.9);
      gl.uniform1f(prog.u.uRing, 1);
      gl.uniform1f(prog.u.uSpeedMode, 0);
      gl.drawArrays(gl.POINTS, 0, 1);
    }
  }

  dispose() {
    const { gl } = this;
    gl.deleteProgram(this.prog.program);
    gl.deleteBuffer(this.buffer);
    gl.deleteVertexArray(this.vao);
    gl.deleteVertexArray(this.markerVao);
  }
}
