// SPDX-License-Identifier: GPL-3.0-only
// The same bridge as the desktop shell's, for a page that the daemon itself serves to a browser (web access): same
// origin, no token, changes told by server-sent events.
import type { Bridge } from './http';

export function createWebBridge(fetchFn: typeof fetch = (...args) => fetch(...args),
  events: (url: string) => EventSource = (url) => new EventSource(url)): Bridge {
  return {
    request: async (method, path, body) => {
      try {
        const answer = await fetchFn(path, {
          method,
          headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
          body: body === undefined ? undefined : JSON.stringify(body),
        });
        return { status: answer.status, data: answer.status === 204 ? null : await answer.json() };
      } catch {
        return { status: 0, data: null };
      }
    },
    subscribe: (listener, logged) => {
      const source = events('/api/events');
      if (logged) source.addEventListener('log', (message) => logged(JSON.parse((message as MessageEvent).data)));
      source.onmessage = (message) => listener(JSON.parse(message.data));
      source.onerror = () => listener(null); // the browser connects again by itself
      return () => source.close();
    },
    capture: (listener) => {
      const source = events('/api/capture');
      source.onmessage = (message) => listener(JSON.parse(message.data));
      source.onerror = () => { source.close(); listener(null); }; // not taken up again by itself
      return () => source.close();
    },
  };
}
