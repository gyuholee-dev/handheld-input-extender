# SPDX-License-Identifier: GPL-3.0-only
"""The outputs an input can be mapped to, and how each is spelled for the two ways of sending it:

  InputPlumber profile   for body buttons (InputPlumber does the remapping)
  Press                  for touch regions and the wheel, sent by the daemon: game pad outputs as events put into
                         InputPlumber's own controller, keyboard and mouse outputs through the daemon's virtual devices

Codes are plain numbers so that this module imports on a machine without python-evdev.
"""
from __future__ import annotations

from dataclasses import dataclass, replace
from typing import Any

EV_KEY = 1
EV_REL = 2
EV_ABS = 3

# virtual mouse
BTN_LEFT, BTN_RIGHT, BTN_MIDDLE, BTN_SIDE, BTN_EXTRA = 272, 273, 274, 275, 276
REL_X, REL_Y, REL_WHEEL = 0, 1, 8


@dataclass(frozen=True)
class Press:
    """What the daemon does for one output: keys held down, axes pushed to a value, or one wheel step.

    The codes of the game pad are InputPlumber's capability names, those of keyboard and mouse Linux event codes. A game pad
    axis is (capability, None) for a trigger and (capability, 0 for x or 1 for y) for a stick; up and left are negative.
    """

    device: str                                  # "gamepad" | "keyboard" | "mouse"
    keys: tuple[int | str, ...] = ()             # pressed in order, released in reverse order
    axes: tuple[tuple, ...] = ()                 # (axis, value while pressed); released = 0
    wheel: int = 0                               # +1 up, -1 down; sent once on press
    timed: bool = False                          # a shortcut or a menu: keys one after another, then the axes; held like any
                                                 # other output, but never so short that Steam misses it


def _ip_button(name: str) -> dict[str, Any]:
    return {"gamepad": {"button": name}}


def _button(label: str, name: str, timed: bool = False) -> tuple[str, Press, dict[str, Any]]:
    return label, Press("gamepad", keys=(f"Gamepad:Button:{name}",), timed=timed), _ip_button(name)


def _trigger(label: str, name: str) -> tuple[str, Press, dict[str, Any]]:
    return label, Press("gamepad", axes=(((f"Gamepad:Trigger:{name}", None), 1.0),)), _ip_button(name)


def _stick(label: str, stick: str, direction: str) -> tuple[str, Press, dict[str, Any]]:
    axis, value = {"up": (1, -1.0), "down": (1, 1.0), "left": (0, -1.0), "right": (0, 1.0)}[direction]
    press = Press("gamepad", axes=(((f"Gamepad:Axis:{stick}", axis), value),))
    return label, press, {"gamepad": {"axis": {"name": stick, "direction": direction}}}


def _shortcut(label: str, signal: str, name: str) -> tuple[str, Press, dict[str, Any]]:
    press = Press("gamepad", keys=("Gamepad:Button:Guide", f"Gamepad:Button:{name}"), timed=True)
    return label, press, {"dbus": signal}


# id -> (label, Press, InputPlumber target event)
GAMEPAD: dict[str, tuple[str, Press, dict[str, Any]]] = {
    "A": _button("A", "South"),
    "B": _button("B", "East"),
    "X": _button("X", "North"),   # InputPlumber's North is X and West is Y (checked on the device)
    "Y": _button("Y", "West"),
    "LB": _button("LB", "LeftBumper"),
    "RB": _button("RB", "RightBumper"),
    "LT": _trigger("LT", "LeftTrigger"),
    "RT": _trigger("RT", "RightTrigger"),
    "VIEW": _button("View", "Select"),
    "MENU": _button("Menu", "Start"),
    "GUIDE": _button("Guide", "Guide"),
    "QUICK": _button("퀵메뉴", "QuickAccess", timed=True),
    # InputPlumber's controller makes Steam's shortcut (Steam + RB) of it by itself
    "SCREENSHOT": _button("스크린샷", "Screenshot", timed=True),
    # Steam is asked for its keyboard when the input is let go (its shortcut, Guide + X, did not always leave it open)
    "KEYBOARD": ("화상 키보드", Press("app", keys=("KEYBOARD",)), {"dbus": "hix_keyboard"}),
    # Steam's shortcuts, Guide + another button: there is no button of their own, the daemon presses them in order
    "SCREEN_READER": _shortcut("화면 읽기", "hix_screen_reader", "Select"),
    "MAGNIFIER": _shortcut("돋보기", "hix_magnifier", "LeftBumper"),
    "TIMELINE_MARKER": _shortcut("타임라인 마커", "hix_timeline_marker", "West"),
    "RECORD": _shortcut("녹화 시작·정지", "hix_record", "South"),
    "CLIP": _shortcut("클립 만들기", "hix_clip", "DPadUp"),
    "FORCE_QUIT": _shortcut("게임 강제 종료", "hix_force_quit", "East"),      # Steam wants it held long
    "L3": _button("L3", "LeftStick"),
    "R3": _button("R3", "RightStick"),
    "L3_TOUCH": _button("왼스틱 터치", "LeftStickTouch"),      # the touch sensor of a stick (Steam Deck controller)
    "R3_TOUCH": _button("오른스틱 터치", "RightStickTouch"),
    "DPAD_UP": _button("십자키 ↑", "DPadUp"),
    "DPAD_DOWN": _button("십자키 ↓", "DPadDown"),
    "DPAD_LEFT": _button("십자키 ←", "DPadLeft"),
    "DPAD_RIGHT": _button("십자키 →", "DPadRight"),
    "LS_UP": _stick("왼스틱 ↑", "LeftStick", "up"),
    "LS_DOWN": _stick("왼스틱 ↓", "LeftStick", "down"),
    "LS_LEFT": _stick("왼스틱 ←", "LeftStick", "left"),
    "LS_RIGHT": _stick("왼스틱 →", "LeftStick", "right"),
    "RS_UP": _stick("오른스틱 ↑", "RightStick", "up"),
    "RS_DOWN": _stick("오른스틱 ↓", "RightStick", "down"),
    "RS_LEFT": _stick("오른스틱 ←", "RightStick", "left"),
    "RS_RIGHT": _stick("오른스틱 →", "RightStick", "right"),
    "L4": _button("L4", "LeftPaddle1"),
    "R4": _button("R4", "RightPaddle1"),
    "L5": _button("L5", "LeftPaddle2"),
    "R5": _button("R5", "RightPaddle2"),
}

