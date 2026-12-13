// SPDX-License-Identifier: GPL-3.0-only
// Whether the daemon is there, the last info line of its log (for looking into things) and what the controller buttons do:
// each of those can be clicked as well.
// What the user has to know is not left to that line: it comes up above the footer (Notices.tsx).
import { t } from '@/locales';
import { useAppStore } from '@/stores/appStore';
import { Hint } from './Hint';
import { ResetHint } from './ResetHint';

const clock = (seconds: number) => new Date(seconds * 1000).toLocaleTimeString('en-GB');

// A: press what is selected in the page. B: the same Escape the controller sends.
// (A popup covers this footer and has one of its own, components/Modal.tsx. Beside a panel it is in sight only: inert.)
const select = () => [...document.querySelectorAll<HTMLElement>('[data-active]')].find((e) => !e.closest('dialog, #footer'))?.click();
const back = () => document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));

export function Footer() {
  const connected = useAppStore((s) => s.connected);
  const line = useAppStore((s) => s.line);
  return (
    <footer id="footer">
      <span className={`footer__dot${connected === null ? '' : connected ? ' footer__dot--on' : ' footer__dot--off'}`} role="img"
        aria-label={connected === null ? t.footer.connecting : connected ? t.footer.connected : t.footer.disconnected} />
      <span className="footer__line">{line ? `[${clock(line.time)}] ${line.message}` : ''}</span>
      <Hint button="A" label={t.footer.select} press={select} />
      <Hint button="B" label={t.footer.back} press={back} />
      <ResetHint />
    </footer>
  );
}
