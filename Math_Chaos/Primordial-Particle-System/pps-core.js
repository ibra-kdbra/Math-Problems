// Primordial Particle System: the motion law and neighbour counting shared by PPSv1.0 and PPSv5.2.
// Free of DOM code so it can be unit-tested with `node --test`. Loaded by the pages as a classic
// script (window.PPSCore), so they also work from file://, and by Node through require().
//
// Motion law (Schmickl et al., "How a life-like system emerges from a simplistic particle motion
// law", Sci. Rep. 6:37969, 2016): every particle counts the neighbours within radius r on its left
// (L) and right (R), N = L + R, turns by
//     delta_phi = alpha + beta * N * sign(R - L)
// and then moves forward v along its NEW heading. Coordinates are screen coordinates (y down), so a
// positive turn is clockwise on screen, i.e. a turn to the right.
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.PPSCore = api;
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const TAU = 2 * Math.PI;

  // Wrap val into [0, max)
  function scope(val, max) {
    val %= max;
    if (val < 0) val += max;
    if (val >= max) val = 0;  // -tiny + max can round up to max
    return val;
  }

  // Sign function (-1, 0 or 1)
  function sign(x) {
    return x ? (x < 0 ? -1 : 1) : 0;
  }

  // Distinct wrapped indices of the cells c-1, c and c+1 on an axis with `cells` cells.
  // With fewer than 3 cells some of them are the same cell; listing it twice would count
  // its particles twice.
  function neighbourCells(cells) {
    const list = new Array(cells);
    for (let c = 0; c < cells; c++) {
      list[c] = Array.from(new Set([scope(c - 1, cells), c, scope(c + 1, cells)]));
    }
    return list;
  }

  // Count the neighbours of the first n particles on a w x h torus and store them in p.L, p.R and
  // p.N. A particle j is a neighbour of i when their (wrapped) distance is at most the radius of i;
  // r2s holds the squared radius per species and particle i belongs to species i % r2s.length.
  // Particles are binned into a uniform grid whose cells are at least cellSize (the largest
  // radius) wide, so only the 3 x 3 block of cells around each particle has to be searched.
  // Each particle needs x, y, phiSin and phiCos (the sine and cosine of its heading).
  function countNeighbours(particles, n, w, h, cellSize, r2s) {
    const xCells = Math.max(1, Math.floor(w / cellSize)), xSize = w / xCells;
    const yCells = Math.max(1, Math.floor(h / cellSize)), ySize = h / yCells;
    const w2 = w / 2, h2 = h / 2, species = r2s.length;
    const grid = new Array(xCells * yCells);
    for (let k = 0; k < grid.length; k++) grid[k] = [];

    // Assign each particle to a grid cell and reset L, R and N
    for (let i = 0; i < n; i++) {
      const p = particles[i];
      const gx = Math.min(xCells - 1, Math.max(0, Math.floor(p.x / xSize)));
      const gy = Math.min(yCells - 1, Math.max(0, Math.floor(p.y / ySize)));
      grid[gx * yCells + gy].push(i);
      p.L = 0, p.R = 0, p.N = 0;
    }

    const xNeighbours = neighbourCells(xCells), yNeighbours = neighbourCells(yCells);
    for (let gx = 0; gx < xCells; gx++) {
      for (let gy = 0; gy < yCells; gy++) {
        const cell = grid[gx * yCells + gy];
        for (let gp = 0; gp < cell.length; gp++) {
          const i = cell[gp], pi = particles[i], r2i = r2s[i % species];
          for (const sx of xNeighbours[gx]) {
            for (const sy of yNeighbours[gy]) {
              const other = grid[sx * yCells + sy];
              for (let sp = 0; sp < other.length; sp++) {
                const j = other[sp];
                if (i >= j) continue;  // Each pair once
                const pj = particles[j];
                const sepX = scope(pj.x - pi.x + w2, w) - w2;  // x separation, shortest way round
                const sepY = scope(pj.y - pi.y + h2, h) - h2;  // y separation, shortest way round
                const sepD = sepX * sepX + sepY * sepY;
                if (sepD <= r2i) {
                  if (sepX * pi.phiSin - sepY * pi.phiCos > 0) pi.L++;  // j is on the left of i
                  else pi.R++;                                          // j is on the right of i
                  pi.N++;
                }
                if (sepD <= r2s[j % species]) {
                  if (sepX * pj.phiSin - sepY * pj.phiCos < 0) pj.L++;  // i is on the left of j
                  else pj.R++;                                          // i is on the right of j
                  pj.N++;
                }
              }
            }
          }
        }
      }
    }
  }

  // Apply the motion law to one particle: turn by alpha + beta * N * sign(R - L) (radians), then
  // move v along the new heading and wrap round the w x h torus.
  function turnAndMove(p, alpha, beta, v, w, h) {
    const deltaPhi = alpha + beta * p.N * sign(p.R - p.L);
    p.phi = scope(p.phi + deltaPhi, TAU);
    p.phiSin = Math.sin(p.phi);
    p.phiCos = Math.cos(p.phi);
    p.x = scope(p.x + v * p.phiCos, w);
    p.y = scope(p.y + v * p.phiSin, h);
  }

  // Parse the query string of PPSv1.0.html: "k" (a preset index), "alpha,beta,gamma" or
  // "alpha,beta,gamma,n,d,s,o,f,dist". Returns {preset}, {alpha, beta, gamma} or
  // {alpha, beta, gamma, env: {n, d, s, o, f, dist}}, or null when the query is not valid.
  function parseQuery(query, presetCount) {
    const text = String(query == null ? '' : query).trim();
    if (text === '') return null;
    const values = text.split(',').map((x) => (x.trim() === '' ? NaN : Number(x)));
    if (!values.every(Number.isFinite)) return null;
    if (values.length === 1) {
      const k = values[0];
      return Number.isInteger(k) && k >= 0 && k < presetCount ? { preset: k } : null;
    }
    if (values.length !== 3 && values.length !== 9) return null;
    const [alpha, beta, gamma] = values;
    if (!(gamma > 0)) return null;
    if (values.length === 3) return { alpha, beta, gamma };
    const [n, d, s, o, f, dist] = values.slice(3);
    const env = { n, d, s, o, f, dist };
    const valid = Number.isInteger(n) && n >= 1 && d > 0 && s >= 0 && o >= 0 && o <= 1 && f > 0 &&
      (dist === 0 || dist === 1);
    return valid ? { alpha, beta, gamma, env } : null;
  }

  return { TAU, scope, sign, neighbourCells, countNeighbours, turnAndMove, parseQuery };
}));
