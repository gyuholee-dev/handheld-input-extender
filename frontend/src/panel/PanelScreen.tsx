// SPDX-License-Identifier: GPL-3.0-only
// The page the built-in panel shows while an external monitor has the game (#panel): the picture of the game with the touch
// regions on it. The desktop app draws it offscreen and the daemon puts its frames on the screen; a browser shows the same page.
import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { EMPTY, labelSize, look, Visibility, type Feed, type Region } from './model';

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

export default function PanelScreen() {
  const { feed, visibility, now } = useFeed();
  const [height, setHeight] = useState(window.innerHeight);
  useEffect(() => {
    const resize = () => setHeight(window.innerHeight);
    window.addEventListener('resize', resize);
    return () => window.removeEventListener('resize', resize);
  }, []);
  return (
    <div className="panel-screen">
      {feed.game && <img className="panel-screen__picture" src={`/api/panel/picture?game=${feed.game}`} alt="" onError={(event) => { event.currentTarget.style.display = 'none'; }} />}
      {feed.regions.map((region) => (
        <Box key={region.id} region={region} feed={feed} pressed={visibility.isPressed(region.id)} shown={visibility.shown(region.id, now)} height={height} />
      ))}
    </div>
  );
}
