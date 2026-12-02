# Mandelbrot Fractal Generator

A browser app that draws the Mandelbrot set on a canvas and lets you dive into it: click, drag,
pinch, scroll or use the keyboard. It is plain HTML, CSS and JavaScript with no libraries and no
build step. The picture is computed in the background by Web Workers, coarse first and then sharp,
so the page never freezes; colours are smooth; the address of the page describes the view, so a
link can be shared. It opens fullscreen on desktop, and on phones and tablets it works with taps,
drags and pinches.

<img src="screenshots/seahorse-fire.jpg" alt="A spiral in the seahorse valley, magnified 36,000 times, in the fire colour scheme" width="600">

## Run locally

Serve this folder with any static web server and open it in a browser, for example:

```sh
python3 -m http.server 8000
# then open http://localhost:8000/
```

All paths in the page are relative, so it also works from a sub-folder of a web site, and opening
`index.html` straight from disk works too (without Web Workers, see below). `404.html` is for static
hosts such as GitHub Pages, which serve it for every missing URL: it walks up the missing path and
sends the browser to the nearest folder that holds the app.

## Controls

| Action | Mouse and keyboard | Touch |
| --- | --- | --- |
| Launch | "Launch Fractal", or 448 / 896 / 1792 for a higher maximum escape time | tap |
| Zoom in 5x, centred on a point | click | tap with 1 finger |
| Zoom out 5x | Alt-click (Option-click) or right-click, centred on the point | tap with 2 fingers (about the centre) |
| Whole set again | Shift-click, `0` or `Home` | tap with 3 fingers |
| Back to the launch page | `Esc` (also leaves fullscreen) | tap with 4 fingers |
| Move the view | drag, or the arrow keys (Shift: 5 times as far) | drag with 1 finger |
| Zoom smoothly | mouse wheel (the point under the pointer stays put), `+` / `-` (2x) | pinch with 2 fingers |
| Zoom to a box | Shift-drag or right-drag draws a rubber band | |
| Starting view | `R` | |
| Smooth colours on or off | `S` | toolbar |
| Colour scheme / maximum escape time | `C` / `E` (with Shift: backwards) | toolbar |
| Save the picture as PNG | `P` | toolbar |
| Copy a link to the view | `L` | toolbar |
| Fullscreen on or off | `F` | toolbar |
| List of keys | `?` or `H` | toolbar |

A toolbar at the bottom repeats these actions for touch screens. While a drag, pinch or wheel
gesture goes on, the last picture is moved and scaled at once and the real picture is computed when
you let go. The launch buttons set the maximum escape time (224 by default). The view is kept when
you go back to the launch page, so you can relaunch the same place with more detail.

**Address bar.** While you explore, the address carries the view:
`#x=-0.74364&y=0.13182&w=0.0001&m=1792&s=1&p=fire` is the centre $x + iy$, the width $w$ of the
visible part of the plane, the maximum escape time $m$, smooth colours (`s`) and the colour scheme
(`p`). Opening such a link goes straight to that view. Only plain numbers in sensible ranges are
accepted (centre within 4 of the origin, width from $10^{-14}$ to 100), everything else is ignored.

**Accessibility.** The picture is focusable and has a text description of the view that is updated
as you move; a live region announces the new centre and magnification; every control is a button
with a name; the help dialog keeps the focus and closes with `Esc`; focus rings are visible; touch
targets are at least 40 px; animations are off when the system asks for reduced motion. The layout
works from 320 px wide (the toolbar wraps into rows).

## The mathematics

**Escape time.** Each pixel is a point $c = x + iy$ of the complex plane, with the imaginary axis
pointing up. Starting from $z_0 = 0$ the app iterates

$$z_{n+1} = z_n^2 + c$$

and records the escape time $n(c) = \min(M, \min\{n \ge 1 : |z_n| > 2\})$, where $M$ is the
maximum escape time. Once $|z_n| > 2$ (with $|c| \le 2$) we have
$|z_{n+1}| \ge |z_n|^2 - |c| > |z_n|$, so the orbit runs off to infinity; a point with $|c| > 2$
escapes at the first step. The test is written $x_n^2 + y_n^2 > 4$, and the squares are reused in
the next step. Points with $n(c) = M$ are taken to be in the set and drawn dark green; escape
times of 2 or less (the far outside) are black. With this convention $c = -2$ is in the set
($z$: $0, -2, 2, 2, \dots$ never exceeds 2).

**Skipping the big components.** Points of the main cardioid (the image of $|w| \le 1$ under
$w \mapsto w/2 - w^2/4$) and of the period-2 disc $|c + 1| \le \tfrac14$ never escape. With
$q = (x - \tfrac14)^2 + y^2$ they satisfy $q\,(q + x - \tfrac14) \le \tfrac14 y^2$ or
$(x + 1)^2 + y^2 \le \tfrac1{16}$, so they get $n = M$ without iterating. Other interior points
are recognised by Brent's cycle test: the orbit is compared with the point it had at the last
power-of-two step, and once it returns to within $10^{-15}$ it has settled on an attracting cycle
and never escapes. On the whole set at $M = 1792$ this cuts a $1600 \times 1000$ draw from 3.6 s to
0.4 s.

