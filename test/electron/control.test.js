// SPDX-License-Identifier: GPL-3.0-only
import assert from 'node:assert/strict';
import test from 'node:test';
import { createPad, REPEAT_DELAY_MS, REPEAT_EVERY_MS } from '../../electron/control.js';

test('a button becomes its key; only a held direction repeats; a lost stream lets go', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval'] });
  const sent = [];
  const pad = createPad((event) => sent.push([event.type, ...(event.modifiers ?? []), event.keyCode].join(' ')));
  pad.heard({ source: 'South', pressed: true });
  t.mock.timers.tick(5000);
  pad.heard({ source: 'South', pressed: false });
  assert.deepEqual(sent.splice(0), ['keyDown Enter', 'char \r', 'keyUp Enter']);
  pad.heard({ source: 'LeftBumper', pressed: true });
  pad.heard({ source: 'LeftBumper', pressed: false });
  assert.deepEqual(sent.splice(0), ['keyDown shift Tab', 'keyUp shift Tab']);
  pad.heard({ source: 'RightPaddle2', pressed: true });
  pad.heard({ source: 'RightPaddle2', pressed: false });
  assert.deepEqual(sent.splice(0), ['keyDown PageDown', 'keyUp PageDown']);
  pad.heard({ source: 'DPadDown', pressed: true });
  t.mock.timers.tick(REPEAT_DELAY_MS);
  t.mock.timers.tick(REPEAT_EVERY_MS);
  pad.heard(null);
  t.mock.timers.tick(5000);
  assert.deepEqual(sent.splice(0), ['keyDown Down', 'keyDown isautorepeat Down', 'keyUp Down']);
});
