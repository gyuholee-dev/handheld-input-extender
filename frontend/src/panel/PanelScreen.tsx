// SPDX-License-Identifier: GPL-3.0-only
// The page the built-in panel shows while an external monitor has the game (#panel): the touch regions on black, with
// circles that keep moving (the screen is OLED: nothing large or bright is to stand still). The page of an extension takes the
// place of the circles once it has loaded. The desktop app draws all this offscreen and the daemon puts its frames on the screen;
// a browser shows the same page.
import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { DOTS, drift, DRIFT_STEP_MS, EMPTY, labelSize, look, Visibility, type Feed, type Region } from './model';

function useFeed(): { feed: Feed; visibility: Visibility; now: number } {
  const visibility = useRef(new Visibility()).current;
  const [state, setState] = useState({ feed: EMPTY, now: performance.now() });
  useEffect(() => {
    const source = new EventSource('/api/overlay/stream');
    source.onmessage = (message) => {
      const feed = { ...EMPTY, ...JSON.parse(message.data) } as Feed;
      const now = performance.now();
      visibility.update(feed, now);
      setState({ feed, now });
    };
    return () => source.close();
  }, [visibility]);
  // a region that is to be hidden by itself (touch mode) is looked at again when its time is up
  useEffect(() => {
    const wait = visibility.nextChange(performance.now());
    if (wait === null) return;
    const timer = setTimeout(() => setState((s) => ({ ...s, now: performance.now() })), wait + 5);
    return () => clearTimeout(timer);
  }, [state, visibility]);
  return { ...state, visibility };
}

/** Moved by a timer, not by a CSS animation: every step is a whole frame to copy to the screen, so there are few of them. */
function Dots() {
  const field = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const move = () => DOTS.forEach((dot, i) => {
      const [x, y] = drift(dot, performance.now());
      const element = field.current?.children[i] as HTMLElement | undefined;
      if (element) element.style.transform = `translate(calc(${x} * (100vw - 100%)), calc(${y} * (100vh - 100%)))`;
    });
    move();
    const timer = setInterval(move, DRIFT_STEP_MS);
    return () => clearInterval(timer);
  }, []);
  return (
    <div ref={field}>
      {DOTS.map((dot, i) => <div key={i} className="panel-screen__dot" style={{ width: dot.size, height: dot.size, background: dot.color }} />)}
    </div>
  );
}

function Box({ region, feed, pressed, shown, height }: { region: Region; feed: Feed; pressed: boolean; shown: boolean; height: number }) {
  const l = look(feed.color, feed.opacity);
  const value = feed.values[region.id];
  const style = {
    left: `${region.x * 100}%`, top: `${region.y * 100}%`, width: `${region.w * 100}%`, height: `${region.h * 100}%`,
    '--rgb': l.rgb, '--light': l.light, '--fill': l.fill, '--fill-on': l.fillOn, '--edge': l.edge,
    fontSize: labelSize(region.h * height),
  } as CSSProperties;
  const className = ['panel-region', `panel-region--${region.kind}`, pressed ? 'is-pressed' : '', shown ? '' : 'is-hidden'].join(' ');
  return (
    <div className={className} style={style}>
      {region.kind === 'slider' && typeof value === 'number' && (
        <div className="panel-region__fill" style={region.horizontal ? { width: `${value * 100}%` } : { height: `${value * 100}%` }} data-horizontal={region.horizontal || undefined} />
      )}
      {region.kind === 'stick' && Array.isArray(value) && (
        <div className="panel-region__knob" style={{ left: `${50 + value[0] * 41}%`, top: `${50 + value[1] * 41}%` }} />
      )}
      {feed.labels !== false && region.label && <span className="panel-region__label">{region.label}</span>}
    </div>
  );
}

/** A ring under each finger the page has (a page region): the page's own touches, to see that they arrive. */
function Touches() {
  const [fingers, setFingers] = useState<{ id: number; x: number; y: number }[]>([]);
  useEffect(() => {
    const read = (event: TouchEvent) => setFingers(Array.from(event.touches, (t) => ({ id: t.identifier, x: t.clientX, y: t.clientY })));
    const names = ['touchstart', 'touchmove', 'touchend', 'touchcancel'] as const;
    for (const name of names) window.addEventListener(name, read);
    return () => { for (const name of names) window.removeEventListener(name, read); };
  }, []);
  return <>{fingers.map((f) => <div key={f.id} className="panel-screen__finger" style={{ left: f.x, top: f.y }} />)}</>;
}

export default function PanelScreen() {
  const { feed, visibility, now } = useFeed();
  const [height, setHeight] = useState(window.innerHeight);
  useEffect(() => {
    const resize = () => setHeight(window.innerHeight);
    window.addEventListener('resize', resize);
    return () => window.removeEventListener('resize', resize);
  }, []);
  // its address is of the device itself: a browser of another computer would ask its own
  const extension = window.location.hostname === '127.0.0.1' ? feed.extension : null;
  const [loaded, setLoaded] = useState<string | null>(null);
  const shown = !!extension && loaded === extension;
  return (
    <div className="panel-screen">
      {!shown && <Dots />}
      {extension && (
        <iframe key={extension} src={extension} title="extension" sandbox="allow-scripts allow-same-origin allow-forms"
          className={shown ? 'panel-screen__extension' : 'panel-screen__extension is-loading'} onLoad={() => setLoaded(extension)} />
      )}
      {feed.regions.map((region) => (
        <Box key={region.id} region={region} feed={feed} pressed={visibility.isPressed(region.id)} shown={visibility.shown(region.id, now)} height={height} />
      ))}
      <Touches />
    </div>
  );
}
