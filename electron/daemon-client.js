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

/** Follows /api/events: `tell(state)` for every state, `logged(line)` for the log's last info line, `tell(null)` when the daemon is gone. Connects again after a pause;
 * the pause is only waited while there is no connection. Returns a function that stops it. */
export function followDaemon(tell, { url = process.env.HIX_API_URL || DEFAULT_URL, tokenFile = process.env.HIX_TOKEN_FILE || DEFAULT_TOKEN_FILE,
  fetchFn = fetch, retryMs = 2000, logged = () => {}, screen = false, path = '/api/events' } = {}) {
  const stop = new AbortController();
  const pause = () => new Promise((resolve) => setTimeout(resolve, retryMs));
  (async () => {
    while (!stop.signal.aborted) {
      try {
        const token = (await fs.readFile(tokenFile, 'utf8')).trim();
        const answer = await fetchFn(`${url}${path}${screen ? '?screen=desktop' : ''}`, { headers: { Authorization: `Bearer ${token}` }, signal: stop.signal });
        if (answer.status !== 200) throw new Error(`status ${answer.status}`);
        let text = '';
        let kind = ''; // the name of the event that is being read
        const decoder = new TextDecoder();
        for await (const chunk of answer.body) {
          text += decoder.decode(chunk, { stream: true });
          const lines = text.split('\n');
          text = lines.pop();
          for (const line of lines) {
            if (line.startsWith('event: ')) kind = line.slice(7);
            else if (line.startsWith('data: ')) (kind === 'log' ? logged : tell)(JSON.parse(line.slice(6)));
            else if (line === '') kind = '';
          }
        }
      } catch {
        // not reachable (yet): said below
      }
      if (stop.signal.aborted) break;
      tell(null);
      await pause();
    }
  })();
  return () => stop.abort();
}

/** One reading of /api/capture: `tell(event)` for each, `tell(null)` if it ends without being stopped. Returns the stop. */
export function followCapture(tell, { url = process.env.HIX_API_URL || DEFAULT_URL, tokenFile = process.env.HIX_TOKEN_FILE || DEFAULT_TOKEN_FILE,
  fetchFn = fetch } = {}) {
  const stop = new AbortController();
  (async () => {
    try {
      const token = (await fs.readFile(tokenFile, 'utf8')).trim();
      const answer = await fetchFn(`${url}/api/capture`, { headers: { Authorization: `Bearer ${token}` }, signal: stop.signal });
      if (answer.status !== 200) throw new Error(`status ${answer.status}`);
      let text = '';
      const decoder = new TextDecoder();
      for await (const chunk of answer.body) {
        text += decoder.decode(chunk, { stream: true });
        const lines = text.split('\n');
        text = lines.pop();
        for (const line of lines) if (line.startsWith('data: ')) tell(JSON.parse(line.slice(6)));
      }
    } catch {
      // said below
    }
    if (!stop.signal.aborted) tell(null);
  })();
  return () => stop.abort();
}
