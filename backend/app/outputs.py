# SPDX-License-Identifier: GPL-3.0-only
"""The outputs an input can be mapped to, and how each is spelled for the two ways of sending it:

  InputPlumber profile   for body buttons (InputPlumber does the remapping)
  Linux event codes      for touch regions and the wheel (the daemon's own virtual devices send them)

Codes are plain numbers so that this module imports on a machine without python-evdev.
"""
from __future__ import annotations

from dataclasses import dataclass
from typing import Any

EV_KEY = 1
EV_REL = 2
EV_ABS = 3

# virtual Xbox One Elite 2 pad
BTN_A, BTN_B, BTN_X, BTN_Y = 304, 305, 307, 308
BTN_TL, BTN_TR, BTN_SELECT, BTN_START, BTN_MODE, BTN_THUMBL, BTN_THUMBR = 310, 311, 314, 315, 316, 317, 318
BTN_GRIPL, BTN_GRIPR, BTN_GRIPL2, BTN_GRIPR2 = 548, 549, 550, 551
ABS_X, ABS_Y, ABS_Z, ABS_RX, ABS_RY, ABS_RZ, ABS_HAT0X, ABS_HAT0Y = 0, 1, 2, 3, 4, 5, 16, 17
STICK_MAX, STICK_MIN, TRIGGER_MAX = 32767, -32768, 1023

# virtual mouse
BTN_LEFT, BTN_RIGHT, BTN_MIDDLE, BTN_SIDE, BTN_EXTRA = 272, 273, 274, 275, 276
REL_X, REL_Y, REL_WHEEL = 0, 1, 8


@dataclass(frozen=True)
class Press:
    """What a virtual device does for one output: keys held down, axes pushed to a value, or one wheel step."""

    device: str                                  # "gamepad" | "keyboard" | "mouse"
    keys: tuple[int, ...] = ()                   # pressed in order, released in reverse order
    axes: tuple[tuple[int, int], ...] = ()       # (axis, value while pressed); released = 0
    wheel: int = 0                               # +1 up, -1 down; sent once on press


def _pad(*keys: int) -> Press:
    return Press("gamepad", keys=keys)


def _axis(axis: int, value: int) -> Press:
    return Press("gamepad", axes=((axis, value),))


def _ip_button(name: str) -> dict[str, Any]:
    return {"gamepad": {"button": name}}


def _ip_stick(stick: str, direction: str) -> dict[str, Any]:
    return {"gamepad": {"axis": {"name": stick, "direction": direction}}}


# id -> (label, Press, InputPlumber target event)
GAMEPAD: dict[str, tuple[str, Press, dict[str, Any]]] = {
    "A": ("A", _pad(BTN_A), _ip_button("South")),
    "B": ("B", _pad(BTN_B), _ip_button("East")),
    "X": ("X", _pad(BTN_X), _ip_button("North")),   # InputPlumber's North is X and West is Y (checked on the device)
    "Y": ("Y", _pad(BTN_Y), _ip_button("West")),
    "LB": ("LB", _pad(BTN_TL), _ip_button("LeftBumper")),
    "RB": ("RB", _pad(BTN_TR), _ip_button("RightBumper")),
    "LT": ("LT", _axis(ABS_Z, TRIGGER_MAX), _ip_button("LeftTrigger")),
    "RT": ("RT", _axis(ABS_RZ, TRIGGER_MAX), _ip_button("RightTrigger")),
    "VIEW": ("View", _pad(BTN_SELECT), _ip_button("Select")),
    "MENU": ("Menu", _pad(BTN_START), _ip_button("Start")),
    "GUIDE": ("Guide", _pad(BTN_MODE), _ip_button("Guide")),
    "QUICK": ("퀵메뉴", _pad(BTN_MODE, BTN_A), _ip_button("QuickAccess")),
    "L3": ("L3", _pad(BTN_THUMBL), _ip_button("LeftStick")),
    "R3": ("R3", _pad(BTN_THUMBR), _ip_button("RightStick")),
    "DPAD_UP": ("십자키 ↑", _axis(ABS_HAT0Y, -1), _ip_button("DPadUp")),
    "DPAD_DOWN": ("십자키 ↓", _axis(ABS_HAT0Y, 1), _ip_button("DPadDown")),
    "DPAD_LEFT": ("십자키 ←", _axis(ABS_HAT0X, -1), _ip_button("DPadLeft")),
    "DPAD_RIGHT": ("십자키 →", _axis(ABS_HAT0X, 1), _ip_button("DPadRight")),
    "LS_UP": ("왼스틱 ↑", _axis(ABS_Y, STICK_MIN), _ip_stick("LeftStick", "up")),
    "LS_DOWN": ("왼스틱 ↓", _axis(ABS_Y, STICK_MAX), _ip_stick("LeftStick", "down")),
    "LS_LEFT": ("왼스틱 ←", _axis(ABS_X, STICK_MIN), _ip_stick("LeftStick", "left")),
    "LS_RIGHT": ("왼스틱 →", _axis(ABS_X, STICK_MAX), _ip_stick("LeftStick", "right")),
    "RS_UP": ("오른스틱 ↑", _axis(ABS_RY, STICK_MIN), _ip_stick("RightStick", "up")),
    "RS_DOWN": ("오른스틱 ↓", _axis(ABS_RY, STICK_MAX), _ip_stick("RightStick", "down")),
    "RS_LEFT": ("오른스틱 ←", _axis(ABS_RX, STICK_MIN), _ip_stick("RightStick", "left")),
    "RS_RIGHT": ("오른스틱 →", _axis(ABS_RX, STICK_MAX), _ip_stick("RightStick", "right")),
    "L4": ("L4", _pad(BTN_GRIPL), _ip_button("LeftPaddle1")),
    "R4": ("R4", _pad(BTN_GRIPR), _ip_button("RightPaddle1")),
    "L5": ("L5", _pad(BTN_GRIPL2), _ip_button("LeftPaddle2")),
    "R5": ("R5", _pad(BTN_GRIPR2), _ip_button("RightPaddle2")),
}

