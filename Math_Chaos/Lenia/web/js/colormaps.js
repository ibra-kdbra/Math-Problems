// Colour maps: 256-entry RGB tables built by linear interpolation between a few colour stops.
(function (root, factory) {
    const api = factory();
    if (typeof module === 'object' && module.exports) module.exports = api;
    else root.LeniaColours = api;
})(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    const STOPS = {
        ember: ['#05040c', '#251048', '#64176e', '#a8274f', '#e0582f', '#f9a649', '#fff2c4'],
        lagoon: ['#020611', '#0a2546', '#0c5172', '#138685', '#41b88c', '#a9e39b', '#f6fbe0'],
        aurora: ['#050a1c', '#10305e', '#1b6b7d', '#2ea67a', '#8bd14f', '#f1ef7e'],
        ice: ['#02050f', '#14284f', '#2c5f9c', '#6aa8dd', '#bfe2f8', '#ffffff'],
        sunset: ['#0b0c1e', '#3b1c5a', '#9d2f6d', '#e8575a', '#fba04b', '#fdecb0'],
        spectrum: ['#10002b', '#3a0ca3', '#4361ee', '#4cc9f0', '#80ed99', '#ffd60a', '#ff6d00', '#d00000'],
        // Blue to yellow through grey: readable with the common forms of colour blindness.
        steady: ['#001c4d', '#2e4a73', '#667283', '#9a9a78', '#cfc061', '#ffe94a'],
        ink: ['#fbfaf6', '#d9d6cc', '#9f9a8c', '#5d584d', '#25221d', '#000000'],
        grey: ['#000000', '#ffffff'],
        // Diverging map for signed fields such as the growth rate: blue < 0 < red.
        signed: ['#1f4fbf', '#3d86e0', '#9cc7f0', '#101218', '#f3b18f', '#e3603a', '#b3261e'],
    };

    function hexToRgb(hex) {
        const v = parseInt(hex.slice(1), 16);
        return [(v >> 16) & 255, (v >> 8) & 255, v & 255];
    }

    // 768 bytes: index i holds the colour for value i / 255 (reversed: for value 1 - i / 255).
    function table(name, reverse = false) {
        const stops = (STOPS[name] || STOPS.ember).map(hexToRgb);
        const out = new Uint8Array(768);
        for (let i = 0; i < 256; i++) {
            const x = ((reverse ? 255 - i : i) / 255) * (stops.length - 1);
            const k = Math.min(Math.floor(x), stops.length - 2);
            const f = x - k;
            for (let c = 0; c < 3; c++) out[3 * i + c] = Math.round(stops[k][c] * (1 - f) + stops[k + 1][c] * f);
        }
        return out;
    }

    // "rgb(r, g, b)" of a value in [0, 1] from a table.
    function css(tab, v) {
        const i = 3 * Math.max(0, Math.min(255, Math.round(v * 255)));
        return `rgb(${tab[i]},${tab[i + 1]},${tab[i + 2]})`;
    }

    return { names: Object.keys(STOPS).filter((n) => n !== 'signed'), table, css };
});
