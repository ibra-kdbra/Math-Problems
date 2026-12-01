/**
 * The physarum model on the GPU (WebGL2): agent state (x, y, dx, dy) lives in a float texture that is
 * updated by a fragment shader (sense, steer, move); the deposit is a pass of additive points into a
 * half-float trail texture with one channel per species; diffusion is a separable box filter with
 * wrap-around, multiplied by each species' decay. The same steps as sim/world.go and CpuWorld.
 */
import { mulberry32 } from '../_dynamics/rng';
import { bindTarget, bindTexture, deleteTarget, drawFullscreen, FULLSCREEN_VS, makeProgram, makeTarget, makeTexture, type Program, type Target } from '../_dynamics/gl';
import type { GLRenderer } from '../_dynamics/useGL2';
import { FILMIC_EXPOSURE, MAX_SPECIES, TONES, senseWeights, steadyMean, speciesRange, type Model, type Rgb, type ToneId } from './physarum';

const PRECISION = 'precision highp float;\nprecision highp int;\nprecision highp sampler2D;\n';

const AGENT_FS = `#version 300 es
${PRECISION}
uniform sampler2D uAgents;
uniform sampler2D uTrail;
uniform float uSide;
uniform int uAS;
uniform int uK;
uniform uint uFrame;
uniform uint uSeed;
uniform vec4 uRot[${MAX_SPECIES}];
uniform vec4 uMove[${MAX_SPECIES}];
uniform vec4 uW[${MAX_SPECIES}];
out vec4 outColor;

uint pcg(uint v) {
  uint state = v * 747796405u + 2891336453u;
  uint word = ((state >> ((state >> 28u) + 4u)) ^ state) * 277803737u;
  return (word >> 22u) ^ word;
}

float sense(vec4 w, vec2 p) {
  vec2 q = p - uSide * floor(p / uSide);
  ivec2 c = min(ivec2(q), ivec2(int(uSide) - 1));
  return dot(w, texelFetch(uTrail, c, 0));
}

void main() {
  ivec2 tc = ivec2(gl_FragCoord.xy);
  int idx = tc.y * uAS + tc.x;
  int n = uAS * uAS;
  vec4 a = texelFetch(uAgents, tc, 0);
  int s = clamp(((idx + 1) * uK + n - 1) / n - 1, 0, uK - 1);
  vec4 rot = uRot[s];
  vec4 mv = uMove[s];
  vec2 d = a.zw;
  vec2 lft = vec2(d.x * rot.x - d.y * rot.y, d.x * rot.y + d.y * rot.x);
  vec2 rgt = vec2(d.x * rot.x + d.y * rot.y, -d.x * rot.y + d.y * rot.x);
  float front = sense(uW[s], a.xy + mv.x * d);
  float left = sense(uW[s], a.xy + mv.x * lft);
  float right = sense(uW[s], a.xy + mv.x * rgt);
  int turn = 0;
  if (front > left && front > right) {
    turn = 0;
  } else if (front < left && front < right) {
    uint h = pcg(uint(idx) * 9781u + uFrame * 6271u + uSeed);
    turn = ((h & 1u) == 1u) ? 1 : -1;
  } else if (left > right) {
    turn = 1;
  } else if (right > left) {
    turn = -1;
  }
  if (turn == 1) d = vec2(d.x * rot.z - d.y * rot.w, d.x * rot.w + d.y * rot.z);
  else if (turn == -1) d = vec2(d.x * rot.z + d.y * rot.w, -d.x * rot.w + d.y * rot.z);
  d *= 1.5 - 0.5 * dot(d, d);
  vec2 p = a.xy + mv.y * d;
  p = p - uSide * floor(p / uSide);
  p = min(p, vec2(uSide - 0.001));
  outColor = vec4(p, d);
}`;

