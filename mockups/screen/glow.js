// SPDX-License-Identifier: GPL-3.0-only
// The background of the app: soft patches of colour that fill the screen. The screen is cut into a grid of cells; every cell holds one patch,
// its centre moved off the cell's centre by at most 30% of the cell and its radius 110-150% of the cell, so neighbours always overlap and no
// part is left bare. New at every load; nothing moves. The patches are the value of --glow (styles/_layout.scss draws it).
import { app } from './dom.js';

const COLOURS = [[74, 98, 200], [42, 167, 184], [122, 79, 214], [60, 150, 220], [90, 70, 190], [30, 130, 170], [150, 90, 210]];
const COLUMNS = 6;
const ROWS = 4;

const around = (spread) => (Math.random() * 2 - 1) * spread;

function patch(column, row) {
  const [red, green, blue] = COLOURS[Math.floor(Math.random() * COLOURS.length)];
  const alpha = (0.32 + Math.random() * 0.24).toFixed(2);
  const size = 1.1 + Math.random() * 0.4;
  const x = ((column + 0.5 + around(0.3)) / COLUMNS) * 100;
  const y = ((row + 0.5 + around(0.3)) / ROWS) * 100;
  const radius = `${((100 / COLUMNS) * size).toFixed(1)}% ${((100 / ROWS) * size).toFixed(1)}%`;
  return `radial-gradient(${radius} at ${x.toFixed(1)}% ${y.toFixed(1)}%, rgba(${red}, ${green}, ${blue}, ${alpha}), transparent 70%)`;
}

export function drawGlow() {
  const patches = Array.from({ length: COLUMNS * ROWS }, (_, cell) => patch(cell % COLUMNS, Math.floor(cell / COLUMNS)));
  app.style.setProperty('--glow', patches.join(', '));
}
