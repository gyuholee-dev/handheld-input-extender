// SPDX-License-Identifier: GPL-3.0-only
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { createDaemonClient, followDaemon } from '../../electron/daemon-client.js';

const tokenFile = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'hix-')), 'token');
fs.writeFileSync(tokenFile, 'secret\n');

test('sends the token and the body', async () => {
  let seen;
  const request = createDaemonClient({ url: 'http://x', tokenFile, fetchFn: async (url, init) => { seen = { url, init }; return { status: 201, json: async () => ({ ok: 1 }) }; } });
  assert.deepEqual(await request('POST', '/api/profiles', { name: 'a' }), { status: 201, data: { ok: 1 } });
  assert.equal(seen.url, 'http://x/api/profiles');
  assert.equal(seen.init.headers.Authorization, 'Bearer secret');
  assert.equal(seen.init.body, '{"name":"a"}');
});

test('refuses anything that is not an API request', async () => {
  const request = createDaemonClient({ tokenFile, fetchFn: async () => assert.fail('must not be sent') });
  for (const [method, apiPath] of [['GET', 'http://elsewhere/'], ['GET', '/api/../x'], ['TRACE', '/api/info'], ['GET', '/api/info?x=1']])
    assert.equal((await request(method, apiPath)).status, 400);
});

test('a daemon that cannot be reached is status 0', async () => {
  assert.equal((await createDaemonClient({ tokenFile: '/nowhere' })('GET', '/api/info')).status, 0);
  assert.equal((await createDaemonClient({ url: 'http://127.0.0.1:1', tokenFile })('GET', '/api/info')).status, 0);
});

test('follows the events and says when the daemon is gone', async () => {
  const heard = [];
  const chunks = [': alive\n\ndata: {"a"', ':1}\n\n'].map((text) => new TextEncoder().encode(text));
  await new Promise((done) => {
    const stop = followDaemon((state) => { heard.push(state); if (state === null) { stop(); done(); } },
      { tokenFile, fetchFn: async () => ({ status: 200, body: (async function* () { yield* chunks; })() }) });
  });
  assert.deepEqual(heard, [{ a: 1 }, null]);
});
