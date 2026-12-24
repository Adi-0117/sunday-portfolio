"""Offline art source. Run with NumPy and Pillow to rebuild folder.webp."""

from pathlib import Path

import numpy as np
from PIL import Image, ImageFilter

# Local pixels in a 360 x 112 cutout beginning at (0, 728) of Home.
scale = 4
size = (360 * scale, 112 * scale)
y, x = np.indices(size[::-1], dtype=np.float32) / scale
rng = np.random.default_rng(71)
art = Image.new("RGBA", size)


def paint(mask, color, blur=0):
    alpha = Image.fromarray(np.clip(mask * 255.0, 0, 255).astype("uint8"))
    if blur:
        alpha = alpha.filter(ImageFilter.GaussianBlur(blur * scale))
    layer = (
        Image.new("RGB", size, color)
        if isinstance(color, str)
        else Image.fromarray(np.clip(color, 0, 255).astype("uint8"))
    )
    layer.putalpha(alpha)
    art.alpha_composite(layer)


def surface(drop):
    # Bilinear projection onto the timber. Positive drop lowers the welt.
    v = (y - 15 - drop) / 55
    for _ in range(4):
        u = (x - 112 + 80 * v) / (207 + 16 * v)
        v = (y - 15 - drop - 11 * u) / (55 + 8 * u)
    a = abs(u - 0.5) * 245 - 115
    b = abs(v - 0.5) * 166 - 75.5
    edge = 7.5 - np.hypot(a.clip(0), b.clip(0)) - np.minimum(np.maximum(a, b), 0)
    return u, v, edge


for drop, opacity, radius in [(10, 0.38, 6), (7, 0.75, 2), (6, 0.85, 0.6)]:
    paint((surface(drop)[2] > 0) * opacity, "#190901", radius)
for drop, tone in [(5, "#150d0b"), (4, "#412419"), (3, "#21130e"), (1, "#100e0e")]:
    paint(surface(drop)[2] > 0, tone)


def noise(step):
    small = rng.normal(size=(size[1] // step, size[0] // step)).astype("float32")
    return np.asarray(Image.fromarray(small).resize(size, Image.Resampling.BICUBIC))


def bell(t):
    return np.exp(-t * t)


grain = noise(2) * 5 + noise(5) * 3 + noise(32) * 2 + noise(95) * 2
for flap in (False, True):
    u, v, d = surface(2 if not flap else 0)
    # Curved envelope flap with a rolled lip over the lower pocket.
    seam = (0.69 - 0.42 * (np.sqrt((2 * u - 1) ** 2 + 0.03) - 0.173)) * 166 - v * 166
    if flap:
        d = np.minimum(d, seam)
    pool = bell((x - 161) / 79) * bell((y - 10) / 46)
    light = 9 * (1 - u) + grain + 74 * pool + 18 * bell((v - 0.05) / 0.16)
    light += 54 * bell((d - 1.2) / 1.25) - 17 * bell((d - 3) / 1.5)
    thread = np.where(
        d == seam,
        u * 245,
        np.where(abs(v - 0.5) * 166 - 75 > abs(u - 0.5) * 245 - 115, u * 245, v * 166),
    )
    light += bell((d - 6) / 0.9) * (15 + 34 * ((thread % 4) < 2.7))
    rgb = [39, 30, 27] + light[..., None] * [1.14, 0.82, 0.48]
    if not flap:
        rgb *= (1 - 0.74 * bell((seam + 4) / 9))[..., None]
    paint(d > 0, rgb)

# Brushed brass half-disc on a short leather tongue.
a, b = (u - 0.5) * 245, (v - 0.685) * 166
paint((abs(a) < 11) & (abs(b - 3) < 14), "#160e0c", 0.55)
paint((abs(a) < 10) & (abs(b) < 14), "#503425")
for offset, color in [(3, "#261509"), (1, "#895127"), (0, None)]:
    z = b + 6 - offset
    metal = [120, 69, 29] + (bell((a + 4) / 4) * 85 + bell((z - 1) / 2) * 64 + grain)[
        ..., None
    ] * [1, 0.86, 0.6]
    paint((a * a + z * z < 89) & (z >= 0), color or metal)
art.resize((720, 224), Image.Resampling.LANCZOS).save(
    Path(__file__).resolve().parents[4] / "public/hotel/folder.webp",
    quality=94,
    method=6,
)
