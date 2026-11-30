// SPDX-License-Identifier: GPL-3.0-only
import { create } from 'zustand';
import type { Output } from '@/api/types';

export type Dialog =
  | { kind: 'confirm'; text: string; done: (ok: boolean) => void }
  | { kind: 'info' }
  | { kind: 'output'; title: string; current: Output | undefined; allowOriginal: boolean; forButton: boolean; done: (output: Output | undefined) => void };

interface DialogState {
  dialog: Dialog | null;
  open: (dialog: Dialog) => void;
  close: () => void;
}

export const useDialogStore = create<DialogState>((set) => ({
  dialog: null,
  open: (dialog) => set({ dialog }),
  close: () => set({ dialog: null }),
}));

export const confirm = (text: string) => new Promise<boolean>((done) => useDialogStore.getState().open({ kind: 'confirm', text, done }));
