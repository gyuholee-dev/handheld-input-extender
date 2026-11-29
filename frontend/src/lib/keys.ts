// SPDX-License-Identifier: GPL-3.0-only
// A pressed key of this computer (KeyboardEvent.code) -> the name of the key the device will send.

const NAMED: Record<string, string> = {
  Escape: 'KeyEsc', Minus: 'KeyMinus', Equal: 'KeyEqual', Backspace: 'KeyBackspace', Tab: 'KeyTab',
  BracketLeft: 'KeyLeftBrace', BracketRight: 'KeyRightBrace', Enter: 'KeyEnter', ControlLeft: 'KeyLeftCtrl',
  ControlRight: 'KeyRightCtrl', Semicolon: 'KeySemicolon', Quote: 'KeyApostrophe', Backquote: 'KeyGrave',
  ShiftLeft: 'KeyLeftShift', ShiftRight: 'KeyRightShift', Backslash: 'KeyBackslash', Comma: 'KeyComma',
  Period: 'KeyDot', Slash: 'KeySlash', AltLeft: 'KeyLeftAlt', AltRight: 'KeyRightAlt', Space: 'KeySpace',
  CapsLock: 'KeyCapslock', NumLock: 'KeyNumlock', ScrollLock: 'KeyScrollLock', Home: 'KeyHome', End: 'KeyEnd',
  ArrowUp: 'KeyUp', ArrowDown: 'KeyDown', ArrowLeft: 'KeyLeft', ArrowRight: 'KeyRight', PageUp: 'KeyPageUp',
  PageDown: 'KeyPageDown', Insert: 'KeyInsert', Delete: 'KeyDelete', Pause: 'KeyPause', PrintScreen: 'KeySysrq',
  MetaLeft: 'KeyLeftMeta', MetaRight: 'KeyRightMeta', ContextMenu: 'KeyCompose', NumpadMultiply: 'KeyKpAsterisk',
  NumpadSubtract: 'KeyKpMinus', NumpadAdd: 'KeyKpPlus', NumpadDecimal: 'KeyKpDot', NumpadEnter: 'KeyKpEnter',
  NumpadDivide: 'KeyKpSlash',
};

export function keyFromCode(code: string): string | null {
  if (NAMED[code]) return NAMED[code];
  if (/^Key[A-Z]$/.test(code)) return code;
  const digit = /^Digit(\d)$/.exec(code);
  if (digit) return `Key${digit[1]}`;
  const pad = /^Numpad(\d)$/.exec(code);
  if (pad) return `KeyKp${pad[1]}`;
  return /^F([1-9]|1[0-2])$/.test(code) ? `Key${code}` : null;
}
