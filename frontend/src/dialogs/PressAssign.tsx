// SPDX-License-Identifier: GPL-3.0-only
// Choosing outputs by pressing them. While this is up the device's buttons reach only it (the daemon sees to that), so a
// press chooses, and confirming and giving up are A and B held. A key of a real keyboard chooses that key.
// Which was used when this opened holds while it is up (it is what is pressed here that is to be told apart, so it cannot
// tell): after a keyboard, Enter and Escape held confirm and give up in the same way, and let go early they are chosen.
import { useEffect, useRef, useState } from 'react';
import type { Output } from '@/api/types';
import { HoldKey } from '@/components/HoldKey';
import { OutputChips } from '@/components/OutputChips';
import { ORIGINAL } from '@/lib/inputs';
import { useKeyboard } from '@/lib/keyboardUsed';
import { FEATURES } from '@/lib/features';
import { keyFromCode } from '@/lib/keys';
import { t } from '@/locales';
import { useAppStore } from '@/stores/appStore';

const CONFIRM = 'South'; // A
const CANCEL = 'East'; // B
const HELD_KEYS: Record<string, string> = { Enter: CONFIRM, NumpadEnter: CONFIRM, Escape: CANCEL };

interface Props {
  /** more than one output may be chosen */
  together: boolean;
  max: number;
  done: (outputs: Output[]) => void;
  cancel: () => void;
}

export function PressAssign({ together, max, done, cancel }: Props) {
  const api = useAppStore((s) => s.api!);
  const catalog = useAppStore((s) => s.info!.outputs);
  const [ready, setReady] = useState(false);
  const [chosen, setChosen] = useState<Output[]>([]);
  const [refused, setRefused] = useState(false);
  const [held, setHeld] = useState<string | null>(null);
  const holding = useRef<string | null>(null);
  const used = useKeyboard();
  const [keyboard] = useState(used);

  const hold = (source: string | null) => { holding.current = source; setHeld(source); };
  const choose = (output: Output) => {
    setRefused(false);
    setChosen((now) => {
      if (!together) return [output];
      const others = now.filter((o) => o.type !== output.type || o.key !== output.key);
      return others.length < now.length ? others : [...now, output].slice(0, max);
    });
  };
  const press = (source: string) => {
    if (source === CONFIRM || source === CANCEL) hold(source);
    else if (ORIGINAL[source]) choose(ORIGINAL[source]);
  };
  // A or B let go before its ring closed: it is chosen like any other
  const release = (source: string) => {
    if (holding.current !== source) return;
    hold(null);
    choose(ORIGINAL[source]);
  };

  // what the stream says is handled by what is current, the stream itself is opened once
  const heard = useRef({ press, release, cancel });
  heard.current = { press, release, cancel };
  useEffect(() => api.capture((event) => {
    if (!event || ('ready' in event && !event.ready)) {
      useAppStore.getState().notify(t.outputs.pressFailed, { error: true });
      heard.current.cancel();
    } else if ('ready' in event) setReady(true);
    else if (event.pressed) heard.current.press(event.source);
    else heard.current.release(event.source);
  }), [api]);

  useEffect(() => {
    const chooseKey = (code: string) => {
      const key = keyFromCode(code);
      if (key && FEATURES.keyboardMouseOutputs) choose({ type: 'keyboard', key });
      else setRefused(true);
    };
    const down = (event: KeyboardEvent) => {
      event.preventDefault();
      event.stopPropagation();
      if (event.repeat || !ready) return;
      const source = keyboard ? HELD_KEYS[event.code] : undefined;
      if (source) hold(source);
      else chooseKey(event.code);
    };
    const up = (event: KeyboardEvent) => {
      const source = keyboard ? HELD_KEYS[event.code] : undefined;
      if (!source || holding.current !== source) return;
      event.preventDefault();
      event.stopPropagation();
      hold(null);
      chooseKey(event.code);
    };
    const gone = () => hold(null); // the release would not arrive
    window.addEventListener('keydown', down, true);
    window.addEventListener('keyup', up, true);
    window.addEventListener('blur', gone);
    return () => {
      window.removeEventListener('keydown', down, true);
      window.removeEventListener('keyup', up, true);
      window.removeEventListener('blur', gone);
    };
  });

  const hint = (source: string, button: string, label: string, finish: () => void) => (
    <HoldKey
      keyboard={keyboard} button={button} label={label} holding={held === source} press={() => hold(source)}
      release={() => hold(null)} drop={() => hold(null)} done={() => { hold(null); finish(); }}
    />
  );
  return (
    <div className="press">
      <div className="press__box" role="dialog" aria-label={t.outputs.press}>
        <p className="press__text">{ready ? t.outputs.pressing : ''}</p>
        <div className="press__chosen">{chosen.length > 0 && <OutputChips outputs={chosen} catalog={catalog} />}</div>
        {refused && <p className="note">{t.outputs.captureFail}</p>}
        <div className="press__hints">
          {hint(CONFIRM, 'A', t.outputs.holdConfirm, () => done(chosen))}
          {hint(CANCEL, 'B', t.outputs.holdCancel, cancel)}
        </div>
      </div>
    </div>
  );
}
