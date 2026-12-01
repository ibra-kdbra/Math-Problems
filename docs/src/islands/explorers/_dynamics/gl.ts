/**
 * Small WebGL2 helpers shared by the dynamics explorers (programs, render targets, a full-screen
 * triangle). Nothing here touches `window` or `document` at module level.
 */

export const FULLSCREEN_VS = `#version 300 es
out vec2 vUv;
void main() {
  vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));
  vUv = p;
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}`;

export interface Program<U extends string> {
  program: WebGLProgram;
  u: Record<U, WebGLUniformLocation | null>;
}

function compile(gl: WebGL2RenderingContext, type: number, source: string): WebGLShader {
  const shader = gl.createShader(type);
  if (!shader) throw new Error('could not create a shader');
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    const log = gl.getShaderInfoLog(shader) ?? '';
    gl.deleteShader(shader);
    throw new Error(`shader compile failed: ${log}`);
  }
  return shader;
}

/** Compiles and links a program and looks up the named uniforms. Throws with the GL log on failure. */
export function makeProgram<U extends string>(gl: WebGL2RenderingContext, vs: string, fs: string, uniforms: readonly U[]): Program<U> {
  const program = gl.createProgram();
  if (!program) throw new Error('could not create a program');
  const v = compile(gl, gl.VERTEX_SHADER, vs);
  const f = compile(gl, gl.FRAGMENT_SHADER, fs);
  gl.attachShader(program, v);
  gl.attachShader(program, f);
  gl.linkProgram(program);
  gl.deleteShader(v);
  gl.deleteShader(f);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    const log = gl.getProgramInfoLog(program) ?? '';
    gl.deleteProgram(program);
    throw new Error(`program link failed: ${log}`);
  }
  const u = {} as Record<U, WebGLUniformLocation | null>;
  for (const name of uniforms) u[name] = gl.getUniformLocation(program, name);
  return { program, u };
}

export interface Target {
  tex: WebGLTexture;
  fbo: WebGLFramebuffer;
  width: number;
  height: number;
}

export type TargetFormat = 'rgba8' | 'rgba16f' | 'rgba32f' | 'r8';

const FORMATS: Record<TargetFormat, { internal: number; format: number; type: number }> = {
  rgba8: { internal: 0x8058, format: 0x1908, type: 0x1401 },
  rgba16f: { internal: 0x881a, format: 0x1908, type: 0x140b },
  rgba32f: { internal: 0x8814, format: 0x1908, type: 0x1406 },
  r8: { internal: 0x8229, format: 0x1903, type: 0x1401 },
};

export interface TextureOptions {
  filter?: 'nearest' | 'linear';
  wrap?: 'clamp' | 'repeat';
  data?: ArrayBufferView | null;
}

/** A texture of the given format; `data` (typed array matching the format) is uploaded as is. */
export function makeTexture(gl: WebGL2RenderingContext, width: number, height: number, kind: TargetFormat, { filter = 'nearest', wrap = 'clamp', data = null }: TextureOptions = {}): WebGLTexture {
  const tex = gl.createTexture();
  if (!tex) throw new Error('could not create a texture');
  const f = FORMATS[kind];
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
  gl.texImage2D(gl.TEXTURE_2D, 0, f.internal, width, height, 0, f.format, f.type, data);
  const mode = filter === 'linear' ? gl.LINEAR : gl.NEAREST;
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, mode);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, mode);
  const w = wrap === 'repeat' ? gl.REPEAT : gl.CLAMP_TO_EDGE;
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, w);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, w);
  return tex;
}

export function makeTarget(gl: WebGL2RenderingContext, width: number, height: number, kind: TargetFormat, options: Omit<TextureOptions, 'data'> = {}): Target {
  const tex = makeTexture(gl, width, height, kind, options);
  const fbo = gl.createFramebuffer();
  if (!fbo) throw new Error('could not create a framebuffer');
  gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
  const status = gl.checkFramebufferStatus(gl.FRAMEBUFFER);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  if (status !== gl.FRAMEBUFFER_COMPLETE) throw new Error(`framebuffer incomplete (0x${status.toString(16)})`);
  return { tex, fbo, width, height };
}

export function deleteTarget(gl: WebGL2RenderingContext, t: Target | null | undefined) {
  if (!t) return;
  gl.deleteTexture(t.tex);
  gl.deleteFramebuffer(t.fbo);
}

/** Binds a target (or the canvas for null, with the given size) and sets the viewport. */
export function bindTarget(gl: WebGL2RenderingContext, t: Target | null, width = 0, height = 0) {
  gl.bindFramebuffer(gl.FRAMEBUFFER, t ? t.fbo : null);
  gl.viewport(0, 0, t ? t.width : width, t ? t.height : height);
}

export function bindTexture(gl: WebGL2RenderingContext, unit: number, tex: WebGLTexture) {
  gl.activeTexture(gl.TEXTURE0 + unit);
  gl.bindTexture(gl.TEXTURE_2D, tex);
}

/** Draws a full-screen triangle with the bound program (vertex ids only; no buffers needed). */
export function drawFullscreen(gl: WebGL2RenderingContext) {
  gl.drawArrays(gl.TRIANGLES, 0, 3);
}

/** A WebGL2 context, or null when the browser has none. Opaque canvas, no depth or antialiasing. */
export function getGL2(canvas: HTMLCanvasElement, attributes: WebGLContextAttributes = {}): WebGL2RenderingContext | null {
  try {
    return canvas.getContext('webgl2', { antialias: false, depth: false, stencil: false, alpha: false, preserveDrawingBuffer: true, powerPreference: 'high-performance', ...attributes });
  } catch {
    return null;
  }
}

/** Whether rendering to float textures works (needed by the GPU simulations). */
export function hasFloatTargets(gl: WebGL2RenderingContext): boolean {
  return Boolean(gl.getExtension('EXT_color_buffer_float'));
}
