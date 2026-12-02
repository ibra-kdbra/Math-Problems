// Web Worker: computes bands of Mandelbrot samples for js/progressive.js.
// Request:  { id, view, step, row0, row1 }   (see engine.renderCells for the arguments)
// Reply:    { id, step, row0, values }       (values is transferred, not copied)
'use strict';

importScripts('engine.js');

self.onmessage = (event) => {
  const { id, view, step, row0, row1 } = event.data;
  const values = self.mandelbrot.engine.renderCells(view, step, row0, row1);
  self.postMessage({ id, step, row0, values }, [values.buffer]);
};
