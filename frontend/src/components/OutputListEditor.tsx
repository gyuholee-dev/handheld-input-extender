// SPDX-License-Identifier: GPL-3.0-only
// Editing the outputs of one input: they are pressed and released together. An output that pushes a stick direction or a
// trigger can be pushed less than all the way.
import { useState } from 'react';
import type { Catalog, Output } from '@/api/types';
import { outputLabel } from '@/lib/profiles';
import { t } from '@/locales';
import { OutputPicker } from './OutputPicker';

interface Props {
  title: string;
  catalog: Catalog;
  current: Output[];
  allowOriginal: boolean;
  add?: boolean;
  done: (outputs: Output[] | undefined) => void;
  cancel: () => void;
}

export function OutputListEditor({ title, catalog, current, allowOriginal, add, done, cancel }: Props) {
  const [list, setList] = useState<Output[]>(current);
  const [adding, setAdding] = useState(!!add);

  const change = (index: number, value: number) => setList(list.map((output, i) => (i === index ? { ...output, value: value >= 1 ? null : value } : output)));
  const analog = (output: Output) => output.type === 'gamepad' && catalog.gamepad.find((entry) => entry.key === output.key)?.analog;

  return (
    <div className="picker">
      <span className="ti">{title}</span>
      <p className="sub">{t.outputs.together}</p>
      <ul className="outlist">
        {list.map((output, index) => (
          <li key={index}>
            <span className="outlist__name">{outputLabel(output, catalog)}</span>
            {analog(output) && (
              <span className="fld__group">
                <input
                  type="range" min={5} max={100} step={5} aria-label={t.outputs.amount} value={Math.round((output.value ?? 1) * 100)}
                  onChange={(e) => change(index, Number(e.target.value) / 100)}
                />
                <span className="val outlist__percent">{Math.round((output.value ?? 1) * 100)}%</span>
              </span>
            )}
            <button className="reset" onClick={() => setList(list.filter((_, i) => i !== index))}>{t.outputs.remove}</button>
          </li>
        ))}
        {!list.length && <li className="sub">{allowOriginal ? t.outputs.emptyOriginal : t.outputs.empty}</li>}
      </ul>
      <button onClick={() => setAdding(!adding)}>{adding ? t.outputs.fold : t.outputs.add}</button>
      {adding && (
        <OutputPicker
          title="" catalog={catalog} current={undefined} allowOriginal={false} embedded
          pick={(output) => { if (output) setList([...list, output]); setAdding(false); }} cancel={() => setAdding(false)}
        />
      )}
      <div className="dialog__buttons">
        <button onClick={cancel}>{t.dialog.cancel}</button>
        <button className="primary" disabled={adding || (!list.length && !allowOriginal)} onClick={() => done(list.length ? list : undefined)}>{t.dialog.ok}</button>
      </div>
    </div>
  );
}
