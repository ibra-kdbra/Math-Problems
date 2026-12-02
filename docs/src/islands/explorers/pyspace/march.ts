/**
 * WebGL2 ray marcher for a compiled PySpace scene: sphere tracing with the distance estimate, a
 * tetrahedron-sampled normal, soft shadows from the smallest angular gap on the way to the light, ambient
 * occlusion from the step count and from five distance samples along the normal, fog, tone mapping. The
 * shader follows pyspace/shaders/raymarch.frag.
 */
import { FULLSCREEN_VS, FrameFence, getGL2, linkProgram, uniformMap } from '../_gl/gl';
import { compileScene, type Scene, type Vec3 } from './scene';

const HELPERS = `
float sd_box(vec3 q, vec3 h) {
  vec3 e = abs(q) - h;
  return length(max(e, 0.0)) + min(max(e.x, max(e.y, e.z)), 0.0);
}
float sd_tetrahedron(vec3 q, float r) {
  float m = max(max(-q.x - q.y - q.z, -q.x + q.y + q.z), max(q.x - q.y + q.z, q.x + q.y - q.z));
  return (m - r) / sqrt(3.0);
}
`;

const TEMPLATE = `#version 300 es
precision highp float;
precision highp int;

uniform vec2 uRes;
uniform vec3 uEye;
uniform mat3 uCam;          // columns: right, up, back
uniform float uTanHalf;     // tan(fov / 2), across the shorter side of the picture
uniform float uShift;       // moves the picture up by this fraction of the height (room for the floating transport)
uniform int uMaxSteps;
uniform float uDetail;      // hit threshold far away, in pixel footprints
uniform float uMinDist;
uniform float uMaxDist;
uniform float uStepScale;
uniform int uSamples;
uniform float uShadows;     // penumbra sharpness, 0 = off
uniform float uContact;     // contact shadows strength, 0 = off
uniform float uContactRadius;
uniform float uOcclusion;   // occlusion from the step count
uniform float uFog;
uniform int uTone;          // 0 clamp, 1 Reinhard, 2 ACES
uniform vec3 uLight;
uniform int uIter;
uniform float uLive;
out vec4 outColor;

const vec3 BACKGROUND = vec3(0.55, 0.7, 0.9);
const vec3 ZENITH = vec3(0.25, 0.45, 0.8);
const vec3 LIGHT_COLOUR = vec3(1.0, 0.95, 0.85);
const float AMBIENT = 0.3;
const float SPECULAR = 0.25;
const float SHININESS = 40.0;

@HELPERS
@SCENE

float g_slope;
float threshold(float t) { return max(uMinDist, uDetail * g_slope * t); }

float march(vec3 ro, vec3 rd, out bool hit, out float steps) {
  float t = 0.0;
  hit = false;
  steps = 0.0;
  for (int i = 0; i < 1000; ++i) {
    if (i >= uMaxSteps) break;
    float d = scene_distance(ro + rd * t);
    if (d < threshold(t)) { hit = true; break; }
    t += d * uStepScale;
    steps += 1.0;
    if (t > uMaxDist) break;
  }
  return t;
}

vec3 surface_normal(vec3 x, float h) {
  const vec2 k = vec2(1.0, -1.0);
  return normalize(k.xyy * scene_distance(x + k.xyy * h) + k.yyx * scene_distance(x + k.yyx * h) +
                   k.yxy * scene_distance(x + k.yxy * h) + k.xxx * scene_distance(x + k.xxx * h));
}

float contact_occlusion(vec3 x, vec3 n) {
  float occluded = 0.0;
  float weight = 1.0;
  for (int i = 1; i <= 5; ++i) {
    float h = uContactRadius * float(i) / 5.0;
    occluded += (h - scene_distance(x + n * h)) * weight;
    weight *= 0.7;
  }
  return clamp(1.0 - uContact * occluded / uContactRadius, 0.0, 1.0);
}

float sunlight(vec3 x, vec3 l, float eps) {
  float lit = 1.0;
  float t = 4.0 * eps;
  for (int i = 0; i < 160; ++i) {
    if (i >= uMaxSteps) break;
    float d = scene_distance(x + l * t);
    if (d < eps) return 0.0;
    lit = min(lit, uShadows * d / t);
    t += d * uStepScale;
    if (t > uMaxDist) break;
  }
  return clamp(lit, 0.0, 1.0);
}

vec3 sky(vec3 rd) {
  vec3 c = mix(BACKGROUND, ZENITH, clamp(rd.y, 0.0, 1.0));
  c += LIGHT_COLOUR * pow(max(dot(rd, normalize(uLight)), 0.0), 600.0);
  return c;
}

vec3 trace(vec3 ro, vec3 rd) {
  vec3 l = normalize(uLight);
  bool hit;
  float steps;
  float t = march(ro, rd, hit, steps);
  if (!hit) return sky(rd);
  vec3 x = ro + rd * t;
  float eps = threshold(t);
  vec3 n = surface_normal(x, eps);
  if (dot(n, rd) > 0.0) n = -n;
  vec3 albedo = clamp(scene_colour(x), 0.0, 1.0);
  float occluded = 1.0 - (1.0 - exp(-uOcclusion * steps));
  float lambert = max(dot(n, l), 0.0);
  float shade = 1.0;
  if (uShadows > 0.0 && lambert > 0.0) shade = sunlight(x + n * 2.0 * eps, l, eps);
  vec3 h = normalize(l - rd);
  float highlight = lambert > 0.0 ? SPECULAR * pow(max(dot(n, h), 0.0), SHININESS) : 0.0;
  float openness = uContact > 0.0 ? contact_occlusion(x, n) : 1.0;
  vec3 colour = albedo * (AMBIENT * openness + LIGHT_COLOUR * lambert * shade * mix(1.0, openness, 0.5)) * occluded
              + LIGHT_COLOUR * highlight * shade;
  if (uFog > 0.0) colour = mix(sky(rd), colour, exp(-uFog * t));
  return colour;
}

vec3 tone_map(vec3 c) {
  if (uTone == 1) return c * (1.0 + c / 16.0) / (1.0 + c);
  if (uTone == 2) return (c * (2.51 * c + 0.03)) / (c * (2.43 * c + 0.59) + 0.14);
  return c;
}

void main() {
  g_slope = 2.0 * uTanHalf / min(uRes.x, uRes.y);
  vec3 total = vec3(0.0);
  float n = float(uSamples);
  for (int sy = 0; sy < 3; ++sy) {
    if (sy >= uSamples) break;
    for (int sx = 0; sx < 3; ++sx) {
      if (sx >= uSamples) break;
      vec2 frag = gl_FragCoord.xy - 0.5 + (vec2(float(sx), float(sy)) + 0.5) / n;
      vec2 uv = (frag - 0.5 * uRes - vec2(0.0, uShift * uRes.y)) / (0.5 * min(uRes.x, uRes.y));
      vec3 rd = normalize(uCam * vec3(uv * uTanHalf, -1.0));
      total += trace(uEye, rd);
    }
  }
  vec3 colour = clamp(tone_map(total / (n * n)), 0.0, 1.0);
  vec2 centred = gl_FragCoord.xy / uRes - 0.5;
  colour *= 1.0 - 0.18 * dot(centred, centred) * 2.0;
  outColor = vec4(colour, 1.0);
}`;

