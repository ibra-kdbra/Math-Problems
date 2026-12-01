# Islands: explorers, live demos and the kit

Everything interactive on the site is a React island: hydrated lazily where it appears, with a static
fallback that works without JavaScript. Pages, content, maths, search and navigation stay Astro.

```
src/islands/
  kit/                    hooks and components shared by every island (API below)
  explorers/<project-id>/ one folder per explorer, discovered automatically
  ExplorerHost.tsx        the one island that loads explorers (client:visible), one chunk each
  Explorer.astro          <Explorer id="..." />: host + static fallback
  registry.ts             build-time list of explorers (server only)
  LiveDemo.tsx, Demo.astro  the live-demo island and its Astro wrapper
  KitGallery.tsx          every kit component live, served at /kit-gallery/ (not linked, not indexed)
```

A project page needs no editing: `src/pages/[...slug].astro` renders the hero, the "at a glance" strip, an
**Explore** section (the explorer if `explorers/<project-id>/` exists, the live demo if the manifest declares
one) and then the MDX. To place either elsewhere in an MDX page use `<Explorer id="..." />` and
`<Demo id="..." />` from `src/islands/`.

## Add an explorer

1. Create `src/islands/explorers/<project-id>/index.tsx` (the folder name is the project's `id` in
   `project.yaml`; no other file needs editing).
2. Export a default component, a `meta` and, optionally, a `Fallback`:

```tsx
import { ExplorerFrame, Stage, Slider, Formula, useHiDPICanvas, useAnimationLoop, usePlayback,
         useThemeColors, type ExplorerMeta, type ExplorerProps } from '../../kit';

export const meta: ExplorerMeta = {
  title: 'Mandelbrot explorer',              // heading of the frame
  summary: 'One sentence, plain text.',      // static fallback text, search snippet
  aspect: '4 / 3',                           // shape of the stage; the placeholder reserves it
};

export default function Explorer(_: ExplorerProps) { /* ExplorerFrame with a Stage, controls, readouts */ }

/** Optional: server-rendered picture shown (and indexed) before the explorer loads. No window/document. */
export function Fallback() { return <svg role="img" aria-label="...">...</svg>; }
```

3. Put the mathematics in plain TypeScript modules next to it (no DOM access), so they can be tested from
   Playwright (`tests/lorenz-math.spec.ts` imports `lorenz.ts` directly).
4. Run `npm run build`. The explorer becomes its own chunk (`dist/_astro/index.*.js`), loaded when its
   section scrolls into view.

Rules every explorer follows (the reference is `explorers/lorenz-attractor/`):

- Module top level must not touch `window`/`document` (the module is imported during the build).
- Colours come from CSS custom properties through `useThemeColors` (never hard-coded), so the theme switch
  repaints live. Series colours: `SERIES` (`--domain-1..8`). Stage tokens: `--stage-bg`, `--stage-ink`,
  `--stage-ink-muted`, `--stage-grid`, `--stage-edge`.
- Canvas through `useHiDPICanvas` (sharp at devicePixelRatio, capped at 2, resizes with its box).
- Animation through `useAnimationLoop`: it stops when the stage is off screen, the tab is hidden or
  `running` is false. Start paused with `usePlayback` when the visitor prefers reduced motion (it does this
  by itself) and draw a finished static frame (pre-roll the simulation).
- Put `<Transport>` in the `transport` slot of `ExplorerFrame` (directly under the stage), so Play is visible
  together with the picture.
- Every control has a label (`Slider`, `Select`, `Toggle` require one). Pointer gestures (drag, wheel,
  pinch) always have a button or key alternative.