**Smooth colouring.** Integer escape times make visible bands. For a point that escapes, the app
continues to $|z_n| > 256$ and uses the continuous value

$$\nu = n - \log_2 \ln |z_n| ,$$

which is independent of the bailout radius for large $|z_n|$ (each step squares $|z|$, so
$\ln|z_{n+1}| \approx 2\ln|z_n|$ and one step more subtracts exactly 1 from $\log_2 \ln |z|$). It
agrees with the integer escape time to within a few steps (on average to 0.1) and has no jumps
between bands. Colours are then interpolated linearly between the two nearest table entries.
Smooth colouring can be switched off (`S`) to see the bands of the plain escape times.

**Colour schemes.** `cube` (the default) is a path along the edges of the RGB colour cube that
visits all eight corners, black → green → cyan → blue → magenta → red → yellow → white. Neighbouring
corners differ in one channel (the corners form a Gray code), so each of the 7 segments ramps a
single channel. The escape times $1 \dots M - 1$ are spread evenly over the path: with $s = M/7$
steps per segment, escape time $n$ lies in segment $\lfloor n/s \rfloor$ at level
$\lfloor 256\,(n \bmod s)/s \rfloor$ of that channel. A segment has at most 256 levels, which is why
$M$ is limited to $7 \cdot 256 = 1792$; it is at least 14 and rounded down to a multiple of 7. A
larger $M$ therefore spreads the same colours over more escape times, so the colouring changes
with it. `classic` has seven cases that each hold two channels at 0 or 255 and ramp the third
(G up; B up with G = 255; R up with G = B = 255; R up with B = 255; G up with R = B = 255; G up with
R = 255; B up with R = G = 255), so white appears at the end of cases 2, 4 and 6. `fire`, `ice`, `rainbow` and `grey` are cyclic: one
turn of the gradient takes 64, 64, 48 and 32 escape times, so deep zooms with a large $M$ show many
turns. A palette change recolours the stored samples and does not compute anything again.

**View and limits.** The default view, $-2.1 \le x \le 0.8$ and $-1.2 \le y \le 1.2$, is widened about
its centre along one axis to match the shape of the canvas, so the set is never stretched. The
canvas has one pixel per device pixel (at most about 8 million pixels; a larger window is drawn
smaller and stretched), and every pixel is sampled at its centre. Doubles carry 53 bits: when a
pixel would be narrower than 16 units in the last place ($\approx 3.5 \cdot 10^{-15}$ near the
origin, a magnification of about $10^{12}$ on a 1000 px wide canvas) the view stops zooming and the
page says so; zooming out stops at a width of 100, and the centre stays within 4 of the origin.

## Code

| File | Contents |
| --- | --- |
| `index.html`, `css/style.css` | the launch page, the fullscreen stage, toolbar and help dialog |
| `js/engine.js` | the numbers: escape time and smooth count of a point, colour tables, cells of samples, painting (no DOM; used by the page, the workers and the tests) |
| `js/mandelbrot.js` | the renderer: `Fractal` with its `update(options)` API (no DOM access when it loads) |
| `js/progressive.js`, `js/worker.js` | background drawing: passes, bands, a pool of Web Workers, the same on the page thread when workers are not available |
| `js/viewstate.js` | the view as text for the address bar, with validation |
| `js/viewer.js` | launch page, fullscreen, mouse, touch and keyboard input, toolbar, help dialog, the address bar |
| `404.html` | sends missing URLs back to the app |
| `manifest.webmanifest`, `icons/` | web app manifest and icons (the icon is the main cardioid, the period-2 disc and two period-3 bulbs) |

**Progressive drawing.** A canvas of 120,000 pixels or more is drawn in two passes: first one sample
per $8 \times 8$ block (1/64 of the work, it appears in a few milliseconds), then every pixel, in
bands of rows that the workers pick up as they get free. A new request (another zoom while drawing)
cancels the queue, and late results are ignored. Without workers (a page opened from disk, or a
browser that refuses them) the same bands are computed on the page, one per timer tick, so the page
stays responsive. The content security policy of the page allows only its own scripts and workers.

Measured in headless Chromium on a shared 4-core machine at $1600 \times 1000$ pixels, integer
colouring, $M = 1792$:

| View | plain loop, main thread | engine, main thread | engine, 4 workers |
| --- | --- | --- | --- |
| whole set ($M = 224$) | 355 ms | 361 ms | 252 ms |
| whole set ($M = 1792$) | 3572 ms | 373 ms | 435 ms |
| seahorse valley, width $10^{-4}$ | 1288 ms | 1397 ms | 1080 ms |

### Renderer API

