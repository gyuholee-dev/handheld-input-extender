// SPDX-License-Identifier: GPL-3.0-only
import { describe, expect, it } from 'vitest';
import { createHttpApi } from './http';

describe('http api', () => {
  it('sends the profile without its id', async () => {
    const calls: unknown[][] = [];
    const api = createHttpApi({ request: async (...args) => { calls.push(args); return { status: 200, data: {} }; }, capture: () => () => {}, subscribe: () => () => {} });
    await api.saveProfile({ id: 'p-1', name: 'a', buttons: {}, wheel: {}, analogs: {}, analog_buttons: {}, regions: [], layers: [], overlay: { color: '#000000', opacity: 1, labels: true } });
    expect(calls[0][0]).toBe('PUT');
    expect(calls[0][1]).toBe('/api/profiles/p-1');
    expect(calls[0][2]).not.toHaveProperty('id');
  });

  it('turns failures into errors with the status', async () => {
    const api = createHttpApi({ request: async () => ({ status: 0, data: null }), capture: () => () => {}, subscribe: () => () => {} });
    await expect(api.info()).rejects.toMatchObject({ status: 0 });
  });

  it('passes on the state, and null when the daemon is gone', () => {
    const heard: unknown[] = [];
    let tell = (_state: unknown) => {};
    createHttpApi({ request: async () => ({ status: 200, data: {} }), capture: () => () => {}, subscribe: (listener) => { tell = listener; return () => {}; } })
      .subscribe((state) => heard.push(state));
    tell({ active_profile: 'x' });
    tell(null);
    expect(heard).toEqual([{ active_profile: 'x' }, null]);
  });
});
