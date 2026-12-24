// SPDX-License-Identifier: GPL-3.0-only
// Development only: the page around the device screen (dev/index.html). Sizes the frame, and passes the controller
// stand-in's buttons to the screen (aids.ts).
import { $, $$ } from '../screen/dom';
import { addSamples } from './samples';

const stage = $('.stage');
const box = $('.stage__frame');
const frame = $<HTMLIFrameElement>('iframe');

// the screen's pixels and its scale are chosen apart; the screen is laid out at pixels / scale
// background: of the screen, a solid colour ('#rrggbb'); picture: the blurred picture lies over it (off once a colour is picked)
// image: which picture ('steam', 'game1', 'game2', 'game3')
// blur: how the screen treats it: '' none (the picture as it is), 'normal' (the game not frozen), 'frozen' (the game frozen)
// percent: for the slider (fit 'custom')
// grid: the grid lines over the screen are shown
const display = { screen: '1920x1200', scale: '1.8848', fit: 'fit', percent: 100, background: '#000000', picture: true, image: 'steam', blur: 'frozen', brightness: 40, grid: true };
// the choices are kept between visits
const SAVED = 'dev.display';
try { Object.assign(display, JSON.parse(localStorage.getItem(SAVED) ?? '{}')); } catch { /* nothing saved, or not readable: the defaults stay */ }
// the opacity of the black layer is not kept: a new load starts from the values the app really has (real, once the screen is loaded)
const save = () => localStorage.setItem(SAVED, JSON.stringify({ ...display, brightness: undefined }));
const send = (message: object) => frame.contentWindow!.postMessage(message, '*');

/** the buttons show what is chosen */
function markCurrent(): void {
  for (const [name, value] of Object.entries(display)) {
    $$(`.controls [data-${name}]`).forEach((other) => other.classList.toggle('is-current', other.dataset[name] === String(value)));
  }
}

// "actual size": as wide on this monitor as the device's display is
const PANEL_WIDTH_INCH = 190 / 25.4;                                          // measured on the device: about 190 mm
// 4K, 2x scaling: a CSS pixel is 2 monitor pixels. A "32 inch" panel measured about 186 mm wide for 189.5 mm asked,
// which is a diagonal of about 31.4 inch
const MONITOR = { diagonalInch: 31.4, width: 3840, height: 2160, scale: 2 };

/** shown size / layout size */
function ratio(width: number, height: number): number {
  if (display.fit === '100') return 1;
  if (display.fit === 'custom') return display.percent / 100;
  if (display.fit === 'actual') {
    const monitorWidthInch = MONITOR.diagonalInch * MONITOR.width / Math.hypot(MONITOR.width, MONITOR.height);
    return PANEL_WIDTH_INCH / width / (MONITOR.scale * monitorWidthInch / MONITOR.width);
  }
  return Math.min(stage.clientWidth / width, stage.clientHeight / height);      // as large as the stage holds
}

function layout(): void {
  const [width, height] = display.screen.split('x').map((pixels) => Math.round(Number(pixels) / Number(display.scale))) as [number, number];
  const k = ratio(width, height);
  Object.assign(box.style, { width: `${width * k}px`, height: `${height * k}px` });
  Object.assign(frame.style, { width: `${width}px`, height: `${height}px`, transform: `scale(${k})` });
  $<HTMLInputElement>('.controls__zoom').value = String(Math.round(k * 100));
  $('.controls__result').textContent = `배치 크기 ${width}×${height} · 표시 ${Math.round(k * 100)}%`;
}

$$('.controls [data-screen], .controls [data-scale], .controls [data-fit]').forEach((button) => button.addEventListener('click', () => {
  Object.assign(display, button.dataset);
  markCurrent();
  save();
  layout();
  showScale();
}));
// the scale: the slider of Steam's own (what it has for this screen, 1920x1200: its smallest and its default; one step is a tenth of
// the way from the smallest to the default), up to what the app takes (MAX_SCALE of decky/main.py)
const STEAM_SCALE = { min: 0.75, auto: 1.8848426342010498, max: 2.5 };
const scaleSlider = $<HTMLInputElement>('.controls__scale');
const scaleValue = $<HTMLOutputElement>('.controls__scale-value');
Object.assign(scaleSlider, { min: String(STEAM_SCALE.min), max: String(STEAM_SCALE.max), step: String((STEAM_SCALE.auto - STEAM_SCALE.min) / 10) });
function showScale(): void {      // the slider and its value follow the scale, whichever of them set it
  scaleSlider.value = display.scale;
  scaleValue.value = Number(display.scale).toFixed(3);
}
showScale();
scaleSlider.addEventListener('input', () => {
  display.scale = String(Math.round(Number(scaleSlider.value) * 10000) / 10000);
  scaleValue.value = Number(display.scale).toFixed(3);
  markCurrent();
  save();
  layout();
});
$<HTMLInputElement>('.controls__zoom').addEventListener('input', (event) => {
  Object.assign(display, { fit: 'custom', percent: Number((event.target as HTMLInputElement).value) });
  $$('.controls [data-fit]').forEach((button) => button.classList.remove('is-current'));
  save();
  layout();
});
markCurrent();
if (display.fit === 'custom') $$('.controls [data-fit]').forEach((button) => button.classList.remove('is-current'));
new ResizeObserver(layout).observe(stage);   // also the first sizing

