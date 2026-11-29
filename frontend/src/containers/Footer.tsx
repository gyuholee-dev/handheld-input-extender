// SPDX-License-Identifier: GPL-3.0-only
import { t } from '@/locales';
import { useAppStore } from '@/stores/appStore';

export function Footer() {
  const connected = useAppStore((s) => s.connected);
  const status = useAppStore((s) => s.status);
  const device = useAppStore((s) => s.info?.device.name);
  return (
    <footer>
      <span className={connected ? 'dot dot--ok' : 'dot dot--err'} />
      <span>{connected ? t.footer.connected : t.footer.disconnected}</span>
      {device && <span className="sub">{t.footer.device}: {device}</span>}
      <span className="sub footer__note">{t.footer.gameModeOnly}</span>
      <span className="footer__status" role="status">{status}</span>
    </footer>
  );
}
