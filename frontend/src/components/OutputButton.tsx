// SPDX-License-Identifier: GPL-3.0-only
// The current output of an input; pressing it opens the picker.
import type { Output } from '@/api/types';
import { outputLabel } from '@/lib/profiles';
import { useAppStore } from '@/stores/appStore';
import { useDialogStore } from '@/stores/dialogStore';

interface Props {
  title: string;
  value: Output | undefined;
  allowOriginal?: boolean;
  forButton?: boolean;
  disabled?: boolean;
  onChange: (output: Output | undefined) => void;
}

export function OutputButton({ title, value, allowOriginal = true, forButton = false, disabled, onChange }: Props) {
  const catalog = useAppStore((s) => s.info!.outputs);
  const open = useDialogStore((s) => s.open);
  return (
    <button
      className={value ? 'output output--set' : 'output'}
      disabled={disabled}
      onClick={() => open({ kind: 'output', title, current: value, allowOriginal, forButton, done: onChange })}
    >
      {outputLabel(value, catalog)}
    </button>
  );
}