# the app's own functions: done by the daemon, when the input is let go. id -> label
APP = {"TOUCH_TOGGLE": "터치 켜기·끄기", "OVERLAY_TOGGLE": "영역 표시 켜기·끄기", "NEXT_PROFILE": "다음 프로필",
       "PREV_PROFILE": "이전 프로필"}


# Special operations: InputPlumber cannot do these itself (its mouse drops the wheel button, and its wheel axis scrolls
# sideways too and twice a press; checked on the device). A body button then sends a signal of this name, and the daemon
# does the operation. So do Steam's shortcuts (Guide + a button), which need Guide down first.
# signal name -> (output type, key)
SPECIAL_SIGNALS = {"hix_wheel_up": ("mouse", "WheelUp"), "hix_wheel_down": ("mouse", "WheelDown"),
                   "hix_brightness_up": ("system", "BrightnessUp"), "hix_brightness_down": ("system", "BrightnessDown"),
                   **{target["dbus"]: ("gamepad", key) for key, (_, _, target) in GAMEPAD.items() if "dbus" in target},
                   **{f"hix_app_{key.lower()}": ("app", key) for key in APP}}

# Analog inputs and outputs, as InputPlumber names them: name -> kind. A stick is two axes sent as (x, y), a trigger one value.
# An analog input can only go to an analog output of the same kind.
ANALOG = {"LeftStick": "stick", "RightStick": "stick", "LeftTrigger": "trigger", "RightTrigger": "trigger"}

# InputPlumber reads a few key names differently from how it writes them
INPUTPLUMBER_KEY_NAMES = {"KeyKpDot": "KeyKpdot"}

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

# what a key is called where it is not its name without "Key": both characters of a key that has two (the US layout's, as on
# the key itself; what is sent is the key), "KP" and its own for the number pad
KEY_LABELS = {
    **{f"Key{digit}": f"{digit} {shifted}" for digit, shifted in zip("1234567890", "!@#$%^&*()")},
    "KeyMinus": "- _", "KeyEqual": "= +", "KeyLeftBrace": "[ {", "KeyRightBrace": "] }", "KeySemicolon": "; :",
    "KeyApostrophe": "' \"", "KeyGrave": "` ~", "KeyBackslash": "\\ |", "KeyComma": ", <", "KeyDot": ". >", "KeySlash": "/ ?",
    "KeyCapslock": "CapsLock", "KeyNumlock": "NumLock", "KeySysrq": "PrtSc",
    **{f"KeyKp{digit}": f"KP {digit}" for digit in range(10)},
    "KeyKpPlus": "KP +", "KeyKpMinus": "KP -", "KeyKpAsterisk": "KP *", "KeyKpSlash": "KP /", "KeyKpDot": "KP . Del", "KeyKpEnter": "KP Enter",
}

# id -> (label, Press, InputPlumber target event)
# InputPlumber's Extra1 is BTN_EXTRA and Extra2 is BTN_SIDE (checked on the device): both ways send the same button.
MOUSE: dict[str, tuple[str, Press, dict[str, Any]]] = {
    "Left": ("왼쪽 클릭", Press("mouse", keys=(BTN_LEFT,)), {"mouse": {"button": "Left"}}),
    "Right": ("오른쪽 클릭", Press("mouse", keys=(BTN_RIGHT,)), {"mouse": {"button": "Right"}}),
    "Middle": ("가운데 클릭", Press("mouse", keys=(BTN_MIDDLE,)), {"mouse": {"button": "Middle"}}),
    "Extra1": ("사이드 1", Press("mouse", keys=(BTN_EXTRA,)), {"mouse": {"button": "Extra1"}}),
    "Extra2": ("사이드 2", Press("mouse", keys=(BTN_SIDE,)), {"mouse": {"button": "Extra2"}}),
    "WheelUp": ("휠 ↑", Press("mouse", wheel=1), {"mouse": {"button": "WheelUp"}}),
    "WheelDown": ("휠 ↓", Press("mouse", wheel=-1), {"mouse": {"button": "WheelDown"}}),
}


