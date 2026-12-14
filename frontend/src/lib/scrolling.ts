// SPDX-License-Identifier: GPL-3.0-only
// Marks an area while it scrolls: its scrollbar shows for that long (styles/_scrollbar.scss).
export function trackScrolling(): void {
  const mark = (state: 'on' | 'off') => (event: Event) => {
    const area = event.target;
    if (!(area instanceof Element)) return;
    // a jump starts and ends within one frame: the shown style is computed first, so that there is something to fade from
    if (state === 'off') void getComputedStyle(area).getPropertyValue('--thumb');
    area.setAttribute('data-scroll', state);
  };
  document.addEventListener('scroll', mark('on'), { capture: true, passive: true });
  document.addEventListener('scrollend', mark('off'), { capture: true, passive: true });
}

const scrolls = (element: Element) => element.scrollHeight > element.clientHeight && /auto|scroll/.test(getComputedStyle(element).overflowY);

// With a popup up, the wheel (a mouse's, or a stick's: services/sticks.py) scrolls the popup wherever the pointer is. Over
// something of the popup that scrolls, the browser does it itself; anywhere else (beside the popup, its head or foot) it goes to
// the largest area of the popup that scrolls.
export function sendWheelToPopup(): void {
  window.addEventListener('wheel', (event) => {
    if (!event.isTrusted || event.ctrlKey) return; // the one sent on below; zooming
    const popup = [...document.querySelectorAll('dialog[open]')].at(-1);
    if (!popup) return;
    for (let at = event.target as Element | null; at && popup.contains(at); at = at.parentElement) {
      if (scrolls(at)) return;
    }
    const size = (e: Element) => e.clientWidth * e.clientHeight;
    const area = [...popup.querySelectorAll('*')].filter(scrolls).sort((a, b) => size(b) - size(a))[0];
    if (!area) return;
    event.preventDefault();
    const unit = event.deltaMode === 1 ? 40 : event.deltaMode === 2 ? area.clientHeight : 1; // lines, pages
    area.scrollBy({ top: event.deltaY * unit, behavior: 'instant' });
    area.dispatchEvent(new WheelEvent('wheel', { bubbles: true })); // it is told that it was scrolled by hand
  }, { passive: false });
}

// The width a scrollbar takes beside the content, as --sbw on <html> (0 where the bars float over it): a scrolling area keeps
// that room and takes it out of its right padding, so that the bar lies in the padding and the two sides look alike.
export function setScrollbarWidth(): void {
  const probe = document.createElement('div');
  probe.style.cssText = 'position:absolute;top:-9999px;width:100px;height:100px;overflow-y:scroll'; // (the page's rules for bars apply to it)
  document.body.append(probe);
  document.documentElement.style.setProperty('--sbw', `${probe.offsetWidth - probe.clientWidth}px`);
  probe.remove();
}
