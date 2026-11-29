// SPDX-License-Identifier: GPL-3.0-only
import { describe, expect, it } from 'vitest';
import { createWebBridge } from './web';

describe('web bridge', () => {
  it('sends JSON without a token and survives a lost daemon', async () => {
    let init: RequestInit | undefined;
    const bridge = createWebBridge(async (_url, options) => { init = options; return new Response('{"a":1}', { status: 201 }); });
    expect(await bridge.request('POST', '/api/profiles', { name: 'x' })).toEqual({ status: 201, data: { a: 1 } });
    expect(init?.headers).toEqual({ 'Content-Type': 'application/json' });
    const lost = createWebBridge(async () => { throw new TypeError('offline'); });
    expect(await lost.request('GET', '/api/info')).toEqual({ status: 0, data: null });
  });

  it('tells states, and null when the stream breaks', () => {
    const source = { onmessage: null as null | ((m: { data: string }) => void), onerror: null as null | (() => void), closed: false, close() { this.closed = true; } };
    const heard: unknown[] = [];
    const stop = createWebBridge(fetch, () => source as unknown as EventSource).subscribe((state) => heard.push(state));
    source.onmessage!({ data: '{"x":1}' });
    source.onerror!();
    stop();
    expect(heard).toEqual([{ x: 1 }, null]);
    expect(source.closed).toBe(true);
  });
});
