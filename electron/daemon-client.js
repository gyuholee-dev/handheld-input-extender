// SPDX-License-Identifier: GPL-3.0-only
// Requests to the daemon's local API. The token stays in the main process: the page only names a method and a path.
import fs from 'node:fs/promises';

export const DEFAULT_URL = 'http://127.0.0.1:9475';
export const DEFAULT_TOKEN_FILE = '/run/handheld-input-extender/token';

const METHODS = new Set(['GET', 'POST', 'PUT', 'PATCH', 'DELETE']);
const PATH = /^\/api\/[A-Za-z0-9\-/]+$/;

export function createDaemonClient({ url = process.env.HIX_API_URL || DEFAULT_URL, tokenFile = process.env.HIX_TOKEN_FILE || DEFAULT_TOKEN_FILE,
  fetchFn = fetch, timeoutMs = 10000 } = {}) {
  /** { status, data }; status 0 when the daemon cannot be reached. */
  return async function request(method, path, body) {
    if (!METHODS.has(method) || typeof path !== 'string' || !PATH.test(path)) return { status: 400, data: { detail: 'not an API request' } };
    try {
      const token = (await fs.readFile(tokenFile, 'utf8')).trim(); // read each time: the daemon makes a new one when it starts
      const answer = await fetchFn(url + path, {
        method,
        headers: { Authorization: `Bearer ${token}`, ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(timeoutMs),
      });
      return { status: answer.status, data: answer.status === 204 ? null : await answer.json() };
    } catch (error) {
      return { status: 0, data: { detail: error.message } };
    }
  };
}
