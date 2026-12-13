// SPDX-License-Identifier: GPL-3.0-only
// The layout of the wide surface (lib/boardLayout) for the main as it is now; null where the window is not wide. The overview
// places itself by it, and the tab bar stays between its columns on every view.
import { useLayoutEffect, useState } from 'react';
import { boardLayout, type BoardLayout } from '@/lib/boardLayout';
import { currentProfile, useAppStore } from '@/stores/appStore';

const WIDE = '(min-width: 960px)';      // as `wide` in styles/_mixins.scss
const NAMED = '(min-height: 640px)';    // lower, the groups have no names

export interface WideLayout { width: number; layout: BoardLayout }

export function useWideLayout(): WideLayout | null {
  const profile = useAppStore((s) => currentProfile(s)?.id); // the main is made anew with the profile (App)
  const [wide, setWide] = useState<WideLayout | null>(null);
  useLayoutEffect(() => {
    const main = document.getElementById('main');
    if (!main) return;
    const look = () => {
      const tabs = document.querySelector<HTMLElement>('.tabbar')?.offsetHeight ?? 0;
      // the outer size: a view that scrolls must not move the tab bar
      const width = main.offsetWidth;
      const next = window.matchMedia(WIDE).matches ? { width, layout: boardLayout(width, main.offsetHeight, tabs, window.matchMedia(NAMED).matches) } : null;
      setWide((last) => (JSON.stringify(last) === JSON.stringify(next) ? last : next)); // only a changed layout is taken
    };
    const watch = new ResizeObserver(look);
    watch.observe(main);
    look();
    return () => watch.disconnect();
  }, [profile]);
  return wide;
}
