// SPDX-License-Identifier: GPL-3.0-only
// Y in the window's footer. Let go at once: the selected block goes back to its default. Held: all of the tab does.
import { resetSelected, resetTab, tabReset } from '@/lib/defaults';
import { t } from '@/locales';
import { currentProfile, useAppStore } from '@/stores/appStore';
import { HoldHint } from './HoldHint';

export function ResetHint() {
  const resettable = useAppStore((s) => {
    const profile = currentProfile(s);
    return !!profile && !!tabReset(profile, s.layer, s.tab);
  });
  return <HoldHint label={t.defaults.footer} disabled={!resettable} tap={resetSelected} held={resetTab} />;
}
