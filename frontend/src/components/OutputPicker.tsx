// SPDX-License-Identifier: GPL-3.0-only
// Choosing what an input does: tabs for game pad, keyboard and mouse outputs; a key can also be pressed to pick it.
import { useEffect, useState } from 'react';
import type { Catalog, Output } from '@/api/types';
import { keyFromCode } from '@/lib/keys';
import { t } from '@/locales';

type Kind = 'gamepad' | 'keyboard' | 'mouse' | 'system' | 'app';
const KINDS: Kind[] = ['gamepad', 'keyboard', 'mouse', 'system', 'app'];

interface Props {
  title: string;
  catalog: Catalog;
  current: Output | undefined;
  allowOriginal: boolean;
  pick: (output: Output | undefined) => void;
  cancel: () => void;
  /** inside another dialog, which has the buttons */
  embedded?: boolean;
}

export function OutputPicker({ title, catalog, current, allowOriginal, pick, cancel, embedded }: Props) {
  const [kind, setKind] = useState<Kind>(current && current.type !== 'none' ? current.type : 'gamepad');
  const [capturing, setCapturing] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!capturing) return;
    const onKey = (event: KeyboardEvent) => {
      event.preventDefault();
      event.stopPropagation();
      const key = keyFromCode(event.code);
      setCapturing(false);
      if (key) pick({ type: 'keyboard', key });
      else setFailed(true);
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [capturing, pick]);

  const is = (type: string, key: string | null) => current?.type === type && current.key === key;

  return (
    <div className="picker">
      {title && <span className="ti">{title}</span>}
      <div className="picker__special">
        {allowOriginal && <button className={!current ? 'primary' : undefined} onClick={() => pick(undefined)}>{t.outputs.original}</button>}
        <button className={current?.type === 'none' ? 'primary' : undefined} onClick={() => pick({ type: 'none', key: null })}>{t.outputs.none}</button>
      </div>
      <div className="tabs">
        {KINDS.map((item) => (
          <button key={item} className={kind === item ? 'on' : undefined} onClick={() => { setKind(item); setCapturing(false); setFailed(false); }}>
            {t.outputs[item]}
          </button>
        ))}
      </div>
      {kind === 'keyboard' && (
        <div className="picker__capture">
          <button className={capturing ? 'primary' : undefined} onClick={() => { setCapturing(!capturing); setFailed(false); }}>
            {capturing ? t.outputs.capturing : t.outputs.capture}
          </button>
          {failed && <span className="sub">{t.outputs.captureFail}</span>}
        </div>
      )}
      <div className={`picker__grid picker__grid--${kind}`}>
        {catalog[kind].map((entry) => (
          <button key={entry.key} className={is(kind, entry.key) ? 'primary' : undefined} onClick={() => pick({ type: kind, key: entry.key })}>
            {entry.label}
          </button>
        ))}
      </div>
      {!embedded && (
        <div className="dialog__buttons">
          <button onClick={cancel}>{t.dialog.cancel}</button>
        </div>
      )}
    </div>
  );
}
