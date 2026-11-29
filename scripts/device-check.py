# SPDX-License-Identifier: GPL-3.0-only
"""Checks on the device itself what the daemon relies on. Run it there as root:

    sudo /opt/handheld-input-extender-dev/venv/bin/python scripts/device-check.py

It changes nothing that stays: the test profiles it loads into InputPlumber are replaced by the default profile again.
"""
from __future__ import annotations

import os
import subprocess
import sys
import tempfile
from pathlib import Path

import yaml

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "backend"))

from app import outputs  # noqa: E402
from app.devicedef import find_device, read_product_name  # noqa: E402

DEFAULT_PROFILE = "/usr/share/inputplumber/profiles/default.yaml"


def run(*command: str) -> tuple[int, str]:
    done = subprocess.run(command, capture_output=True, text=True, timeout=20)
    return done.returncode, (done.stdout + done.stderr).strip()


def load_and_dump(profile: dict) -> tuple[bool, dict | str]:
    with tempfile.NamedTemporaryFile("w", suffix=".yaml", delete=False) as file:
        yaml.safe_dump(profile, file, sort_keys=False)
    os.chmod(file.name, 0o644)
    code, text = run("inputplumber", "device", "0", "profile", "load", file.name)
    name = run("inputplumber", "device", "0", "profile", "name")[1]
    if code != 0 or profile["name"] not in name:
        return False, f"exit {code}: {text} / loaded: {name}"
    return True, yaml.safe_load(run("inputplumber", "device", "0", "profile", "dump")[1])


def check_targets(device) -> None:
    """Every output of the catalog is put on some button; InputPlumber must accept the profile and keep every mapping."""
    wanted = [(kind, entry["key"]) for kind, entries in outputs.catalog().items() for entry in entries] + [("none", None)]
    sources = [button.source for button in device.buttons]
    batches = [wanted[start:start + len(sources)] for start in range(0, len(wanted), len(sources))]
    for number, batch in enumerate(batches, 1):
        mapping = [{"name": f"m{i}", "source_event": {"gamepad": {"button": source}},
                    "target_events": outputs.inputplumber_targets(kind, key)} for i, (source, (kind, key)) in enumerate(zip(sources, batch))]
        ok, result = load_and_dump({"version": 1, "kind": "DeviceProfile", "name": f"hix-check-{number}", "mapping": mapping})
        if not ok:
            print(f"targets batch {number}: REFUSED {result}")
            continue
        kept = {entry["name"]: entry.get("target_events") or [] for entry in result["mapping"]}
        lost = [batch[i] for i, entry in enumerate(mapping) if len(kept.get(entry["name"], ["missing"])) != len(entry["target_events"])]
        print(f"targets batch {number}/{len(batches)}: accepted, {len(batch)} outputs, differing: {lost or 'none'}")


def main() -> None:
    if os.geteuid() != 0:
        raise SystemExit("run as root")
    device = find_device(ROOT / "devices", read_product_name())
    print(f"device: {device.name}; inputplumber: {run('inputplumber', '--version')[1]}")
    try:
        check_targets(device)
    finally:
        run("inputplumber", "device", "0", "profile", "load", DEFAULT_PROFILE)
        print(f"restored profile: {run('inputplumber', 'device', '0', 'profile', 'name')[1]}")

    comms = {}
    for entry in Path("/proc").iterdir():
        if entry.name.isdigit():
            try:
                comm = (entry / "comm").read_text().strip()
            except OSError:
                continue
            if any(word in comm for word in ("gamescope", "kwin", "plasmashell", "steam")):
                comms[comm] = comms.get(comm, 0) + 1
    print(f"session processes: {comms}")
    for display in (":0", ":1"):
        code, text = run("sudo", "-u", "gyuholee", "env", f"DISPLAY={display}", "xprop", "-root", "GAMESCOPE_FOCUSED_APP", "GAMESCOPE_XWAYLAND_SERVER_ID")
        print(f"X {display} as the desktop user: exit {code} {text!r}")


if __name__ == "__main__":
    main()