```js
const fractal = new mandelbrot.Fractal(canvas); // also available as the global Fractal
fractal.update({ pxWidth: 1600, pxHeight: 1000, maxEscapeTime: 448 }); // true if it redrew
```

`update(options)` applies the options it is given, in the order below, and redraws once if
anything changed. Every option is optional. By default the picture is computed at once on the
calling thread; `new mandelbrot.Fractal(canvas, { renderer: new mandelbrot.ProgressiveRenderer() })`
draws in the background instead.

| Option | Effect |
| --- | --- |
| `distortion: bool` | `true` shows rectangles as given, even if their shape differs from the canvas; `false` (default) widens them to fit |
| `pxWidth`, `pxHeight` | resize the canvas (1 to 8192 each, at most 36 million pixels), refitting the last requested rectangle |
| `defaults: true` | default view and maximum escape time, which also become the starting options |
| `resetToDefaultCords: true` | default view |
| `resetCords: true`, `resetMaxEscapeTime: true` | back to the starting view / maximum escape time |
| `cords: {xCartMin, xCartMax, yCartMin, yCartMax}` | show this rectangle of the plane (numbers that are not finite, or an empty rectangle, are ignored) |
| `maxEscapeTime: number` | set $M$ (clamped to 14-1792, rounded down to a multiple of 7) |
| `palette: name` | `cube`, `classic`, `fire`, `ice`, `rainbow` or `grey` |
| `smooth: bool` | smooth colouring (default `true`) |
| `zoomInPxPoint: {xPx, yPx}` / `zoomOutPxPoint: {xPx, yPx}` | zoom in / out 5x, centred on the plane point under that canvas position |
| `zoomInPxBox: {xPxMin, xPxMax, yPxMin, yPxMax}` | show the plane rectangle under that canvas box |
| `setAsStartingOptions: true` | remember the current view and $M$ as the starting options |

The renderer also exposes `cords` (the rectangle shown), `centre`, `viewWidth`, `magnification`,
`maxEscapeTime`, `paletteName`, `smooth`, `atZoomLimit`, `zoomLimits()`, `escapeTime(x, y)`,
`smoothEscapeTime(x, y)`, `colour(n)`, `pixelToX(px)`, `pixelToY(py)` and `recolour()`.

## Tests

```sh
node --test tests/*.test.js
```

* `tests/fractal.test.js` runs `js/mandelbrot.js` in Node 20 or newer (no packages): escape times of
  known points (0, -1, -1.5, -1.75, -2, 1/4, $i$ and a period-3 centre are inside; 1 escapes after 3
  steps, 2 after 2, 3 after 1) and of 500 points against an independent loop, the limits on $M$, the
  palette, the pixel mapping, the aspect fitting, point and box zooms, starting options and resets,
  resizing, the orientation of the drawn image, the zoom limits, bad option values, smooth colours,
  the `Fractal` global, and that `update()` redraws only on a change and logs nothing.
* `tests/engine.test.js`: 9,000 points (interior, boundary, needle and cusp) against the plain
  loop, so the cardioid test and the cycle test never change an answer; smooth values against the
  integer ones, their continuity, their range; all six palettes; cell rendering and painting.
* `tests/progressive.test.js`: every band of every pass is planned exactly once; a render on the
  page thread gives exactly the picture of a single draw; a second render cancels the first; a
  palette change recolours without computing.
* `tests/viewstate.test.js`: the address format round-trips, and 25 malformed or hostile
  addresses are rejected.
* `tests/smoke.test.js` serves the app under a sub-path and drives it in headless Chromium through
  [Playwright](https://playwright.dev/): icons and manifest load, workers draw the same picture
  as a direct draw, clicks, Alt-, Shift- and right-clicks, drags, rubber-band boxes, wheel zoom,
  keys, real touch input (1- to 4-finger taps, a one-finger drag, a two-finger pinch), the help
  dialog, PNG saving, accessibility names, the address bar and shared links, Esc, an empty
  console, and a missing URL leading back to the app; the page opened from disk (`file://`); and a
  375 px wide phone screen. It is skipped when the `playwright` package is not installed.

## Screenshots

<img src="screenshots/launch-page.jpg" alt="The launch page" width="600">

<img src="screenshots/whole-set.jpg" alt="The whole set, smooth colours, maximum escape time 448" width="600">

<img src="screenshots/seahorse-spiral.jpg" alt="A double spiral in the seahorse valley, maximum escape time 1792" width="600">

<img src="screenshots/valley-ice.jpg" alt="The seahorse valley in the ice colour scheme" width="600">

<img src="screenshots/triple-spiral.jpg" alt="Spirals along the period-3 bulb in the rainbow scheme" width="600">

<img src="screenshots/classic-bands.jpg" alt="The classic seven-case palette without smoothing" width="600">

<img src="screenshots/help.jpg" alt="The help dialog" width="600">

<img src="screenshots/phone.jpg" alt="A phone screen with the toolbar" width="300">
