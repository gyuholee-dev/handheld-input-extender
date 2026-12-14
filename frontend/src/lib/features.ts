// SPDX-License-Identifier: GPL-3.0-only
// What is built but not offered for now.

export const FEATURES: Record<'keyboardMouseOutputs' | 'layers' | 'analogTabs', boolean> = {
  /** choosing a key or a mouse button as what an input sends */
  keyboardMouseOutputs: false,
  layers: false,
  /** the views of the triggers and of the sticks */
  analogTabs: false,
};
