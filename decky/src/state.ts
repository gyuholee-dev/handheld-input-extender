// SPDX-License-Identifier: GPL-3.0-only
// The daemon's state while the panel is open: asked once on opening, then told by the plugin's backend after every change.
// While a request of the panel is on its way, `pending` is true and the controls are locked.
import { addEventListener, removeEventListener } from "@decky/api";
import { useCallback, useEffect, useRef, useState } from "react";

import { getState, log } from "./api";
import type { State } from "./types";

export function useDaemonState() {
  const [state, setState] = useState<State | null>(null);
  const [failed, setFailed] = useState(false);
  const [pending, setPending] = useState(false);
  const open = useRef(true);
  const waiting = useRef(0);

  const take = useCallback((answer: State | null) => {
    if (!open.current) return;
    setFailed(answer === null);
    setState(answer);
  }, []);

  const send = useCallback(
    (request: Promise<State | null>) => {
      waiting.current++;
      setPending(true);
      request
        .catch((error) => {
          void log("error", `panel request failed: ${error}`).catch(() => {});
          return null;
        })
        .then((answer) => {
          take(answer);
          if (!--waiting.current && open.current) setPending(false);
        });
    },
    [take],
  );

  useEffect(() => {
    open.current = true;
    const listener = addEventListener<[state: State | null]>("state", take);
    send(getState());
    return () => {
      open.current = false;
      removeEventListener("state", listener);
    };
  }, [send, take]);

  return { state, failed, pending, send };
}