# InputPlumber key name -> Linux key code. Media, volume, brightness and power keys are left out on purpose.
KEYBOARD: dict[str, int] = {
    "KeyEsc": 1, "Key1": 2, "Key2": 3, "Key3": 4, "Key4": 5, "Key5": 6, "Key6": 7, "Key7": 8, "Key8": 9, "Key9": 10,
    "Key0": 11, "KeyMinus": 12, "KeyEqual": 13, "KeyBackspace": 14, "KeyTab": 15, "KeyQ": 16, "KeyW": 17, "KeyE": 18,
    "KeyR": 19, "KeyT": 20, "KeyY": 21, "KeyU": 22, "KeyI": 23, "KeyO": 24, "KeyP": 25, "KeyLeftBrace": 26,
    "KeyRightBrace": 27, "KeyEnter": 28, "KeyLeftCtrl": 29, "KeyA": 30, "KeyS": 31, "KeyD": 32, "KeyF": 33, "KeyG": 34,
    "KeyH": 35, "KeyJ": 36, "KeyK": 37, "KeyL": 38, "KeySemicolon": 39, "KeyApostrophe": 40, "KeyGrave": 41,
    "KeyLeftShift": 42, "KeyBackslash": 43, "KeyZ": 44, "KeyX": 45, "KeyC": 46, "KeyV": 47, "KeyB": 48, "KeyN": 49,
    "KeyM": 50, "KeyComma": 51, "KeyDot": 52, "KeySlash": 53, "KeyRightShift": 54, "KeyKpAsterisk": 55,
    "KeyLeftAlt": 56, "KeySpace": 57, "KeyCapslock": 58, "KeyF1": 59, "KeyF2": 60, "KeyF3": 61, "KeyF4": 62,
    "KeyF5": 63, "KeyF6": 64, "KeyF7": 65, "KeyF8": 66, "KeyF9": 67, "KeyF10": 68, "KeyNumlock": 69,
    "KeyScrollLock": 70, "KeyKp7": 71, "KeyKp8": 72, "KeyKp9": 73, "KeyKpMinus": 74, "KeyKp4": 75, "KeyKp5": 76,
    "KeyKp6": 77, "KeyKpPlus": 78, "KeyKp1": 79, "KeyKp2": 80, "KeyKp3": 81, "KeyKp0": 82, "KeyKpDot": 83,
    "KeyF11": 87, "KeyF12": 88, "KeyKpEnter": 96, "KeyRightCtrl": 97, "KeyKpSlash": 98, "KeySysrq": 99,
    "KeyRightAlt": 100, "KeyHome": 102, "KeyUp": 103, "KeyPageUp": 104, "KeyLeft": 105, "KeyRight": 106, "KeyEnd": 107,
    "KeyDown": 108, "KeyPageDown": 109, "KeyInsert": 110, "KeyDelete": 111, "KeyPause": 119, "KeyLeftMeta": 125,
    "KeyRightMeta": 126, "KeyCompose": 127,
}

# id -> (label, Press, InputPlumber target event)
MOUSE: dict[str, tuple[str, Press, dict[str, Any]]] = {
    "Left": ("왼쪽 클릭", Press("mouse", keys=(BTN_LEFT,)), {"mouse": {"button": "Left"}}),
    "Right": ("오른쪽 클릭", Press("mouse", keys=(BTN_RIGHT,)), {"mouse": {"button": "Right"}}),
    "Middle": ("가운데 클릭", Press("mouse", keys=(BTN_MIDDLE,)), {"mouse": {"button": "Middle"}}),
    "Extra1": ("사이드 1", Press("mouse", keys=(BTN_SIDE,)), {"mouse": {"button": "Extra1"}}),
    "Extra2": ("사이드 2", Press("mouse", keys=(BTN_EXTRA,)), {"mouse": {"button": "Extra2"}}),
    "WheelUp": ("휠 ↑", Press("mouse", wheel=1), {"mouse": {"button": "WheelUp"}}),
    "WheelDown": ("휠 ↓", Press("mouse", wheel=-1), {"mouse": {"button": "WheelDown"}}),
}


def is_known(kind: str, key: str | None) -> bool:
    if kind == "none":
        return key is None
    table = {"gamepad": GAMEPAD, "keyboard": KEYBOARD, "mouse": MOUSE}.get(kind)
    return table is not None and key in table


def press_for(kind: str, key: str | None) -> Press | None:
    """What the daemon's virtual devices do for this output; None for "none"."""
    if kind == "none":
        return None
    if kind == "keyboard":
        return Press("keyboard", keys=(KEYBOARD[key],))
    return (GAMEPAD if kind == "gamepad" else MOUSE)[key][1]


def inputplumber_targets(kind: str, key: str | None) -> list[dict[str, Any]]:
    """The target_events of an InputPlumber mapping for this output; an empty list switches the input off."""
    if kind == "none":
        return []
    if kind == "keyboard":
        return [{"keyboard": key}]
    return [(GAMEPAD if kind == "gamepad" else MOUSE)[key][2]]


def catalog() -> dict[str, list[dict[str, str]]]:
    """For the clients' pickers."""
    return {
        "gamepad": [{"key": key, "label": value[0]} for key, value in GAMEPAD.items()],
        "keyboard": [{"key": key, "label": key.removeprefix("Key")} for key in KEYBOARD],
        "mouse": [{"key": key, "label": value[0]} for key, value in MOUSE.items()],
    }
