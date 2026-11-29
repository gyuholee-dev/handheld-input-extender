// SPDX-License-Identifier: GPL-3.0-only
// The daemon's state while the panel is open: asked on opening and every two seconds, since the game and the desktop app
// change it from outside.
import { useCallback, useEffect, useRef, useState } from "react";

import { getState } from "./api";
import type { State } from "./types";

const REFRESH_MS = 2000;

export function useDaemonState() {
  const [state, setState] = useState<State | null>(null);
  const [failed, setFailed] = useState(false);
  const serial = useRef(0); // an answer older than the last request is thrown away

  const send = useCallback((request: Promise<State | null>) => {
    const mine = ++serial.current;
    request
      .catch(() => null)
      .then((answer) => {
        if (mine !== serial.current) return;
        setFailed(answer === null);
        setState(answer);
      });
  }, []);

  useEffect(() => {
    send(getState());
    const timer = setInterval(() => send(getState()), REFRESH_MS);
    return () => {
      serial.current++;
      clearInterval(timer);
    };
  }, [send]);

  return { state, failed, send };
}
