// Tests of js/viewstate.js: the view as text in the address bar.
'use strict';

const assert = require('node:assert/strict');
const { test } = require('node:test');
const { load } = require('./load.js');

const { viewstate } = load(['viewstate.js']).mandelbrot;
const PALETTES = ['cube', 'classic', 'fire'];
const plain = (state) => (state === null ? null : { ...state });

test('format and parse round trip, with every digit of a double', () => {
  const state = { x: -0.743643887037158704752191506114774, y: 0.131825904205311970493132056385139, width: 1.2345678901234567e-9, max: 1792, smooth: true, palette: 'fire' };
  const text = viewstate.format(state);
  assert.match(text, /^#x=-0\.74364388703715\d*&y=0\.1318259042053\d*&w=1\.234567890123\d*e-9&m=1792&s=1&p=fire$/);
  assert.deepEqual(plain(viewstate.parse(text, PALETTES)), state);
  assert.deepEqual(plain(viewstate.parse(viewstate.format({ x: 0, y: 0, width: 3 }), PALETTES)), { x: 0, y: 0, width: 3 });
});

test('parse accepts the keys in any order, with or without the #, and smooth off', () => {
  assert.deepEqual(plain(viewstate.parse('w=2&y=-1.5&x=.5&s=0', PALETTES)), { x: 0.5, y: -1.5, width: 2, smooth: false });
});

test('parse rejects a view that is missing, malformed or out of range', () => {
  for (const bad of ['', '#', '#x=1&y=1', '#x=1&w=2', '#y=1&w=2', '#x=a&y=0&w=1', '#x=0x10&y=0&w=1', '#x=1e999&y=0&w=1',
    '#x=&y=0&w=1', '#x=5&y=0&w=1', '#x=0&y=-4.5&w=1', '#x=0&y=0&w=0', '#x=0&y=0&w=-1', '#x=0&y=0&w=1e-15', '#x=0&y=0&w=101',
    '#x=0&y=0&w=NaN', '#x=0&y=0&w=Infinity', '#x=1 2&y=0&w=1', '#x=0&y=0&w=1e5000', `#x=${'1'.repeat(60)}&y=0&w=1`, `#${'x=0&'.repeat(200)}`,
    '#x=<script>&y=0&w=1', '#x=0&y=0&w=1;alert(1)']) {
    assert.equal(viewstate.parse(bad, PALETTES), null, bad);
  }
  for (const notText of [undefined, null, 5, {}]) assert.equal(viewstate.parse(notText, PALETTES), null);
});

test('parse ignores unknown keys, repeated keys and unknown palettes', () => {
  assert.deepEqual(plain(viewstate.parse('#x=0&x=1&y=0&w=1&evil=1&p=nope&m=abc&s=2', PALETTES)), { x: 0, y: 0, width: 1 });
  assert.deepEqual(plain(viewstate.parse('#x=0&y=0&w=1&m=500&p=classic', PALETTES)), { x: 0, y: 0, width: 1, max: 500, palette: 'classic' });
});