def _guide_and_left_stick(y: float) -> Press:
    return Press("gamepad", keys=("Gamepad:Button:Guide",), axes=((("Gamepad:Axis:LeftStick", 1), y),), timed=True)


# Game mode does nothing with the brightness keys (checked on the device): brightness is Steam's shortcut on the controller,
# Guide held and the left stick up or down.
SHORTCUTS = {"BrightnessUp": _guide_and_left_stick(-1.0), "BrightnessDown": _guide_and_left_stick(1.0)}

# volume and brightness. id -> (label, Linux key code, InputPlumber key name)
SYSTEM: dict[str, tuple[str, int, str]] = {
    "VolumeUp": ("볼륨 ↑", 115, "KeyVolumeUp"),
    "VolumeDown": ("볼륨 ↓", 114, "KeyVolumeDown"),
    "BrightnessUp": ("밝기 ↑", 225, "KeyBrightnessUp"),
    "BrightnessDown": ("밝기 ↓", 224, "KeyBrightnessDown"),
}



def is_known(kind: str, key: str | None) -> bool:
    if kind == "none":
        return key is None
    table = {"gamepad": GAMEPAD, "keyboard": KEYBOARD, "mouse": MOUSE, "system": SYSTEM, "app": APP}.get(kind)
    return table is not None and key in table


def can_have_value(kind: str, key: str | None) -> bool:
    """An output that pushes a stick direction or a trigger can be pushed less than all the way."""
    press = press_for(kind, key) if is_known(kind, key) else None
    return kind == "gamepad" and press is not None and bool(press.axes) and not press.timed


def signal_of(kind: str, key: str | None, value: float | None = None) -> str | None:
    """The signal a body button sends for this output, when the daemon has to do it. InputPlumber cannot push an axis less
    than all the way, so an output with a value is always done by the daemon, and its signal says the value."""
    if value is not None:
        return f"hix_value_{key.lower()}_{round(value * 100)}"
    return next((name for name, output in SPECIAL_SIGNALS.items() if output == (kind, key)), None)


def layer_signal(layer_id: str) -> str:
    """The signal of the button that holds a layer: pressed and let go."""
    return f"hix_layer_{layer_id}"


CAPTURE_SIGNAL = "hix_capture_"      # followed by the button's source: pressed and let go while a screen waits for it
CONTROL_SIGNAL = "hix_control_"      # the same, while the buttons work the device's own app


def many_signal(source: str) -> str:
    """The signal of an input with several outputs: InputPlumber sends the targets of one mapping one after the other, 80 ms
    apart, and presses and releases that follow each other fast get mixed up. The daemon sends them all at once."""
    return f"hix_many_{source.lower()}"


def press_for(kind: str, key: str | None, value: float | None = None) -> Press | None:
    """What the daemon sends for this output; None for "none". value (0..1) is how far an axis is pushed."""
    if kind == "none":
        return None
    if kind == "app":
        return Press("app", keys=(key,))
    if kind == "keyboard":
        return Press("keyboard", keys=(KEYBOARD[key],))
    if kind == "system":
        return SHORTCUTS.get(key) or Press("keyboard", keys=(SYSTEM[key][1],))
    press = (GAMEPAD if kind == "gamepad" else MOUSE)[key][1]
    if value is not None:
        press = replace(press, axes=tuple((axis, pushed * value) for axis, pushed in press.axes))
    return press


def inputplumber_targets(kind: str, key: str | None, value: float | None = None) -> list[dict[str, Any]]:
    """The target_events of an InputPlumber mapping for this output; an empty list switches the input off."""
    if kind == "none":
        return []
    signal = signal_of(kind, key, value)
    if signal:
        return [{"dbus": signal}]
    if kind == "keyboard":
        return [{"keyboard": INPUTPLUMBER_KEY_NAMES.get(key, key)}]
    if kind == "system":
        return [{"keyboard": SYSTEM[key][2]}]
    return [(GAMEPAD if kind == "gamepad" else MOUSE)[key][2]]


def catalog() -> dict[str, list[dict[str, Any]]]:
    """For the clients' pickers."""
    return {
        "gamepad": [{"key": key, "label": value[0], "analog": can_have_value("gamepad", key)} for key, value in GAMEPAD.items()],
        "keyboard": [{"key": key, "label": KEY_LABELS.get(key, key.removeprefix("Key"))} for key in KEYBOARD],
        "mouse": [{"key": key, "label": value[0]} for key, value in MOUSE.items()],
        "system": [{"key": key, "label": value[0]} for key, value in SYSTEM.items()],
        "app": [{"key": key, "label": label} for key, label in APP.items()],
    }
