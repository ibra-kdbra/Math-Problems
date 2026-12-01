// Loads the browser scripts of the app into a vm context for the tests (no DOM needed).
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

class ImageData {
  constructor(width, height) {
    this.width = width;
    this.height = height;
    this.data = new Uint8ClampedArray(width * height * 4);
  }
}

// files: names under js/ in load order; extra: more globals for the scripts (document, navigator, ...)
function load(files, extra = {}) {
  const context = { ImageData, console, setTimeout, clearTimeout, performance, URL, ...extra };
  context.window = context;
  vm.createContext(context);
  for (const file of files) {
    vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'js', file), 'utf8'), context, { filename: file });
  }
  return context;
}

// A canvas stand-in that records what is put on it.
function fakeCanvas(width, height) {
  const puts = [];
  const canvas = { width, height, puts, getContext: () => ({ putImageData: (...args) => puts.push(args) }) };
  return canvas;
}

module.exports = { load, fakeCanvas, ImageData };
