// SPDX-License-Identifier: GPL-3.0-only
// Help. For now: what the controller does in the device's app, its own mapping (electron/control.js).
import { Icon } from '@/components/Icon';
import { Modal } from '@/components/Modal';
import { t } from '@/locales';

const ROWS: { icons: string[]; does: keyof typeof t.help }[] = [
  { icons: ['dpad', 'l-stick'], does: 'move' },
  { icons: ['a'], does: 'select' },
  { icons: ['b'], does: 'back' },
  { icons: ['y'], does: 'defaults' },
  { icons: ['lb', 'rb'], does: 'tabs' },
  { icons: ['r-stick'], does: 'pointer' },
  { icons: ['rt', 'lt'], does: 'click' },
  { icons: ['legion-l'], does: 'steam' },
  { icons: ['legion-r'], does: 'quick' },
];

export function HelpDialog({ close }: { close: () => void }) {
  return (
    <Modal title={t.help.title} onClose={close}>
      <h3 className="help__title">{t.help.controller}</h3>
      <dl className="help">
        {ROWS.map((row) => (
          <div className="help__row" key={row.does}>
            <dt className="help__buttons">{row.icons.map((icon) => <Icon key={icon} name={icon} />)}</dt>
            <dd className="help__does">{t.help[row.does]}</dd>
          </div>
        ))}
      </dl>
      <p className="note">{t.help.others}</p>
    </Modal>
  );
}
