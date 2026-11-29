# SPDX-License-Identifier: GPL-3.0-only
"""Everything that depends on InputPlumber: body buttons are remapped by loading a profile into it."""
from __future__ import annotations

import logging
import os
import subprocess
from pathlib import Path
from typing import Any, Callable

import yaml

from app import outputs
from app.devicedef import Device
from app.schemas import Profile

log = logging.getLogger(__name__)

DEFAULT_PROFILE = Path("/usr/share/inputplumber/profiles/default.yaml")
NAME_PREFIX = "HIX "
# a trigger is two inputs, the press and the analog value: source -> the output that means "as it is"
TRIGGERS = {"LeftTrigger": "LT", "RightTrigger": "RT"}
Runner = Callable[[list[str]], str]


class BackendError(Exception):
    pass


def run_command(command: list[str]) -> str:
    try:
        done = subprocess.run(command, capture_output=True, text=True, timeout=10, env={**os.environ, "LC_ALL": "C"})
    except (OSError, subprocess.TimeoutExpired) as error:
        raise BackendError(str(error)) from error
    if done.returncode != 0:
        raise BackendError(f"{' '.join(command)}: {(done.stderr or done.stdout).strip()}")
    return done.stdout


def build_profile(profile: Profile, device: Device, original: dict[str, Any]) -> dict[str, Any]:
    """The default profile with the mappings of this profile put over it."""
    changed = {source: output for source, output in profile.buttons.items()
               if device.button(source) and not (output.type == "gamepad" and output.key == TRIGGERS.get(source))}
    mapping = [entry for entry in original.get("mapping", [])
               if entry.get("source_event", {}).get("gamepad", {}).get("button") not in changed]
    for source, output in changed.items():
        mapping.append({
            "name": f"{source} (hix)",
            "source_event": {"gamepad": {"button": source}},
            "target_events": outputs.inputplumber_targets(output.type, output.key),
        })
        if source in TRIGGERS:   # or the analog value would still reach the game next to the new output
            mapping.append({"name": f"{source} analog (hix)", "source_event": {"gamepad": {"trigger": {"name": source}}},
                            "target_events": []})
    return {"version": 1, "kind": "DeviceProfile", "name": NAME_PREFIX + profile.id, "mapping": mapping}


def device_id(listing: str, composite: str) -> str | None:
    """Reads the table of `inputplumber devices list`."""
    for line in listing.splitlines():
        cells = [cell.strip() for cell in line.replace("|", "│").split("│")]
        if len(cells) >= 3 and cells[1].isdigit() and cells[2] == composite:
            return cells[1]
    return None


class InputPlumber:
    def __init__(self, device: Device, runtime: Path, original: Path = DEFAULT_PROFILE, run: Runner = run_command):
        self.device = device
        self.original = original
        self.file = runtime / "inputplumber-profile.yaml"
        self.run = run
        self.expected: str | None = None     # the name that should be loaded while one of our profiles is in use
        self.lost = False                    # set by InputPlumber's signals when our profile is no longer there

    def _command(self, *args: str) -> str:
        found = device_id(self.run(["inputplumber", "devices", "list"]), self.device.composite)
        if found is None:
            raise BackendError(f"InputPlumber has no device named {self.device.composite}")
        return self.run(["inputplumber", "device", found, *args])

    def apply(self, profile: Profile) -> None:
        if not profile.buttons:
            self.reset()
            return
        original = yaml.safe_load(self.original.read_text(encoding="utf-8"))
        built = build_profile(profile, self.device, original)
        self.file.parent.mkdir(parents=True, exist_ok=True)
        self.file.write_text(yaml.safe_dump(built, sort_keys=False, allow_unicode=True), encoding="utf-8")
        self.file.chmod(0o644)
        self.expected = built["name"]
        self.lost = False
        self._command("profile", "load", str(self.file))
        log.info("InputPlumber profile loaded: %s (%d buttons)", built["name"], len(profile.buttons))

    def reset(self) -> None:
        """Back to InputPlumber's own default profile."""
        self.expected = None
        self.lost = False
        self._command("profile", "load", str(self.original))

    def heard(self, kind: str, name: str | None) -> bool:
        """An event of InputPlumber. True when our profile has to be loaded again."""
        if self.expected is None:
            return False
        if kind in ("restarted", "devices") or (kind == "profile" and name != self.expected):
            self.lost = True
        return self.lost

    def healthy(self) -> bool:
        """False when our profile should be loaded and an event said it is not. Nothing is asked here."""
        return not self.lost
