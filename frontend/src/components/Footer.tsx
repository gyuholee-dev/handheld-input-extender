// SPDX-License-Identifier: GPL-3.0-only
// Whether the daemon is there, the last info line of its log (for looking into things) and what the controller buttons do.
// What the user has to know is not left to that line: it is shown above the footer.
import { t } from '@/locales';
import { useAppStore } from '@/stores/appStore';
import { Icon } from './Icon';
import { ResetHint } from './ResetHint';

const clock = (seconds: number) => new Date(seconds * 1000).toLocaleTimeString('en-GB');

export function Footer() {
  const connected = useAppStore((s) => s.connected);
  const line = useAppStore((s) => s.line);
  const notice = useAppStore((s) => s.notice);
  const error = useAppStore((s) => s.daemon?.error);
  const notify = useAppStore((s) => s.notify);
  const shown = !connected ? { text: t.footer.disconnected, error: true } : notice ?? (error ? { text: `${t.footer.daemonError} ${error}`, error: true } : null);
  return (
    <footer id="footer">
      {shown && (
        <div className={shown.error ? 'notice notice--error' : 'notice'} role="alert">
          <span>{shown.text}</span>
          {shown === notice && <button className="iconbutton" aria-label={t.dialog.close} onClick={() => notify(null)}><Icon name="window-close" /></button>}
        </div>
      )}
      <span className={connected ? 'footer__dot' : 'footer__dot footer__dot--off'} role="img" aria-label={connected ? t.footer.connected : t.footer.disconnected} />
      <span className="footer__line">{line ? `[${clock(line.time)}] ${line.message}` : ''}</span>
      <span className="footer__hint"><kbd>A</kbd>{t.footer.select}</span>
      <span className="footer__hint"><kbd>B</kbd>{t.footer.back}</span>
      <ResetHint />
    </footer>
  );
}
