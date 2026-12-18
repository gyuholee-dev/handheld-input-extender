// SPDX-License-Identifier: GPL-3.0-only
// The page around the device screen: sizes the frame, and passes the controller stand-in's buttons to the screen.
const $ = (selector) => document.querySelector(selector);
const $$ = (selector) => [...document.querySelectorAll(selector)];
const stage = $('.stage');
const box = $('.stage__frame');
const frame = $('iframe');

// the screen's pixels and its scale are chosen apart; the screen is laid out at pixels / scale
// background: of the screen, a solid colour ('#rrggbb') or 'gradient'
const display = { screen: '1920x1200', scale: '1.5', fit: 'fit', percent: 100, background: 'gradient' };   // percent: for the slider (fit 'custom')
// the choices of the size are kept between visits (resolution, scale, the way it is shown, the slider)
const SAVED = 'mockup.display';
try { Object.assign(display, JSON.parse(localStorage.getItem(SAVED) ?? '{}')); } catch { /* nothing saved, or not readable: the defaults stay */ }
const save = () => localStorage.setItem(SAVED, JSON.stringify(display));
/** the buttons show what is chosen */
function markCurrent() {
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
function ratio(width, height) {
  if (display.fit === '100') return 1;
  if (display.fit === 'custom') return display.percent / 100;
  if (display.fit === 'actual') {
    const monitorWidthInch = MONITOR.diagonalInch * MONITOR.width / Math.hypot(MONITOR.width, MONITOR.height);
    return PANEL_WIDTH_INCH / width / (MONITOR.scale * monitorWidthInch / MONITOR.width);
  }
  return Math.min(stage.clientWidth / width, stage.clientHeight / height);      // as large as the stage holds
}

function layout() {
  const [width, height] = display.screen.split('x').map((pixels) => Math.round(pixels / display.scale));
  const k = ratio(width, height);
  Object.assign(box.style, { width: `${width * k}px`, height: `${height * k}px` });
  Object.assign(frame.style, { width: `${width}px`, height: `${height}px`, transform: `scale(${k})` });
  $('.controls__zoom').value = Math.round(k * 100);
  $('.controls__result').textContent = `배치 크기 ${width}×${height} · 표시 ${Math.round(k * 100)}%`;
}

$$('.controls [data-screen], .controls [data-scale], .controls [data-fit]').forEach((button) => button.addEventListener('click', () => {
  Object.assign(display, button.dataset);
  markCurrent();
  save();
  layout();
}));
$('.controls__zoom').addEventListener('input', (event) => {
  Object.assign(display, { fit: 'custom', percent: Number(event.target.value) });
  $$('.controls [data-fit]').forEach((button) => button.classList.remove('is-current'));
  save();
  layout();
});
markCurrent();
if (display.fit === 'custom') $$('.controls [data-fit]').forEach((button) => button.classList.remove('is-current'));
new ResizeObserver(layout).observe(stage);   // also the first sizing

$$('.controls [data-key]').forEach((button) => button.addEventListener('click', () => {
  frame.contentWindow.postMessage({ key: button.dataset.key }, '*');
}));
$$('.controls [data-face]').forEach((button) => button.addEventListener('click', () => frame.contentWindow.postMessage({ face: button.dataset.face }, '*')));

// the background of the screen (made by the screen's dev/aids.js): a solid colour from the picker, or the gradient from its button
const sendBackground = () => frame.contentWindow.postMessage({ background: display.background }, '*');
function chooseBackground(background) {
  display.background = background;
  $('.controls [data-background]').classList.toggle('is-current', background === 'gradient');
  save();
  sendBackground();
}
if (display.background !== 'gradient') $('.controls__color').value = display.background;
$('.controls__color').addEventListener('input', (event) => chooseBackground(event.target.value));
$('.controls [data-background]').addEventListener('click', () => chooseBackground('gradient'));
// the screen may be there already, or come (again) later
sendBackground();
frame.addEventListener('load', sendBackground);

// the list of the icons (icons-preview.html) takes the place of the device screen while its button is on
$('.controls__icons').addEventListener('click', (event) => {
  const on = $('.stage__icons').hidden;
  $('.stage__icons').hidden = !on;
  box.hidden = on;
  event.currentTarget.classList.toggle('is-current', on);
});

// the grid lines over the device screen (made by the screen's dev/aids.js) are switched by a message
$('.controls__grid').addEventListener('click', (event) => {
  const on = event.currentTarget.classList.toggle('is-current');
  frame.contentWindow.postMessage({ grid: on }, '*');
});

// the colour codes of the palette: text taken from each box's own colour, once the styles are in (the load of the page)
addEventListener('load', () => {
  document.querySelectorAll('.swatch').forEach((box) => {
    const hex = getComputedStyle(box).backgroundColor.match(/\d+/g).slice(0, 3).map((value) => Number(value).toString(16).padStart(2, '0')).join('');
    const code = document.createElement('span');
    code.className = 'swatch__code';
    code.textContent = `#${hex}`;
    box.append(code);
  });
});
