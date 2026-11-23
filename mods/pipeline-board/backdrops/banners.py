#!/usr/bin/env python3
"""Banners for the profile cards (assistants, projects): each gradient cut to a card's banner size with
its top corners rounded (Herdr clips pictures to rectangles, so the rounding is in the picture).
  python3 backdrops/banners.py   → backdrops/<name>-banner-<width>.png for every width below"""
import glob, os
from PIL import Image, ImageDraw

HERE = os.path.dirname(os.path.abspath(__file__))
SIZES = [(424, 120), (544, 120)]  # assistant card (440 - 16), project card (560 - 16)
R, S = 16, 2  # corner radius, drawn at 2x

for path in sorted(glob.glob(os.path.join(HERE, "*.png"))):
    name = os.path.basename(path)[:-4]
    if "-" in name: continue  # -dot, -banner: not a gradient
    src = Image.open(path).convert("RGBA")
    for W, H in SIZES:
        k = max(W * S / src.width, H * S / src.height)
        im = src.resize((round(src.width * k), round(src.height * k)), Image.LANCZOS)
        l, t = (im.width - W * S) // 2, (im.height - H * S) // 2
        im = im.crop((l, t, l + W * S, t + H * S))
        mask = Image.new("L", im.size, 0); d = ImageDraw.Draw(mask)
        d.rounded_rectangle([0, 0, W * S - 1, H * S - 1], radius=R * S, fill=255)
        d.rectangle([0, H * S // 2, W * S - 1, H * S - 1], fill=255)
        im.putalpha(mask); im.save(os.path.join(HERE, f"{name}-banner-{W}.png"))
print("banners made")