export function fragmentSource(scene: Scene): string {
  return TEMPLATE.replace('@HELPERS', HELPERS).replace('@SCENE', compileScene(scene));
}

// ---- Orbit camera -------------------------------------------------------------------------------------------------

export interface Orbit {
  yaw: number;
  pitch: number;
  distance: number;
  target: Vec3;
}

export function orbitFromEye(eye: Vec3, target: Vec3): Orbit {
  const d: Vec3 = [eye[0] - target[0], eye[1] - target[1], eye[2] - target[2]];
  const distance = Math.hypot(...d);
  return { yaw: Math.atan2(d[0], d[2]), pitch: Math.asin(d[1] / distance), distance, target };
}

export interface CameraPose {
  eye: Vec3;
  /** Column-major mat3: right, up, back. */
  basis: Float32Array;
}

export function poseOf(o: Orbit): CameraPose {
  const cp = Math.cos(o.pitch);
  const back: Vec3 = [cp * Math.sin(o.yaw), Math.sin(o.pitch), cp * Math.cos(o.yaw)];
  const eye: Vec3 = [o.target[0] + back[0] * o.distance, o.target[1] + back[1] * o.distance, o.target[2] + back[2] * o.distance];
  // right = up x back, with up = (0, 1, 0)
  let right: Vec3 = [back[2], 0, -back[0]];
  const len = Math.hypot(...right) || 1;
  right = [right[0] / len, right[1] / len, right[2] / len];
  const up: Vec3 = [back[1] * right[2] - back[2] * right[1], back[2] * right[0] - back[0] * right[2], back[0] * right[1] - back[1] * right[0]];
  return { eye, basis: new Float32Array([...right, ...up, ...back]) };
}

