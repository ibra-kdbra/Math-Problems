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

## The workbench pattern (every explorer)

An explorer is a **workbench**: the stage is the hero, and everything you can change lives inside the frame
next to it. `ExplorerFrame` provides the layout; the reference implementation is
`explorers/lorenz-attractor/index.tsx` (the kit gallery, `KitGallery.tsx`, shows every piece).

```
+--------------------------------------------------------------+
| Title (serif)                                                |  header: title + one sentence
| One sentence of at most 25 words.            [actions]       |
+--------------------------------------------+-----------------+
| HUD (2-4 values)         [snapshot][full]  | Controls     >  |  panel: docked at the right,
|                                            | [Presets]       |  same height as the stage,
|                  STAGE                     | Parameters   v  |  own scroll, folds to a rail
|                                            |   sliders       |
|        [ play | step | reset | 1x ]        | Advanced     >  |
+--------------------------------------------+ Values       v  |
| legend       slim formula strip            | Model / About / |
+--------------------------------------------+ Keys         >  |
```

By the frame's own width (container query, so it also works in a narrow column):

| Frame width | Panel | Notes |
| --- | --- | --- |
| 44rem and up | docked at the right (18.5rem, 20rem from 64rem), as tall as the stage, scrolls on its own | "Hide controls" folds it to a 3.25rem rail with a "Show controls" button; the choice is remembered (localStorage, try/catch, one key for all explorers) |
| below 44rem | bottom sheet over the lower part of the stage | a "Controls" button next to the transport opens it, Esc or the close button shuts it, focus moves in and returns |
| any | full-screen workbench: the stage button (or `F`) | stage + panel fill the viewport, Esc or "Close" leaves, Tab stays inside, focus returns to the button, the page behind does not scroll |

On project pages the Explore section spans the whole main column and, from 1280 px, the column of the
"On this page" rail (`DocsLayout` slot `wide`), so a typical frame is 900 to 1060 px wide on a laptop.

### Target structure of an explorer

```tsx
<ExplorerFrame
  title="Lorenz explorer"                      // 1-3 words
  summary="One sentence, at most 25 words."
  stage={<Stage label="..." aspect="4 / 3" narrowAspect="1 / 1"> <canvas .../> </Stage>}
  transport={<Transport ... />}                // floats over the bottom of the stage
  hud={[{ label: 'Time', value: t, decimals: 2 }, { label: 'Separation', value: d, decimals: 4 }]}  // 2-4 values
  formulas={<Formula tex={governingEquation} />}   // ONE slim strip: the governing formula
  legend={<Legend items={...} />}               // one line under the stage
  controls={<>                                  // the panel
    <Presets items={[{ id, label, hint }]} value={preset} onChange={...} />
    <PanelSection title="Parameters"> <Slider .../> ... </PanelSection>   // essential: open
    <PanelSection title="Advanced" defaultOpen={false} summary="h = 0.010"> ... </PanelSection>
  </>}
  readouts={<Readouts> <Readout .../> </Readouts>}   // more values than the HUD holds: "Values" section
  model={<>...derived formulas...</>}           // optional "Model" section (closed)
  about="At most three sentences."              // optional "About this model" (closed)
  keys={[{ keys: ['←', '→'], action: 'Rotate' }]}  // optional "Keys" list (closed)
/>
```

Props of `ExplorerFrame`: `title`, `summary`, `actions` (header buttons or a mode switch), `stage`,
`transport`, `hud`, `controls`, `readouts`, `model`, `formulas`, `legend`, `about`, `keys`, `panelTitle`
(default "Controls"). `footer` is the old name of `about`. Only `title` and `stage` are required; with no panel
content there is no panel, rail or Controls button.

Components you compose inside it:

| Component | Use |
| --- | --- |
| `PanelSection` | `title`, `defaultOpen` (default true), `collapsible` (default true), `summary` (shown while closed). Heading + hairline, never a box. Closed sections stay mounted but hidden. |
| `Presets` | Chips at the top of the panel: `items` of `{ id, label (1-3 words), hint (one short sentence) }`, `value` (null after a manual edit), `onChange`. |
| `ControlGroup` | Older name: a `PanelSection` that stays open. Replace it with `PanelSection`. |
| `Transport` | Floats over the stage inside the frame; below 34rem the Play caption collapses to its icon. |
| `Readouts` / `Readout` | Rows (label left, tabular mono value right, optional one-line `note`). Not for the HUD: pass `hud` items. |
| `Stage` | `touch` ('scroll' default, 'capture'), `overlay` (a hint pill, top centre), toolbar with snapshot and full screen. |

