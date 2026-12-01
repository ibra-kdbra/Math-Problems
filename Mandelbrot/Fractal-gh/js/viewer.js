// The page around the renderer: the launch screen, fullscreen, mouse and touch input.
// It only talks to the renderer through Fractal#update (see js/mandelbrot.js).
(function () {
  'use strict';

  const { Fractal } = window.mandelbrot;
  const TAP_MAX_MS = 600; // a touch held longer than this is not a tap
  const TAP_MAX_TRAVEL = 12; // CSS pixels a finger may slide during a tap

  const el = {
    launchPage: document.getElementById('launch-page'),
    launchButton: document.getElementById('launch-fractal'),
    escapeButtons: Array.from(document.querySelectorAll('[data-escape-time]')),
    stage: document.getElementById('stage'),
    canvas: document.getElementById('fractal-canvas'),
    busy: document.getElementById('drawing'),
  };

  const viewer = {
    el,
    fractal: new Fractal(el.canvas),
    exploring: false,
    drawing: false, // a draw is scheduled or running
    drawnAt: 0, // performance.now() when the last draw finished
    pending: null, // options waiting for the next draw
    wentFullscreen: false,
  };
  window.mandelbrot.viewer = viewer;

  // --- drawing ----------------------------------------------------------------------------------

  // Drawing blocks the page, so show the busy sign first and draw once it has been painted.
  // Calls made before the draw starts are merged into one update.
  function draw(options) {
    viewer.pending = Object.assign(viewer.pending || {}, options);
    if (viewer.drawing) return;
    viewer.drawing = true;
    el.busy.hidden = false;
    requestAnimationFrame(() => {
      setTimeout(() => {
        const next = viewer.pending;
        viewer.pending = null;
        viewer.fractal.update(next);
        viewer.drawing = false;
        viewer.drawnAt = performance.now();
        el.busy.hidden = true;
        if (viewer.pending) draw({});
      }, 0);
    });
  }

  function canvasSize() {
    const ratio = window.devicePixelRatio || 1;
    return {
      pxWidth: Math.max(1, Math.round(el.stage.clientWidth * ratio)),
      pxHeight: Math.max(1, Math.round(el.stage.clientHeight * ratio)),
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

  function launch(maxEscapeTime) {
    viewer.exploring = true;
    document.body.classList.add('exploring');
    el.launchPage.hidden = true;
    el.stage.hidden = false;
    enterFullscreen();
    draw(Object.assign({ maxEscapeTime }, canvasSize()));
  }

  function leave() {
    if (!viewer.exploring) return;
    viewer.exploring = false;
    document.body.classList.remove('exploring');
    el.stage.hidden = true;
    el.launchPage.hidden = false;
    if (fullscreenElement()) {
      const exit = document.exitFullscreen || document.webkitExitFullscreen;
      const result = exit && exit.call(document);
      if (result && typeof result.catch === 'function') result.catch(() => {});
    }
    viewer.wentFullscreen = false;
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
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') leave();
  });

  let resizeTimer = 0;
  window.addEventListener('resize', () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => {
      if (viewer.exploring) draw(canvasSize());
    }, 150);
  });

  // --- mouse ------------------------------------------------------------------------------------

  // Clicks made while a draw blocked the page arrive afterwards; drop them rather than act on a
  // picture the user had not seen yet.
  function stale(event) {
    return viewer.drawing || event.timeStamp < viewer.drawnAt;
  }

  el.canvas.addEventListener('click', (event) => {
    if (!viewer.exploring || stale(event)) return;
    if (event.shiftKey) {
      draw({ resetToDefaultCords: true });
    } else if (event.altKey) {
      draw({ zoomOutPxPoint: canvasPoint(event.clientX, event.clientY) });
    } else {
      draw({ zoomInPxPoint: canvasPoint(event.clientX, event.clientY) });
    }
  });

  // --- touch: the number of fingers in a tap picks the action ----------------------------------

  let tap = null;

  el.canvas.addEventListener('touchstart', (event) => {
    event.preventDefault(); // no emulated mouse clicks, no browser zoom
    if (!tap) {
      const first = event.changedTouches[0];
      tap = { startedAt: event.timeStamp, fingers: 0, x: first.clientX, y: first.clientY, moved: false };
    }
    tap.fingers = Math.max(tap.fingers, event.touches.length);
  }, { passive: false });

  el.canvas.addEventListener('touchmove', (event) => {
    event.preventDefault();
    if (!tap) return;
    for (const touch of event.changedTouches) {
      if (Math.hypot(touch.clientX - tap.x, touch.clientY - tap.y) > TAP_MAX_TRAVEL) tap.moved = true;
    }
  }, { passive: false });

  function endTouch(event) {
    event.preventDefault();
    if (!tap || event.touches.length > 0) return;
    const done = tap;
    tap = null;
    if (done.moved || event.timeStamp - done.startedAt > TAP_MAX_MS || stale(event) || !viewer.exploring) return;
    const centre = { xPx: el.canvas.width / 2, yPx: el.canvas.height / 2 };
    if (done.fingers === 1) draw({ zoomInPxPoint: canvasPoint(done.x, done.y) });
    else if (done.fingers === 2) draw({ zoomOutPxPoint: centre });
    else if (done.fingers === 3) draw({ resetToDefaultCords: true });
    else leave();
  }

  el.canvas.addEventListener('touchend', endTouch, { passive: false });
  el.canvas.addEventListener('touchcancel', () => { tap = null; });
})();
