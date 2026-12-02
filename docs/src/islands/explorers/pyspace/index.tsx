/**
 * PySpace explorer: a WebGL2 ray marcher for fractals written as lists of space folds, as in PySpace. The
 * scene description (folds, orbit traps, shapes) is compiled to a GLSL distance estimator in the page;
 * sphere tracing, soft shadows and ambient occlusion follow the project's shader. An orbit camera, a
 * quality setting and an adaptive resolution that drops while the picture moves.
 */
import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent } from 'react';
import {
  Button,
  ExplorerFrame,
  Formula,
  PanelSection,
  Presets,
  Select,
  Slider,
  Stage,
  Toggle,
  Transport,
  useAnimationLoop,
  usePlayback,
  useSampler,
  useThemeColors,
  type ExplorerMeta,
  type ExplorerProps,
} from '../../kit';
import { AdaptiveScale, backingSize } from '../_gl/gl';
import { NoWebGL } from '../_gl/NoWebGL';
import { PySpaceGL, orbitFromEye, poseOf, type Orbit } from './march';
import { SCENES, evaluate, opTex, type Op, type Scene } from './scene';
import styles from './pyspace.module.css';

export const meta: ExplorerMeta = {
  title: 'PySpace ray marcher',
  summary: 'Fractals as lists of folds: pick a scene, change how often the folds repeat, and orbit a ray-marched surface with soft shadows.',
  aspect: '4 / 3',
};

const QUALITY = [
  { value: 1, label: 'Draft', steps: 70, detail: 1.4, samples: 1 },
  { value: 2, label: 'Fast', steps: 110, detail: 0.9, samples: 1 },
  { value: 3, label: 'Balanced', steps: 180, detail: 0.55, samples: 1 },
  { value: 4, label: 'Fine', steps: 280, detail: 0.35, samples: 1 },
  { value: 5, label: 'Fine, 2×2 anti-aliasing', steps: 280, detail: 0.45, samples: 2 },
] as const;
const TONES = [
  { value: 0, label: 'None (clamp)' },
  { value: 1, label: 'Reinhard' },
  { value: 2, label: 'ACES' },
];

const SCENE_HINTS: Record<string, string> = {
  menger: 'Fold, sort and scale: eight passes make stage 8.',
  mandelbox: 'Box fold, sphere fold, then scale by s.',
  sierpinski: 'Three mirrors towards one vertex, scaled by 2 each pass.',
  tree: 'Mirrored branches: four children per level.',
};

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const fmt = (v: number, d = 2) => (Number.isFinite(v) ? v.toFixed(d) : '–');