### Do and don't

- Do put every parameter, preset and option in the panel; nothing goes below the explorer.
- Do open only the essential section (usually Parameters); fold the rest and give it a `summary`.
- Do keep the canvas the same shape in every frame size (`aspect`, `narrowAspect`); the frame lets it grow
  taller where the panel needs room, so draw from `metrics`, never from a fixed pixel size.
- Do render canvas text at 12 px or more, and values in JetBrains Mono with tabular figures.
- Do give every control a plain-text label; every pointer gesture needs a button or key alternative.
- Do not add a card, border or background around a group inside the panel (spacing and the hairline are the
  separators), a side stripe, a gradient or an eyebrow label.
- Do not write paragraphs under or beside the stage; derivations belong in the page text.
- Do not put a `Transport` in `controls` (use `transport`), nor a second fullscreen button (the stage has one).
- Do not read `window` or `localStorage` at module top level; use `useStoredFlag` (SSR-safe) for a remembered choice.
- Touch: a vertical swipe on the stage scrolls the page (`touch="scroll"`, the default); horizontal drags and
  two-finger gestures reach the explorer, and in the full-screen workbench every touch does. Use
  `touch="capture"` only for a drawing surface, and then say in the hint that a full-screen button exists.

### Text limits

| Element | Limit |
| --- | --- |
| Title | 1-3 words ("Lorenz explorer") |
| Summary | one sentence, at most 25 words |
| HUD | 2-4 values, label up to 2 words |
| Slider / toggle / select label | up to 3 words; `hint` only when it prevents a mistake, at most 10 words |
| Preset label / hint | 1-3 words / one sentence of at most 12 words |
| Section title | 1-2 words |
| About this model | at most 3 sentences |
| Keys | at most 8 rows |
| Legend | labels of 1-3 words |

### Checklist (an explorer is migrated when every line holds)

1. `ExplorerFrame` with `title` and `summary` within the limits; no `footer` paragraphs, no text under the stage.
2. Transport in `transport`; 2-4 key values in `hud`; further values in `readouts`.
3. Presets first, then `PanelSection`s; only the essential one open; every control reachable without scrolling the page.
4. One governing formula in `formulas` (a single line at 375 px, it may scroll sideways); more in `model`.
5. At 1440 px the panel is docked beside the stage; at 390 px the Controls button opens a sheet; full screen works (Esc, close, focus returns).
6. No text below 12 px (also in canvases), no nested boxes, no side stripes, no `touch-action: none` on the stage unless `touch="capture"` is justified.
7. No horizontal page overflow at 375 px; the skeleton (`meta.aspect`) matches the stage shape.
8. Tests updated: selectors for sections that start closed open them first; add overflow-at-375, sheet, full-screen cases (see `tests/explorers.spec.ts`, Lorenz section).
9. axe clean in light and dark (`tests/pages.spec.ts` checks every page).

## Rules every explorer follows (the reference is `explorers/lorenz-attractor/`)

- Module top level must not touch `window`/`document` (the module is imported during the build).
- Colours come from CSS custom properties through `useThemeColors` (never hard-coded), so the theme switch
  repaints live. Series colours: `SERIES` (`--domain-1..8`). Stage tokens: `--stage-bg`, `--stage-ink`,
  `--stage-ink-muted`, `--stage-grid`, `--stage-edge`.
- Canvas through `useHiDPICanvas` (sharp at devicePixelRatio, capped at 2, resizes with its box).
- Animation through `useAnimationLoop`: it stops when the stage is off screen, the tab is hidden or
  `running` is false. Start paused with `usePlayback` when the visitor prefers reduced motion (it does this
  by itself) and draw a finished static frame (pre-roll the simulation).
- Every control has a label (`Slider`, `Select`, `Toggle` require one). Pointer gestures (drag, wheel,
  pinch) always have a button or key alternative.
