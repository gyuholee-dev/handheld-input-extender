# SPDX-License-Identifier: GPL-3.0-only
"""One region as pixels: 32-bit BGRA with the colour already multiplied by the alpha, which is what the X server wants."""
from __future__ import annotations

from functools import lru_cache
from pathlib import Path

from PIL import Image, ImageChops, ImageDraw, ImageFont

from app.overlay.model import FADE_STEPS, Box

FONTS = ["/usr/share/fonts/noto-cjk/NotoSansCJK-Regular.ttc", "/usr/share/fonts/noto-cjk/NotoSansCJK-Medium.ttc"]
KOREAN_FACE = 1      # the order of faces in the Noto CJK collections: JP, KR, SC, TC
RADIUS = 14


@lru_cache(maxsize=16)
def font(size: int):
    for path in FONTS:
        if Path(path).exists():
            return ImageFont.truetype(path, size, index=KOREAN_FACE)
    return ImageFont.load_default(size)


def rgb(color: str) -> tuple[int, int, int]:
    return int(color[1:3], 16), int(color[3:5], 16), int(color[5:7], 16)


def draw_box(box: Box, width: int, height: int, color: str, opacity: float, labels: bool) -> Image.Image:
    glow = box.glow / FADE_STEPS
    red, green, blue = rgb(color)
    fill = min(1.0, opacity + (1 - opacity) * 0.5 * glow)
    image = Image.new("RGBA", (width, height), (0, 0, 0, 0))
    draw = ImageDraw.Draw(image)
    radius = min(RADIUS, width // 2, height // 2)
    rectangle = (0, 0, width - 1, height - 1)
    draw.rounded_rectangle(rectangle, radius, fill=(red, green, blue, round(255 * fill)),
                           outline=(red, green, blue, round(255 * min(1.0, fill + 0.3))), width=2)
    if box.glow:
        light = tuple(round(c + (255 - c) * 0.7) for c in (red, green, blue))
        draw.rounded_rectangle(rectangle, radius, outline=(*light, round(255 * glow)), width=3 + box.glow)
    if labels and box.label:
        size = max(14, min(40, height // 4))
        face = font(size)
        while size > 14 and draw.textlength(box.label, font=face) > width - 12:
            size -= 2
            face = font(size)
        draw.text((width / 2, height / 2), box.label, font=face, anchor="mm", fill=(255, 255, 255, 235),
                  stroke_width=2, stroke_fill=(0, 0, 0, 160))
    return image


def premultiplied_bgra(image: Image.Image) -> bytes:
    red, green, blue, alpha = image.split()
    red, green, blue = (ImageChops.multiply(channel, alpha) for channel in (red, green, blue))
    return Image.merge("RGBA", (blue, green, red, alpha)).tobytes()