export interface RenderParams {
  pose: CameraPose;
  width: number;
  height: number;
  iterations: number;
  live: number;
  samples: number;
  maxSteps: number;
  detail: number;
  shadows: number;
  contact: number;
  occlusion: number;
  fog: number;
  tone: number;
  stepScale: number;
  maxDistance: number;
  fovDegrees: number;
  /** Fraction of the height by which the picture moves up (default 0). */
  shift?: number;
}

const NAMES = ['uRes', 'uEye', 'uCam', 'uTanHalf', 'uMaxSteps', 'uDetail', 'uMinDist', 'uMaxDist', 'uStepScale', 'uSamples', 'uShadows', 'uContact', 'uContactRadius', 'uOcclusion', 'uFog', 'uTone', 'uLight', 'uIter', 'uLive', 'uShift'] as const;

export class PySpaceGL {
  readonly gl: WebGL2RenderingContext;
  private program: WebGLProgram | null = null;
  private u: Record<string, WebGLUniformLocation | null> = {};
  scene: Scene | null = null;
  lost = false;
  readonly fence: FrameFence;

  constructor(readonly canvas: HTMLCanvasElement) {
    const gl = getGL2(canvas, { preserveDrawingBuffer: true });
    if (!gl) throw new Error('WebGL2 is not available');
    this.gl = gl;
    this.fence = new FrameFence(gl);
    canvas.addEventListener('webglcontextlost', (e) => {
      e.preventDefault();
      this.lost = true;
    });
  }

  /** Compiles the scene's shader (throws with the compiler log on failure). */
  setScene(scene: Scene) {
    const gl = this.gl;
    const program = linkProgram(gl, FULLSCREEN_VS, fragmentSource(scene));
    if (this.program) gl.deleteProgram(this.program);
    this.program = program;
    this.u = uniformMap(gl, program, NAMES);
    this.scene = scene;
  }

  draw(p: RenderParams) {
    const gl = this.gl;
    if (!this.program || this.lost) return;
    gl.viewport(0, 0, p.width, p.height);
    gl.useProgram(this.program);
    const u = this.u;
    gl.uniform2f(u.uRes!, p.width, p.height);
    gl.uniform3f(u.uEye!, p.pose.eye[0], p.pose.eye[1], p.pose.eye[2]);
    gl.uniformMatrix3fv(u.uCam!, false, p.pose.basis);
    gl.uniform1f(u.uTanHalf!, Math.tan((p.fovDegrees * Math.PI) / 360));
    gl.uniform1i(u.uMaxSteps!, p.maxSteps);
    gl.uniform1f(u.uDetail!, p.detail);
    gl.uniform1f(u.uMinDist!, 1e-4);
    gl.uniform1f(u.uMaxDist!, p.maxDistance);
    gl.uniform1f(u.uStepScale!, p.stepScale);
    gl.uniform1i(u.uSamples!, p.samples);
    gl.uniform1f(u.uShadows!, p.shadows);
    gl.uniform1f(u.uContact!, p.contact);
    gl.uniform1f(u.uContactRadius!, 0.25);
    gl.uniform1f(u.uOcclusion!, p.occlusion);
    gl.uniform1f(u.uFog!, p.fog);
    gl.uniform1i(u.uTone!, p.tone);
    gl.uniform3f(u.uLight!, 0.5, 0.8, 0.35);
    gl.uniform1i(u.uIter!, p.iterations);
    gl.uniform1f(u.uLive!, p.live);
    gl.uniform1f(u.uShift!, p.shift ?? 0);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    this.fence.begin();
  }

  destroy() {
    if (this.program) this.gl.deleteProgram(this.program);
    this.gl.getExtension('WEBGL_lose_context')?.loseContext();
  }
}
