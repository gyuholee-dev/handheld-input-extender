// SPDX-License-Identifier: GPL-3.0-only
// The popups, one over the other. A popup reads what it shows from the app store, so it stays up to date while it is open.
import { create } from 'zustand';

export type InputRef =
  | { kind: 'button'; source: string }
  | { kind: 'wheel'; input: 'up' | 'down' | 'click' }
  | { kind: 'direction'; analog: 'LeftStick' | 'RightStick' | 'LeftTrigger' | 'RightTrigger'; direction: 'up' | 'down' | 'left' | 'right' | 'pull' }
  | { kind: 'region'; id: string };

export type Dialog =
  | { kind: 'confirm'; text: string; yes?: string; done: (ok: boolean) => void }
  | { kind: 'output'; input: InputRef }
  | { kind: 'wheel' }
  | { kind: 'stick'; stick: 'LeftStick' | 'RightStick' }
  | { kind: 'help' }
  | { kind: 'layer'; id: string }
  /** a function that must stay on some front button: which one takes it */
  | { kind: 'move'; output: string; from: string; done: (source: string | null) => void };

interface DialogState {
  dialogs: Dialog[];
  open: (dialog: Dialog) => void;
  close: () => void;
}

export const useDialogStore = create<DialogState>((set) => ({
  dialogs: [],
  open: (dialog) => set((s) => ({ dialogs: [...s.dialogs, dialog] })),
  close: () => set((s) => ({ dialogs: s.dialogs.slice(0, -1) })),
}));

export const openDialog = (dialog: Dialog) => useDialogStore.getState().open(dialog);

export const confirm = (text: string, yes?: string) => new Promise<boolean>((done) => openDialog({ kind: 'confirm', text, yes, done }));