- Show the governing equations with `Formula` (KaTeX with the site's macros), label axes and units, and check
  known values in a test.
- Heavy work: Web Worker (`useWorker`), WebGL2 or typed-array loops. No third-party requests, no chart or 3D
  libraries.
- Update readouts at 5 to 10 Hz with `useSampler`, not every frame.

## Add a live demo

Browser projects (static HTML/JS) are embedded as they are. In the project's `project.yaml`:

```yaml
demo:
  root: web                  # directory served as the demo root, relative to the project (default ".")
  entry: index.html          # page loaded in the frame, relative to root
  include: [index.html, js]  # optional: copy only these paths (default: everything except excluded)
  exclude: [screenshots]     # optional: more paths to leave out (tests, Markdown, manifests are always left out)
  poster: screenshots/web.png  # image shown before start (copied as poster.webp, max 1600 px wide)
  aspect: 16 / 10            # shape of the frame
```

`docs/scripts/prepare-demos.mjs` (run by `npm run dev`/`build` as a pre-script) copies each demo to
`docs/public/demos/<id>/` (git-ignored; changed demos only), strips `<link>`/`<script>` tags that point at
other hosts, and writes `poster.webp`. The schema is `schemas/project.schema.json`; `python3
scripts/validate_manifests.py` checks that root, entry, include paths and poster exist. The workflow
`.github/workflows/docs.yml` rebuilds when a demo project's directory changes: add the directory to its path
filters when you add a demo.

`LiveDemo` shows the poster and a "Run live demo" button; the iframe is created only after the click, with
`sandbox="allow-scripts allow-same-origin ..."` (same-origin so that workers and storage work; the demos are
this repository's own code), focus moved into it, "Stop demo" returning focus to the button, fullscreen, and
"Open in a new tab" (also the no-JavaScript path). Any element with `data-launch-demo="<id>"` starts it,
even before the island has hydrated (the hero button uses this). The island posts
`{ type: 'docs-demo', visible: boolean }` to the frame when it leaves or enters the viewport; a demo can
listen for it and pause itself.

Embedding: `LiveDemo` loads the demo as `<entry>?embed=1`. Every demo handles it (see the five projects): it
skips its own start screen, hides chrome that the docs frame already provides (title bar, GitHub link, Exit and
fullscreen buttons) and pauses when the host posts `{ type: 'docs-demo', visible: false }`. Do the same in a new
demo (set a class on `<html>` from an inline script in `<head>`, so there is no flash of the standalone layout),
add a test for it to the project's own browser test, and lay out at about 340 px wide (the demo is offered a 4:5
frame below 34rem of width, `LiveDemo` `narrowAspect`).

Posters are real screenshots of the demo running: add a recipe for the project to `scripts/capture-posters.mjs`,
run `node scripts/capture-posters.mjs <id>` and commit the images it writes to the path in `demo.poster` (plus a
`-narrow` variant for phones). `prepare-demos.mjs` turns them into `poster.webp`, `poster-sm.webp` (cards) and
`poster-narrow.webp`.

## The knowledge graph (`src/islands/graph`)

`/graph/` is one island: `engine.ts` (Canvas 2D, a live d3-force simulation seeded from the build-time layout in
`src/lib/graph-layout.ts`, camera, label collision avoidance, pointer gestures) and `GraphExplorer.tsx` (search,
filters, side panel, minimap, keyboard, URL state `?focus=project:lenia`). The engine draws only while something
moves. For tests it is reachable as `canvas.__engine` (`screenPos`, `state`, `stats`).

## The kit (`src/islands/kit`, import from `'../../kit'`)

Hooks

| Hook | Purpose |
| --- | --- |
| `useHiDPICanvas({ maxDpr?, onResize? })` | `{ ref, metrics, metricsRef, get2d() }`: backing store follows CSS size times dpr; `get2d()` returns a context already scaled to CSS pixels. |
| `useAnimationLoop(cb, { running, target?, maxDt?, fps? })` | rAF loop, `cb({ dt, time, index })`; stops off screen (`target`), in a hidden tab or when not `running`. Returns whether it is ticking. |
| `usePlayback({ autoplay?, speed? })` | `{ playing, toggle, setPlaying, speed, setSpeed, playingRef, speedRef }`; starts paused with reduced motion. |
| `useThemeColors(spec, scopeRef?)` | `{ colors, scheme, ready }`; resolves `--tokens` (including `light-dark()`) to `{ css, r, g, b, a, alpha(a), luminance }` and re-reads on theme change. |
| `useColorScheme()`, `useReducedMotion()`, `usePageVisible()`, `useInView(ref, margin?)` | the underlying signals. |
| `useSampler(read, { hz?, active?, deps? })` | value sampled at `hz` for readouts. |
| `useWorker(() => new Worker(new URL('./w.ts', import.meta.url), { type: 'module' }), onMessage?)` | `{ post, request, ready }`; in the worker file use `serveWorker` from `kit/workerHost`. |

Components

| Component | Notes |
| --- | --- |
| `ExplorerFrame` | `title, summary, formulas, stage, transport, legend, readouts, controls, footer, actions`. Lays out by its own width (container queries): one column below 52rem, stage + side column above. |
| `Stage` | Reserved aspect ratio (`aspect`, `narrowAspect`), fullscreen button (also `F`), PNG snapshot (composited on the stage background, canvas or SVG), `toolbar` and `overlay` slots, `containerRef`. Put a `<canvas>` or `<svg>` in it at 100% size. |
| `Slider` | `label` (plain text, accessible name), optional `tex`, `min/max/step`, `log`, `unit`, `decimals`, `hint`; number field accepts typing (clamped on commit). |
| `Select`, `Toggle` (switch), `Button` (`primary`/`secondary`/`ghost`, `icon`), `ControlGroup` (fieldset), `ButtonRow` | |
| `Transport` | Play/pause, step, restart, speed. |
| `Formula` | KaTeX `renderToString` with `src/plugins/katex-macros.mjs`; `display` for block formulas. |
| `Readouts` / `Readout` | Description list of live values (tabular numbers, units, notes). |
| `Legend` | Colour key; `color` may be `var(--domain-1)`. |
| `ExplorerSkeleton` | What the page shows before an explorer loads; used by `ExplorerHost`. |

Styling is CSS modules over the site's tokens (`src/styles/tokens.css`); no framework. Add new tokens
there, not raw colours.

Look at `/kit-gallery/` (`npm run dev`) to see every component with live state.

## Budgets

- Each explorer chunk: under 40 kB gzipped, excluding the shared React runtime, the kit and KaTeX chunks.
- First load of any page: the existing "page stays light" test (1.5 MB) must hold; islands add nothing
  until they scroll into view.
- 60 fps on a laptop at the default settings; readouts at 5 to 10 Hz.
- Demos are copied as they are; keep a demo under a few hundred kB, and put large media in the poster only.

## Tests to write for an explorer (Playwright, `docs/tests`)

Copy the structure of `tests/explorers.spec.ts` (Lorenz section) and `tests/lorenz-math.spec.ts`:

1. Maths against known values, importing the pure module directly (no browser).
2. Renders on the project page after scrolling to `#explorer`: `[data-explorer="<id>"]` gets
   `data-state="ready"`, the canvas has ink, no console errors or failed requests (`watchErrors`).
3. Controls change the output: a slider or preset changes `canvasFingerprint`, a readout or a formula.
4. Interaction: drag, wheel, keyboard alternatives.
5. Theme: toggling the header theme changes the drawing.
6. Reduced motion (`page.emulateMedia({ reducedMotion: 'reduce' })`): starts paused with a finished frame,
   Play still works.
7. Pauses off screen.
8. `axeViolations` in light and dark, no horizontal overflow at 375 px.
9. Without JavaScript the skeleton shows the title, summary and fallback picture.

Run `npm run build && npm run test:e2e` (or `BASE_URL=http://localhost:PORT npx playwright test file` against
your own `astro preview --port PORT`).
