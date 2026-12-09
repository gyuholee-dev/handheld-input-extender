// SPDX-License-Identifier: GPL-3.0-only
// The outputs of an input, all sent together; pressing it opens the list editor. No list means the input's own behaviour.
import type { Output } from '@/api/types';
import { t } from '@/locales';
import { outputLabel } from '@/lib/profiles';
import { useAppStore } from '@/stores/appStore';
import { useDialogStore } from '@/stores/dialogStore';

interface Props {
  title: string;
  value: Output[] | undefined;
  allowOriginal?: boolean;
  disabled?: boolean;
  onChange: (outputs: Output[] | undefined) => void;
}

export function OutputButton({ title, value, allowOriginal = true, disabled, onChange }: Props) {
  const catalog = useAppStore((s) => s.info!.outputs);
  const open = useDialogStore((s) => s.open);
  const show = (add: boolean) => open({ kind: 'output', title, current: value ?? [], allowOriginal, add, done: onChange });
  if (!value?.length) {
    return <button className="output" disabled={disabled} onClick={() => show(false)}>{allowOriginal ? outputLabel(undefined, catalog) : t.outputs.add}</button>;
  }
  // every output is a chip; any of them opens the list, the plus adds one
  return (
    <span className="outs">
      {value.map((output, index) => (
        <button key={index} className="output output--set" disabled={disabled} onClick={() => show(false)}>{outputLabel(output, catalog)}</button>
      ))}
      <button className="output output--plus" disabled={disabled} aria-label={t.outputs.add} onClick={() => show(true)}>＋</button>
    </span>
  );
}
