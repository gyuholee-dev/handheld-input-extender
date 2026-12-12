// SPDX-License-Identifier: GPL-3.0-only
// Whether the daemon is there, the last info line of its log (for looking into things) and what the controller buttons do:
// each of those can be clicked as well.
// What the user has to know is not left to that line: it is shown above the footer.
import { t } from '@/locales';
import { useAppStore } from '@/stores/appStore';
import { Icon } from './Icon';
import { ResetHint } from './ResetHint';

const clock = (seconds: number) => new Date(seconds * 1000).toLocaleTimeString('en-GB');

// A: press what is selected in the page. B: the same Escape the controller sends.
// (Under a popup the footer cannot be clicked; a click there closes the popup.)
const select = () => [...document.querySelectorAll<HTMLElement>('[data-active]')].find((e) => !e.closest('dialog'))?.click();
const back = () => document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));

// it takes neither the focus nor the selection
function Hint({ button, label, press }: { button: string; label: string; press: () => void }) {
  return (
    <button className="footer__hint" tabIndex={-1} data-passive onPointerDown={(e) => e.preventDefault()} onClick={press}>
      <kbd>{button}</kbd>{label}
    </button>
  );
}

export function Footer() {
  const connected = useAppStore((s) => s.connected);
  const line = useAppStore((s) => s.line);
  const notice = useAppStore((s) => s.notice);
  const error = useAppStore((s) => s.daemon?.error);
  const notify = useAppStore((s) => s.notify);
  const shown = connected === false ? { text: t.footer.disconnected, error: true } : notice ?? (error ? { text: `${t.footer.daemonError} ${error}`, error: true } : null);
  return (
    <footer id="footer">
      {shown && (
        <div className={shown.error ? 'notice notice--error' : 'notice'} role="alert">
          <span>{shown.text}</span>
          {shown === notice && <button className="iconbutton" aria-label={t.dialog.close} onClick={() => notify(null)}><Icon name="window-close" /></button>}
        </div>
      )}
      <span className={`footer__dot${connected === null ? '' : connected ? ' footer__dot--on' : ' footer__dot--off'}`} role="img"
        aria-label={connected === null ? t.footer.connecting : connected ? t.footer.connected : t.footer.disconnected} />
      <span className="footer__line">{line ? `[${clock(line.time)}] ${line.message}` : ''}</span>
      <Hint button="A" label={t.footer.select} press={select} />
      <Hint button="B" label={t.footer.back} press={back} />
      <ResetHint />
    </footer>
  );
}
