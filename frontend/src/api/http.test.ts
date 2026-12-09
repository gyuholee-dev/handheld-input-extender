// SPDX-License-Identifier: GPL-3.0-only
import { describe, expect, it } from 'vitest';
import { createHttpApi } from './http';

describe('http api', () => {
  it('sends the profile without its id', async () => {
    const calls: unknown[][] = [];
    const api = createHttpApi({ request: async (...args) => { calls.push(args); return { status: 200, data: {} }; }, subscribe: () => () => {} });
    await api.saveProfile({ id: 'p-1', name: 'a', buttons: {}, wheel: {}, analogs: {}, analog_buttons: {}, regions: [], layers: [], overlay: { color: '#000000', opacity: 1, labels: true } });
    expect(calls[0][0]).toBe('PUT');
    expect(calls[0][1]).toBe('/api/profiles/p-1');
    expect(calls[0][2]).not.toHaveProperty('id');
  });

  it('turns failures into errors with the status', async () => {
    const api = createHttpApi({ request: async () => ({ status: 0, data: null }), subscribe: () => () => {} });
    await expect(api.info()).rejects.toMatchObject({ status: 0 });
  });

  it('says only whether the daemon is there when it changes', () => {
    const heard: boolean[] = [];
    let tell = (_state: unknown) => {};
    createHttpApi({ request: async () => ({ status: 200, data: {} }), subscribe: (listener) => { tell = listener; return () => {}; } })
      .subscribe((connected) => heard.push(connected));
    tell({ active_profile: 'x' });
    tell(null);
    expect(heard).toEqual([true, false]);
  });
});
