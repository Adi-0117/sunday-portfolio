"""Offline art source. Run with NumPy and Pillow to rebuild folder.webp and folder-open.webp."""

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


def save(name):
    art.resize((720, 224), Image.Resampling.LANCZOS).save(
        Path(__file__).resolve().parents[4] / "public/hotel" / name, quality=94, method=6
    )


save("folder.webp")

# The same folder with its flap up and a sheet inside. The desk is seen from about 23 degrees, so
# past that angle the flap shows its lining and stands a little above the hinge.
art = Image.new("RGBA", size)
for drop, opacity, radius in [(10, 0.38, 6), (7, 0.75, 2), (6, 0.85, 0.6)]:
    paint((surface(drop)[2] > 0) * opacity, "#190901", radius)
for drop, tone in [(5, "#150d0b"), (4, "#412419"), (3, "#21130e")]:
    paint(surface(drop)[2] > 0, tone)

LIFT = np.radians(37)
rise = 126 * np.sin(LIFT)
fu = (x - 112) / 207
for _ in range(6):
    fs = (15 + 11 * fu - y) / (rise - np.cos(LIFT) * (55 + 8 * fu))
    fu = (x - 112 - np.cos(LIFT) * fs * (-80 + 16 * fu)) / 207
reach = 0.69 - 0.42 * (np.sqrt((2 * fu - 1) ** 2 + 0.03) - 0.173)
flap = np.minimum(np.minimum(fs + 0.24, reach - fs) * 34, np.minimum(fu - 0.012, 0.988 - fu) * 207)
paint(flap > 0, "#14100f", 0.3)
# Lit from behind and to the left by the lamp: a warm rolled edge, a dark suede lining.
glow = bell((x - 150) / 70)
lining = [30, 24, 23] + (grain * 0.7 + 9 * glow)[..., None] * [1.1, 0.8, 0.5]
rim = bell((flap - 0.9) / 0.9) * (fs > 0.03) * (34 + 96 * glow)
paint(flap > 0.4, lining + rim[..., None] * [1.05, 0.68, 0.36])

u, v, d = surface(2)
paint(d > 0, "#0e0a09")
# Two sheets, the nearer one a little out of the pocket.
for du, top, tone in [(0.012, 0.035, [168, 138, 98]), (0, 0.075, [214, 186, 142])]:
    sheet = np.minimum(np.minimum(u - 0.05 - du, 0.95 - du - u) * 245, (v - top) * 166)
    warm = 16 * bell((x - 150) / 90) * bell((y - 16) / 24)
    paint((sheet > 0) & (d > 0), np.array(tone) + (warm + grain * 0.35)[..., None] * [1, 0.6, 0.1])
    paint(((sheet > -1.4) & (sheet <= 0) & (d > 0)) * 0.45, "#1a0f0a", 0.4)

mouth = 0.2 + 0.14 * (1 - (2 * u - 1) ** 2)
front = np.minimum(d, (v - mouth) * 166)
paint(((v > mouth - 0.05) & (d > 0)) * 0.5, "#120a07", 1.4)
light = 9 * (1 - u) + grain + 44 * bell((x - 161) / 79) * bell((y - 24) / 40)
light += 46 * bell((front - 1.2) / 1.25) - 15 * bell((front - 3) / 1.5)
thread = np.where(abs(v - 0.5) * 166 - 75 > abs(u - 0.5) * 245 - 115, u * 245, v * 166)
light += bell((front - 6) / 0.9) * (15 + 34 * ((thread % 4) < 2.7))
paint(front > 0, [39, 30, 27] + light[..., None] * [1.14, 0.82, 0.48])
# The catch the clasp closes on.
a, b = (u - 0.5) * 245, (v - 0.72) * 166
paint(a * a + b * b < 17, "#160e0c", 0.4)
paint(a * a + b * b < 11, [150, 96, 48] + (bell((a + 1) / 2) * 60)[..., None] * [1, 0.9, 0.6])
save("folder-open.webp")
