// SPDX-License-Identifier: GPL-3.0-only
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { createFrameSink, parseArguments, touchEvents } from '../../electron/panel-frames.js';

const image = (width, height, fill) => ({ getSize: () => ({ width, height }), toBitmap: () => Buffer.alloc(width * height * 4, fill) });

test('reads its arguments', () => {
  assert.deepEqual(parseArguments(['x', '--panel', '--url=http://a/#panel', '--size=800x600', '--fps=20', '--dir=/d']),
    { url: 'http://a/#panel', width: 800, height: 600, fps: 20, dir: '/d' });
  assert.equal(parseArguments(['--dir=/d']).width, 1920);
});

test('writes what a frame changed into the picture file and says where', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hix-'));
  const said = [];
  const sink = createFrameSink({ dir, width: 3, height: 2, say: (line) => said.push(line) });
  const read = () => [...fs.readFileSync(path.join(dir, 'frame.raw'))].filter((_, i) => i % 4 === 0);
  const frame = (fill) => ({ ...image(3, 2, fill), crop: ({ width, height }) => image(width, height, fill) });
  assert.deepEqual(read(), [0, 0, 0, 0, 0, 0]);
  sink.paint(frame(1));
  sink.paint(frame(2), { x: 1, y: 1, width: 2, height: 1 });
  sink.paint(frame(3), { x: 2, y: 0, width: 5, height: 1 }); // beyond the screen: cut off
  sink.paint(frame(4), { x: 0, y: 0, width: 0, height: 0 });
  sink.paint(image(0, 0, 5)); // empty: skipped without a word
  sink.close();
  assert.deepEqual(said, ['F 0 0 3 2', 'F 1 1 2 1', 'F 2 0 1 1']);
  assert.deepEqual(read(), [1, 1, 3, 1, 2, 2]);
});

test('does not pass on a frame of another size, and says so once', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hix-'));
  const said = [];
  const sink = createFrameSink({ dir, width: 2, height: 1, say: (line) => said.push(line) });
  sink.paint(image(1, 1, 1));
  sink.paint(image(3, 1, 1));
  sink.close();
  assert.deepEqual(said, ['SIZE 1x1']);
});

test('fingers become touch events', () => {
  const types = (before, now) => touchEvents(before, now, 1000, 500).map((e) => `${e.type}:${e.touchPoints.map((p) => `${p.id}@${p.x},${p.y}`).join(' ')}`);
  assert.deepEqual(types([], [[0, 0.1, 0.2]]), ['touchStart:0@100,100']);
  assert.deepEqual(types([[0, 0.1, 0.2]], [[0, 0.2, 0.2]]), ['touchMove:0@200,100']);
  assert.deepEqual(types([[0, 0.1, 0.2]], [[0, 0.1, 0.2], [1, 0.5, 0.5]]), ['touchStart:0@100,100 1@500,250']);
  assert.deepEqual(types([[0, 0.1, 0.2], [1, 0.5, 0.5]], [[1, 0.5, 0.5]]), ['touchEnd:0@100,100']);
  assert.deepEqual(types([[1, 0.5, 0.5]], []), ['touchEnd:1@500,250']);
  assert.deepEqual(types([], []), []);
});