export default function PySpaceExplorer(_props: ExplorerProps) {
  const [sceneId, setSceneId] = useState(SCENES[0]!.id);
  const scene = useMemo(() => SCENES.find((s) => s.id === sceneId)!, [sceneId]);
  const [passes, setPasses] = useState(scene.passes.value);
  const [live, setLive] = useState(scene.live?.value ?? 0);
  const [quality, setQuality] = useState(3);
  const [adaptive, setAdaptive] = useState(true);
  const [shadows, setShadows] = useState(scene.options.shadows > 0);
  const [sharpness, setSharpness] = useState(scene.options.shadows > 0 ? scene.options.shadows : 16);
  const [contact, setContact] = useState(0.6);
  const [tone, setTone] = useState(0);
  const [hinted, setHinted] = useState(false);
  // The hint goes at the first gesture, or after a few seconds.
  useEffect(() => {
    const id = window.setTimeout(() => setHinted(true), 8000);
    return () => window.clearTimeout(id);
  }, []);
  const playback = usePlayback({ autoplay: true });
  const autoRotate = playback.playing;
  const [failure, setFailure] = useState<string | null>(null);
  const theme = useThemeColors({ ink: '--stage-ink' });

  const stageRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const engine = useRef<PySpaceGL | null>(null);
  const size = useRef({ w: 0, h: 0, dpr: 1 });
  const orbit = useRef<Orbit>(orbitFromEye(scene.camera.eye, scene.camera.target));
  const dirty = useRef(true);
  const lastInteract = useRef(0);
  const dragging = useRef(false);
  const lastMs = useRef(0);
  const scaler = useRef(new AdaptiveScale(33, 0.25, 0.05, 160, 250, 0.5));
  const renderScale = useRef(0.5);
  const frames = useRef(0);
  const drawnScale = useRef(1);
  const compileMs = useRef(0);
  const latest = useRef({ scene, passes, live, quality, adaptive, shadows, sharpness, contact, tone, autoRotate });
  latest.current = { scene, passes, live, quality, adaptive, shadows, sharpness, contact, tone, autoRotate };
  const sceneForGl = useRef<Scene | null>(null);

  // ---- context ---------------------------------------------------------------------------------------------
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    try {
      engine.current = new PySpaceGL(canvas);
    } catch {
      setFailure('webgl');
      return;
    }
    const onRestored = () => {
      try {
        engine.current = new PySpaceGL(canvas);
        sceneForGl.current = null; // the shader is compiled again on the next frame
        dirty.current = true;
      } catch {
        setFailure('webgl');
      }
    };
    canvas.addEventListener('webglcontextrestored', onRestored);
    return () => {
      canvas.removeEventListener('webglcontextrestored', onRestored);
      engine.current?.destroy();
      engine.current = null;
    };
  }, []);

  // ---- size ------------------------------------------------------------------------------------------------
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const measure = () => {
      const r = canvas.getBoundingClientRect();
      if (r.width < 2) return;
      const dpr = Math.max(1, Math.min(window.devicePixelRatio || 1, 2));
      size.current = { w: Math.round(r.width), h: Math.round(r.height), dpr };
      dirty.current = true;
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(canvas);
    return () => observer.disconnect();
  }, []);

  // ---- scene changes ------------------------------------------------------------------------------------------
  useEffect(() => {
    setPasses(scene.passes.value);
    setLive(scene.live?.value ?? 0);
    setShadows(scene.options.shadows > 0);
    if (scene.options.shadows > 0) setSharpness(scene.options.shadows);
    orbit.current = orbitFromEye(scene.camera.eye, scene.camera.target);
    renderScale.current = 0.5;
    scaler.current.reset();
    dirty.current = true;
  }, [scene]);

  useEffect(() => {
    dirty.current = true;
  }, [passes, live, quality, shadows, sharpness, contact, tone, adaptive, theme.scheme]);

  // ---- drawing ---------------------------------------------------------------------------------------------------
  const draw = useCallback(() => {
    const gl = engine.current;
    const canvas = canvasRef.current;
    if (!gl || !canvas || size.current.w === 0) return;
    const cur = latest.current;
    if (sceneForGl.current !== cur.scene) {
      const t0 = performance.now();
      try {
        gl.setScene(cur.scene);
        sceneForGl.current = cur.scene;
        compileMs.current = performance.now() - t0;
        setFailure(null);
      } catch (error) {
        sceneForGl.current = cur.scene;
        setFailure(error instanceof Error ? error.message : 'shader failed');
        return;
      }
    }
    const { w, h, dpr } = size.current;
    const dims = backingSize(w, h, dpr, renderScale.current);
    if (canvas.width !== dims.width || canvas.height !== dims.height) {
      canvas.width = dims.width;
      canvas.height = dims.height;
    }
    const q = QUALITY[cur.quality - 1]!;
    // The floating transport covers the bottom 4.5 rem of the stage: centre the object in what is left above it
    // and, on a stage wider than tall, widen the view so that the object fits that height.
    const strip = Math.min(72, size.current.h * 0.25);
    const shift = strip / 2 / Math.max(1, size.current.h);
    const fov = size.current.w >= size.current.h ? (2 * Math.atan(Math.tan(Math.PI / 6) * (size.current.h / Math.max(1, size.current.h - strip))) * 180) / Math.PI : 60;
    const t0 = performance.now();
    gl.draw({
      pose: poseOf(orbit.current),
      width: dims.width,
      height: dims.height,
      iterations: cur.passes,
      live: cur.live,
      samples: q.samples,
      maxSteps: q.steps,
      detail: q.detail,
      shadows: cur.shadows ? cur.sharpness : 0,
      contact: cur.contact,
      occlusion: cur.scene.options.occlusion,
      fog: cur.scene.options.fog,
      tone: cur.tone,
      stepScale: cur.scene.options.stepScale,
      maxDistance: cur.scene.options.maxDistance,
      fovDegrees: fov,
      shift,
    });
    void t0;
    drawnScale.current = renderScale.current;
    frames.current++;
  }, []);

  useAnimationLoop(
    ({ dt }) => {
      const now = performance.now();
      const cur = latest.current;
      // The GPU's time for the last frame, measured with a fence (no blocking).
      const finished = engine.current?.fence.poll(now);
      if (finished !== null && finished !== undefined) {
        lastMs.current = finished;
      }
      if (cur.autoRotate && !dragging.current) {
        orbit.current.yaw += 0.35 * dt;
        dirty.current = true;
      }
      const moving = dragging.current || cur.autoRotate || now - lastInteract.current < 160;
      if (!cur.adaptive) {
        if (renderScale.current !== 1) {
          renderScale.current = 1;
          dirty.current = true;
        }
      } else {
        if (finished !== null && finished !== undefined) scaler.current.measure(finished, drawnScale.current);
        if (scaler.current.retarget(moving, now)) {
          renderScale.current = scaler.current.scale;
          dirty.current = true;
        }
      }
      if (dirty.current && !engine.current?.fence.busy) {
        dirty.current = false;
        draw();
      }
    },
    { running: failure !== 'webgl', target: stageRef, maxDt: 0.1 },
  );

  // ---- pointer, wheel, keyboard ---------------------------------------------------------------------------------------
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const pinchDist = useRef(0);
  const touch = useCallback(() => {
    lastInteract.current = performance.now();
    dirty.current = true;
  }, []);
  const rotate = useCallback(
    (dyaw: number, dpitch: number) => {
      const o = orbit.current;
      o.yaw += dyaw;
      o.pitch = clamp(o.pitch + dpitch, -1.5, 1.5);
      touch();
    },
    [touch],
  );
  const dolly = useCallback(
    (factor: number) => {
      const o = orbit.current;
      o.distance = clamp(o.distance / factor, 1.2, 40);
      touch();
    },
    [touch],
  );
  const resetCamera = useCallback(() => {
    orbit.current = orbitFromEye(latest.current.scene.camera.eye, latest.current.scene.camera.target);
    touch();
  }, [touch]);

  const onPointerDown = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    setHinted(true);
    e.currentTarget.setPointerCapture(e.pointerId);
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    dragging.current = true;
    if (pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()] as [{ x: number; y: number }, { x: number; y: number }];
      pinchDist.current = Math.hypot(a.x - b.x, a.y - b.y);
    }
  };
  const onPointerMove = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    const prev = pointers.current.get(e.pointerId);
    if (!prev) return;
    const next = { x: e.clientX, y: e.clientY };
    pointers.current.set(e.pointerId, next);
    if (pointers.current.size === 1) rotate(-(next.x - prev.x) * 0.008, (next.y - prev.y) * 0.006);
    else if (pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()] as [{ x: number; y: number }, { x: number; y: number }];
      const dist = Math.hypot(a.x - b.x, a.y - b.y);
      if (pinchDist.current > 0) dolly(dist / pinchDist.current);
      pinchDist.current = dist;
    }
  };
  const onPointerUp = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    pointers.current.delete(e.pointerId);
    pinchDist.current = 0;
    if (pointers.current.size === 0) {
      dragging.current = false;
      touch();
    }
  };
  useEffect(() => {
    const el = canvasRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      setHinted(true);
      dolly(Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0015)));
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [dolly]);
  const onKeyDown = (e: ReactKeyboardEvent<HTMLCanvasElement>) => {
    const map: Record<string, () => void> = {
      ArrowLeft: () => rotate(-0.12, 0),
      ArrowRight: () => rotate(0.12, 0),
      ArrowUp: () => rotate(0, 0.1),
      ArrowDown: () => rotate(0, -0.1),
      '+': () => dolly(1.15),
      '=': () => dolly(1.15),
      '-': () => dolly(1 / 1.15),
      '0': resetCamera,
      ' ': playback.toggle,
    };
    const run = map[e.key];
    if (run) {
      e.preventDefault();
      run();
    }
  };

  // ---- readouts -----------------------------------------------------------------------------------------------------------
  const info = useSampler(
    () => {
      const o = orbit.current;
      const pose = poseOf(o);
      const cur = latest.current;
      return {
        scale: renderScale.current,
        ms: lastMs.current,
        full: scaler.current.fullMs,
        eye: pose.eye,
        distance: evaluate(cur.scene, pose.eye, cur.passes, cur.live).distance,
        orbitDistance: o.distance,
        frames: frames.current,
        compile: compileMs.current,
      };
    },
    { hz: 6, active: failure !== 'webgl' },
  );

  const tex = useMemo(() => ({ pre: scene.pre, loop: scene.loop, post: scene.post }), [scene]);
  const listOps = (ops: Op[]) => ops.map((o) => opTex(o, live));

  if (failure === 'webgl') {
    return (
      <ExplorerFrame
        title={meta.title}
        summary={meta.summary}
        stage={
          <Stage label="PySpace ray marcher" aspect="4 / 3" narrowAspect="1 / 1" containerRef={stageRef} snapshot={false} fullscreen={false}>
            <NoWebGL what="The ray marcher" />
          </Stage>
        }
      />
    );
  }

  const preList = listOps(tex.pre);
  const loopList = listOps(tex.loop);
  const postList = tex.post.map((s) => ({ name: s.k === 'box' ? 'Box' : s.k === 'sphere' ? 'Sphere' : 'Tetrahedron', tex: String.raw`d = \mathrm{sd}(p_{xyz}) / p_w` }));
  const quality3 = QUALITY[quality - 1]!.label;

  return (
    <ExplorerFrame
      title={meta.title}
      summary={meta.summary}
      formulas={
        <>
          <Formula tex={String.raw`t_{k+1} = t_k + \mathrm{DE}(o + t_k d)`} />
          <Formula tex={String.raw`\mathrm{DE} = \dfrac{\mathrm{sd}(p_{xyz})}{p_w}`} />
        </>
      }
      stage={
        <Stage
          label={`${scene.name}, ray marched`}
          aspect="4 / 3"
          narrowAspect="1 / 1"
          containerRef={stageRef}
          snapshotName={`pyspace-${scene.id}`}
          touch="capture"
          overlay={
            hinted ? undefined : (
              <>
                <span className={styles.hintMouse}>Drag to orbit · scroll to zoom</span>
                <span className={styles.hintTouch}>Drag to orbit, pinch to zoom. Full screen gives more room.</span>
              </>
            )
          }
        >
          <canvas
            ref={canvasRef}
            className={styles.canvas}
            role="img"
            tabIndex={0}
            data-scene={scene.id}
            aria-label={`${scene.name} ray marched in 3D. Drag to orbit, scroll or pinch to move closer or further, arrow keys orbit, plus and minus zoom, 0 resets, Space turns the slow rotation on or off.`}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onPointerCancel={onPointerUp}
            onDoubleClick={resetCamera}
            onKeyDown={onKeyDown}
          />
          {failure && (
            <div className={styles.error} role="alert">
              The shader could not be compiled: {failure.slice(0, 160)}
            </div>
          )}
        </Stage>
      }
      transport={<Transport playing={playback.playing} onPlayPause={playback.toggle} onReset={resetCamera} subject="camera" />}
      hud={[
        { label: 'Frame time', value: `${info.ms.toFixed(0)} ms` },
        { label: 'Resolution scale', value: info.scale >= 0.995 ? '100 %' : `${Math.round(info.scale * 100)} %` },
        { label: 'Orbit radius', value: fmt(info.orbitDistance, 2) },
        { label: 'Distance estimate', value: fmt(info.distance, 3) },
      ]}
      controls={
        <>
          <Presets label="Scene" items={SCENES.map((s) => ({ id: s.id, label: s.name, hint: SCENE_HINTS[s.id] }))} value={sceneId} onChange={setSceneId} />
          <PanelSection title="Parameters">
            <Slider label={scene.passes.label.replace(/ \(.*\)/, '')} tex="n" value={passes} onChange={(v) => setPasses(Math.round(v))} min={1} max={scene.passes.max} step={1} decimals={0} hint="How many times the folds repeat." />
            {scene.live && <Slider label={scene.live.label} tex={scene.live.tex} value={live} onChange={setLive} min={scene.live.min} max={scene.live.max} step={scene.live.step} decimals={2} hint="Live parameter 0 of the project’s scene." />}
            <Select label="Quality" value={quality} options={QUALITY.map((q) => ({ value: q.value, label: q.label }))} onChange={(v) => setQuality(Number(v))} hint="Marching steps, detail and anti-aliasing." />
          </PanelSection>
          <PanelSection title="Light" defaultOpen={false} summary={`${shadows ? 'Shadows' : 'No shadows'}, AO ${fmt(contact, 2)}`}>
            <Toggle label="Soft shadows" checked={shadows} onChange={setShadows} />
            <Slider label="Shadow sharpness" value={sharpness} onChange={setSharpness} min={4} max={64} step={1} decimals={0} hint="Larger is crisper; used when shadows are on." />
            <Slider label="Contact shadows" tex="\mathrm{AO}" value={contact} onChange={setContact} min={0} max={1} step={0.05} decimals={2} hint="Ambient occlusion along the normal; 0 is off." />
            <Select label="Tone mapping" value={tone} options={TONES} onChange={(v) => setTone(Number(v))} />
          </PanelSection>
          <PanelSection title="Camera" defaultOpen={false} summary={playback.playing ? 'Rotating' : 'Still'}>
            <div className={styles.viewPad} role="group" aria-label="Orbit and zoom">
              <Button icon="arrow-left" label="Orbit left" onClick={() => rotate(-0.15, 0)} />
              <Button icon="arrow-right" label="Orbit right" onClick={() => rotate(0.15, 0)} />
              <Button icon="arrow-up" label="Orbit up" onClick={() => rotate(0, 0.12)} />
              <Button icon="arrow-down" label="Orbit down" onClick={() => rotate(0, -0.12)} />
              <Button icon="zoom-in" label="Move closer" onClick={() => dolly(1.25)} />
              <Button icon="zoom-out" label="Move away" onClick={() => dolly(1 / 1.25)} />
              <Button icon="reset" label="Reset the camera" onClick={resetCamera} />
            </div>
          </PanelSection>
          <PanelSection title="Performance" defaultOpen={false} summary={`${quality3}, ${adaptive ? 'adaptive' : 'full'}`}>
            <Toggle label="Adaptive resolution" checked={adaptive} onChange={setAdaptive} hint="Fewer pixels while the picture moves." />
          </PanelSection>
        </>
      }
      model={
        <>
          <Formula tex={String.raw`\text{hit when } \mathrm{DE} < \varepsilon(t),\quad \varepsilon(t) = \max(\varepsilon_0,\ \mathrm{detail}\cdot w_{\mathrm{px}}(t))`} />
          <Formula tex={String.raw`p = (x, y, z, w),\quad w_0 = 1`} />
          <Formula tex={scene.tex} display />
          <div className={styles.foldList} data-testid="fold-list" role="region" aria-label="Fold sequence of the scene" tabIndex={0}>
            <p className={styles.foldTitle}>Fold sequence</p>
            <ol className={styles.folds}>
              {preList.map((o, i) => (
                <li key={`pre${i}`}>
                  <span className={styles.foldName}>{o.name}</span> <Formula tex={o.tex} />
                </li>
              ))}
              <li className={styles.repeat}>
                Repeat <strong>{passes}</strong> {passes === 1 ? 'time' : 'times'}:
                <ol>
                  {loopList.map((o, i) => (
                    <li key={`loop${i}`}>
                      <span className={styles.foldName}>{o.name}</span> <Formula tex={o.tex} />
                    </li>
                  ))}
                </ol>
              </li>
              {postList.map((o, i) => (
                <li key={`post${i}`}>
                  <span className={styles.foldName}>{o.name}</span> <Formula tex={o.tex} />
                </li>
              ))}
            </ol>
          </div>
        </>
      }
      about={<p>The scene is a list of folds, orbit traps and shapes, compiled to GLSL in this page as PySpace compiles its Python objects. The shader marches each ray by the distance estimate, with soft shadows and ambient occlusion; the adaptive scale is √(t_target / t_full) in steps of 0.05, never below 0.25. The project flies freely with WASD; here the camera orbits the object.</p>}
      keys={[
        { keys: 'Drag', action: 'Orbit' },
        { keys: ['Scroll', 'Pinch'], action: 'Move closer or away' },
        { keys: 'Double-click', action: 'Reset the camera' },
        { keys: ['←', '→', '↑', '↓'], action: 'Orbit (picture focused)' },
        { keys: ['+', '-'], action: 'Zoom' },
        { keys: '0', action: 'Reset the camera' },
        { keys: 'Space', action: 'Rotation on or off' },
        { keys: 'F', action: 'Full screen' },
      ]}
    />
  );
}

/** Static picture shown before the explorer loads: a face of the Menger sponge (the Sierpinski carpet), stage 3. */
export function Fallback() {
  const rects: string[] = [];
  const cells = 27;
  const kept = (x: number, y: number) => {
    let a = x;
    let b = y;
    while (a > 0 || b > 0) {
      if (a % 3 === 1 && b % 3 === 1) return false;
      a = Math.floor(a / 3);
      b = Math.floor(b / 3);
    }
    return true;
  };
  for (let y = 0; y < cells; y++) {
    for (let x = 0; x < cells; x++) if (kept(x, y)) rects.push(`M${x} ${y}h1v1h-1z`);
  }
  return (
    <svg className={styles.fallbackSvg} viewBox="-6 -6 39 39" preserveAspectRatio="xMidYMid meet" role="img" aria-label="A face of the Menger sponge: a square from which the middle ninth, and recursively the middle of every smaller square, has been removed">
      <path d={rects.join('')} fill="var(--domain-2)" fillOpacity="0.85" stroke="none" shapeRendering="crispEdges" />
    </svg>
  );
}
