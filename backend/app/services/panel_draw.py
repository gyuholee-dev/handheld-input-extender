# SPDX-License-Identifier: GPL-3.0-only
"""What the built-in panel shows while an external monitor has the game: the game's picture from Steam's library cache and the
touch regions of the profile, drawn like the overlay draws them. Every change of the regions, of the fingers or of the game
makes a new picture, which hix-panel puts on the screen as a page flip."""
from __future__ import annotations

import logging
import threading
import time
from functools import lru_cache
from pathlib import Path
from typing import Callable

from PIL import Image, ImageEnhance

from app.overlay.model import OverlayModel
from app.overlay.render import draw_box

log = logging.getLogger(__name__)

LIBRARY_CACHE = Path(".local/share/Steam/appcache/librarycache")
# the pictures of a game, best first; newer Steam versions keep them in folders named by a hash
KINDS = ("library_hero.jpg", "library_header.jpg", "header.jpg", "library_600x900.jpg", "library_capsule.jpg")
DIM = 0.45                 # the background is darkened so that the regions can be read
EMPTY = (32, 32, 32)       # no picture of the game


def game_picture(home: Path, app_id: str | None) -> Path | None:
    if not app_id or not app_id.isdigit():
        return None
    folder = home / LIBRARY_CACHE / app_id
    for kind in KINDS:
        found = next(iter(sorted(folder.glob(f"**/{kind}"))), None) if folder.is_dir() else None
        if found:
            return found
    return None


@lru_cache(maxsize=4)
def background(path: Path | None, width: int, height: int) -> Image.Image:
    """The picture covering the whole screen (cut at the sides), darkened."""
    if path is None:
        return Image.new("RGBA", (width, height), EMPTY + (255,))
    try:
        with Image.open(path) as source:
            picture = source.convert("RGB")
    except OSError:
        return Image.new("RGBA", (width, height), EMPTY + (255,))
    scale = max(width / picture.width, height / picture.height)
    resized = picture.resize((max(width, round(picture.width * scale)), max(height, round(picture.height * scale))), Image.LANCZOS)
    left, top = (resized.width - width) // 2, (resized.height - height) // 2
    return ImageEnhance.Brightness(resized.crop((left, top, left + width, top + height))).enhance(DIM).convert("RGBA")


def render(width: int, height: int, boxes, look: dict, picture: Path | None) -> bytes:
    """The screen as 32-bit pixels (XRGB8888)."""
    image = background(picture, width, height).copy()
    for box in boxes:
        w, h = max(1, round(box.w * width)), max(1, round(box.h * height))
        image.alpha_composite(draw_box(box, w, h, look.get("color", "#4a7bd0"), look.get("opacity", 0.35), look.get("labels", True)),
                              (round(box.x * width), round(box.y * height)))
    return image.convert("RGB").tobytes("raw", "BGRX")


class Painter:
    """A thread that follows the feed of the overlay and keeps the panel's picture up to date."""

    def __init__(self, feed, show: Callable[[Path], bool], size: tuple[int, int], file: Path, home: Path, clock=time.monotonic):
        self.feed, self.show, self.size, self.file, self.home, self.clock = feed, show, size, file, home, clock
        self.model = OverlayModel()
        self.stopped = False
        self.last = None
        self.thread = threading.Thread(target=self._run, name="panel-painter", daemon=True)

    def start(self) -> None:
        self.thread.start()

    def stop(self) -> None:
        self.stopped = True
        with self.feed.condition:
            self.feed.condition.notify_all()
        if self.thread.is_alive() and self.thread is not threading.current_thread():
            self.thread.join(timeout=3)

    def _run(self) -> None:
        seen, timeout = -1, None
        while not self.stopped:
            with self.feed.condition:
                self.feed.condition.wait_for(lambda: self.feed.version != seen or self.stopped, timeout or 60)
                version, state = self.feed.version, self.feed.state if self.feed.version != seen else None
            if self.stopped:
                return
            now = self.clock()
            if state is not None:
                seen = version
                self.model.update(state, now)
            elif timeout is None:
                continue
            try:
                if not self.paint(now):
                    return
            except OSError as error:
                log.warning("panel picture failed: %s", error)
                return
            timeout = self.model.next_change(now)

    def paint(self, now: float) -> bool:
        """False when the panel does not take pictures any more."""
        boxes = self.model.boxes(now)
        picture = game_picture(self.home, self.model.state.get("game"))
        key = (tuple(boxes), picture)
        if key == self.last:
            return True
        self.last = key
        self.file.write_bytes(render(*self.size, boxes, self.model.state, picture))
        return self.show(self.file)
