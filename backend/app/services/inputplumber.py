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
    changed = {source: output for source, output in profile.buttons.items() if device.button(source)}
    mapping = [entry for entry in original.get("mapping", [])
               if entry.get("source_event", {}).get("gamepad", {}).get("button") not in changed]
    for source, output in changed.items():
        mapping.append({
            "name": f"{source} (hix)",
            "source_event": {"gamepad": {"button": source}},
            "target_events": outputs.inputplumber_targets(output.type, output.key),
        })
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
        self._command("profile", "load", str(self.file))
        log.info("InputPlumber profile loaded: %s (%d buttons)", built["name"], len(profile.buttons))

    def reset(self) -> None:
        """Back to InputPlumber's own default profile."""
        self.expected = None
        self._command("profile", "load", str(self.original))

    def healthy(self) -> bool:
        """False when our profile should be loaded and is not (InputPlumber was restarted)."""
        if self.expected is None:
            return True
        try:
            return self.expected in self._command("profile", "name")
        except BackendError:
            return False
