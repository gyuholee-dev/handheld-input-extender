// SPDX-License-Identifier: GPL-3.0-only
import { describe, expect, it } from 'vitest';
import { createHttpApi } from './http';

describe('http api', () => {
  it('sends the profile without its id', async () => {
    const calls: unknown[][] = [];
    const api = createHttpApi(async (...args) => { calls.push(args); return { status: 200, data: {} }; });
    await api.saveProfile({ id: 'p-1', name: 'a', buttons: {}, wheel: {}, regions: [], overlay: { color: '#000000', opacity: 1, labels: true } });
    expect(calls[0][0]).toBe('PUT');
    expect(calls[0][1]).toBe('/api/profiles/p-1');
    expect(calls[0][2]).not.toHaveProperty('id');
  });

  it('turns failures into errors with the status', async () => {
    const api = createHttpApi(async () => ({ status: 0, data: null }));
    await expect(api.info()).rejects.toMatchObject({ status: 0 });
  });
});