const DEPOSIT_VS = `#version 300 es
${PRECISION}
uniform sampler2D uAgents;
uniform float uSide;
uniform int uAS;
uniform int uK;
flat out vec4 vMask;
void main() {
  int id = gl_VertexID;
  int n = uAS * uAS;
  vec4 a = texelFetch(uAgents, ivec2(id % uAS, id / uAS), 0);
  int s = clamp(((id + 1) * uK + n - 1) / n - 1, 0, uK - 1);
  vMask = vec4(float(s == 0), float(s == 1), float(s == 2), float(s == 3));
  vec2 cell = floor(a.xy) + 0.5;
  gl_Position = vec4(cell / uSide * 2.0 - 1.0, 0.0, 1.0);
  gl_PointSize = 1.0;
}`;

const DEPOSIT_FS = `#version 300 es
precision mediump float;
flat in vec4 vMask;
out vec4 outColor;
void main() { outColor = vMask; }`;

const BLUR_FS = `#version 300 es
${PRECISION}
uniform sampler2D uSrc;
uniform ivec2 uDir;
uniform int uR;
uniform ivec2 uSize;
uniform vec4 uMul;
out vec4 outColor;
void main() {
  ivec2 c = ivec2(gl_FragCoord.xy);
  vec4 sum = vec4(0.0);
  for (int d = -uR; d <= uR; d++) {
    ivec2 q = c + d * uDir;
    q = ivec2((q.x + uSize.x) % uSize.x, (q.y + uSize.y) % uSize.y);
    sum += texelFetch(uSrc, q, 0);
  }
  outColor = sum / float(2 * uR + 1) * uMul;
}`;

const PAINT_VS = `#version 300 es
uniform vec2 uCenter;
uniform float uSide;
uniform float uSize;
void main() {
  gl_Position = vec4(uCenter / uSide * 2.0 - 1.0, 0.0, 1.0);
  gl_PointSize = uSize;
}`;

const PAINT_FS = `#version 300 es
precision mediump float;
uniform vec4 uAmount;
out vec4 outColor;
void main() {
  float d = length(gl_PointCoord - 0.5) * 2.0;
  float f = (1.0 - smoothstep(0.0, 1.0, d));
  outColor = uAmount * f;
}`;

const RENDER_FS = `#version 300 es
${PRECISION}
in vec2 vUv;
uniform sampler2D uTrail;
uniform vec4 uScale;
uniform vec4 uLo;
uniform vec3 uColors[${MAX_SPECIES}];
uniform vec3 uBg;
uniform int uTone;
uniform int uK;
out vec4 outColor;
float curve(float x) {
  x = clamp(x, 0.0, 1.0);
  if (uTone == 1 || uTone == 4) return x;
  if (uTone == 2) return x * x * (3.0 - 2.0 * x);
  if (uTone == 3) return log(1.0 + 8.0 * x) / log(9.0);
  return pow(x, 0.7);
}
vec3 filmic(vec3 v) {
  v = max(v, vec3(0.0));
  return min((v * (2.51 * v + 0.03)) / (v * (2.43 * v + 0.59) + 0.14), vec3(1.0));
}
void main() {
  vec4 t = (texture(uTrail, vUv) - uLo) * uScale;
  vec3 c = uBg;
  for (int s = 0; s < ${MAX_SPECIES}; s++) {
    if (s >= uK) break;
    c += curve(t[s]) * (uColors[s] - uBg);
  }
  if (uTone == 4) c = filmic(${FILMIC_EXPOSURE.toFixed(2)} * c);
  outColor = vec4(clamp(c, 0.0, 1.0), 1.0);
}`;

const COMPOSE_FS = `#version 300 es
precision highp float;
in vec2 vUv;
uniform sampler2D uScene;
uniform sampler2D uGlow;
uniform float uStrength;
out vec4 outColor;
void main() {
  vec3 c = texture(uScene, vUv).rgb + uStrength * texture(uGlow, vUv).rgb;
  outColor = vec4(min(c, vec3(1.0)), 1.0);
}`;

