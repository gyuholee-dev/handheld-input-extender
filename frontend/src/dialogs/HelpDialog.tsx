// SPDX-License-Identifier: GPL-3.0-only
// Help. For now: what works the app, on the controller (the app's own mapping, electron/control.js) and on a keyboard.
import { Icon } from '@/components/Icon';
import { Modal } from '@/components/Modal';
import { t } from '@/locales';

const ROWS: { does: 'move' | 'zones' | 'select' | 'back' | 'defaults' | 'tabs' | 'screenKeyboard'; icons: string[]; keys: string[] }[] = [
  { does: 'move', icons: ['dpad', 'l-stick'], keys: ['←', '↑', '↓', '→'] },
  { does: 'select', icons: ['a'], keys: ['Enter'] },
  { does: 'back', icons: ['b'], keys: ['Esc'] },
  { does: 'screenKeyboard', icons: ['x'], keys: [] },
  { does: 'defaults', icons: ['y'], keys: ['Space'] },
  { does: 'tabs', icons: ['lb', 'rb'], keys: ['Shift+Tab', 'Tab'] },
  { does: 'zones', icons: ['y3', 'm3'], keys: ['PgUp', 'PgDn'] },
];

export function HelpDialog({ close }: { close: () => void }) {
  return (
    <Modal title={t.help.title} onClose={close}>
      <table className="help">
        <thead>
          <tr><th>{t.help.action}</th><th>{t.help.controller}</th><th>{t.help.keyboard}</th></tr>
        </thead>
        <tbody>
          {ROWS.map((row) => (
            <tr key={row.does}>
              <th scope="row">{t.help[row.does]}</th>
              <td>{row.icons.map((icon) => <Icon key={icon} name={icon} />)}</td>
              <td>{row.keys.map((key) => <kbd key={key}>{key}</kbd>)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="note">{t.help.others}</p>
    </Modal>
  );
}