$$('.controls [data-key]').forEach((button) => button.addEventListener('click', () => send({ key: button.dataset.key })));
$$('.controls [data-face]').forEach((button) => button.addEventListener('click', () => send({ face: button.dataset.face })));

// the background of the screen: the picture, or a solid colour from the picker
const picker = $<HTMLInputElement>('.controls__color');
const pictureButtons = $$('.controls__picture');
const blurButtons = $$('.controls__blur');
const brightness = $<HTMLInputElement>('.controls__brightness');
const brightnessValue = $<HTMLOutputElement>('.controls__brightness-value');
const markPictures = () => pictureButtons.forEach((button) => button.classList.toggle('is-current', display.picture && button.dataset.image === display.image));
const markBlurs = () => blurButtons.forEach((button) => button.classList.toggle('is-current', button.dataset.blur === display.blur));
// the slider is the darkness of the background: 100% is wholly black. It starts from the app's value for the mode that is shown, taken from
// the screen (--darkness for the frozen picture, --live-darkness for the live game, set by screen/backdrop.ts)
let real = 0;
const readReal = () => {
  const name = display.blur === 'frozen' ? '--darkness' : '--live-darkness';
  real = Math.round(parseFloat(getComputedStyle(frame.contentDocument!.querySelector('.app')!).getPropertyValue(name)) * 100);
};
const sendBackground = () => {
  markPictures();
  markBlurs();
  brightnessValue.value = `${display.brightness}%`;
  send({ background: display.background, picture: display.picture, image: display.image, blur: display.blur, brightness: display.brightness });
};
if (!display.background.startsWith('#')) display.background = '#000000';   // a choice kept from before that is no colour
picker.value = display.background;
brightness.value = String(display.brightness);
brightnessValue.value = `${display.brightness}%`;
brightness.addEventListener('input', () => {      // how bright the picture is shown, of its own
  display.brightness = Number(brightness.value);
  display.picture = true;
  save();
  sendBackground();
});
picker.addEventListener('input', () => {
  display.background = picker.value;
  display.picture = false;
  save();
  sendBackground();
});
pictureButtons.forEach((button) => button.addEventListener('click', () => {
  const same = display.picture && display.image === button.dataset.image;   // the one shown is pressed again: no picture
  display.picture = !same;
  if (!same) display.image = button.dataset.image!;
  save();
  sendBackground();
}));
blurButtons.forEach((button) => button.addEventListener('click', () => {
  const same = display.blur === button.dataset.blur;      // the one in use is pressed again: none
  display.blur = same ? '' : button.dataset.blur!;
  readReal();
  display.brightness = real;
  brightness.value = String(display.brightness);
  save();
  sendBackground();
}));
markPictures();
markBlurs();
// the screen's aids come after its page: sent a moment after it has loaded
frame.addEventListener('load', () => setTimeout(() => {
  readReal();
  display.brightness = real;
  brightness.value = String(display.brightness);
  sendBackground();
  send({ grid: display.grid });
}, 300));

// the list of the icons (icons.html) takes the place of the device screen while its button is on
$('.controls__icons').addEventListener('click', (event) => {
  const icons = $('.stage__icons');
  const on = !!icons.hidden;
  icons.hidden = !on;
  box.hidden = on;
  (event.currentTarget as Element).classList.toggle('is-current', on);
});

// the grid lines over the device screen are switched by a message
const gridButton = $('.controls__grid');
gridButton.classList.toggle('is-current', display.grid);
gridButton.addEventListener('click', () => {
  display.grid = gridButton.classList.toggle('is-current');
  save();
  send({ grid: display.grid });
});

// sample profiles for the screen to show (samples.ts); the screen is loaded again to have them
$('.controls__samples').addEventListener('click', (event) => {
  const button = event.currentTarget as HTMLButtonElement;
  button.disabled = true;
  void addSamples()
    .then((made) => { button.textContent = made ? `예시 프로필 ${made}개 추가됨` : '예시 프로필이 이미 있음'; frame.contentWindow!.location.reload(); })
    .catch((error: unknown) => { button.textContent = '예시 프로필 추가 실패'; console.error(error); })
    .finally(() => { button.disabled = false; });
});

// everything there is for looking into a fault, saved on the device (the daemon's log export: logs, the record of a
// development install, InputPlumber's state)
$('.controls__save').addEventListener('click', (event) => {
  const button = event.currentTarget as HTMLButtonElement;
  button.disabled = true;
  void fetch('/api/log/export', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' })
    .then(async (answer) => {
      if (!answer.ok) throw new Error(await answer.text());
      button.textContent = `저장됨: ${(await answer.json() as { path: string }).path}`;
    })
    .catch((error: unknown) => { button.textContent = '저장 실패'; console.error(error); })
    .finally(() => { button.disabled = false; });
});

// the colour codes of the palette: text taken from each box's own colour, once the styles are in (the load of the page)
addEventListener('load', () => {
  $$('.swatch').forEach((swatch) => {
    const hex = getComputedStyle(swatch).backgroundColor.match(/\d+/g)!.slice(0, 3).map((value) => Number(value).toString(16).padStart(2, '0')).join('');
    const code = document.createElement('span');
    code.className = 'swatch__code';
    code.textContent = `#${hex}`;
    swatch.append(code);
  });
});
