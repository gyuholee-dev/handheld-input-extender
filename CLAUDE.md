# Handheld Input Extender — project rules

## Work
- Commit only when told. Summary: short, "어떠한 작업". Details go into the description as `- 파일/영역: 내용` lines, in Korean.
- Never push.
- Write or change code only on an explicit instruction.
- App descriptions and package metadata do not name a device. README and info pages say it was developed and tested on Lenovo Legion Go 2.
- Package manager: yarn (no workspaces: the root is the desktop app, `decky/` is its own package). Python: `backend/.venv`.
- Every source file starts with `SPDX-License-Identifier: GPL-3.0-only`.

- No periodic watchers. React to events (DBus signals, inotify, pidfd, server-sent events, Steam's notifications). Timers only for animation, a one-off delay, or retrying while something is failing or disconnected.

## Design
- Game pad goes only through InputPlumber (a second controller gets its own Steam layout).
- Body buttons are remapped by an InputPlumber profile.
- Keyboard and mouse outputs of what the daemon reads (touch, wheel) go to the daemon's virtual keyboard and mouse.
- Special operations InputPlumber cannot do (mouse wheel, key combinations) are done by the daemon; body buttons hand them over by signal (`outputs.SPECIAL_SIGNALS`).
- App functions (touch on/off, show/hide regions, next/previous profile) are outputs of type `app`, done when the input is let go. With touch off the touchscreen is read without a grab (the system gets the touches) for the button that switches it on; touches are not re-sent through a virtual touchscreen.
- Every output is held as long as its input, like a real button. Shortcuts and menus are `timed` (own thread, Guide first, a shortest press). Exceptions: the wheel (one notch), app functions (on release). Make a further exception only for an output that proves to be a problem.

## Layout
- `backend/` daemon and overlay (Python) · `devices/` device definition files · `electron/`, `frontend/` desktop app · `decky/` Decky plugin · `scripts/`
- What depends on InputPlumber stays in `backend/app/services/inputplumber.py`.
- Linux-only libraries (evdev, Xlib) are imported only where they are used, so the tests run on macOS.

## UI
- Gray, black and white have no saturation (R=G=B). Only accent and status colours have a hue.
- Font sizes in rem; other sizes in whole px.
- No `<b>`: titles are `<span class="ti">`, values `<span class="val">`; weight is a number in the stylesheet.
- `gap` only in grid layouts (uniform cards); elsewhere margins.
- Light and dark theme from tokens (`light-dark()`); one SCSS partial per area.
- UI texts are Korean with correct spacing; logs are English.

## Mockup, web access and tests
- The plugin has a browser mockup: `cd decky && yarn serve` (http://127.0.0.1:5181). Keep a running mockup running. The app has none: its screens are seen through web access.
- Web access: the daemon serves `frontend/dist` on port 9476 of the network (`web.py`, no password yet); `HIX_WEB_PORT=0` switches it off. The local API (9475) keeps its token.
- `yarn start:dev` (desktop app on this computer, fake daemon) · `yarn start:dev --device` (daemon of the handheld through ssh).
- `HIX_SMOKE=1` in front of either: loads without showing a window, prints the page text and quits.
- `yarn test:electron` · `cd backend && .venv/bin/python -m pytest` · `yarn typecheck && yarn test:frontend` · `cd decky && yarn typecheck && yarn build && yarn test`
- Korean text in the plugin is wrapped in `KeepAll` (break between words only).

## Install
- On the device from a clone: `sh scripts/install.sh [uninstall|purge]`. `yarn dist` makes a Linux AppImage.

## Device
- `sh scripts/dev.sh {sync|setup|test|service|restart|status|logs|stop|remove}` (ssh alias `legion`).
- `sh scripts/install-decky.sh [remove]` builds the plugin and puts it into Decky on the device.
- Never stop the InputPlumber service (restart is allowed). Confirm before touching disks, boot or system files.

## Device facts (checked on the Legion Go 2, InputPlumber 0.85.0)
- Profile source names are the capability names (Legion R = `QuickAccess`, page = `QuickAccess2`). Every output of `outputs.py` is accepted by InputPlumber, including an empty `target_events` (input off).
- The original behaviour of the buttons is `/usr/share/inputplumber/profiles/default.yaml`: generated profiles start from it.
- Game mode runs a process named `gamescope-wl`. Steam's X display is `:0` (`:1` is the games' display).
- InputPlumber's `North` is the X button and `West` the Y button, as a source and as a target.
- InputPlumber cannot send the mouse wheel (the `button` form sends nothing, the `wheel` form scrolls sideways too and on release too): a body button mapped to the wheel sends a `dbus:` signal and the daemon does it. It reads the keypad dot only as `KeyKpdot`. Its `Extra1` is BTN_EXTRA and `Extra2` BTN_SIDE.
- Remapping a trigger's button leaves its analog value: the profile also maps the `trigger` event to nothing.
- Game pad outputs of touch and wheel go through the composite device's `SendEvent` (`Gamepad:Button:*` bool, `Gamepad:Trigger:*` double, `Gamepad:Axis:*` [x, y] with up negative). They bypass the loaded profile. Do not make a virtual game pad: Steam gives a second controller its own layout, which breaks games with an official Steam Input layout.
- The volume buttons come from `AT Translated Set 2 keyboard`, which InputPlumber does not handle (a tap is a 6 ms pulse, holding repeats). The daemon grabs it only while a profile maps them and passes its other keys on. The power button is a different device (`Power Button`).
- The sticks have no touch sensor: InputPlumber's `LeftStickTouch`/`RightStickTouch` sources are M1/M2.
- Game mode ignores the brightness keys. Brightness is Steam's shortcut (Guide, then left stick up/down; one step a push, repeating while held), done by the daemon; body buttons reach it by signal.
- `SendEvent` of `Gamepad:Button:Screenshot` makes Steam + RB by itself and a screenshot is saved; `Gamepad:Button:Keyboard` does nothing on the deck target, so the on-screen keyboard is Guide then X.
- Steam's Guide shortcuts (see its list when Guide is held: B hold force quit, View screen reader, LB magnifier, X keyboard, Y marker, A recording, DPad up clip) are done by the daemon, Guide first; body buttons hand them over by signal.
- Load InputPlumber profiles over DBus (`LoadProfilePath`, a few ms; the command line takes over half a second a call). Only composite devices appearing or going mean our profile may be gone: InputPlumber also announces every input device, the daemon's virtual ones included.
- `/run/user/<uid>` appears first and its tmpfs is mounted over it a moment later: watch again on mount changes (`MountWatcher`). A report of the plugin also makes the daemon look at the mode. The daemon does not depend on Decky for game mode.
- Confirmed by a person: back buttons, touch regions and overlay (display `:0`), vibration, wheel direction.
- Still to confirm by a person: game detection with a game running.
