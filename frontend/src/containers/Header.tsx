// SPDX-License-Identifier: GPL-3.0-only
import { Icon } from '@/components/common/Icon';
import { t } from '@/locales';
import { useDialogStore } from '@/stores/dialogStore';

export function Header() {
  return (
    <header>
      <h1>{t.app.title}</h1>
      <button className="header__info" aria-label={t.info.title} title={t.info.title} onClick={() => useDialogStore.getState().open({ kind: 'info' })}>
        <Icon name="info" />
      </button>
    </header>
  );
}
