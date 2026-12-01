# Mandelbrot Fractal Generator

A browser app that draws the Mandelbrot set on a canvas and lets you dive into it with clicks or
taps. It is plain HTML, CSS and JavaScript with no libraries and no build step. The picture opens
fullscreen on desktop, and on phones and tablets the number of fingers in a tap picks the action.

<img src="screenshots/whole-set.jpg" alt="The whole Mandelbrot set" width="600">

## Run locally

Serve this folder with any static web server and open it in a browser, for example:

```sh
python3 -m http.server 8000
# then open http://localhost:8000/
```

All paths in the page are relative, so it also works from a sub-folder of a web site, and opening
`index.html` straight from disk works too. `404.html` is for static hosts such as GitHub Pages,
which serve it for every missing URL: it walks up the missing path and sends the browser to the
nearest folder that holds the app.

## Controls

| Action | Mouse and keyboard | Touch |
| --- | --- | --- |
| Launch | "Launch Fractal", or 448 / 896 / 1792 for a higher maximum escape time | tap |
| Zoom in 5x, centred on a point | click | tap with 1 finger |
| Zoom out 5x | Alt-click (Option-click), centred on the point | tap with 2 fingers (about the centre) |
| Whole set again | Shift-click | tap with 3 fingers |
| Back to the launch page | Esc (also leaves fullscreen) | tap with 4 fingers |

The launch buttons set the maximum escape time (224 by default). The view is kept when you go
back to the launch page, so you can relaunch the same place with more detail.

## The mathematics

**Escape time.** Each pixel is a point $c = x + iy$ of the complex plane, with the imaginary axis
pointing up. Starting from $z_0 = 0$ the app iterates

$$z_{n+1} = z_n^2 + c$$

and records the escape time $n(c) = \min(M, \min\{n \ge 1 : |z_n| > 2\})$, where $M$ is the
maximum escape time. Once $|z_n| > 2$ (with $|c| \le 2$) we have
$|z_{n+1}| \ge |z_n|^2 - |c| > |z_n|$, so the orbit runs off to infinity; a point with $|c| > 2$
escapes at the first step. The test is written $x_n^2 + y_n^2 > 4$, and the squares are reused in
the next step. Points with $n(c) = M$ are taken to be in the set and drawn dark green.

**Skipping the big components.** Points of the main cardioid (the image of $|w| \le 1$ under
$w \mapsto w/2 - w^2/4$) and of the period-2 disc $|c + 1| \le \tfrac14$ never escape. With
$q = (x - \tfrac14)^2 + y^2$ they satisfy $q\,(q + x - \tfrac14) \le \tfrac14 y^2$ or
$(x + 1)^2 + y^2 \le \tfrac1{16}$, so they get $n = M$ without iterating.

**Colours.** The palette is a path along the edges of the RGB colour cube that visits all eight
corners, black → green → cyan → blue → magenta → red → yellow → white. Neighbouring corners differ
in one channel (the corners form a Gray code), so each of the 7 segments ramps a single channel.
The escape times $1 \dots M - 1$ are spread evenly over the path: with $s = M/7$ steps per segment,
escape time $n$ lies in segment $\lfloor n/s \rfloor$ at level $\lfloor 256\,(n \bmod s)/s \rfloor$
of that channel. A segment has at most 256 levels, which is why $M$ is limited to
$7 \cdot 256 = 1792$; it is at least 14 and rounded down to a multiple of 7. A larger $M$ therefore
spreads the same colours over more escape times, so the colouring changes with it.

**View.** The default view, $-2.1 \le x \le 0.8$ and $-1.2 \le y \le 1.2$, is widened about its
centre along one axis to match the shape of the canvas, so the set is never stretched. The canvas
has one pixel per device pixel, and every pixel is sampled at its centre.

## Code

| File | Contents |
| --- | --- |
| `index.html`, `css/style.css` | the launch page and the fullscreen stage |
| `js/mandelbrot.js` | the renderer: `Fractal` with its `update(options)` API (no DOM access when it loads) |
| `js/viewer.js` | launch page, fullscreen, mouse and touch input, the "Drawing…" sign |
| `404.html` | sends missing URLs back to the app |
| `manifest.webmanifest`, `icons/` | web app manifest and icons (the icon is the main cardioid, the period-2 disc and two period-3 bulbs) |

A draw runs on the main thread; the viewer shows the "Drawing…" sign first, merges requests made
before the draw starts, and ignores clicks made while the page was busy. In headless Chromium a
2880 x 1800 canvas takes about 0.2 s at $M = 224$ and 0.7 s at $M = 1792$.

### Renderer API

```js
const fractal = new mandelbrot.Fractal(canvas); // window.mandelbrot.Fractal
fractal.update({ pxWidth: 1600, pxHeight: 1000, maxEscapeTime: 448 }); // true if it redrew
```

`update(options)` applies the options it is given, in the order below, and redraws once if
anything changed. Every option is optional.

| Option | Effect |
| --- | --- |
| `distortion: bool` | `true` shows rectangles as given, even if their shape differs from the canvas; `false` (default) widens them to fit |
| `pxWidth`, `pxHeight` | resize the canvas, refitting the last requested rectangle |
| `defaults: true` | default view and maximum escape time, which also become the starting options |
| `resetToDefaultCords: true` | default view |
| `resetCords: true`, `resetMaxEscapeTime: true` | back to the starting view / maximum escape time |
| `cords: {xCartMin, xCartMax, yCartMin, yCartMax}` | show this rectangle of the plane |
| `maxEscapeTime: number` | set $M$ (clamped to 14-1792, rounded down to a multiple of 7) |
| `zoomInPxPoint: {xPx, yPx}` / `zoomOutPxPoint: {xPx, yPx}` | zoom in / out 5x, centred on the plane point under that canvas position |
| `zoomInPxBox: {xPxMin, xPxMax, yPxMin, yPxMax}` | show the plane rectangle under that canvas box |
| `setAsStartingOptions: true` | remember the current view and $M$ as the starting options |

The renderer also exposes `cords` (the rectangle shown), `maxEscapeTime`, `escapeTime(x, y)`,
`colour(n)`, `pixelToX(px)` and `pixelToY(py)`.

## Tests

```sh
node --test tests/fractal.test.js tests/smoke.test.js
```

`tests/fractal.test.js` runs `js/mandelbrot.js` in Node 20 or newer (no packages): escape times of
known points (0, -1, -1.5, -1.75, -2, 1/4, $i$ and a period-3 centre are inside; 1 escapes after 3
steps, 2 after 2, 3 after 1) and of 500 points against an independent loop, the limits on $M$, the
palette (bytes, one channel changing at a time, the cube corners in order, distinct colours), the
pixel mapping, the aspect fitting, point and box zooms, starting options and resets, resizing, the
orientation of the drawn image, and that `update()` redraws only on a change and logs nothing.
`tests/smoke.test.js` serves the app under a sub-path and drives it in headless Chromium through
[Playwright](https://playwright.dev/): icons and manifest load, the canvas is drawn, clicks, Alt- and
Shift-clicks and 1- to 4-finger taps do what the table above says, relaunching keeps the place, Esc
returns to the launch page, the console stays empty, and a missing URL leads back to the app. It is
skipped when the `playwright` package is not installed.

## Screenshots

<img src="screenshots/launch-page.jpg" alt="The launch page" width="600">

<img src="screenshots/seahorse-spiral.jpg" alt="A spiral in the seahorse valley, maximum escape time 1792" width="600">

<img src="screenshots/triple-spiral.jpg" alt="Spirals near the period-3 bulb, maximum escape time 1792" width="600">
