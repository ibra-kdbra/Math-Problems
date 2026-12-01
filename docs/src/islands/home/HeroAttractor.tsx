/**
 * The live picture behind the home page headline: thousands of particles flowing along the Lorenz
 * system, drawn with WebGL2 as soft points that leave fading trails (additive glow on the dark
 * theme, ink on paper on the light one). rho drifts slowly so the attractor keeps changing shape,
 * and the view leans a little toward the pointer.
 *
 * Without JavaScript, without WebGL2 or until this island has loaded, the page shows the server
 * rendered poster behind it; with reduced motion the island draws one finished frame and waits for
 * the visitor to press Play. It pauses off screen and in a hidden tab (useAnimationLoop).
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { useAnimationLoop } from '../kit/hooks/useAnimationLoop';
import { useHiDPICanvas } from '../kit/hooks/useHiDPICanvas';
import { useReducedMotion } from '../kit/hooks/useReducedMotion';
import { useThemeColors } from '../kit/hooks/useThemeColors';
import { Icon } from '../kit/Icon';
import { ParticleCloud, rhoAt } from './attractor';
import styles from './hero.module.css';

const SPEC = { a: '--domain-1', b: '--domain-2', c: '--domain-7' } as const;

const VERTEX = `#version 300 es
in vec3 aPos;
uniform vec3 uRowX;
uniform vec3 uRowUp;
uniform vec3 uRowDepth;
uniform vec2 uCenter;
uniform vec2 uScale;
uniform float uPoint;
uniform vec3 uC1;
uniform vec3 uC2;
uniform vec3 uC3;
out vec3 vColor;
out float vShade;
void main() {
  vec3 p = aPos - vec3(0.0, 0.0, 25.0);
  float depth = dot(uRowDepth, p);
  float k = 150.0 / (150.0 + depth);
  gl_Position = vec4(uCenter + vec2(dot(uRowX, p), dot(uRowUp, p)) * uScale * k, 0.0, 1.0);
  gl_PointSize = uPoint * k;
  float wing = smoothstep(-3.0, 3.0, aPos.x);
  float high = clamp((aPos.z - 8.0) / 36.0, 0.0, 1.0);
  vColor = mix(mix(uC1, uC2, wing), uC3, 0.5 * high);
  vShade = clamp(k * k, 0.35, 1.3);
}`;

const FRAGMENT = `#version 300 es
precision mediump float;
in vec3 vColor;
in float vShade;
uniform float uAlpha;
out vec4 outColor;
void main() {
  float d = length(gl_PointCoord - 0.5) * 2.0;
  float a = (1.0 - smoothstep(0.0, 1.0, d)) * uAlpha * vShade;
  outColor = vec4(vColor * a, a);
}`;

const FADE_VERTEX = `#version 300 es
void main() {
  vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}`;

const FADE_FRAGMENT = `#version 300 es
precision mediump float;
uniform float uFade;
out vec4 outColor;
void main() { outColor = vec4(0.0, 0.0, 0.0, uFade); }`;

interface Gl {
  gl: WebGL2RenderingContext;
  draw: ProgramInfo;
  fade: ProgramInfo;
  buffer: WebGLBuffer;
  vao: WebGLVertexArrayObject;
  emptyVao: WebGLVertexArrayObject;
}

interface ProgramInfo {
  program: WebGLProgram;
  u: Record<string, WebGLUniformLocation | null>;
}

function compile(gl: WebGL2RenderingContext, vs: string, fs: string, uniforms: string[]): ProgramInfo | null {
  const make = (type: number, source: string) => {
    const shader = gl.createShader(type);
    if (!shader) return null;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    return gl.getShaderParameter(shader, gl.COMPILE_STATUS) ? shader : null;
  };
  const v = make(gl.VERTEX_SHADER, vs);
  const f = make(gl.FRAGMENT_SHADER, fs);
  const program = gl.createProgram();
  if (!v || !f || !program) return null;
  gl.attachShader(program, v);
  gl.attachShader(program, f);
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return null;
  gl.deleteShader(v);
  gl.deleteShader(f);
  const u: ProgramInfo['u'] = {};
  for (const name of uniforms) u[name] = gl.getUniformLocation(program, name);
  return { program, u };
}

function createGl(canvas: HTMLCanvasElement, capacity: number): Gl | null {
  const gl = canvas.getContext('webgl2', {
    alpha: true,
    premultipliedAlpha: true,
    antialias: false,
    depth: false,
    stencil: false,
    preserveDrawingBuffer: true,
    powerPreference: 'low-power',
  });
  if (!gl) return null;
  const draw = compile(gl, VERTEX, FRAGMENT, ['uRowX', 'uRowUp', 'uRowDepth', 'uCenter', 'uScale', 'uPoint', 'uC1', 'uC2', 'uC3', 'uAlpha']);
  const fade = compile(gl, FADE_VERTEX, FADE_FRAGMENT, ['uFade']);
  const buffer = gl.createBuffer();
  const vao = gl.createVertexArray();
  const emptyVao = gl.createVertexArray();
  if (!draw || !fade || !buffer || !vao || !emptyVao) return null;
  gl.bindVertexArray(vao);
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  gl.bufferData(gl.ARRAY_BUFFER, capacity * 12, gl.DYNAMIC_DRAW);
  const loc = gl.getAttribLocation(draw.program, 'aPos');
  gl.enableVertexAttribArray(loc);
  gl.vertexAttribPointer(loc, 3, gl.FLOAT, false, 0, 0);
  gl.bindVertexArray(null);
  gl.disable(gl.DEPTH_TEST);
  return { gl, draw, fade, buffer, vao, emptyVao };
}

/** Where the attractor sits: right of the headline on wide screens, below it on phones. */
function layout(width: number, height: number) {
  if (width >= 896) {
    const scale = Math.min((height * 0.86) / 60, (width * 0.5) / 50);
    return { scale, cx: width * 0.7, cy: height * 0.52 };
  }
  // The page keeps the bottom 20rem of the hero free for the picture.
  const region = Math.min(height * 0.5, 320);
  const scale = Math.min((width * 0.95) / 50, (region - 16) / 60);
  return { scale, cx: width * 0.5, cy: height - region / 2 - 8 };
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** Simulated time per frame at 60 fps (two midpoint steps of this size). */
const STEP = 0.0085;

export default function HeroAttractor() {
  const rootRef = useRef<HTMLDivElement | null>(null);
  const rhoRef = useRef<HTMLSpanElement | null>(null);
  const reduced = useReducedMotion();
  const [status, setStatus] = useState<'init' | 'live' | 'failed'>('init');
  const [playing, setPlaying] = useState(false);
  const playingRef = useRef(false);
  const glRef = useRef<Gl | null>(null);
  const cloudRef = useRef<ParticleCloud | null>(null);
  const active = useRef(0);
  const timeRef = useRef(0);
  const pointer = useRef({ x: 0, y: 0, tx: 0, ty: 0 });
  const slow = useRef({ ema: 1 / 60, frames: 0 });
  const redraw = useRef(true);

  const theme = useThemeColors(SPEC);
  const themeRef = useRef(theme);
  themeRef.current = theme;

  const { ref: canvasRef, metricsRef, metrics } = useHiDPICanvas({
    maxDpr: 1.5,
    onResize: () => {
      redraw.current = true;
    },
  });

  /** Advance the simulation by `dt` seconds of wall time and paint one frame. */
  const frame = useCallback(
    (dt: number, still = false) => {
      const g = glRef.current;
      const cloud = cloudRef.current;
      const m = metricsRef.current;
      const colors = themeRef.current;
      if (!g || !cloud || !m || m.width < 2 || !colors.ready) return;
      const { gl } = g;
      const dark = colors.scheme === 'dark';
      timeRef.current += dt;
      const t = timeRef.current;
      const rho = rhoAt(t);
      cloud.step(STEP * (dt * 60 > 3 ? 3 : dt * 60), rho, 2);

      const p = pointer.current;
      const ease = 1 - Math.exp(-dt * 3.2);
      p.x += (p.tx - p.x) * ease;
      p.y += (p.ty - p.y) * ease;
      const yaw = -0.78 + 0.3 * Math.sin(t * 0.11) + p.x * 0.45;
      const pitch = 0.34 + p.y * 0.22;
      const cy = Math.cos(yaw);
      const sy = Math.sin(yaw);
      const cp = Math.cos(pitch);
      const sp = Math.sin(pitch);
      const { scale, cx, cy: cyPx } = layout(m.width, m.height);

      gl.viewport(0, 0, m.pixelWidth, m.pixelHeight);
      gl.enable(gl.BLEND);

      // Fade the previous frame: every channel (and alpha) is multiplied by 1 - fade.
      gl.useProgram(g.fade.program);
      gl.blendFunc(gl.ZERO, gl.ONE_MINUS_SRC_ALPHA);
      gl.uniform1f(g.fade.u.uFade!, still ? 0.06 : 1 - Math.exp(-dt / 0.3));
      gl.bindVertexArray(g.emptyVao);
      gl.drawArrays(gl.TRIANGLES, 0, 3);

      // The particles.
      gl.useProgram(g.draw.program);
      gl.blendFunc(gl.ONE, dark ? gl.ONE : gl.ONE_MINUS_SRC_ALPHA);
      const u = g.draw.u;
      gl.uniform3f(u.uRowX!, cy, -sy, 0);
      gl.uniform3f(u.uRowUp!, -sp * sy, -sp * cy, cp);
      gl.uniform3f(u.uRowDepth!, cp * sy, cp * cy, sp);
      gl.uniform2f(u.uCenter!, (cx / m.width) * 2 - 1, 1 - (cyPx / m.height) * 2);
      gl.uniform2f(u.uScale!, (scale * 2) / m.width, (scale * 2) / m.height);
      gl.uniform1f(u.uPoint!, 2.3 * m.dpr);
      gl.uniform1f(u.uAlpha!, dark ? 0.55 : 0.85);
      const { a, b, c } = colors.colors;
      gl.uniform3f(u.uC1!, a.r / 255, a.g / 255, a.b / 255);
      gl.uniform3f(u.uC2!, b.r / 255, b.g / 255, b.b / 255);
      gl.uniform3f(u.uC3!, c.r / 255, c.g / 255, c.b / 255);
      gl.bindVertexArray(g.vao);
      gl.bindBuffer(gl.ARRAY_BUFFER, g.buffer);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, cloud.pos, 0, active.current * 3);
      gl.drawArrays(gl.POINTS, 0, active.current);

      if (rhoRef.current && (still || Math.floor(t * 4) !== Math.floor((t - dt) * 4))) {
        rhoRef.current.textContent = rho.toFixed(1);
      }
    },
    [metricsRef],
  );

  /** One finished picture, built by running the flow for about two seconds without waiting. */
  const paintStill = useCallback(() => {
    const g = glRef.current;
    if (!g) return;
    g.gl.clearColor(0, 0, 0, 0);
    g.gl.clear(g.gl.COLOR_BUFFER_BIT);
    for (let i = 0; i < 150; i++) frame(1 / 60, true);
  }, [frame]);

  // Create the GL context and the particles once.
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const narrow = window.innerWidth < 640;
    const count = narrow ? 3600 : 6400;
    const g = createGl(canvas, count);
    if (!g) {
      setStatus('failed');
      return;
    }
    glRef.current = g;
    const cloud = new ParticleCloud(count);
    cloud.step(STEP, rhoAt(0), 260);
    cloudRef.current = cloud;
    active.current = count;
    const lost = (e: Event) => {
      e.preventDefault();
      setStatus('failed');
    };
    canvas.addEventListener('webglcontextlost', lost);
    setStatus('live');
    return () => {
      canvas.removeEventListener('webglcontextlost', lost);
      g.gl.getExtension('WEBGL_lose_context')?.loseContext();
      glRef.current = null;
    };
  }, [canvasRef]);

  // Start playing unless the visitor prefers reduced motion; follow later changes of that setting.
  useEffect(() => {
    if (status !== 'live') return;
    playingRef.current = !reduced;
    setPlaying(!reduced);
  }, [status, reduced]);

  // After a resize or a theme switch: a finished frame when nothing is animating, a clean canvas
  // (the trails rebuild within a second) when the animation runs.
  useEffect(() => {
    if (status !== 'live' || !theme.ready) return;
    const id = requestAnimationFrame(() => {
      if (playingRef.current) {
        redraw.current = true;
      } else {
        redraw.current = false;
        paintStill();
      }
    });
    return () => cancelAnimationFrame(id);
  }, [status, theme.scheme, theme.ready, metrics.pixelWidth, metrics.pixelHeight, paintStill]);

  useAnimationLoop(
    ({ dt }) => {
      if (redraw.current) {
        redraw.current = false;
        const g = glRef.current;
        if (g) {
          g.gl.clearColor(0, 0, 0, 0);
          g.gl.clear(g.gl.COLOR_BUFFER_BIT);
        }
      }
      // Shed particles when frames take too long (slow GPUs, large screens).
      const s = slow.current;
      s.ema += (dt - s.ema) * 0.05;
      if (++s.frames > 90 && s.ema > 0.026 && active.current > 1500) {
        active.current = Math.floor(active.current * 0.75);
        s.frames = 0;
      }
      frame(dt);
    },
    { running: status === 'live' && playing, target: rootRef },
  );

  // Lean toward the pointer (any pointer type; a finger drags the view a little).
  useEffect(() => {
    const root = rootRef.current;
    if (!root || status !== 'live') return;
    const move = (e: PointerEvent) => {
      const rect = root.getBoundingClientRect();
      if (rect.width < 1 || e.clientY < rect.top - 80 || e.clientY > rect.bottom + 80) return;
      pointer.current.tx = clamp(((e.clientX - rect.left) / rect.width) * 2 - 1, -1, 1);
      pointer.current.ty = clamp(((e.clientY - rect.top) / rect.height) * 2 - 1, -1, 1);
    };
    const leave = () => {
      pointer.current.tx = 0;
      pointer.current.ty = 0;
    };
    window.addEventListener('pointermove', move, { passive: true });
    document.documentElement.addEventListener('pointerleave', leave);
    return () => {
      window.removeEventListener('pointermove', move);
      document.documentElement.removeEventListener('pointerleave', leave);
    };
  }, [status]);

  const toggle = () => {
    const next = !playingRef.current;
    playingRef.current = next;
    setPlaying(next);
  };

  return (
    <div ref={rootRef} className={styles.root} data-hero-state={status === 'live' ? (playing ? 'live' : 'still') : status} data-hero-island>
      <canvas ref={canvasRef} className={styles.canvas} aria-hidden="true" />
      {status === 'live' && (
        <div className={styles.controls}>
          <span className={styles.caption} aria-hidden="true">
            Lorenz system, ρ = <span ref={rhoRef}>28.0</span>
          </span>
          <button type="button" className={styles.toggle} onClick={toggle} aria-label={playing ? 'Pause the background animation' : 'Play the background animation'}>
            <Icon name={playing ? 'pause' : 'play'} size={16} />
          </button>
        </div>
      )}
    </div>
  );
}