export interface Style {
  colors: Rgb[];
  background: Rgb;
  tone: ToneId;
  /** Multiplies the brightness range: 1 maps four times the steady-state mean to full brightness. */
  level: number;
  /** Use the 0.5th and 99.5th percentiles of each trail as black and white (see autoLevel). */
  auto: boolean;
  glow: number;
}

type AgentUniforms = 'uAgents' | 'uTrail' | 'uSide' | 'uAS' | 'uK' | 'uFrame' | 'uSeed' | 'uRot' | 'uMove' | 'uW';

export class PhysarumGPU implements GLRenderer {
  private gl: WebGL2RenderingContext;
  private agentProg: Program<AgentUniforms>;
  private depositProg: Program<'uAgents' | 'uSide' | 'uAS' | 'uK'>;
  private blurProg: Program<'uSrc' | 'uDir' | 'uR' | 'uSize' | 'uMul'>;
  private paintProg: Program<'uCenter' | 'uSide' | 'uSize' | 'uAmount'>;
  private renderProg: Program<'uTrail' | 'uScale' | 'uLo' | 'uColors' | 'uBg' | 'uTone' | 'uK'>;
  private composeProg: Program<'uScene' | 'uGlow' | 'uStrength'>;
  private emptyVao: WebGLVertexArrayObject;
  private agents: [Target, Target] | null = null;
  private trail: [Target, Target] | null = null;
  private scene: Target | null = null;
  private blurA: Target | null = null;
  private blurB: Target | null = null;
  model: Model | null = null;
  private frame = 0;
  private seed = 0;
  private as = 0;
  private flip = 0;
  private scale = new Float32Array(MAX_SPECIES);
  private lo = new Float32Array(MAX_SPECIES);
  private autoLo = new Float32Array(MAX_SPECIES);
  private autoScale = new Float32Array(MAX_SPECIES);
  private hasAuto = false;
  private weights = new Float32Array(MAX_SPECIES * 4);
  private rot = new Float32Array(MAX_SPECIES * 4);
  private move = new Float32Array(MAX_SPECIES * 4);
  private means: number[] = [];

  constructor(gl: WebGL2RenderingContext) {
    if (!gl.getExtension('EXT_color_buffer_float')) throw new Error('rendering to float textures is not supported');
    this.gl = gl;
    this.agentProg = makeProgram(gl, FULLSCREEN_VS, AGENT_FS, ['uAgents', 'uTrail', 'uSide', 'uAS', 'uK', 'uFrame', 'uSeed', 'uRot', 'uMove', 'uW']);
    this.depositProg = makeProgram(gl, DEPOSIT_VS, DEPOSIT_FS, ['uAgents', 'uSide', 'uAS', 'uK']);
    this.blurProg = makeProgram(gl, FULLSCREEN_VS, BLUR_FS, ['uSrc', 'uDir', 'uR', 'uSize', 'uMul']);
    this.paintProg = makeProgram(gl, PAINT_VS, PAINT_FS, ['uCenter', 'uSide', 'uSize', 'uAmount']);
    this.renderProg = makeProgram(gl, FULLSCREEN_VS, RENDER_FS, ['uTrail', 'uScale', 'uLo', 'uColors', 'uBg', 'uTone', 'uK']);
    this.composeProg = makeProgram(gl, FULLSCREEN_VS, COMPOSE_FS, ['uScene', 'uGlow', 'uStrength']);
    const vao = gl.createVertexArray();
    if (!vao) throw new Error('could not create a vertex array');
    this.emptyVao = vao;
  }

  /** Agent count of a model: the agent texture is square, so this is the largest square not above the request. */
  static agentSide(agents: number): number {
    return Math.max(2, Math.floor(Math.sqrt(agents)));
  }

