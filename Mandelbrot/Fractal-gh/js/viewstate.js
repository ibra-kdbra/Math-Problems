// The view as text, for the address bar: #x=-0.75&y=0&w=3.2&m=224&s=1&p=cube
//   x, y  centre of the view (the real and imaginary part of the plane point)
//   w     width of the visible part of the plane
//   m     maximum escape time     s  smooth colouring (1 or 0)     p  palette name
// parse() accepts only plain decimal numbers in sensible ranges and ignores what it does not know,
// so a hand-edited or hostile link can at worst show a different part of the plane.
(function (global) {
  'use strict';

  const NUMBER = /^[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d{1,3})?$/;
  const LIMITS = { centre: 4, minWidth: 1e-14, maxWidth: 100 };

  function number(text) {
    if (typeof text !== 'string' || text.length > 40 || !NUMBER.test(text)) return null;
    const value = Number(text);
    return Number.isFinite(value) ? value : null;
  }

  // state: {x, y, width, max, smooth, palette} -> '#x=...' (no validation of the input)
  function format(state) {
    const parts = [`x=${state.x}`, `y=${state.y}`, `w=${state.width}`];
    if (state.max !== undefined) parts.push(`m=${state.max}`);
    if (state.smooth !== undefined) parts.push(`s=${state.smooth ? 1 : 0}`);
    if (state.palette !== undefined) parts.push(`p=${state.palette}`);
    return `#${parts.join('&')}`;
  }

  // '#x=...&y=...' -> {x, y, width, max?, smooth?, palette?}, or null if there is no usable view.
  function parse(hash, palettes) {
    if (typeof hash !== 'string' || hash.length > 300) return null;
    const params = new Map();
    for (const part of hash.replace(/^#/, '').split('&')) {
      const [key, value = ''] = part.split('=');
      if (['x', 'y', 'w', 'm', 's', 'p'].includes(key) && !params.has(key)) params.set(key, value);
    }
    const x = number(params.get('x'));
    const y = number(params.get('y'));
    const width = number(params.get('w'));
    if (x === null || y === null || width === null) return null;
    if (Math.abs(x) > LIMITS.centre || Math.abs(y) > LIMITS.centre) return null;
    if (!(width >= LIMITS.minWidth && width <= LIMITS.maxWidth)) return null;
    const state = { x, y, width };
    const max = number(params.get('m'));
    if (max !== null) state.max = max; // the renderer clamps it
    if (params.get('s') === '1') state.smooth = true;
    if (params.get('s') === '0') state.smooth = false;
    const palette = params.get('p');
    if (palette && (!palettes || palettes.includes(palette))) state.palette = palette;
    return state;
  }

  global.mandelbrot = global.mandelbrot || {};
  global.mandelbrot.viewstate = Object.freeze({ format, parse, LIMITS });
})(typeof window !== 'undefined' ? window : globalThis);
