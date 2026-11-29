# SPDX-License-Identifier: GPL-3.0-only
"""Writes what the daemon would answer on /api/info for the Legion Go 2 into the front ends' fixtures (the mockups use it).

Run it after changing the device definition or the output list:  yarn fixture
"""
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "backend"))

from app import __version__, outputs  # noqa: E402
from app.devicedef import load_device  # noqa: E402
from app.info import device_info  # noqa: E402

fixture = {"version": __version__, "device": device_info(load_device(ROOT / "devices" / "legion-go-2.yaml")), "outputs": outputs.catalog()}
text = json.dumps(fixture, ensure_ascii=False, indent=1) + "\n"
for target in (ROOT / "frontend" / "src" / "api" / "fixture.json",):
    target.write_text(text, encoding="utf-8")
    print(f"wrote {target.relative_to(ROOT)}")