- Show the governing equation with `Formula` (KaTeX with the site's macros), label axes and units, and check
  known values in a test.
- Heavy work: Web Worker (`useWorker`), WebGL2 or typed-array loops. No third-party requests, no chart or 3D
  libraries.
- Update readouts at 5 to 10 Hz with `useSampler`, not every frame.
- The frame uses `position: fixed` in full-screen mode: do not wrap it in an element with `transform`, `filter`,
  `contain` or `container-type`.

## Share links and embed pages

Every explorer has a **Share** button in its stage toolbar (`kit/share.tsx`, `kit/SharePopover.tsx`). It gives
a link to the explorer as it is now and an `<iframe>` code for its embed page:

```
/math-chaos/lorenz-attractor/?explore=lorenz-attractor&presets=periodic&rayleigh-number=100.5#explorer
/embed/lorenz-attractor/?explore=lorenz-attractor&rayleigh-number=100.5      (add &theme=dark or light)
```

- Nothing to add in an explorer: `Slider`, `Select`, `Toggle`, `Presets` and the shared switches
  (`_algo/Segmented`, `_dynamics/Segmented`, `_shared/ViewSwitch`) report their value under a key made from
  their label ("Rayleigh number" becomes `rayleigh-number`). A link holds only the values that differ from the
  explorer's opening state.
- An opened link is applied in passes: switches and selects (three times, because a switch can bring up another
  one), then presets, then everything else. A control that only appears later takes its value when it mounts.
- State that no control shows goes through `useShareState(key, read, write)`; the Mandelbrot viewer shares
  its view that way (`view=cx_cy_r`).
- Values from the address are untrusted: numbers are clamped to the slider's range, options and presets must
  exist, anything else is ignored, and a link for another explorer is ignored.
- Keep labels stable: renaming a control changes its key, and older links then skip that value.
- `src/pages/embed/[id].astro` shows the explorer alone, with a link to its project page. Embed pages are
  `noindex`, out of the sitemap and out of search. The tests are in `tests/share.spec.ts`.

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
`poster-narrow.webp`. A `-card` variant (the running program alone, without the page around it) becomes
`poster-card.webp`, which heroes, cards and gallery tiles prefer because they crop to 16:10.

Explorers have posters too: a real 16:10 picture of each stage after it has run for a moment, in
`src/assets/explorers/<id>.webp`. After changing how an explorer looks, run `npm run build` then
`node scripts/capture-explorer-posters.mjs <id>` (add a recipe there if it needs longer or an interaction to
look its best) and commit the image. The page hero, the project cards and the home gallery all use one order:
the explorer poster, the demo poster, then the page's first picture (`src/lib/images.ts`, `hero-media.ts`).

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
| `useStoredFlag(key, fallback)` | `[value, set]`: a boolean the browser remembers (localStorage in try/catch, SSR-safe). |
| `useWorker(() => new Worker(new URL('./w.ts', import.meta.url), { type: 'module' }), onMessage?)` | `{ post, request, ready }`; in the worker file use `serveWorker` from `kit/workerHost`. |

Components

| Component | Notes |
| --- | --- |
| `ExplorerFrame` | The workbench layout, see above. |
| `PanelSection`, `Presets` | Panel sections and preset chips, see above. |
| `Stage` | Reserved aspect ratio (`aspect`, `narrowAspect`), full-screen button (also `F`; inside a frame it opens the workbench), PNG snapshot, `toolbar` and `overlay` slots, `touch`, `containerRef`. Put a `<canvas>` or `<svg>` in it at 100% size. |
| `Slider` | `label` (plain text, accessible name), optional `tex`, `min/max/step`, `log`, `unit`, `decimals`, `hint`; number field accepts typing (clamped on commit). |
| `Select`, `Toggle` (switch), `Button` (`primary`/`secondary`/`ghost`, `icon`), `ButtonRow` | |
| `Transport` | Play/pause, step, restart, speed. |
| `Formula` | KaTeX `renderToString` with `src/plugins/katex-macros.mjs`; `display` for block formulas. |
| `Readouts` / `Readout` | Rows of live values for the panel's "Values" section (tabular numbers, units, one-line notes). |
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
