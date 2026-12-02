// The page around the renderer: launch screen, fullscreen, mouse, touch and keyboard input, the
// toolbar, the help dialog and the address bar. It talks to the renderer through Fractal#update
// (see js/mandelbrot.js) and draws in the background with js/progressive.js.
(function () {
  'use strict';

  const { Fractal, ProgressiveRenderer, viewstate } = window.mandelbrot;
  const TAP_MAX_MS = 600; // a touch held longer than this is not a tap
  const TAP_MAX_TRAVEL = 12; // CSS pixels a finger may slide during a tap
  const MOUSE_DRAG_START = 4; // CSS pixels the mouse must move before a press becomes a drag
  const MIN_BOX = 8; // CSS pixels: a smaller rubber band is ignored
  const WHEEL_COMMIT_MS = 140;
  const PIXEL_BUDGET = 8e6; // canvas pixels above which the picture is drawn smaller and stretched
  const KEY_PAN = 0.1; // fraction of the view moved by an arrow key
  const ESCAPE_TIMES = [224, 448, 896, 1792];

  // ?embed=1: shown inside another page (the documentation site), which supplies the frame, the
  // fullscreen button and the start screen. The picture opens at once and there is no Exit.
  const EMBEDDED = new URLSearchParams(window.location.search).get('embed') === '1';
  if (EMBEDDED) document.documentElement.classList.add('embed');

  const $ = (id) => document.getElementById(id);
  const el = {
    launchPage: $('launch-page'),
    launchButton: $('launch-fractal'),
    escapeButtons: Array.from(document.querySelectorAll('[data-escape-time]')),
    stage: $('stage'),
    canvas: $('fractal-canvas'),
    box: $('box'),
    busy: $('drawing'),
    readout: $('readout'),
    announce: $('announce'),
    toast: $('toast'),
    toolbar: $('toolbar'),
    help: $('help'),
    helpClose: $('help-close'),
    smoothButton: document.querySelector('[data-action="smooth"]'),
    detailButton: document.querySelector('[data-action="detail"]'),
  };

  const renderer = new ProgressiveRenderer();
  const viewer = {
    el,
    renderer,
    fractal: new Fractal(el.canvas, { renderer }),
    exploring: false,
    drawing: false, // a draw is running
    drawnAt: 0, // performance.now() when the last draw finished
    lastDrawMs: 0,
    wentFullscreen: false,
  };
  window.mandelbrot.viewer = viewer;
  const fractal = viewer.fractal;

  // --- drawing ----------------------------------------------------------------------------------

  let busyTimer = 0;
  let announceTimer = 0;
  let hashTimer = 0;

  renderer.onstart = () => {
    viewer.drawing = true;
    clearTimeout(busyTimer);
    // a draw that finishes at once needs no sign
    busyTimer = setTimeout(() => { if (viewer.drawing) el.busy.hidden = false; }, 250);
  };
  renderer.onprogress = (fraction) => {
    el.busy.textContent = `Drawing… ${Math.round(fraction * 100)}%`;
  };
  renderer.ondone = (ms) => {
    viewer.drawing = false;
    viewer.drawnAt = performance.now();
    viewer.lastDrawMs = ms;
    clearTimeout(busyTimer);
    el.busy.hidden = true;
    updateReadout();
  };

  function stopDrawing() {
    renderer.cancel();
    viewer.drawing = false;
    clearTimeout(busyTimer);
    el.busy.hidden = true;
  }

  // Applies options to the renderer; a draw that finds nothing to change still repaints the canvas.
  function draw(options) {
    const changed = fractal.update(options);
    if (!changed && !fractal.valuesReady && !viewer.drawing) fractal.draw();
    if (fractal.atZoomLimit) toast('Zoom limit of double precision reached');
    updateReadout();
    scheduleHash();
    return changed;
  }

  function canvasSize() {
    const cssWidth = Math.max(1, el.stage.clientWidth);
    const cssHeight = Math.max(1, el.stage.clientHeight);
    const ratio = Math.min(window.devicePixelRatio || 1, Math.sqrt(PIXEL_BUDGET / (cssWidth * cssHeight)));
    return {
      pxWidth: Math.max(1, Math.round(cssWidth * ratio)),
      pxHeight: Math.max(1, Math.round(cssHeight * ratio)),
    };
  }

  // Canvas pixel under a point given in client (CSS) coordinates.
  function canvasPoint(clientX, clientY) {
    const box = el.canvas.getBoundingClientRect();
    return {
      xPx: ((clientX - box.left) * el.canvas.width) / box.width,
      yPx: ((clientY - box.top) * el.canvas.height) / box.height,
    };
  }

  // --- readout, announcements, messages ---------------------------------------------------------

  function formatMagnification(m) {
    if (m < 10) return m.toFixed(2);
    if (m < 1000) return m.toFixed(0);
    return m.toExponential(2).replace('e+', 'e');
  }

  function digitsFor(width) {
    return Math.max(4, Math.min(17, Math.ceil(-Math.log10(width)) + 3));
  }

  function describeView() {
    const c = fractal.centre;
    const d = digitsFor(fractal.viewWidth);
    const sign = c.y < 0 ? '−' : '+';
    return `${c.x.toFixed(d)} ${sign} ${Math.abs(c.y).toFixed(d)}i`;
  }

  function updateReadout() {
    const speed = viewer.lastDrawMs ? ` · ${viewer.lastDrawMs < 1000 ? `${Math.round(viewer.lastDrawMs)} ms` : `${(viewer.lastDrawMs / 1000).toFixed(2)} s`}` : '';
    el.readout.textContent = `c = ${describeView()} · ×${formatMagnification(fractal.magnification)} · M ${fractal.maxEscapeTime}${speed}`;
    el.smoothButton.setAttribute('aria-pressed', String(fractal.smooth));
    el.detailButton.textContent = `Detail ${fractal.maxEscapeTime}`;
    el.canvas.setAttribute('aria-label', `The Mandelbrot set, centred on ${describeView()}, magnified ${formatMagnification(fractal.magnification)} times, maximum escape time ${fractal.maxEscapeTime}. Press question mark for the keys.`);
    clearTimeout(announceTimer);
    announceTimer = setTimeout(() => {
      el.announce.textContent = `Centre ${describeView()}, magnification ${formatMagnification(fractal.magnification)}, maximum escape time ${fractal.maxEscapeTime}.`;
    }, 600);
  }

  let toastTimer = 0;
  function toast(text) {
    el.toast.textContent = text;
    el.toast.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { el.toast.hidden = true; }, 2500);
  }

  // --- the address bar ---------------------------------------------------------------------------

  function currentState() {
    const c = fractal.centre;
    return {
      x: c.x, y: c.y, width: fractal.viewWidth, max: fractal.maxEscapeTime, smooth: fractal.smooth, palette: fractal.paletteName,
    };
  }

  function scheduleHash() {
    clearTimeout(hashTimer);
    hashTimer = setTimeout(writeHash, 300);
  }

  function writeHash() {
    if (!viewer.exploring) return;
    try {
      history.replaceState(null, '', location.pathname + location.search + viewstate.format(currentState()));
    } catch {
      // some sandboxes do not allow it; the view just is not shown in the address
    }
  }

  function clearHash() {
    clearTimeout(hashTimer);
    try {
      if (location.hash) history.replaceState(null, '', location.pathname + location.search);
    } catch {
      // see writeHash
    }
  }

  // Shows the view described by the address, if it describes one. Returns whether it did.
  function applyHash() {
    const state = viewstate.parse(location.hash, Fractal.PALETTE_NAMES);
    if (!state) return false;
    show();
    const size = canvasSize();
    const height = (state.width * size.pxHeight) / size.pxWidth;
    const options = Object.assign({
      cords: {
        xCartMin: state.x - state.width / 2, xCartMax: state.x + state.width / 2, yCartMin: state.y - height / 2, yCartMax: state.y + height / 2,
      },
    }, size);
    if (state.max !== undefined) options.maxEscapeTime = state.max;
    if (state.smooth !== undefined) options.smooth = state.smooth;
    if (state.palette !== undefined) options.palette = state.palette;
    draw(options);
    return true;
  }

  // --- launch page and fullscreen ---------------------------------------------------------------

  function fullscreenElement() {
    return document.fullscreenElement || document.webkitFullscreenElement || null;
  }

  function enterFullscreen() {
    const root = document.documentElement;
    const request = root.requestFullscreen || root.webkitRequestFullscreen;
    if (!request) return; // e.g. iPhone Safari: the page fills the screen anyway
    try {
      const result = request.call(root, { navigationUI: 'hide' });
      viewer.wentFullscreen = true;
      if (result && typeof result.catch === 'function') {
        result.catch(() => { viewer.wentFullscreen = false; });
      }
    } catch {
      viewer.wentFullscreen = false;
    }
  }

  function exitFullscreen() {
    viewer.wentFullscreen = false;
    if (!fullscreenElement()) return;
    const exit = document.exitFullscreen || document.webkitExitFullscreen;
    const result = exit && exit.call(document);
    if (result && typeof result.catch === 'function') result.catch(() => {});
  }

  function toggleFullscreen() {
    if (fullscreenElement()) exitFullscreen();
    else enterFullscreen();
  }

  function show() {
    viewer.exploring = true;
    document.body.classList.add('exploring');
    el.launchPage.hidden = true;
    el.stage.hidden = false;
  }

  function launch(maxEscapeTime) {
    show();
    enterFullscreen();
    draw(Object.assign({ maxEscapeTime }, canvasSize()));
    el.canvas.focus({ preventScroll: true });
  }

  function leave() {
    if (!viewer.exploring || EMBEDDED) return;
    stopDrawing();
    closeHelp();
    viewer.exploring = false;
    document.body.classList.remove('exploring');
    el.stage.hidden = true;
    el.launchPage.hidden = false;
    exitFullscreen();
    clearHash();
    el.launchButton.focus();
  }

  function onFullscreenChange() {
    // Esc in fullscreen is handled by the browser, which only reports that fullscreen ended.
    if (!fullscreenElement() && viewer.wentFullscreen) leave();
  }

  el.launchButton.addEventListener('click', () => launch(Fractal.DEFAULT_MAX_ESCAPE_TIME));
  for (const button of el.escapeButtons) {
    button.addEventListener('click', () => launch(Number(button.dataset.escapeTime)));
  }
  document.addEventListener('fullscreenchange', onFullscreenChange);
  document.addEventListener('webkitfullscreenchange', onFullscreenChange);
  window.addEventListener('hashchange', () => { applyHash(); });

  let resizeTimer = 0;
  window.addEventListener('resize', () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => {
      if (viewer.exploring) draw(canvasSize());
    }, 150);
  });

  // --- moving the picture before it is recomputed ----------------------------------------------
  // A transform {s, tx, ty} maps a canvas pixel p of the picture on screen to s * p + (tx, ty).
  // While a gesture is going on the last picture is shown under that transform; at its end the
  // plane rectangle that the transform shows is handed to the renderer.

  let frame = null; // copy of the canvas taken when a gesture starts
  let transform = { s: 1, tx: 0, ty: 0 };

  function snapshotFrame() {
    stopDrawing();
    if (!frame) frame = document.createElement('canvas');
    frame.width = el.canvas.width;
    frame.height = el.canvas.height;
    frame.getContext('2d').drawImage(el.canvas, 0, 0);
    fractal.valuesReady = false; // the canvas is about to show something else
    transform = { s: 1, tx: 0, ty: 0 };
  }

  function showTransform(t) {
    const limits = fractal.zoomLimits();
    const width = fractal.viewWidth;
    const s = Math.min(width / limits.minWidth, Math.max(width / limits.maxWidth, t.s));
    transform = { s, tx: t.tx, ty: t.ty };
    const context = el.canvas.getContext('2d');
    context.save();
    context.setTransform(1, 0, 0, 1, 0, 0);
    context.fillStyle = '#000';
    context.fillRect(0, 0, el.canvas.width, el.canvas.height);
    context.setTransform(s, 0, 0, s, transform.tx, transform.ty);
    context.drawImage(frame, 0, 0);
    context.restore();
  }

  // The transform that zooms by `factor` about canvas position (ax, ay) after `base`.
  function zoomed(base, factor, ax, ay) {
    return { s: base.s * factor, tx: factor * base.tx + (1 - factor) * ax, ty: factor * base.ty + (1 - factor) * ay };
  }

  function commit(t) {
    const w = el.canvas.width;
    const h = el.canvas.height;
    const options = {
      cords: {
        xCartMin: fractal.pixelToX(-t.tx / t.s),
        xCartMax: fractal.pixelToX((w - t.tx) / t.s),
        yCartMin: fractal.pixelToY((h - t.ty) / t.s),
        yCartMax: fractal.pixelToY(-t.ty / t.s),
      },
    };
    transform = { s: 1, tx: 0, ty: 0 };
    gesture = null;
    draw(options);
  }

  // Zoom or move by a step (keyboard, toolbar): show the move at once, then commit it.
  function step(factor, panX, panY) {
    snapshotFrame();
    const w = el.canvas.width;
    const h = el.canvas.height;
    const t = zoomed({ s: 1, tx: panX * w, ty: panY * h }, factor, w / 2, h / 2);
    showTransform(t);
    commit(transform);
  }

  // --- mouse and touch: pointer events ----------------------------------------------------------

  const pointers = new Map(); // pointerId -> {x, y, startX, startY}, client pixels
  let gesture = null; // the press that is going on: see pointerdown
  let wheelTimer = 0;
  let wheelActive = false;

  function distance(a, b) {
    return Math.hypot(a.x - b.x, a.y - b.y);
  }

  function pair() {
    const [a, b] = Array.from(pointers.values());
    return { dist: distance(a, b), mid: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 } };
  }

  function cssToCanvas() {
    return el.canvas.width / el.canvas.getBoundingClientRect().width;
  }

  function updateBox(a, b) {
    const stage = el.stage.getBoundingClientRect();
    el.box.hidden = false;
    el.box.style.left = `${Math.min(a.x, b.x) - stage.left}px`;
    el.box.style.top = `${Math.min(a.y, b.y) - stage.top}px`;
    el.box.style.width = `${Math.abs(a.x - b.x)}px`;
    el.box.style.height = `${Math.abs(a.y - b.y)}px`;
  }

  el.canvas.addEventListener('contextmenu', (event) => event.preventDefault());

  el.canvas.addEventListener('pointerdown', (event) => {
    if (!viewer.exploring || (event.pointerType === 'mouse' && event.button !== 0 && event.button !== 2)) return;
    flushWheel();
    el.canvas.setPointerCapture(event.pointerId);
    el.canvas.focus({ preventScroll: true });
    if (pointers.size === 0) {
      gesture = {
        touch: event.pointerType !== 'mouse',
        button: event.button,
        shift: event.shiftKey,
        alt: event.altKey,
        startedAt: event.timeStamp,
        start: { x: event.clientX, y: event.clientY },
        fingers: 0,
        mode: null, // 'pan', 'box', 'pinch' or 'done'
        pinch: null,
      };
    }
    if (!gesture) return;
    pointers.set(event.pointerId, { x: event.clientX, y: event.clientY, startX: event.clientX, startY: event.clientY });
    gesture.fingers = Math.max(gesture.fingers, pointers.size);
    if (pointers.size === 2 && gesture.mode === 'pan') beginPinch(); // a second finger turns a drag into a pinch
    if (pointers.size > 2 && (gesture.mode === 'pan' || gesture.mode === 'pinch')) {
      commit(transform);
      gesture = { mode: 'done', fingers: pointers.size };
    }
  });

  function beginPinch() {
    // the pinch continues from whatever the drag has shown so far
    gesture.mode = 'pinch';
    gesture.pinch = Object.assign(pair(), { base: Object.assign({}, transform) });
  }

  el.canvas.addEventListener('pointermove', (event) => {
    const p = pointers.get(event.pointerId);
    if (!p || !gesture) return;
    p.x = event.clientX;
    p.y = event.clientY;
    const k = cssToCanvas();
    if (pointers.size === 1 && gesture.fingers === 1) {
      const travel = Math.hypot(p.x - gesture.start.x, p.y - gesture.start.y);
      if (!gesture.mode && travel > (gesture.touch ? TAP_MAX_TRAVEL : MOUSE_DRAG_START)) {
        gesture.mode = !gesture.touch && (gesture.button === 2 || gesture.shift) ? 'box' : 'pan';
        if (gesture.mode === 'pan') snapshotFrame();
      }
      if (gesture.mode === 'pan') showTransform({ s: 1, tx: (p.x - gesture.start.x) * k, ty: (p.y - gesture.start.y) * k });
      else if (gesture.mode === 'box') updateBox(gesture.start, p);
    } else if (pointers.size === 2 && gesture.fingers === 2 && gesture.mode !== 'done') {
      const now = pair();
      if (!gesture.mode) {
        const start = [...pointers.values()];
        const dist0 = distance({ x: start[0].startX, y: start[0].startY }, { x: start[1].startX, y: start[1].startY });
        const mid0 = { x: (start[0].startX + start[1].startX) / 2, y: (start[0].startY + start[1].startY) / 2 };
        if (Math.abs(now.dist - dist0) > TAP_MAX_TRAVEL || distance(now.mid, mid0) > TAP_MAX_TRAVEL) {
          snapshotFrame();
          gesture.mode = 'pinch';
          gesture.pinch = { dist: dist0, mid: mid0, base: { s: 1, tx: 0, ty: 0 } };
        }
      }
      if (gesture.mode === 'pinch') {
        const start = gesture.pinch;
        const factor = now.dist / Math.max(1, start.dist);
        const anchor = canvasPoint(start.mid.x, start.mid.y);
        const moved = zoomed(start.base, factor, anchor.xPx, anchor.yPx);
        showTransform({ s: moved.s, tx: moved.tx + (now.mid.x - start.mid.x) * k, ty: moved.ty + (now.mid.y - start.mid.y) * k });
      }
    }
  });

  function endPointer(event, cancelled) {
    if (!pointers.has(event.pointerId)) return;
    pointers.delete(event.pointerId);
    if (!gesture) return;
    if (pointers.size > 0) {
      if (gesture.mode === 'pinch') { // one finger lifted: apply the pinch, ignore the rest
        const t = transform;
        gesture.mode = 'done';
        commit(t);
        gesture = { mode: 'done', fingers: 3 };
      }
      return;
    }
    const done = gesture;
    gesture = null;
    el.box.hidden = true;
    if (cancelled) {
      if (done.mode === 'pan' || done.mode === 'pinch') draw({});
      return;
    }
    if (done.mode === 'pan' || done.mode === 'pinch') {
      gesture = done;
      commit(transform);
    } else if (done.mode === 'box') {
      const a = done.start;
      const b = { x: event.clientX, y: event.clientY };
      if (Math.abs(a.x - b.x) >= MIN_BOX && Math.abs(a.y - b.y) >= MIN_BOX) {
        const p = canvasPoint(a.x, a.y);
        const q = canvasPoint(b.x, b.y);
        draw({ zoomInPxBox: { xPxMin: p.xPx, xPxMax: q.xPx, yPxMin: p.yPx, yPxMax: q.yPx } });
      }
    } else if (done.mode === null) {
      tapped(done, event);
    }
  }

  // A press that did not move: what it does depends on the buttons or the number of fingers.
  function tapped(done, event) {
    if (done.touch && event.timeStamp - done.startedAt > TAP_MAX_MS) return;
    const point = canvasPoint(done.start.x, done.start.y);
    if (!done.touch) {
      if (done.shift) draw({ resetToDefaultCords: true });
      else if (done.alt || done.button === 2) draw({ zoomOutPxPoint: point });
      else draw({ zoomInPxPoint: point });
    } else if (done.fingers === 1) {
      draw({ zoomInPxPoint: point });
    } else if (done.fingers === 2) {
      draw({ zoomOutPxPoint: { xPx: el.canvas.width / 2, yPx: el.canvas.height / 2 } });
    } else if (done.fingers === 3) {
      draw({ resetToDefaultCords: true });
    } else {
      leave();
    }
  }

  el.canvas.addEventListener('pointerup', (event) => endPointer(event, false));
  el.canvas.addEventListener('pointercancel', (event) => endPointer(event, true));

  // --- wheel -------------------------------------------------------------------------------------

  function flushWheel() {
    if (!wheelActive) return;
    clearTimeout(wheelTimer);
    wheelActive = false;
    commit(transform);
  }

  el.canvas.addEventListener('wheel', (event) => {
    if (!viewer.exploring) return;
    event.preventDefault();
    if (pointers.size > 0) return;
    const lines = event.deltaMode === 1 ? 16 : (event.deltaMode === 2 ? el.canvas.height : 1);
    const factor = Math.exp(-Math.max(-300, Math.min(300, event.deltaY * lines)) * 0.002);
    if (!wheelActive) {
      snapshotFrame();
      wheelActive = true;
    }
    const anchor = canvasPoint(event.clientX, event.clientY);
    showTransform(zoomed(transform, factor, anchor.xPx, anchor.yPx));
    clearTimeout(wheelTimer);
    wheelTimer = setTimeout(flushWheel, WHEEL_COMMIT_MS);
  }, { passive: false });

  // --- keyboard and toolbar ---------------------------------------------------------------------

  function openHelp() {
    el.help.hidden = false;
    el.helpClose.focus();
  }

  function closeHelp() {
    if (el.help.hidden) return;
    el.help.hidden = true;
    if (viewer.exploring) el.canvas.focus({ preventScroll: true });
  }

  function nextOf(list, current, direction) {
    const i = list.indexOf(current);
    return list[(i + direction + list.length) % list.length];
  }

  async function copyLink() {
    writeHash();
    try {
      await navigator.clipboard.writeText(location.href);
      toast('Link to this view copied');
    } catch {
      toast('Copy the link from the address bar');
    }
  }

  function savePicture() {
    el.canvas.toBlob((blob) => {
      if (!blob) {
        toast('The picture could not be saved');
        return;
      }
      const c = fractal.centre;
      const link = document.createElement('a');
      link.href = URL.createObjectURL(blob);
      link.download = `mandelbrot_${c.x.toPrecision(6)}_${c.y.toPrecision(6)}_w${fractal.viewWidth.toExponential(2)}.png`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(link.href), 10000);
    }, 'image/png');
  }

  const actions = {
    'zoom-in': (factor = 2) => step(factor, 0, 0),
    'zoom-out': (factor = 2) => step(1 / factor, 0, 0),
    home: () => draw({ resetToDefaultCords: true }),
    start: () => draw({ resetCords: true, resetMaxEscapeTime: true }),
    smooth: () => draw({ smooth: !fractal.smooth }),
    palette: (direction = 1) => draw({ palette: nextOf(Fractal.PALETTE_NAMES, fractal.paletteName, direction) }),
    detail: (direction = 1) => draw({ maxEscapeTime: nextOf(ESCAPE_TIMES, fractal.maxEscapeTime, direction) }),
    save: savePicture,
    link: copyLink,
    fullscreen: toggleFullscreen,
    help: openHelp,
    exit: leave,
  };

  el.toolbar.addEventListener('click', (event) => {
    const button = event.target.closest('button[data-action]');
    if (!button || !viewer.exploring) return;
    flushWheel();
    actions[button.dataset.action]();
  });
  el.helpClose.addEventListener('click', closeHelp);
  el.help.addEventListener('click', (event) => { if (event.target === el.help) closeHelp(); });

  const ARROWS = { ArrowLeft: [1, 0], ArrowRight: [-1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] };

  document.addEventListener('keydown', (event) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    if (event.key === 'Escape') {
      if (!el.help.hidden) closeHelp();
      else leave();
      return;
    }
    if (!viewer.exploring) return;
    if (!el.help.hidden) { // the dialog keeps the focus: only Tab (kept inside) and its own keys work
      if (event.key === 'Tab') {
        event.preventDefault();
        el.helpClose.focus();
      } else if (event.key === '?' || event.key === 'h' || event.key === 'H') {
        closeHelp();
      }
      return;
    }
    if (event.target instanceof HTMLButtonElement && (event.key === ' ' || event.key === 'Enter')) return; // let the button act
    flushWheel();
    const key = event.key;
    if (ARROWS[key]) {
      const big = event.shiftKey ? 5 : 1;
      step(1, ARROWS[key][0] * KEY_PAN * big, ARROWS[key][1] * KEY_PAN * big);
    } else if (key === '+' || key === '=') {
      actions['zoom-in'](2);
    } else if (key === '-' || key === '_') {
      actions['zoom-out'](2);
    } else if (key === '0' || key === 'Home') {
      actions.home();
    } else if (key === 'r' || key === 'R') {
      actions.start();
    } else if (key === 's' || key === 'S') {
      actions.smooth();
    } else if (key === 'c' || key === 'C') {
      actions.palette(event.shiftKey ? -1 : 1);
    } else if (key === 'e' || key === 'E') {
      actions.detail(event.shiftKey ? -1 : 1);
    } else if (key === 'p' || key === 'P') {
      actions.save();
    } else if (key === 'l' || key === 'L') {
      actions.link();
    } else if (key === 'f' || key === 'F') {
      actions.fullscreen();
    } else if (key === '?' || key === 'h' || key === 'H') {
      actions.help();
    } else {
      return;
    }
    event.preventDefault();
  });

  // A link that carries a view opens it straight away (no fullscreen: that needs a click).
  applyHash();

  if (EMBEDDED) {
    if (!viewer.exploring) {
      show();
      draw(Object.assign({ maxEscapeTime: Fractal.DEFAULT_MAX_ESCAPE_TIME }, canvasSize()));
    }
    // The host page says when the demo is scrolled out of sight: stop a running draw and finish it
    // when the demo comes back.
    let interrupted = false;
    window.addEventListener('message', (event) => {
      const data = event.data;
      if (event.origin !== window.location.origin || !data || data.type !== 'docs-demo') return;
      if (data.visible === false) {
        if (viewer.drawing) {
          stopDrawing();
          interrupted = true;
        }
      } else if (interrupted) {
        interrupted = false;
        fractal.valuesReady = false;
        draw(canvasSize());
      }
    });
  }
})();
