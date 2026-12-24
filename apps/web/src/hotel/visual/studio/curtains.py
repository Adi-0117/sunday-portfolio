"""Offline linen atlas and foreground matte. Run with Pillow and NumPy."""

from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw

out = Path(__file__).resolve().parents[4] / "public/hotel"
rng = np.random.default_rng(1917)
# Same contour as studio/depth.mjs, supersampled around the glass and lamp.
mask = Image.new("RGBA", (1672 * 4, 941 * 4), (255, 255, 255, 0))
outline = [(212, 70), (922, 0), (1557.5, 0)]
for t in np.linspace(0, 1, 90):
    outline.append(
        (
            1557.5 * (1 - t) ** 2 + 3070 * t * (1 - t) + 1520 * t * t,
            666 * t * (1 - t) + 734 * t * t,
        )
    )
outline += [(1200, 717), (939, 703), (940, 680)]
for t in np.linspace(0, 1, 50):
    s = 1 - t
    outline.append(
        (
            940 * s**3 + 3 * 938 * s * s * t + 3 * 864 * s * t * t + 859.5 * t**3,
            680 * s**3 + 3 * 669 * s * t + 679.5 * t**3,
        )
    )
outline += [
    (860.5, 699),
    (600, 687.5),
    (440, 679.5),
    (234.5, 670),
    (226, 656),
    (212, 646),
]
ImageDraw.Draw(mask).polygon(
    [(round(4 * x), round(4 * y)) for x, y in outline], fill="white"
)
mask.resize((1672, 941), Image.Resampling.LANCZOS).save(
    out / "curtain-mask.webp", lossless=True
)

# Each cell is a separate fold with a few pixels of transparent selvage.
W, H = 152, 744
atlas = Image.new("RGBA", (W * 7, H))
y, x = np.indices((H, W))
v = y / H


def noise(w, h):
    samples = rng.normal(size=(h, w)).astype("float32")
    return np.asarray(Image.fromarray(samples).resize((W, H), Image.Resampling.BICUBIC))


def bell(z):
    return np.exp(-z * z)


for i in range(7):
    phase = rng.random() * 6.28
    edge = (
        143
        + 3 * np.sin(4 * v + phase)
        + 1.8 * np.sin(8 * v + phase)
        + 0.4 * noise(1, 14)
    )
    d = edge - x
    # Pinch at the header, fuller at the floor. Bias-cut ripples in the pile.
    u = d * (1 + 0.17 * np.exp(-v * 6)) + np.minimum(d / 48, 1) * (
        noise(2, 4) * 5 + 9 * np.sin(v * 5 + phase) + 6 * np.sin(v * 8 + phase) * v
    )
    crest = rng.uniform(22, 43)
    hollow = rng.uniform(65, 88)
    light = 19 + 100 * bell((u - crest) / rng.uniform(23, 36)) + 38 * bell((u - 7) / 12)
    light += rng.uniform(21, 67) * bell((u - 97) / 20) - 10 * bell((u - hollow) / 15)
    light += 13 * bell((u - crest - 12) / 10) - 11 * bell((u - crest - 20) / 7)
    light += noise(7, 3) * 5 + noise(15, 5) * 1.7
    light *= np.clip(
        0.94 - 0.38 * np.exp(-v * 8) + 0.05 * np.sin(v * 5 + phase), 0.3, 1
    )
    # Linen slubs, alternating weft and warp, softly abraded fold edge.
    nap = noise(W, H) * 0.073 + noise(80, 19) * 0.059 + noise(9, 460) * 0.043
    nap += 0.042 * np.cos(2.6 * u) * np.sin(2.7 * y) + 0.035 * np.sin(
        2.1 * u + noise(4, 3)
    )
    light = np.maximum(7, light) * (1 + nap)
    if i == 0:
        light += (
            58 * bell((d - 1) / 2.8)
            + 10 * bell((d - 9) / 1.4)
            - 15 * bell((d - 11) / 1.4)
        )
    else:
        light *= 0.35 + 0.65 * np.clip(d / 16, 0, 1)
    color = light[..., None] * [1, 0.98, 0.94]
    if i == 0:
        color += bell(d / 5)[..., None] * [28, 81, 190] + bell(d / 18)[..., None] * [
            3,
            22,
            48,
        ]
    alpha = np.clip(d + 0.5, 0, 1) * 255 * np.clip(x / 14, 0, 1)
    atlas.paste(
        Image.fromarray(np.dstack((color, alpha)).clip(0, 255).astype("uint8")),
        (i * W, 0),
    )
atlas.save(out / "curtain-folds.webp", quality=88, method=6)
