#!/usr/bin/env python3
"""Draws the board backdrops: 320x200 diagonal gradients, written as plain PNGs (no dependencies).
Run from this folder after changing GRADIENTS; main.js lists the same names in BACKDROPS."""
import struct, zlib

W, H = 320, 200
GRADIENTS = {
    "volcano":  ["#3b1208", "#762a14", "#c9562a"],
    "ocean":    ["#0b1d3a", "#0c4a8a", "#1f7fb8"],
    "dusk":     ["#1c1033", "#4b2273", "#a8417a"],
    "forest":   ["#0b2218", "#14532d", "#3f7d4a"],
    "sunset":   ["#4a1d4f", "#b8405e", "#f08a4b"],
    "aurora":   ["#062a2e", "#0f766e", "#7c3aed"],
    "midnight": ["#05070f", "#111a3a", "#2b3a7a"],
    "rose":     ["#3a0f1f", "#9d2c55", "#e87a9a"],
    "lagoon":   ["#04323a", "#0e7490", "#34d3c4"],
    "ember":    ["#1a0a05", "#7c2d12", "#f59e0b"],
    "plum":     ["#1e0b2b", "#581c87", "#c084fc"],
    "sky":      ["#0c2a4a", "#2563eb", "#7dd3fc"],
}

def rgb(h): return tuple(int(h[i:i + 2], 16) for i in (1, 3, 5))

def png(path, stops):
    cs = [rgb(s) for s in stops]
    rows = []
    for y in range(H):
        row = bytearray([0])
        for x in range(W):
            t = (x / W + y / H) / 2 * (len(cs) - 1)
            i = min(int(t), len(cs) - 2); f = t - i
            row += bytes(round(a + (b - a) * f) for a, b in zip(cs[i], cs[i + 1]))
        rows.append(bytes(row))
    def chunk(k, d): return struct.pack(">I", len(d)) + k + d + struct.pack(">I", zlib.crc32(k + d))
    with open(path, "wb") as f:
        f.write(b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", W, H, 8, 2, 0, 0, 0))
                + chunk(b"IDAT", zlib.compress(b"".join(rows), 9)) + chunk(b"IEND", b""))

def dot(name, size=88):
    """A round copy of a backdrop (the board button): Herdr clips to rectangles, not to rounded corners."""
    from PIL import Image, ImageDraw
    im = Image.open(f"{name}.png").convert("RGBA")
    side = min(im.size)
    im = im.crop(((im.width - side) // 2, (im.height - side) // 2, (im.width + side) // 2, (im.height + side) // 2)).resize((size, size), Image.LANCZOS)
    big = Image.new("L", (size * 4, size * 4), 0)
    ImageDraw.Draw(big).ellipse((0, 0, size * 4 - 1, size * 4 - 1), fill=255)
    im.putalpha(big.resize((size, size), Image.LANCZOS))
    im.save(f"{name}-dot.png")

def light(name, wash=0.78):
    """The light-mode copy: the gradient washed toward white (dark text reads on it)."""
    from PIL import Image
    im = Image.open(f"{name}.png").convert("RGB")
    Image.blend(im, Image.new("RGB", im.size, (250, 250, 252)), wash).save(f"{name}-light.png")

for name, stops in GRADIENTS.items():
    png(f"{name}.png", stops)
    dot(name)
    light(name)
print(len(GRADIENTS), "backdrops")
