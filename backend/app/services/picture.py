# SPDX-License-Identifier: GPL-3.0-only
"""The pictures Steam keeps of a game in the library cache of the desktop user; the built-in panel shows one behind the touch regions."""
from __future__ import annotations

from pathlib import Path

LIBRARY_CACHE = Path(".local/share/Steam/appcache/librarycache")
# the pictures of a game, best first; newer Steam versions keep them in folders named by a hash
KINDS = ("library_hero.jpg", "library_header.jpg", "header.jpg", "library_600x900.jpg", "library_capsule.jpg")


def game_picture(home: Path, app_id: str | None) -> Path | None:
    if not app_id or not app_id.isdigit():
        return None
    folder = home / LIBRARY_CACHE / app_id
    for kind in KINDS:
        found = next(iter(sorted(folder.glob(f"**/{kind}"))), None) if folder.is_dir() else None
        if found:
            return found
    return None