  /** Creates the textures for a model and places the agents (clears the trails). */
  load(model: Model) {
    const { gl } = this;
    this.release();
    const as = PhysarumGPU.agentSide(model.agents);
    const n = as * as;
    this.model = { ...model, agents: n };
    this.as = as;
    this.seed = (model.seed * 2654435761) >>> 0;
    this.frame = 0;
    const side = model.side;
    const data = new Float32Array(n * 4);
    const rand = mulberry32(model.seed);
    const r = 0.35 * side;
    for (let i = 0; i < n; i++) {
      let x: number;
      let y: number;
      if (model.start === 'uniform') {
        x = side * rand();
        y = side * rand();
      } else {
        const rad = model.start === 'disc' ? r * Math.sqrt(rand()) : r * (0.9 + 0.1 * rand());
        const a = 2 * Math.PI * rand();
        x = side / 2 + rad * Math.cos(a);
        y = side / 2 + rad * Math.sin(a);
      }
      const h = 2 * Math.PI * rand();
      data[4 * i] = Math.min(side - 0.001, Math.max(0, x - side * Math.floor(x / side)));
      data[4 * i + 1] = Math.min(side - 0.001, Math.max(0, y - side * Math.floor(y / side)));
      data[4 * i + 2] = Math.cos(h);
      data[4 * i + 3] = Math.sin(h);
    }
    const mkAgents = (init: boolean): Target => {
      const tex = makeTexture(gl, as, as, 'rgba32f', { data: init ? data : null });
      const fbo = gl.createFramebuffer()!;
      gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      return { tex, fbo, width: as, height: as };
    };
    this.agents = [mkAgents(true), mkAgents(false)];
    this.trail = [makeTarget(gl, side, side, 'rgba16f', { filter: 'linear', wrap: 'repeat' }), makeTarget(gl, side, side, 'rgba16f', { filter: 'linear', wrap: 'repeat' })];
    this.clearTrails();
    this.flip = 0;

    const k = model.species.length;
    const w = senseWeights({ ...model, agents: n });
    this.weights.fill(0);
    for (let i = 0; i < k; i++) for (let j = 0; j < k; j++) this.weights[4 * i + j] = w[i * k + j]!;
    this.means = [];
    for (let s = 0; s < MAX_SPECIES; s++) {
      if (s < k) {
        const [lo, hi] = speciesRange(s, k, n);
        const sp = model.species[s]!;
        const mean = steadyMean(sp.decay, hi - lo, side * side);
        this.means.push(mean);
        this.rot.set([Math.cos((sp.senseAngle * Math.PI) / 180), Math.sin((sp.senseAngle * Math.PI) / 180), Math.cos((sp.turnAngle * Math.PI) / 180), Math.sin((sp.turnAngle * Math.PI) / 180)], 4 * s);
        this.move.set([sp.senseReach, sp.speed, 0, 0], 4 * s);
      }
    }
  }

  /** Mean steady-state trail of species s (the unit the brightness is measured in). */
  mean(s: number): number {
    return this.means[s] ?? 1;
  }

  clearTrails() {
    const { gl, trail } = this;
    if (!trail) return;
    for (const t of trail) {
      bindTarget(gl, t);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
    }
  }

  /** Changes the model's species parameters and coupling without moving the agents. */
  updateRules(model: Model) {
    if (!this.model) return;
    const n = this.model.agents;
    const k = model.species.length;
    this.model = { ...model, agents: n, seed: this.model.seed };
    const w = senseWeights(this.model);
    this.weights.fill(0);
    for (let i = 0; i < k; i++) for (let j = 0; j < k; j++) this.weights[4 * i + j] = w[i * k + j]!;
    this.means = [];
    for (let s = 0; s < k; s++) {
      const [lo, hi] = speciesRange(s, k, n);
      const sp = model.species[s]!;
      this.means.push(steadyMean(sp.decay, hi - lo, model.side * model.side));
      this.rot.set([Math.cos((sp.senseAngle * Math.PI) / 180), Math.sin((sp.senseAngle * Math.PI) / 180), Math.cos((sp.turnAngle * Math.PI) / 180), Math.sin((sp.turnAngle * Math.PI) / 180)], 4 * s);
      this.move.set([sp.senseReach, sp.speed, 0, 0], 4 * s);
    }
  }

