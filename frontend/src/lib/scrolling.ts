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

// The width a scrollbar takes beside the content, as --sbw on <html> (0 where the bars float over it): a scrolling area keeps
// that room and takes it out of its right padding, so that the bar lies in the padding and the two sides look alike.
export function setScrollbarWidth(): void {
  const probe = document.createElement('div');
  probe.style.cssText = 'position:absolute;top:-9999px;width:100px;height:100px;overflow-y:scroll'; // (the page's rules for bars apply to it)
  document.body.append(probe);
  document.documentElement.style.setProperty('--sbw', `${probe.offsetWidth - probe.clientWidth}px`);
  probe.remove();
}
