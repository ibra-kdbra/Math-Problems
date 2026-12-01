/**
 * Small WebGL2 helpers shared by the fractal explorers: context creation, shader compilation,
 * a full-screen triangle and an adaptive render scale. No DOM access at module level.
 */

/** Vertex shader of a single triangle that covers the screen (no vertex buffer needed). */
export const FULLSCREEN_VS = `#version 300 es
void main() {
  vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}`;

export function getGL2(canvas: HTMLCanvasElement, attributes: WebGLContextAttributes = {}): WebGL2RenderingContext | null {
  try {
    return canvas.getContext('webgl2', { antialias: false, alpha: false, depth: false, stencil: false, powerPreference: 'high-performance', ...attributes });
  } catch {
    return null;
  }
}

export function compileShader(gl: WebGL2RenderingContext, type: number, source: string): WebGLShader {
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

export function linkProgram(gl: WebGL2RenderingContext, vertex: string, fragment: string): WebGLProgram {
  const vs = compileShader(gl, gl.VERTEX_SHADER, vertex);
  const fs = compileShader(gl, gl.FRAGMENT_SHADER, fragment);
  const program = gl.createProgram();
  if (!program) throw new Error('could not create a program');
  gl.attachShader(program, vs);
  gl.attachShader(program, fs);
  gl.linkProgram(program);
  gl.deleteShader(vs);
  gl.deleteShader(fs);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    const log = gl.getProgramInfoLog(program) ?? '';
    gl.deleteProgram(program);
    throw new Error(`program link failed: ${log}`);
  }
  return program;
}

/** Uniform locations by name, looked up once. */
export function uniformMap(gl: WebGL2RenderingContext, program: WebGLProgram, names: readonly string[]): Record<string, WebGLUniformLocation | null> {
  const map: Record<string, WebGLUniformLocation | null> = {};
  for (const name of names) map[name] = gl.getUniformLocation(program, name);
  return map;
}

/**
 * Keeps the frame time near a target by lowering the resolution while the picture is moving, and
 * raises it again once the picture has been still for `settleMs`. Cost is taken as proportional to the
 * pixel count, so the scale that meets a time budget is sqrt(budget / cost at scale 1). At rest the budget
 * is `restMs` (a still picture may take longer), so slow devices stay responsive and fast ones reach 1.
 */
export class AdaptiveScale {
  scale = 0.5;
  /** Smoothed estimate of the frame time at scale 1, in ms (null before the first measurement). */
  fullMs: number | null = null;
  private lastMove = 0;
  private restPending = true;
  constructor(
    public targetMs = 30,
    public minScale = 0.25,
    private step = 0.05,
    private settleMs = 160,
    public restMs = 250,
    public restMin = 0.5,
  ) {}

  /** Report how long a frame took when drawn at `atScale`. */
  measure(frameMs: number, atScale: number) {
    const estimate = Math.max(frameMs, 0.05) / (atScale * atScale);
    this.fullMs = this.fullMs === null ? estimate : this.fullMs + 0.4 * (estimate - this.fullMs);
  }

  private quantise(wanted: number, min: number) {
    return Math.min(1, Math.max(min, Math.round(Math.min(1, Math.max(min, wanted)) / this.step) * this.step));
  }

  /** The scale to draw the next frame at; call once per animation frame. Returns true when it changed. */
  retarget(moving: boolean, now: number): boolean {
    const before = this.scale;
    if (this.fullMs === null) return false;
    if (moving) {
      this.lastMove = now;
      this.restPending = true;
      const wanted = this.quantise(Math.sqrt(this.targetMs / this.fullMs), this.minScale);
      if (Math.abs(wanted - this.scale) >= this.step * 0.99) this.scale = wanted;
    } else if (this.restPending && now - this.lastMove >= this.settleMs) {
      // Once per rest: choosing again after every new measurement would redraw forever.
      this.restPending = false;
      this.scale = this.quantise(Math.sqrt(this.restMs / this.fullMs), this.restMin);
    }
    return this.scale !== before;
  }

  reset() {
    this.scale = 0.5;
    this.fullMs = null;
    this.restPending = true;
  }
}

/** Size of the backing store of a canvas from its CSS size, the device pixel ratio (capped) and a scale. */
export function backingSize(cssWidth: number, cssHeight: number, dpr: number, scale: number): { width: number; height: number } {
  return { width: Math.max(1, Math.round(cssWidth * dpr * scale)), height: Math.max(1, Math.round(cssHeight * dpr * scale)) };
}

/**
 * Measures how long the GPU takes for a frame without blocking the page: a fence is inserted after the
 * draw call and polled on later animation frames. While a frame is still pending (`busy`), callers should
 * not queue another one, which also paces the animation to what the device can do.
 */
export class FrameFence {
  private sync: WebGLSync | null = null;
  private started = 0;
  constructor(private gl: WebGL2RenderingContext) {}

  /** Call right after the draw call. */
  begin(now = performance.now()) {
    if (this.sync) this.gl.deleteSync(this.sync);
    this.sync = this.gl.fenceSync(this.gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    this.gl.flush();
    this.started = now;
  }

  /** The frame time in ms once the GPU has finished the pending frame (once per frame), else null. */
  poll(now = performance.now()): number | null {
    if (!this.sync) return null;
    const status = this.gl.clientWaitSync(this.sync, 0, 0);
    if (status === this.gl.TIMEOUT_EXPIRED) {
      // A device that never signals must not freeze the animation: give up on a frame after 8 s.
      if (now - this.started > 8000) {
        this.gl.deleteSync(this.sync);
        this.sync = null;
        return now - this.started;
      }
      return null;
    }
    this.gl.deleteSync(this.sync);
    this.sync = null;
    return now - this.started;
  }

  get busy(): boolean {
    return this.sync !== null;
  }
}