  /** Advances the model by `count` time steps. */
  step(count = 1) {
    const { gl, agents, trail, model } = this;
    if (!agents || !trail || !model) return;
    const side = model.side;
    const k = model.species.length;
    gl.disable(gl.BLEND);
    gl.bindVertexArray(this.emptyVao);
    for (let it = 0; it < count; it++) {
      const src = agents[this.flip]!;
      const dst = agents[1 - this.flip]!;
      // 1. sense, steer, move
      bindTarget(gl, dst);
      gl.useProgram(this.agentProg.program);
      const u = this.agentProg.u;
      bindTexture(gl, 0, src.tex);
      bindTexture(gl, 1, trail[0].tex);
      gl.uniform1i(u.uAgents, 0);
      gl.uniform1i(u.uTrail, 1);
      gl.uniform1f(u.uSide, side);
      gl.uniform1i(u.uAS, this.as);
      gl.uniform1i(u.uK, k);
      gl.uniform1ui(u.uFrame, this.frame++ >>> 0);
      gl.uniform1ui(u.uSeed, this.seed);
      gl.uniform4fv(u.uRot, this.rot);
      gl.uniform4fv(u.uMove, this.move);
      gl.uniform4fv(u.uW, this.weights);
      drawFullscreen(gl);
      this.flip = 1 - this.flip;
      // 2. deposit one unit per agent into the trail
      bindTarget(gl, trail[0]);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE);
      gl.useProgram(this.depositProg.program);
      bindTexture(gl, 0, dst.tex);
      gl.uniform1i(this.depositProg.u.uAgents, 0);
      gl.uniform1f(this.depositProg.u.uSide, side);
      gl.uniform1i(this.depositProg.u.uAS, this.as);
      gl.uniform1i(this.depositProg.u.uK, k);
      gl.drawArrays(gl.POINTS, 0, this.as * this.as);
      gl.disable(gl.BLEND);
      // 3. diffuse (box filter, wrap-around) and decay
      const decay: number[] = [1, 1, 1, 1];
      for (let s = 0; s < k; s++) decay[s] = model.species[s]!.decay;
      const passes = Math.max(1, model.blurPasses);
      for (let pass = 0; pass < passes; pass++) {
        this.blur(trail[0], trail[1], 1, 0, [1, 1, 1, 1]);
        this.blur(trail[1], trail[0], 0, 1, pass === passes - 1 ? (decay as [number, number, number, number]) : [1, 1, 1, 1]);
      }
    }
  }

  private blur(src: Target, dst: Target, dx: number, dy: number, mul: [number, number, number, number]) {
    const { gl } = this;
    bindTarget(gl, dst);
    gl.useProgram(this.blurProg.program);
    bindTexture(gl, 0, src.tex);
    gl.uniform1i(this.blurProg.u.uSrc, 0);
    gl.uniform2i(this.blurProg.u.uDir, dx, dy);
    gl.uniform1i(this.blurProg.u.uR, this.model!.blurRadius);
    gl.uniform2i(this.blurProg.u.uSize, src.width, src.height);
    gl.uniform4f(this.blurProg.u.uMul, mul[0], mul[1], mul[2], mul[3]);
    drawFullscreen(gl);
  }

  /** Adds (or removes) trail of one species in a soft disc at a position in cells. */
  paint(x: number, y: number, radius: number, species: number, amountInMeans: number, erase: boolean) {
    const { gl, trail, model } = this;
    if (!trail || !model) return;
    bindTarget(gl, trail[0]);
    gl.enable(gl.BLEND);
    gl.useProgram(this.paintProg.program);
    gl.bindVertexArray(this.emptyVao);
    gl.uniform2f(this.paintProg.u.uCenter, x, y);
    gl.uniform1f(this.paintProg.u.uSide, model.side);
    gl.uniform1f(this.paintProg.u.uSize, Math.max(2, radius * 2));
    if (erase) {
      gl.blendFuncSeparate(gl.ZERO, gl.ONE_MINUS_SRC_COLOR, gl.ZERO, gl.ONE_MINUS_SRC_ALPHA);
      gl.uniform4f(this.paintProg.u.uAmount, 0.35, 0.35, 0.35, 0.35);
    } else {
      gl.blendFunc(gl.ONE, gl.ONE);
      const a = amountInMeans * this.mean(species);
      const v: number[] = [0, 0, 0, 0];
      v[species] = a;
      gl.uniform4f(this.paintProg.u.uAmount, v[0]!, v[1]!, v[2]!, v[3]!);
    }
    gl.drawArrays(gl.POINTS, 0, 1);
    gl.disable(gl.BLEND);
  }

  /** Draws the trails to the canvas (width x height device pixels). */
  render(width: number, height: number, style: Style) {
    const { gl, trail, model } = this;
    if (!trail || !model) return;
    const k = model.species.length;
    for (let s = 0; s < MAX_SPECIES; s++) {
      if (style.auto && this.hasAuto) {
        this.lo[s] = this.autoLo[s]!;
        this.scale[s] = s < k ? style.level * this.autoScale[s]! : 0;
      } else {
        this.lo[s] = 0;
        this.scale[s] = s < k ? style.level / (4 * this.mean(s)) : 0;
      }
    }
    const colors = new Float32Array(3 * MAX_SPECIES);
    style.colors.slice(0, MAX_SPECIES).forEach((c, i) => colors.set(c, 3 * i));
    gl.disable(gl.BLEND);
    gl.bindVertexArray(this.emptyVao);
    const glow = style.glow > 0.001;
    if (glow) this.ensureScene(width, height);
    bindTarget(gl, glow ? this.scene : null, width, height);
    gl.useProgram(this.renderProg.program);
    bindTexture(gl, 0, trail[0].tex);
    const u = this.renderProg.u;
    gl.uniform1i(u.uTrail, 0);
    gl.uniform4fv(u.uScale, this.scale);
    gl.uniform4fv(u.uLo, this.lo);
    gl.uniform3fv(u.uColors, colors);
    gl.uniform3f(u.uBg, style.background[0], style.background[1], style.background[2]);
    gl.uniform1i(u.uTone, TONES.indexOf(style.tone));
    gl.uniform1i(u.uK, k);
    drawFullscreen(gl);
    if (glow && this.scene && this.blurA && this.blurB) {
      const R = Math.max(2, Math.round(Math.min(width, height) / 64));
      this.blurImage(this.scene, this.blurA, 1, 0, R);
      this.blurImage(this.blurA, this.blurB, 0, 1, R);
      this.blurImage(this.blurB, this.blurA, 1, 0, R);
      this.blurImage(this.blurA, this.blurB, 0, 1, R);
      bindTarget(gl, null, width, height);
      gl.useProgram(this.composeProg.program);
      bindTexture(gl, 0, this.scene.tex);
      bindTexture(gl, 1, this.blurB.tex);
      gl.uniform1i(this.composeProg.u.uScene, 0);
      gl.uniform1i(this.composeProg.u.uGlow, 1);
      gl.uniform1f(this.composeProg.u.uStrength, style.glow);
      drawFullscreen(gl);
    }
  }

  private ensureScene(width: number, height: number) {
    const { gl } = this;
    if (this.scene && this.scene.width === width && this.scene.height === height) return;
    deleteTarget(gl, this.scene);
    deleteTarget(gl, this.blurA);
    deleteTarget(gl, this.blurB);
    this.scene = makeTarget(gl, width, height, 'rgba8', { filter: 'linear' });
    this.blurA = makeTarget(gl, width, height, 'rgba8', { filter: 'linear' });
    this.blurB = makeTarget(gl, width, height, 'rgba8', { filter: 'linear' });
  }

  private blurImage(src: Target, dst: Target, dx: number, dy: number, radius: number) {
    const { gl } = this;
    bindTarget(gl, dst);
    gl.useProgram(this.blurProg.program);
    bindTexture(gl, 0, src.tex);
    gl.uniform1i(this.blurProg.u.uSrc, 0);
    gl.uniform2i(this.blurProg.u.uDir, dx, dy);
    gl.uniform1i(this.blurProg.u.uR, radius);
    gl.uniform2i(this.blurProg.u.uSize, src.width, src.height);
    gl.uniform4f(this.blurProg.u.uMul, 1, 1, 1, 1);
    drawFullscreen(gl);
  }

  /**
   * Sets black and white of every species from its trail map: the 0.5th and 99.5th percentiles, as the
   * project's auto-level, smoothed over time. Reads the trail back from the GPU, so call it rarely.
   */
  autoLevel() {
    const { gl, trail, model } = this;
    if (!trail || !model) return;
    const side = model.side;
    const n = side * side;
    const buf = new Float32Array(n * 4);
    gl.bindFramebuffer(gl.FRAMEBUFFER, trail[0].fbo);
    gl.readPixels(0, 0, side, side, gl.RGBA, gl.FLOAT, buf);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    const plane = new Float32Array(n);
    for (let s = 0; s < model.species.length; s++) {
      for (let i = 0; i < n; i++) plane[i] = buf[4 * i + s]!;
      plane.sort();
      const lo = plane[Math.floor(0.005 * (n - 1))]!;
      let hi = plane[Math.ceil(0.995 * (n - 1))]!;
      if (!(hi - lo > 1e-4)) hi = lo + this.mean(s);
      const scale = 1 / (hi - lo);
      const ratio = scale / (this.autoScale[s]! || scale);
      const blend = this.hasAuto && ratio < 3 && ratio > 1 / 3 ? 0.5 : 1;
      this.autoLo[s] = this.autoLo[s]! + (lo - this.autoLo[s]!) * blend;
      this.autoScale[s] = this.autoScale[s]! + (scale - this.autoScale[s]!) * blend;
    }
    this.hasAuto = true;
  }

  /** Total trail of every species, read back from the GPU (for the readouts; slow, call rarely). */
  readTotals(): number[] {
    const { gl, trail, model } = this;
    if (!trail || !model) return [];
    const side = model.side;
    const buf = new Float32Array(side * side * 4);
    gl.bindFramebuffer(gl.FRAMEBUFFER, trail[0].fbo);
    gl.readPixels(0, 0, side, side, gl.RGBA, gl.FLOAT, buf);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    const totals = [0, 0, 0, 0];
    for (let i = 0; i < buf.length; i += 4) for (let s = 0; s < 4; s++) totals[s]! += buf[i + s]!;
    return totals.slice(0, model.species.length);
  }

  private release() {
    const { gl } = this;
    if (this.agents) for (const t of this.agents) deleteTarget(gl, t);
    if (this.trail) for (const t of this.trail) deleteTarget(gl, t);
    this.agents = null;
    this.trail = null;
  }

  dispose() {
    const { gl } = this;
    this.release();
    deleteTarget(gl, this.scene);
    deleteTarget(gl, this.blurA);
    deleteTarget(gl, this.blurB);
    for (const p of [this.agentProg, this.depositProg, this.blurProg, this.paintProg, this.renderProg, this.composeProg]) gl.deleteProgram(p.program);
    gl.deleteVertexArray(this.emptyVao);
  }
}
