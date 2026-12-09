# python3 -I build.py [sheet.png] — every character as a 32x32 pixel bust (head and shoulders, shaded,
# outlined), dressed in its job's colour (look.js JOB_COLOR), in three states: working, waiting (wide
# eyes and a "!") and off (eyes shut, greyed). Written 4x (128px PNG) to pixel/<slug>-<state>.png,
# and pixel-names.js lists who has one. The names are pipe's ROBOTS, CAPTAINS, QUEENS and SCOUTS:
# keep CAST in step. With a path, also writes a contact sheet of every working bust there.
import os, re, sys, json, zlib, struct

HERE = os.path.dirname(os.path.abspath(__file__))
SCALE = 4
JOB = {"queen": "#f2b33d", "captain": "#818cf8", "shepherd": "#34d399", "builder": "#fb923c", "qa": "#c084fc",
       "release": "#22d3ee", "monitor": "#a3e635", "mobile": "#60a5fa", "scout": "#d6a86a", "assistant": "#f472b6"}
INK = "#16181d"
SKIN = {"pale": "#f7dccb", "light": "#f1c79e", "tan": "#d9a77c", "brown": "#a86b3c", "dark": "#6e4226",
        "green": "#8fbf5a", "gold": "#efe0b0", "dog": "#b07a3c"}
HAIR_C = {"black": "#1f1a1c", "dark": "#3a2414", "brown": "#6b4423", "auburn": "#8a3b1e", "red": "#c2410c",
          "ginger": "#c9773a", "blond": "#e8c36a", "platinum": "#ece7d8", "grey": "#9ca3af", "white": "#e5e7eb",
          "pink": "#f9a8d4", "orange": "#f97316", "sandy": "#b8955a"}


# ── colour helpers
def rgb(c): c = c.lstrip("#"); return tuple(int(c[i:i + 2], 16) for i in (0, 2, 4))
def hexc(t): return "#%02x%02x%02x" % tuple(max(0, min(255, round(v))) for v in t)
def mix(a, b, f): a, b = rgb(a), rgb(b); return hexc(tuple(a[i] + (b[i] - a[i]) * f for i in range(3)))
def dark(c, f=0.25): return mix(c, "#000000", f)
def light(c, f=0.2): return mix(c, "#ffffff", f)
def col(c): return HAIR_C.get(c, c)
def slug(n): return re.sub(r"^-|-$", "", re.sub(r"[^a-z0-9]+", "-", n.lower()))


# ── shapes: sets of pixels (x, y), 0..31
def ell(cx, cy, rx, ry):
    return {(x, y) for x in range(32) for y in range(32) if ((x + .5 - cx) / rx) ** 2 + ((y + .5 - cy) / ry) ** 2 <= 1}
def rect(x0, y0, x1, y1): return {(x, y) for x in range(x0, x1 + 1) for y in range(y0, y1 + 1) if 0 <= x < 32 and 0 <= y < 32}
def mirror(s): return s | {(31 - x, y) for x, y in s}
def tri(ax, ay, bx, by, cx, cy):
    def side(px, py, x1, y1, x2, y2): return (px - x2) * (y1 - y2) - (x1 - x2) * (py - y2)
    out = set()
    for x in range(32):
        for y in range(32):
            p = (x + .5, y + .5)
            d1, d2, d3 = side(*p, ax, ay, bx, by), side(*p, bx, by, cx, cy), side(*p, cx, cy, ax, ay)
            if not ((d1 < 0 or d2 < 0 or d3 < 0) and (d1 > 0 or d2 > 0 or d3 > 0)): out.add((x, y))
    return out

HEAD = ell(16, 15, 6.5, 7.5)                       # x 9..22, y 7..22
SQUARE_HEAD = rect(9, 8, 22, 21)
EARS = mirror(rect(8, 14, 8, 17))
NECK = rect(13, 21, 18, 24)
TORSO = {(x, y) for y in range(23, 32) for x in range(32) if abs(x + .5 - 16) <= min(15.5, 6 + (y - 23) * 2.2)}
CAP = ell(16, 15, 7.6, 8.6)                        # the head grown by a pixel: hair hugs it


class Canvas:
    def __init__(self): self.px = {}
    def put(self, pts, c):
        for p in pts:
            if 0 <= p[0] < 32 and 0 <= p[1] < 32: self.px[p] = c
    def shade(self, mask, c, hi=True, depth=1):
        """Light from the top left: right and bottom edges darker, top and left edges lighter."""
        sh, li = dark(c, .28), light(c, .18)
        for (x, y) in mask:
            edge_r = any((x + i, y) not in mask for i in range(1, depth + 1)) or (x, y + 1) not in mask
            edge_l = (x - 1, y) not in mask or (x, y - 1) not in mask
            self.put([(x, y)], sh if edge_r else li if (hi and edge_l) else c)


# ── hair: (behind the head, in front of it)
def cap_to(level, side=13):
    """Hair on top down to `level`, sideburns down to `side`."""
    front = {(x, y) for (x, y) in CAP if y <= level}
    front |= {(x, y) for (x, y) in CAP if y <= side and (x <= 9 or x >= 22)}
    return front

def hair(style):
    back, front = set(), set()
    if style == "short": front = cap_to(10)
    elif style == "slick": front = cap_to(9, 12)
    elif style == "swoop": front = cap_to(10) | rect(11, 10, 14, 11) | {(10, 11)}
    elif style == "messy": front = cap_to(10) | {(10, 11), (13, 11), (17, 11), (20, 11), (12, 6), (16, 5), (19, 6)}
    elif style == "bangs": front = cap_to(12, 16) - rect(11, 12, 20, 12) | rect(10, 11, 21, 11)
    elif style == "long": back = ell(16, 17, 9, 11) & rect(0, 6, 31, 27); front = cap_to(10, 24)
    elif style == "mullet": back = ell(16, 17, 8.5, 9) & rect(0, 6, 31, 25); front = cap_to(10, 14)
    elif style == "bob": back = ell(16, 14, 9, 9) & rect(0, 0, 31, 21); front = cap_to(11, 20)
    elif style == "bob_bangs": back = ell(16, 14, 9, 9) & rect(0, 0, 31, 21); front = cap_to(12, 20) | rect(10, 12, 21, 12)
    elif style == "bun": front = cap_to(10) | ell(16, 5, 3.4, 2.8)
    elif style == "topknot": front = {(x, y) for (x, y) in CAP if y <= 13 and (x <= 9 or x >= 22) and y >= 11} | ell(16, 6, 2, 2)
    elif style == "ponytail": front = cap_to(10); back = rect(22, 9, 25, 24) & ell(23.5, 16, 3, 9)
    elif style == "afro": back = ell(16, 11, 11, 9.5); front = cap_to(10)
    elif style == "big": back = ell(16, 12, 10, 9); front = cap_to(10, 15)
    elif style == "curly": back = ell(16, 12, 9, 7.5) & rect(0, 0, 31, 15); front = cap_to(10) | {(10, 11), (12, 11), (19, 11), (21, 11)}
    elif style == "spiky":
        front = cap_to(10)
        for sx in (9, 12, 16, 20, 23): front |= tri(sx - 2.5, 8, sx + 2.5, 8, sx, 2.5)
    elif style == "tall": back = ell(16, 7, 8, 7); front = cap_to(10, 14)
    elif style == "bald": pass
    elif style == "mohawk": front = rect(14, 1, 17, 10) & (ell(16, 8, 3, 8) | rect(14, 8, 17, 10))
    elif style == "bald_sides": front = {(x, y) for (x, y) in CAP if 10 <= y <= 15 and (x <= 9 or x >= 22)}
    elif style == "wild":
        front = {(x, y) for (x, y) in CAP if 10 <= y <= 15 and (x <= 9 or x >= 22)} | ell(7.5, 11, 3.6, 4) | ell(24.5, 11, 3.6, 4)
    elif style == "pigtails": front = cap_to(10) | ell(5.5, 17, 2.6, 3.6) | ell(26.5, 17, 2.6, 3.6)
    elif style == "side_buns": front = cap_to(10) | ell(6, 14, 3, 3.6) | ell(26, 14, 3, 3.6)
    elif style == "braids": back = ell(16, 17, 9, 11) & rect(0, 6, 31, 28); front = cap_to(10, 24)
    return back, front


# ── hats (drawn over the hair)
def hat(c, kind, colour, colour2=None):
    a = col(colour); b = col(colour2) if colour2 else dark(a, .35)
    if kind == "cap":  # a cap with a badge (Mario, Luigi, Felix)
        dome = {(x, y) for (x, y) in ell(16, 10, 7.8, 6) if y <= 10}
        c.shade(dome, a); c.shade(rect(8, 10, 24, 11), dark(a, .1)); c.put(ell(16, 7, 2.2, 2), "#ffffff")
    elif kind == "hardhat":
        c.shade({(x, y) for (x, y) in ell(16, 10, 7.5, 7) if y <= 9}, a); c.shade(rect(6, 9, 25, 10), dark(a, .1)); c.put(rect(15, 3, 16, 9), light(a, .3))
    elif kind == "deerstalker":
        dome = {(x, y) for (x, y) in ell(16, 10, 8, 6.5) if y <= 11}
        c.shade(dome, a); c.put({p for p in dome if (p[0] + p[1]) % 3 == 0}, b)
        c.shade(rect(6, 10, 9, 11), a); c.shade(rect(22, 10, 25, 11), a); c.put({(16, 3), (16, 2)}, b)
    elif kind == "fedora":
        c.shade(rect(10, 3, 21, 8) - {(10, 3), (21, 3)}, a); c.put(rect(10, 7, 21, 7), b); c.put({(15, 3), (16, 3)}, dark(a, .2))
        c.shade(rect(6, 9, 25, 9) | {(5, 8), (26, 8)}, dark(a, .05))
    elif kind == "bowler":
        c.shade({(x, y) for (x, y) in ell(16, 8, 6, 5) if y <= 8}, a); c.shade(rect(8, 9, 23, 9), dark(a, .05))
    elif kind == "wizard":
        c.shade(tri(9, 10, 23, 10, 18, -1), a); c.shade(rect(5, 9, 26, 10), dark(a, .1))
        c.put({(14, 6), (17, 3), (19, 7)}, "#fde68a")
    elif kind == "crown":
        band = rect(10, 6, 21, 8); pts = tri(10, 7, 13, 7, 11.5, 2) | tri(14.5, 7, 17.5, 7, 16, 1) | tri(18, 7, 21, 7, 19.5, 2)
        c.shade(band | pts, a); c.put({(13, 7), (18, 7)}, "#dc2626"); c.put({(16, 7)}, colour2 and col(colour2) or "#3b82f6")
    elif kind == "tiara":
        c.shade(rect(11, 8, 20, 8) | tri(14, 8, 18, 8, 16, 4), a); c.put({(16, 6)}, b)
    elif kind == "circlet": c.put(rect(9, 10, 22, 10), a); c.put({(16, 10)}, b)
    elif kind == "flowers":
        for i, fx in enumerate((9, 12, 15, 18, 21)): c.put(ell(fx + 1, 8.5, 1.6, 1.6), ("#f472b6", "#fde047", "#f9a8d4", "#a78bfa", "#fde047")[i]); c.put({(fx, 8)}, "#ffffff")
    elif kind == "nemes":  # Nefertiti's tall flat-topped crown
        c.shade(rect(9, 0, 22, 10) - {(9, 0), (22, 0)}, a); c.put(rect(9, 8, 22, 8), "#f2b33d"); c.put(rect(9, 3, 22, 3), "#f2b33d"); c.put({(15, 5), (16, 5)}, "#dc2626")
    elif kind == "cobra":  # Cleopatra's gold band with the uraeus
        c.put(rect(9, 10, 22, 10), "#f2b33d"); c.put(rect(15, 7, 16, 9), "#f2b33d"); c.put({(15, 7)}, "#dc2626")
    elif kind == "tricorn":
        c.shade(tri(4, 9, 28, 9, 16, 1) | rect(7, 6, 24, 9), a); c.put(rect(8, 9, 23, 9), b)
        if colour2: c.put(rect(9, 10, 22, 10), "#b91c1c")
    elif kind == "captain":
        c.shade(rect(9, 4, 22, 8) | {(8, 5), (23, 5)}, a); c.put(rect(9, 8, 22, 8), INK); c.shade(rect(9, 9, 18, 10), INK); c.put({(15, 5), (16, 5), (15, 6), (16, 6)}, "#f2b33d")
    elif kind == "beanie":
        c.shade({(x, y) for (x, y) in ell(16, 10, 7.6, 7) if y <= 10}, a); c.put(rect(8, 9, 23, 10), dark(a, .15))
    elif kind == "bandana":
        c.shade({(x, y) for (x, y) in CAP if y <= 10}, a); c.put({(x, y) for (x, y) in CAP if y <= 10 and (x + 2 * y) % 5 == 0}, "#ffffff")
        c.shade(tri(14, 5, 19, 5, 17, 1), a)
    elif kind == "aviator":
        c.shade({(x, y) for (x, y) in CAP if y <= 11 or (y <= 18 and (x <= 9 or x >= 22))}, a)
        c.put(ell(12.5, 9.5, 2, 1.5) | ell(19.5, 9.5, 2, 1.5), "#93c5fd"); c.put(rect(9, 9, 22, 9) - ell(12.5, 9.5, 2, 1.5) - ell(19.5, 9.5, 2, 1.5), INK)
    elif kind == "horned":  # Heimdall's helmet
        c.shade({(x, y) for (x, y) in CAP if y <= 12} | rect(8, 12, 9, 17) | rect(22, 12, 23, 17), a)
        c.shade(tri(5, 9, 9, 8, 3, 0) | tri(26, 9, 22, 8, 28, 0), light(a, .15)); c.put(rect(15, 6, 16, 13), dark(a, .2))
    elif kind == "hood":
        c.shade(({(x, y) for (x, y) in ell(16, 14, 9.5, 11)} - ell(16, 16, 6.6, 7.6)) & rect(0, 0, 31, 24), a)
    elif kind == "cowl":  # Batman
        face_hole = {(x, y) for (x, y) in HEAD if y >= 17}
        c.shade(({(x, y) for (x, y) in CAP} - face_hole) | tri(9, 9, 12, 9, 9.5, 2) | tri(19, 9, 22, 9, 21.5, 2), a)
        c.put(rect(12, 15, 13, 15) | rect(18, 15, 19, 15), "#ffffff")
    elif kind == "helmet":  # a fishbowl: ring and shine, the face shows through
        ring = ell(16, 14.5, 11, 11) - ell(16, 14.5, 10, 10)
        c.put({p for p in ring if p[1] <= 25}, "#e5e7eb"); c.put({(8, 8), (9, 7), (10, 6), (7, 10)}, "#ffffff")
        c.put(rect(9, 24, 22, 25), "#d1d5db")
        if colour2: c.put(rect(13, 3, 18, 4), col(colour2))
    elif kind == "flat": c.shade(rect(9, 7, 22, 9), a)
    elif kind == "knight":  # a full helm: the face behind a slit, a plume on top
        c.shade(CAP | rect(8, 10, 23, 22), a); c.put(rect(10, 14, 21, 15), INK); c.put({(12, 14), (18, 14)}, "#9ca3af")
        c.put(rect(15, 16, 16, 21), dark(a, .2)); c.shade(ell(16, 3, 2.5, 3.5), col(colour2) if colour2 else "#dc2626")
    elif kind == "ninja":  # a hood and mask: only the eyes show
        c.shade((CAP | {(x, y) for (x, y) in HEAD if y >= 17} | rect(8, 10, 23, 22)) - rect(11, 13, 20, 16), a)
        c.put(rect(9, 12, 22, 12), dark(a, .4) if colour2 is None else col(colour2)); c.put({(23, 12), (24, 13), (25, 14)}, col(colour2) if colour2 else "#dc2626")
    elif kind == "chef":
        c.shade(ell(16, 4.5, 7, 4) | rect(10, 5, 21, 9), "#f4f1ea"); c.put(rect(10, 9, 21, 9), "#d4d4d8")
    elif kind == "cowboy":
        c.shade(rect(10, 3, 21, 8) - {(10, 3), (21, 3), (15, 3), (16, 3)}, a); c.put(rect(10, 7, 21, 7), b)
        c.shade(rect(4, 9, 27, 9) | {(3, 8), (28, 8), (2, 7), (29, 7)}, dark(a, .05))


# ── facial hair
def facial(c, kind, colour):
    a = col(colour)
    if kind == "mustache": c.shade(rect(13, 18, 18, 18) | {(12, 19), (19, 19)}, a, hi=False)
    elif kind == "curly_mustache": c.shade(rect(13, 18, 18, 18) | {(12, 17), (19, 17), (11, 16), (20, 16)}, a, hi=False)
    elif kind == "thin_mustache": c.put(rect(14, 18, 17, 18), a)
    elif kind == "goatee": c.shade(rect(14, 20, 17, 22) | rect(13, 18, 18, 18), a, hi=False)
    elif kind == "stubble": c.put({(x, y) for (x, y) in HEAD if y >= 18 and (x + y) % 2 == 0 and not (14 <= x <= 17 and 18 <= y <= 19)}, mix(a, "#000000", .1))
    elif kind in ("beard", "long_beard"):
        m = {(x, y) for (x, y) in HEAD if y >= 18 or ((x <= 10 or x >= 21) and y >= 14)}
        if kind == "long_beard": m |= tri(9, 20, 23, 20, 16, 31)
        c.shade(m - rect(14, 19, 17, 19), a)
        c.put(rect(13, 18, 18, 18), dark(a, .15))


GLASSES = {
    "round": lambda c: (c.put((ell(12.5, 15.5, 2.3, 2.3) - ell(12.5, 15.5, 1.3, 1.3)) | (ell(19.5, 15.5, 2.3, 2.3) - ell(19.5, 15.5, 1.3, 1.3)) | {(15, 15), (16, 15)}, INK)),
    "square": lambda c: (c.put((rect(10, 14, 14, 17) - rect(11, 15, 13, 16)) | (rect(17, 14, 21, 17) - rect(18, 15, 20, 16)) | {(15, 15), (16, 15)}, INK)),
    "sunglasses": lambda c: (c.put(rect(10, 14, 14, 16) | rect(17, 14, 21, 16) | {(15, 15), (16, 15)}, INK), c.put({(11, 14), (18, 14)}, "#6b7280")),
    "monocle": lambda c: c.put((ell(19.5, 15.5, 2.3, 2.3) - ell(19.5, 15.5, 1.3, 1.3)) | {(21, 17), (21, 18), (21, 19)}, "#f2b33d"),
    "eyepatch": lambda c: c.put(rect(18, 14, 20, 16) | {(17, 13), (21, 13), (22, 12), (10, 11), (9, 11)} | rect(11, 12, 16, 12), INK),
    "goggles": lambda c: (c.put(rect(9, 10, 22, 10), "#6b4423"), c.put(ell(12.5, 10, 2.2, 1.6) | ell(19.5, 10, 2.2, 1.6), "#7dd3fc"), c.put({(12, 9), (19, 9)}, "#ffffff")),
    "visor": lambda c: c.put(rect(10, 14, 21, 16), "#a855f7"),
    "cateye": lambda c: c.put((rect(10, 14, 14, 17) - rect(11, 15, 13, 16)) | (rect(17, 14, 21, 17) - rect(18, 15, 20, 16)) | {(9, 13), (22, 13), (15, 15), (16, 15)}, "#db2777"),
}


# ── outfits (over the job-coloured torso)
def outfit(c, kind, d):
    sh = dark(d, .3)
    if kind == "suit":
        c.put(tri(12.5, 23, 19.5, 23, 16, 30), "#f4f1ea"); c.put(rect(15, 24, 16, 30), sh)
        c.put({(13, 24), (12, 25), (18, 24), (19, 25)}, dark(d, .45))
    elif kind == "coat":
        c.put(tri(12, 23, 20, 23, 16, 31), dark(d, .4)); c.put({(13, 23), (12, 24), (18, 23), (19, 24), (11, 25), (20, 25)}, light(d, .25))
    elif kind == "labcoat":
        c.shade({p for p in TORSO}, "#eef0f3"); c.put(tri(12.5, 23, 19.5, 23, 16, 30), d); c.put(rect(15, 26, 16, 31), "#c9ccd2")
    elif kind == "robe": c.put(tri(13, 23, 19, 23, 16, 29), dark(d, .45)); c.put(rect(4, 29, 27, 29), dark(d, .2))
    elif kind == "spacesuit":
        c.shade(set(TORSO), "#eef0f3"); c.put(rect(12, 26, 19, 29), d); c.put(rect(13, 27, 14, 27) | {(17, 27), (18, 28)}, "#ffffff")
        c.put(rect(10, 23, 21, 24), "#9ca3af")
    elif kind == "armor":
        c.shade(set(TORSO), "#9ca3af"); c.shade(rect(11, 24, 20, 31), d); c.put({(x, 27) for x in range(0, 32, 3)} & TORSO, "#6b7280")
    elif kind == "overalls":
        c.shade(set(TORSO), "#ef4444" if False else "#e5e7eb")
        c.shade(rect(10, 27, 21, 31) | rect(10, 23, 11, 27) | rect(20, 23, 21, 27), d); c.put({(11, 26), (20, 26)}, "#fde047")
    elif kind == "overalls_red":
        c.shade(set(TORSO), "#e5484d"); c.shade(rect(10, 27, 21, 31) | rect(10, 23, 11, 27) | rect(20, 23, 21, 27), d); c.put({(11, 26), (20, 26)}, "#fde047")
    elif kind == "overalls_green":
        c.shade(set(TORSO), "#22a35a"); c.shade(rect(10, 27, 21, 31) | rect(10, 23, 11, 27) | rect(20, 23, 21, 27), d); c.put({(11, 26), (20, 26)}, "#fde047")
    elif kind == "uniform":
        c.shade({p for p in TORSO if p[1] <= 26}, INK); c.put({(10, 27), (11, 27)}, "#f2b33d"); c.put({(10, 26)}, "#f2b33d")
    elif kind == "dress":
        c.put(tri(11, 23, 21, 23, 16, 28) - rect(0, 0, 31, 22), "skin"); c.put({(13, 26), (14, 27), (16, 27), (17, 27), (18, 26)}, "#f4f1ea")
    elif kind == "ruff": c.shade(ell(16, 23.5, 7.5, 2.4), "#f4f1ea"); c.put({(x, 23) for x in range(9, 23, 2)}, "#d4d4d8")
    elif kind == "turtleneck": c.shade(rect(12, 21, 19, 24), dark(d, .15))
    elif kind == "hoodie": c.put(rect(13, 23, 18, 24), dark(d, .35)); c.put({(14, 25), (14, 26), (17, 25), (17, 26)}, "#f4f1ea")
    elif kind == "vest": c.shade(set(TORSO), "#f4f1ea"); c.shade({p for p in TORSO if p[0] <= 12 or p[0] >= 19}, d)
    elif kind == "apron": c.shade(rect(11, 25, 20, 31), "#f4f1ea"); c.put({(11, 24), (20, 24)}, "#f4f1ea")
    elif kind == "cape":
        c.shade(tri(3, 31, 10, 22, 10, 31) | tri(28, 31, 21, 22, 21, 31), dark(d, .35))
    elif kind == "collar":  # Scooby: brown body, a collar with a tag
        c.shade(set(TORSO), SKIN["dog"]); c.put(rect(10, 23, 21, 24), d); c.put(ell(16, 26, 1.6, 1.6), "#f2b33d")
    elif kind == "scarf": c.shade(rect(11, 22, 20, 24), "#6b7280"); c.put({(12, 23), (15, 23), (18, 23)}, "#374151")
    elif kind == "cardigan": c.put(tri(13, 23, 19, 23, 16, 27), "#f4f1ea"); c.put({(16, 28), (16, 30)}, "#f4f1ea")
    elif kind == "pearls": c.put({(12, 24), (14, 25), (16, 25), (18, 25), (20, 24)}, "#ffffff")
    elif kind == "jacket": c.put(tri(13, 23, 19, 23, 16, 31), "#f4f1ea"); c.put(rect(12, 23, 12, 31) | rect(19, 23, 19, 31), dark(d, .45))


# ── props (on top, mostly at the sides)
def prop(c, kind):
    if kind == "pipe": c.put(rect(18, 20, 21, 20) | rect(21, 18, 22, 20), "#6b4423"); c.put({(21, 18), (22, 18)}, INK); c.put({(22, 16), (23, 15)}, "#d4d4d8")
    elif kind == "cigar": c.put(rect(18, 19, 21, 19), "#8b5a2b"); c.put({(22, 19)}, "#f97316"); c.put({(23, 17), (24, 16)}, "#d4d4d8")
    elif kind == "magnifier": c.put(ell(26.5, 22.5, 3, 3) - ell(26.5, 22.5, 2, 2), "#d4d4d8"); c.put(ell(26.5, 22.5, 2, 2), "#bfe3ff"); c.put(rect(24, 25, 24, 25) | {(23, 26), (22, 27), (21, 28)}, "#6b4423")
    elif kind == "wrench": c.put({(26, 20), (28, 20), (26, 21), (27, 21), (28, 21), (27, 22), (27, 23), (27, 24), (27, 25), (27, 26), (27, 27)}, "#cbd5e1")
    elif kind == "hammer": c.put(rect(24, 20, 29, 21), "#9ca3af"); c.put(rect(26, 22, 27, 28), "#8b5a2b")
    elif kind == "gold_hammer": c.put(rect(24, 20, 29, 21), "#f2b33d"); c.put(rect(26, 22, 27, 28), "#8b5a2b")
    elif kind == "staff": c.put(rect(3, 6, 3, 31), "#8b5a2b"); c.put(ell(3.5, 5, 2, 2), "#e0f2fe"); c.put({(3, 4)}, "#ffffff")
    elif kind == "wand": c.put({(26, 26), (25, 27), (27, 25), (28, 24)}, "#8b5a2b"); c.put({(29, 23), (28, 22), (30, 22), (29, 21), (29, 22)}, "#fde047")
    elif kind == "lightsaber": c.put(rect(27, 9, 27, 26), "#7dd3fc"); c.put(rect(28, 9, 28, 26), "#e0f2fe"); c.put(rect(27, 27, 28, 30), "#9ca3af")
    elif kind == "umbrella":  # closed, handle down
        c.put(rect(27, 8, 27, 10), "#9ca3af"); c.put(tri(25, 11, 30, 11, 27.5, 24), "#27272a"); c.put({(26, 13), (26, 15)}, "#52525b")
        c.put(rect(27, 24, 27, 28) | {(26, 29), (25, 28)}, "#8b5a2b")
    elif kind == "hook": c.put({(26, 28), (26, 27), (26, 26), (27, 25), (28, 25), (29, 26), (29, 27)}, "#d4d4d8"); c.put(rect(25, 29, 27, 31), "#8b5a2b")
    elif kind == "reactor": c.put(ell(16, 27, 1.6, 1.6), "#7fe3ff"); c.put({(16, 27)}, "#ffffff")
    elif kind == "laptop": c.put(rect(21, 25, 29, 29), "#9ca3af"); c.put(rect(22, 26, 28, 28), "#93c5fd"); c.put(rect(20, 30, 30, 30), "#6b7280")
    elif kind == "phone": c.put(rect(25, 22, 28, 28), INK); c.put(rect(26, 23, 27, 26), "#4ade80")
    elif kind == "headset": c.put((ell(16, 13, 8.5, 8.5) - ell(16, 13, 7.5, 7.5)) & rect(0, 0, 31, 13), INK); c.put(rect(7, 13, 8, 17), INK); c.put({(9, 18), (10, 19), (11, 19)}, INK)
    elif kind == "camera": c.put(rect(23, 23, 29, 28), INK); c.put(ell(26, 25.5, 1.6, 1.6), "#93c5fd")
    elif kind == "flask": c.put(rect(26, 19, 27, 21), "#cbd5e1"); c.put(tri(23, 28, 30, 28, 26.5, 21), "#4ade80"); c.put({(26, 25), (25, 26)}, "#bbf7d0")
    elif kind == "telescope": c.put({(22 + i, 31 - i) for i in range(9)} | {(23 + i, 31 - i) for i in range(9)}, "#b45309"); c.put({(31, 22), (30, 22)}, "#f2b33d")
    elif kind == "whip": c.put({(25, 31), (26, 30), (27, 29), (27, 28), (26, 27), (25, 27), (24, 26), (24, 25), (25, 24), (26, 24), (27, 23)}, "#6b4423")
    elif kind == "knife": c.put(rect(25, 24, 28, 26), "#dc2626"); c.put({(29, 24), (30, 23), (29, 25)}, "#e5e7eb"); c.put({(26, 25)}, "#ffffff")
    elif kind == "binoculars": c.put(rect(23, 25, 25, 29) | rect(27, 25, 29, 29), INK); c.put({(24, 25), (28, 25)}, "#93c5fd")
    elif kind == "gauntlet": c.put(rect(24, 23, 29, 29), "#7c3aed"); c.put({(25, 24), (28, 24), (26, 26), (27, 27)}, "#c4b5fd")
    elif kind == "book": c.put(rect(23, 23, 29, 29), "#2563eb"); c.put(rect(24, 24, 28, 24), "#93c5fd")
    elif kind == "backpack": c.put(rect(3, 24, 7, 31), "#a855f7"); c.put(rect(4, 26, 6, 27), "#fde047")


def extra(c, kind, skin):
    if kind == "pointy_ears": c.shade(tri(5, 13, 9, 14, 9, 18) | tri(26, 13, 22, 14, 22, 18), skin)
    elif kind == "big_ears": c.shade(tri(1, 11, 9, 14, 9, 19) | tri(30, 11, 22, 14, 22, 19), skin); c.put(tri(3, 12, 9, 15, 9, 17) | tri(28, 12, 22, 15, 22, 17), mix(skin, "#f9a8d4", .4))
    elif kind == "dog":
        c.shade(ell(8, 16, 2.5, 5) | ell(24, 16, 2.5, 5), dark(skin, .35))
        c.shade(ell(16, 19.5, 4, 2.6), light(skin, .25)); c.put(rect(15, 17, 17, 18), INK)
        c.put({(12, 9), (13, 10), (20, 11)}, dark(skin, .35))
    elif kind == "blush": c.put({(11, 18), (20, 18)}, mix(skin, "#f43f5e", .45))
    elif kind == "paint": c.put(rect(10, 17, 12, 17) | rect(19, 17, 21, 17), "#2563eb")
    elif kind == "eyes": c.put({(12, 11), (16, 10), (19, 11), (14, 12)}, "#16181d"); c.put({(13, 11), (17, 10)}, "#ffffff")
    elif kind == "bignose": c.shade(ell(16, 18, 2.2, 2.6), dark(skin, .08))
    elif kind == "choker": c.put(rect(13, 22, 18, 22), INK)
    elif kind == "liner": c.put({(11, 15), (20, 15), (10, 14), (21, 14)}, INK)
    elif kind == "jaw": c.shade(rect(11, 19, 20, 22), skin)
    elif kind == "fangs": c.put({(14, 20), (17, 20)}, "#ffffff")
    elif kind == "piercing": c.put({(8, 17), (19, 20)}, "#d4d4d8")


def face(c, state, eyes_c, brow_c, mouth_c):
    E = eyes_c
    if state == "off":
        c.put(rect(12, 16, 13, 16) | rect(18, 16, 19, 16), E)
        c.put(rect(14, 19, 17, 19), mouth_c)
        return
    if state == "waiting":
        c.put(rect(12, 14, 13, 16) | rect(18, 14, 19, 16), E); c.put({(12, 14), (18, 14)}, "#ffffff")
        c.put(rect(11, 12, 13, 12) | rect(18, 12, 20, 12), brow_c)
        c.put(rect(15, 19, 16, 20), mouth_c)
        return
    c.put(rect(12, 15, 13, 16) | rect(18, 15, 19, 16), E); c.put({(12, 15), (18, 15)}, "#ffffff")
    c.put(rect(11, 13, 13, 13) | rect(18, 13, 20, 13), brow_c)
    c.put({(14, 18), (17, 18), (15, 19), (16, 19)}, mouth_c)


def draw(name, spec, state):
    job, o = spec
    d = JOB.get(job, job)  # a job, or a colour of its own
    skin = SKIN[o.get("skin", "light")]
    hc = col(o.get("hair_c", "brown"))
    c = Canvas()
    back, front = hair(o.get("hair", "short"))
    c.shade(back, dark(hc, .08))
    if o.get("hat") == "hood": hat(c, "hood", o.get("hat_c", d))
    c.shade(set(TORSO), d, depth=2)
    out = o.get("outfit", "shirt")
    for kind in out.split("+"):
        if kind == "dress":
            c.put(tri(11, 23, 21, 23, 16, 28) - rect(0, 0, 31, 22), skin)
            c.put({(13, 26), (14, 27), (16, 27), (17, 27), (18, 26)}, "#f4f1ea")
        else: outfit(c, kind, d)
    if "turtleneck" not in out and "ruff" not in out:
        c.shade(NECK - rect(0, 25, 31, 31), dark(skin, .12), hi=False)
    head = SQUARE_HEAD if o.get("square") else HEAD
    c.put(head, skin)
    c.put({p for p in head if p[0] >= 21 or (p[0], p[1] + 1) not in head}, dark(skin, .16))
    c.put({p for p in head if p[0] == 10 and 15 <= p[1] <= 18}, light(skin, .12))
    if not o.get("square"): c.shade(EARS, skin, hi=False)
    for e in o.get("extra", "").split("+"):
        if e and e not in ("blush", "paint", "eyes", "liner", "choker", "fangs", "piercing"): extra(c, e, skin)
    c.put({(16, 17)}, dark(skin, .2))
    face(c, state, col(o.get("eye_c", "#1d1a22")), dark(hc, .3) if o.get("hair") not in ("bald",) else dark(skin, .35),
         o.get("mouth_c", "#8a3b3b"))
    for e in o.get("extra", "").split("+"):
        if e in ("blush", "paint", "eyes", "liner", "choker", "fangs", "piercing"): extra(c, e, skin)
    if o.get("beard"):
        facial(c, o["beard"], o.get("beard_c", o.get("hair_c", "brown")))
        if o["beard"] in ("beard", "long_beard") and state != "off": c.put({(15, 19), (16, 19)}, o.get("mouth_c", "#8a3b3b"))
    c.shade(front, hc)
    if o.get("hair") in ("slick", "swoop"): c.put({(12, 8), (13, 8), (14, 8)}, light(hc, .35))
    if o.get("hat") and o["hat"] != "hood": hat(c, o["hat"], o.get("hat_c", d), o.get("hat_c2"))
    if o.get("glasses"): GLASSES[o["glasses"]](c)
    if o.get("prop"):
        for p in o["prop"].split("+"): prop(c, p)
    return finish(c.px, state)


def finish(px, state):
    """The outline (every empty pixel touching the figure), then the state: greyed when off, a "!"
    bubble when waiting."""
    filled = set(px)
    for (x, y) in list(filled):
        for nx, ny in ((x + 1, y), (x - 1, y), (x, y + 1), (x, y - 1)):
            if 0 <= nx < 32 and 0 <= ny < 32 and (nx, ny) not in filled: px[(nx, ny)] = INK
    if state == "off":
        for p, v in px.items():
            r, g, b = rgb(v); y = .3 * r + .59 * g + .11 * b
            px[p] = hexc((y * .55 + 18, y * .55 + 20, y * .55 + 26))
    if state == "waiting":
        bub = ell(27, 4.5, 4, 4.5)
        for p in bub | {(24, 8), (23, 9)}: px[p] = "#f06445"
        for p in rect(27, 2, 27, 5) | {(27, 7)}: px[p] = "#ffffff"
        for (x, y) in list(bub):
            for nx, ny in ((x + 1, y), (x - 1, y), (x, y + 1), (x, y - 1)):
                if 0 <= nx < 32 and 0 <= ny < 32 and (nx, ny) not in px: px[(nx, ny)] = INK
    return px


def png(px, path, scale=SCALE, size=32):
    w = h = size * scale
    rows = []
    for y in range(h):
        row = bytearray([0])
        for x in range(w):
            v = px.get((x // scale, y // scale))
            row += bytes(rgb(v) + (255,)) if v else b"\0\0\0\0"
        rows.append(bytes(row))
    def chunk(t, d): return struct.pack(">I", len(d)) + t + d + struct.pack(">I", zlib.crc32(t + d) & 0xffffffff)
    data = b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", w, h, 8, 6, 0, 0, 0)) + chunk(b"IDAT", zlib.compress(b"".join(rows), 9)) + chunk(b"IEND", b"")
    with open(path, "wb") as f: f.write(data)


def P(job, **o): return (job, o)

CAST = {
    # Queens: one per project.
    "Cleopatra": P("queen", skin="tan", hair="bob_bangs", hair_c="black", hat="cobra", outfit="dress", extra="liner"),
    "Elizabeth I": P("queen", skin="pale", hair="curly", hair_c="red", hat="crown", outfit="ruff+pearls"),
    "Nefertiti": P("queen", skin="brown", hair="bald", hat="nemes", hat_c="#1e40af", outfit="dress", extra="liner"),
    "Snow Queen": P("queen", skin="pale", hair="long", hair_c="platinum", hat="tiara", hat_c="#a5f3fc", hat_c2="#67e8f9", outfit="dress"),
    "Victoria": P("queen", skin="pale", hair="bun", hair_c="dark", hat="crown", outfit="dress"),
    "Queen of Hearts": P("queen", skin="pale", hair="tall", hair_c="black", hat="crown", hat_c2="#dc2626", outfit="ruff", extra="blush"),
    "Boudica": P("queen", skin="light", hair="long", hair_c="red", outfit="armor", extra="paint"),
    "Catherine the Great": P("queen", skin="light", hair="bun", hair_c="white", hat="crown", outfit="dress+pearls"),
    "Titania": P("queen", skin="pale", hair="long", hair_c="pink", hat="flowers", outfit="dress", extra="pointy_ears+blush"),
    "Marie Antoinette": P("queen", skin="pale", hair="tall", hair_c="white", outfit="dress+pearls", extra="blush"),
    "Isabella": P("queen", skin="light", hair="bob", hair_c="auburn", hat="crown", outfit="dress"),
    "Guinevere": P("queen", skin="light", hair="long", hair_c="blond", hat="circlet", hat_c="#f2b33d", outfit="dress"),
    # Captains: famous ones.
    "Picard": P("captain", hair="bald_sides", hair_c="grey", outfit="uniform"),
    "Jack Sparrow": P("captain", skin="tan", hair="braids", hair_c="dark", hat="tricorn", hat_c="#5b3a1e", hat_c2="red", beard="goatee", beard_c="dark", outfit="coat", extra="liner"),
    "Nemo": P("captain", skin="tan", hair="short", hair_c="black", hat="captain", hat_c="#1e3a5f", beard="beard", beard_c="black", outfit="coat"),
    "Kirk": P("captain", hair="short", hair_c="brown", outfit="uniform"),
    "Hook": P("captain", hair="long", hair_c="black", hat="tricorn", hat_c="#991b1b", beard="curly_mustache", beard_c="black", outfit="coat", prop="hook"),
    "Janeway": P("captain", hair="bun", hair_c="auburn", outfit="uniform"),
    "Haddock": P("captain", hair="short", hair_c="black", hat="captain", hat_c="#1e2a44", beard="beard", beard_c="black", outfit="turtleneck"),
    "Ahab": P("captain", skin="tan", hair="short", hair_c="grey", hat="tricorn", hat_c="#27272a", beard="beard", beard_c="grey", outfit="coat"),
    # Shepherds: guides who see one quest through.
    "Gandalf": P("shepherd", hair="long", hair_c="grey", hat="wizard", hat_c="#9ca3af", beard="long_beard", beard_c="grey", outfit="robe", prop="staff"),
    "Yoda": P("shepherd", skin="green", hair="bald_sides", hair_c="white", outfit="robe", extra="big_ears"),
    "Dumbledore": P("shepherd", hair="long", hair_c="white", hat="wizard", hat_c="#7c3aed", beard="long_beard", beard_c="white", glasses="round", outfit="robe"),
    "Mr. Miyagi": P("shepherd", skin="tan", hair="short", hair_c="grey", beard="goatee", beard_c="grey", outfit="robe"),
    "Mary Poppins": P("shepherd", hair="bun", hair_c="dark", hat="bowler", hat_c="#1f1a1c", outfit="coat", prop="umbrella", extra="blush"),
    "Obi-Wan": P("shepherd", hair="short", hair_c="ginger", beard="beard", beard_c="ginger", outfit="robe", prop="lightsaber"),
    "Merlin": P("shepherd", hair="long", hair_c="white", hat="wizard", hat_c="#1d4ed8", beard="long_beard", beard_c="white", outfit="robe"),
    "Morpheus": P("shepherd", skin="dark", hair="bald", glasses="sunglasses", outfit="coat"),
    "Professor X": P("shepherd", hair="bald", outfit="suit"),
    "Uncle Iroh": P("shepherd", skin="tan", hair="topknot", hair_c="grey", beard="beard", beard_c="grey", outfit="robe"),
    "Glinda": P("shepherd", hair="curly", hair_c="blond", hat="crown", hat_c="#e5e7eb", hat_c2="#f9a8d4", outfit="dress", prop="wand", extra="blush"),
    "Fairy Godmother": P("shepherd", hair="short", hair_c="white", hat="hood", hat_c="#60a5fa", outfit="robe", prop="wand", extra="blush"),
    "Alfred": P("shepherd", hair="bald_sides", hair_c="grey", beard="thin_mustache", beard_c="grey", outfit="suit"),
    "Hagrid": P("shepherd", hair="big", hair_c="dark", beard="beard", beard_c="dark", outfit="coat"),
    "Professor Oak": P("shepherd", hair="swoop", hair_c="grey", outfit="labcoat"),
    "Elrond": P("shepherd", hair="long", hair_c="dark", hat="circlet", hat_c="#d4d4d8", outfit="robe", extra="pointy_ears"),
    "Haymitch": P("shepherd", hair="mullet", hair_c="blond", beard="stubble", beard_c="sandy", outfit="coat"),
    "Galadriel": P("shepherd", skin="pale", hair="long", hair_c="blond", hat="circlet", hat_c="#e5e7eb", outfit="dress", extra="pointy_ears"),
    "Leia": P("shepherd", hair="side_buns", hair_c="brown", outfit="robe"),
    "Mentor Mac": P("shepherd", skin="tan", hair="short", hair_c="dark", glasses="square", outfit="cardigan"),
    # Builders: they build things.
    "Bob the Builder": P("builder", hair="short", hair_c="brown", hat="hardhat", hat_c="#facc15", outfit="overalls", prop="wrench"),
    "Wreck-It Ralph": P("builder", skin="tan", hair="spiky", hair_c="auburn", outfit="overalls"),
    "Mario": P("builder", hair="short", hair_c="dark", hat="cap", hat_c="#e5484d", beard="mustache", beard_c="dark", outfit="overalls_red"),
    "Tony Stark": P("builder", hair="swoop", hair_c="dark", beard="goatee", beard_c="dark", outfit="suit", prop="reactor"),
    "Wallace": P("builder", hair="bald_sides", hair_c="ginger", outfit="vest", extra="bignose"),
    "Handy Manny": P("builder", skin="brown", hair="short", hair_c="black", outfit="shirt", prop="wrench"),
    "Luigi": P("builder", hair="short", hair_c="dark", hat="cap", hat_c="#22a35a", beard="mustache", beard_c="dark", outfit="overalls_green"),
    "MacGyver": P("builder", hair="mullet", hair_c="sandy", outfit="jacket", prop="knife"),
    "Rosie the Riveter": P("builder", hair="curly", hair_c="dark", hat="bandana", hat_c="#dc2626", outfit="shirt", extra="blush"),
    "Geppetto": P("builder", hair="bald_sides", hair_c="white", glasses="round", beard="mustache", beard_c="white", outfit="apron"),
    "Emmet": P("builder", hair="short", hair_c="brown", outfit="vest"),
    "Scotty": P("builder", hair="short", hair_c="dark", outfit="uniform"),
    "Q": P("builder", hair="messy", hair_c="dark", glasses="square", outfit="cardigan"),
    "Steve": P("builder", skin="tan", hair="short", hair_c="dark", beard="goatee", beard_c="dark", outfit="shirt", square=True),
    "Hiro": P("builder", skin="tan", hair="spiky", hair_c="black", outfit="hoodie"),
    "Doc Brown": P("builder", hair="wild", hair_c="white", glasses="goggles", outfit="labcoat"),
    "Gru": P("builder", hair="bald", outfit="scarf", extra="bignose"),
    "Tim Taylor": P("builder", hair="short", hair_c="brown", outfit="shirt", prop="hammer"),
    "Ada Lovelace": P("builder", skin="pale", hair="bob", hair_c="dark", outfit="dress+pearls"),
    "Fix-It Felix": P("builder", hair="short", hair_c="brown", hat="cap", hat_c="#2563eb", outfit="overalls", prop="gold_hammer", extra="blush"),
    # QA: they find what's wrong.
    "Sherlock": P("qa", hair="short", hair_c="dark", hat="deerstalker", hat_c="#a08060", outfit="coat", prop="pipe"),
    "Poirot": P("qa", hair="slick", hair_c="black", beard="curly_mustache", beard_c="black", outfit="suit"),
    "Miss Marple": P("qa", skin="pale", hair="curly", hair_c="white", outfit="cardigan+pearls", extra="blush"),
    "Columbo": P("qa", hair="messy", hair_c="dark", outfit="coat", prop="cigar"),
    "Scooby-Doo": P("qa", skin="dog", hair="bald", outfit="collar", extra="dog", mouth_c="#5a2a1a"),
    "Inspector Gadget": P("qa", hair="bald", hat="fedora", hat_c="#6b7280", outfit="coat", extra="bignose"),
    "Nancy Drew": P("qa", hair="bob", hair_c="ginger", outfit="cardigan", prop="magnifier"),
    "Velma": P("qa", hair="bob_bangs", hair_c="brown", glasses="square", outfit="turtleneck"),
    "Watson": P("qa", hair="short", hair_c="sandy", hat="bowler", hat_c="#27272a", beard="mustache", beard_c="sandy", outfit="suit"),
    "Dick Tracy": P("qa", hair="short", hair_c="black", hat="fedora", hat_c="#facc15", outfit="coat", extra="jaw"),
    "Clouseau": P("qa", hair="short", hair_c="dark", hat="fedora", hat_c="#a8a29e", beard="thin_mustache", beard_c="dark", outfit="coat"),
    "Jessica Fletcher": P("qa", hair="curly", hair_c="sandy", glasses="round", outfit="cardigan"),
    "Mulder": P("qa", hair="short", hair_c="dark", outfit="suit"),
    "Batman": P("qa", hair="bald", hat="cowl", hat_c="#27272a", outfit="cape", extra="jaw"),
    "Monk": P("qa", hair="curly", hair_c="dark", outfit="suit"),
    "Veronica Mars": P("qa", hair="long", hair_c="blond", outfit="jacket", prop="camera"),
    # Release: launches.
    "Buzz Lightyear": P("release", hair="bald", hat="hood", hat_c="#7c3aed", outfit="spacesuit", extra="jaw"),
    "Neil Armstrong": P("release", hair="short", hair_c="sandy", hat="helmet", outfit="spacesuit"),
    "Major Tom": P("release", hair="short", hair_c="dark", hat="helmet", outfit="spacesuit"),
    "Ripley": P("release", hair="curly", hair_c="dark", outfit="jacket"),
    "Sally Ride": P("release", hair="curly", hair_c="brown", outfit="spacesuit"),
    "Yuri Gagarin": P("release", hair="short", hair_c="dark", hat="helmet", hat_c2="#dc2626", outfit="spacesuit"),
    "Han Solo": P("release", hair="swoop", hair_c="brown", outfit="vest"),
    "Lando": P("release", skin="brown", hair="short", hair_c="black", beard="mustache", beard_c="black", outfit="cape"),
    "Valentina": P("release", hair="curly", hair_c="brown", hat="helmet", outfit="spacesuit"),
    "Chris Hadfield": P("release", hair="short", hair_c="grey", beard="mustache", beard_c="grey", outfit="spacesuit"),
    "Mae Jemison": P("release", skin="dark", hair="curly", hair_c="black", outfit="spacesuit"),
    "Leeloo": P("release", hair="bob_bangs", hair_c="orange", outfit="shirt"),
    # Monitor: always watching.
    "Heimdall": P("monitor", skin="dark", hair="bald", hat="horned", hat_c="#d4a017", eye_c="#f2b33d", outfit="armor"),
    "Argus": P("monitor", skin="tan", hair="curly", hair_c="dark", outfit="robe", extra="eyes"),
    "Hawkeye": P("monitor", hair="short", hair_c="blond", glasses="visor", outfit="vest"),
    "Nick Fury": P("monitor", skin="dark", hair="bald", glasses="eyepatch", beard="stubble", beard_c="black", outfit="coat"),
    # Mobile testers: tech wizards.
    "Kim Possible": P("mobile", hair="long", hair_c="red", outfit="shirt", prop="phone"),
    "Penny": P("mobile", hair="pigtails", hair_c="blond", outfit="shirt", prop="book", extra="blush"),
    "Felicity": P("mobile", hair="ponytail", hair_c="blond", glasses="square", outfit="dress", prop="laptop"),
    "Garcia": P("mobile", hair="bob", hair_c="blond", hat="flowers", glasses="cateye", outfit="dress"),
    "Benji": P("mobile", hair="short", hair_c="brown", outfit="shirt", prop="laptop"),
    "Chloe O'Brian": P("mobile", hair="bob", hair_c="dark", outfit="jacket", prop="laptop"),
    "Abby Sciuto": P("mobile", skin="pale", hair="pigtails", hair_c="black", outfit="labcoat", extra="choker"),
    "Wade": P("mobile", skin="brown", hair="short", hair_c="black", outfit="shirt", prop="headset"),
    "Shuri": P("mobile", skin="dark", hair="braids", hair_c="black", outfit="shirt", prop="gauntlet"),
    "Data": P("mobile", skin="gold", hair="slick", hair_c="dark", eye_c="#d4a017", outfit="uniform"),
    # Scouts: explorers and scientists.
    "Indiana Jones": P("scout", hair="short", hair_c="brown", hat="fedora", hat_c="#7c5a3a", beard="stubble", beard_c="brown", outfit="jacket", prop="whip"),
    "Lara Croft": P("scout", hair="ponytail", hair_c="brown", outfit="shirt"),
    "Dora": P("scout", skin="tan", hair="bob_bangs", hair_c="dark", outfit="shirt", prop="backpack"),
    "Jane Goodall": P("scout", hair="ponytail", hair_c="sandy", outfit="shirt", prop="binoculars"),
    "Marie Curie": P("scout", skin="pale", hair="bun", hair_c="grey", outfit="dress", prop="flask"),
    "Amelia Earhart": P("scout", hair="curly", hair_c="sandy", hat="aviator", hat_c="#7c5a3a", outfit="jacket"),
    "Darwin": P("scout", hair="bald_sides", hair_c="white", beard="long_beard", beard_c="white", outfit="suit"),
    "Jacques Cousteau": P("scout", hair="short", hair_c="grey", hat="beanie", hat_c="#dc2626", outfit="turtleneck"),
    "Nathan Drake": P("scout", hair="swoop", hair_c="brown", beard="stubble", beard_c="brown", outfit="shirt"),
    "Steve Irwin": P("scout", hair="short", hair_c="blond", outfit="shirt"),
    "Galileo": P("scout", hair="bald_sides", hair_c="grey", beard="beard", beard_c="grey", outfit="robe", prop="telescope"),
    "Hermione": P("scout", hair="big", hair_c="brown", outfit="robe", prop="wand"),
}


# ── creatures' eyes: a 2x2 dot (with a shine), taller when waiting, a line when off
def eye(c, x, y, state, colour="#1d1a22", w=2):
    if state == "off": c.put(rect(x, y + 1, x + w - 1, y + 1), colour); return
    tall = 3 if state == "waiting" else 2
    c.put(rect(x, y - (tall - 2), x + w - 1, y + 1), colour); c.put({(x, y - (tall - 2))}, "#ffffff")

def eyes(c, state, colour="#1d1a22", y=15, lx=12, rx=18): eye(c, lx, y, state, colour); eye(c, rx, y, state, colour)


# ── robots: the default for any bot without a character, in its job's colour (6 designs)
ROBOTS = ["classic", "cyclops", "tv", "capsule", "boxy", "droid"]
LED = "#67e8f9"

def robot(kind, d, state, crown=None):
    c, head = Canvas(), light(d, .3)
    metal = "#9ca3af"
    lit = LED if state != "off" else "#334155"
    c.shade(set(TORSO), d, depth=2)
    c.put(rect(12, 26, 19, 30), dark(d, .4)); c.put({(13, 27)}, "#f87171"); c.put({(15, 27)}, "#fde047"); c.put({(17, 27)}, "#4ade80")
    c.shade(rect(13, 20, 18, 23), metal, hi=False)
    tall = 3 if state == "waiting" else 2
    if kind == "classic":
        c.shade(rect(7, 12, 8, 16) | rect(23, 12, 24, 16), metal); c.shade(rect(9, 8, 22, 20), head)
        c.put(rect(16, 4, 16, 7), metal); c.put(ell(16.5, 3.5, 1.6, 1.6), "#f87171")
        c.put(rect(11, 12, 20, 15), INK); c.put(rect(13, 16 - tall, 14, 14) | rect(17, 16 - tall, 18, 14), lit)
        c.put(rect(13, 17, 18, 18), dark(head, .35)); c.put({(14, 17), (16, 17), (18, 18), (13, 18), (15, 18), (17, 18)} & rect(13, 17, 18, 18), dark(head, .55))
    elif kind == "cyclops":
        c.shade(ell(16, 14, 8, 7.5), head); c.put(rect(8, 17, 23, 17) & ell(16, 14, 8, 7.5), dark(d, .2))
        c.put(rect(11, 5, 11, 7) | rect(20, 5, 20, 7), metal); c.put({(11, 4), (20, 4)}, "#f87171")
        r = 3.4 if state == "waiting" else 3
        c.put(ell(16, 13, r, r), "#f4f1ea" if state != "off" else "#64748b")
        if state != "off": c.put(ell(16, 13, 1.6, 1.6), INK); c.put({(15, 12)}, "#ffffff")
        else: c.put(rect(13, 13, 18, 13), INK)
    elif kind == "tv":
        c.put({(12, 7), (11, 6), (10, 5), (9, 4), (19, 7), (20, 6), (21, 5), (22, 4)}, metal)
        c.shade(rect(7, 8, 24, 20), "#6b7280"); scr = dark(d, .55); c.put(rect(9, 10, 20, 18), scr); c.put(rect(22, 11, 22, 12) | rect(22, 15, 22, 16), "#f2b33d")
        g = light(d, .45) if state != "off" else "#334155"
        if state == "off": c.put(rect(11, 14, 18, 14), g)
        else:
            c.put(rect(12, 14 - tall, 12, 13) | rect(17, 14 - tall, 17, 13), g)
            c.put({(11, 15), (12, 16), (13, 16), (14, 16), (15, 16), (16, 16), (17, 16), (18, 15)} if state == "working" else ell(14.5, 16, 1.5, 1.2), g)
        c.put({(10, 10), (11, 10), (10, 11)}, light(scr, .2))
    elif kind == "capsule":
        c.shade(ell(9, 14, 1.8, 2.6) | ell(23, 14, 1.8, 2.6), metal); c.shade(ell(16, 13, 6.5, 8.5), head)
        c.put(rect(15, 2, 16, 4), metal)
        eyes(c, state, INK, 13, 12, 18); c.put({(11, 17), (20, 17)}, "#f9a8d4")
        c.put(rect(14, 18, 17, 18) if state != "waiting" else rect(15, 18, 16, 19), dark(head, .5))
    elif kind == "boxy":
        c.shade(rect(3, 11, 5, 17) | rect(26, 11, 28, 17), dark(d, .2)); c.shade(rect(6, 9, 25, 19), head)
        c.put(rect(24, 4, 24, 8), metal); c.put(ell(24.5, 3.5, 1.4, 1.4), "#fde047")
        ey = "#fde047" if state != "off" else "#334155"
        c.put(rect(9, 15 - tall, 12, 14) | rect(19, 15 - tall, 22, 14), ey)
        c.put(rect(11, 16, 20, 17), INK); c.put({(12, 16), (14, 16), (16, 16), (18, 16)}, "#f4f1ea")
    elif kind == "droid":
        dome = {(x, y) for (x, y) in ell(16, 16, 9, 9) if y <= 16}
        c.shade(dome, "#e5e7eb"); c.put(rect(7, 15, 24, 16) & dome, d); c.put(rect(9, 11, 12, 12) | rect(20, 11, 22, 12), dark(d, .1))
        c.put(ell(16, 11, 2.4, 2.4), INK); c.put({(15, 10)}, lit if state != "off" else "#334155"); c.put({(17, 12)}, "#f87171" if state != "off" else "#334155")
        c.shade(rect(9, 17, 22, 20), "#d4d4d8")
    if crown is not None: draw_crown(c, crown)
    return finish(c.px, state)


# ── the library: other looks to pick for any bot (pixel/custom.json: "Name": "animal:cat")
def body(c, colour, belly=None):
    c.shade(set(TORSO), colour, depth=2)
    if belly: c.shade(ell(16, 30, 5.5, 5) & TORSO, belly)

def animal(kind, state, crown=None):
    c = Canvas()
    if kind == "cat":
        f = "#f59e0b"; body(c, f, "#fde68a")
        c.shade(tri(8, 12, 14, 9, 9, 3) | tri(24, 12, 18, 9, 23, 3), f); c.put(tri(9.5, 10, 12.5, 9, 10, 6) | tri(22.5, 10, 19.5, 9, 22, 6), "#f9a8d4")
        c.shade(ell(16, 15.5, 7.5, 6.8), f); c.put({(13, 9), (16, 9), (19, 9), (16, 10)}, dark(f, .25))
        eyes(c, state, "#16a34a" if state != "off" else INK); c.put({(15, 18), (16, 18)}, "#f472b6"); c.put({(14, 19), (17, 19)}, dark(f, .5))
        c.put(rect(5, 17, 9, 17) | rect(22, 17, 26, 17) | {(6, 19), (7, 19), (24, 19), (25, 19)}, "#f4f1ea")
    elif kind == "dog":
        f = "#c08a50"; body(c, f, "#f1d5ad")
        c.shade(ell(16, 15, 7, 7), f); c.shade(ell(8, 15, 2.6, 5.5) | ell(24, 15, 2.6, 5.5), dark(f, .35))
        c.shade(ell(16, 19, 4, 2.6), "#f1d5ad"); c.put(rect(15, 17, 17, 18), INK); eyes(c, state, INK, 14)
        c.put({(16, 21), (16, 22)}, "#f472b6") if state == "working" else None
    elif kind == "fox":
        f = "#ea580c"; body(c, f, "#f4f1ea")
        c.shade(tri(7, 13, 13, 9, 8, 2) | tri(25, 13, 19, 9, 24, 2), f); c.put(tri(8.5, 10, 11.5, 9, 9, 5) | tri(23.5, 10, 20.5, 9, 23, 5), INK)
        c.shade(ell(16, 15, 7.5, 6.5), f); c.shade(tri(8, 15, 16, 15, 16, 22) | tri(24, 15, 16, 15, 16, 22), "#f4f1ea")
        eyes(c, state, INK, 14); c.put(rect(15, 19, 16, 20), INK)
    elif kind == "owl":
        f = "#8b5e3c"; c.shade(ell(16, 18, 11, 13) & rect(0, 4, 31, 31), f); c.shade(ell(16, 26, 6, 6), "#e7c9a0")
        c.shade(tri(6, 9, 10, 7, 6, 3) | tri(26, 9, 22, 7, 26, 3), dark(f, .2))
        c.put(ell(12, 14, 3.4, 3.4) | ell(20, 14, 3.4, 3.4), "#f4f1ea"); c.put(ell(12, 14, 2, 2) | ell(20, 14, 2, 2), "#f59e0b")
        if state == "off": c.put(rect(9, 14, 14, 14) | rect(18, 14, 23, 14), INK)
        else: c.put(rect(11, 13, 12, 14) | rect(19, 13, 20, 14), INK); c.put({(11, 13), (19, 13)}, "#ffffff")
        c.put(tri(14.5, 17, 17.5, 17, 16, 21), "#f59e0b")
    elif kind == "frog":
        f = "#4ade80"; body(c, f, "#bbf7d0")
        c.shade(ell(16, 17, 10, 6.5), f); c.shade(ell(11, 11, 3.6, 3.6) | ell(21, 11, 3.6, 3.6), f)
        c.put(ell(11, 11, 2.4, 2.4) | ell(21, 11, 2.4, 2.4), "#f4f1ea"); eye(c, 10, 10, state); eye(c, 20, 10, state)
        c.put({(9, 19), (10, 20)} | rect(11, 20, 20, 20) | {(21, 20), (22, 19)}, dark(f, .55)); c.put({(8, 17), (23, 17)}, "#f9a8d4")
    elif kind == "bear":
        f = "#92400e"; body(c, f, "#d6a86a")
        c.shade(ell(9.5, 9, 3, 3) | ell(22.5, 9, 3, 3), f); c.put({(9, 9), (22, 9)}, "#d6a86a")
        c.shade(ell(16, 15.5, 7.5, 7), f); c.shade(ell(16, 18.5, 3.6, 2.6), "#d6a86a"); c.put(rect(15, 17, 16, 17), INK); eyes(c, state, INK, 14)
    elif kind == "panda":
        body(c, "#27272a")
        c.shade(ell(9.5, 9, 3, 3) | ell(22.5, 9, 3, 3), "#27272a"); c.shade(ell(16, 15.5, 7.5, 7), "#f4f1ea")
        c.put(ell(12.5, 15, 2.4, 2.8) | ell(19.5, 15, 2.4, 2.8), "#27272a"); eyes(c, state, "#f4f1ea" if state != "off" else "#9ca3af", 14)
        c.put(rect(15, 18, 16, 18), INK); c.put({(15, 20), (16, 20)}, "#8a3b3b")
    elif kind == "penguin":
        c.shade(set(TORSO) | ell(16, 15, 8, 8), "#1f2937"); c.shade(ell(16, 17, 5.5, 6.5) | ell(16, 29, 7, 5), "#f4f1ea")
        eyes(c, state, INK, 14); c.put(tri(14, 18, 18, 18, 16, 21), "#f59e0b")
        c.put({(11, 18), (20, 18)}, "#f9a8d4")
    elif kind == "bunny":
        f = "#e5e7eb"; body(c, f)
        c.shade(ell(12, 5, 2.2, 5.5) | ell(20, 5, 2.2, 5.5), f); c.put(ell(12, 5, 1, 3.8) | ell(20, 5, 1, 3.8), "#f9a8d4")
        c.shade(ell(16, 15.5, 7, 6.8), f); eyes(c, state, INK, 14); c.put({(15, 18), (16, 18)}, "#f472b6"); c.put({(15, 20), (16, 20)}, "#ffffff")
        c.put({(11, 18), (20, 18)}, "#fbcfe8")
    elif kind == "duck":
        f = "#facc15"; body(c, f)
        c.shade(ell(16, 14, 7.5, 7.5), f); c.put({(15, 6), (16, 5), (17, 6)}, f); eyes(c, state, INK, 13)
        c.shade(ell(16, 18.5, 4.6, 2.2), "#f97316"); c.put(rect(13, 18, 18, 18), "#ea580c")
    if crown is not None: draw_crown(c, crown)
    return finish(c.px, state)

def monster(kind, state):
    c = Canvas()
    if kind == "slime":
        f = "#22c55e"; c.shade(ell(16, 22, 12, 9.5) | tri(11, 15, 21, 15, 16, 5), f); c.put({(10, 16), (11, 15), (12, 15)}, light(f, .5))
        eyes(c, state, INK, 19, 12, 18); c.put(rect(14, 24, 17, 24) if state != "waiting" else ell(16, 24.5, 1.3, 1.3), dark(f, .55))
    elif kind == "ghost":
        f = "#e5e7eb"; g = ell(16, 13, 9, 9) | rect(7, 13, 24, 27)
        for x in range(7, 25):
            if (x // 3) % 2: g -= {(x, 27), (x, 26)}
        c.shade(g, f); c.put(ell(12.5, 14, 1.6, 2.4) | ell(19.5, 14, 1.6, 2.4), INK) if state != "off" else c.put(rect(11, 14, 14, 14) | rect(18, 14, 21, 14), INK)
        if state == "waiting": c.put(ell(16, 20, 2, 2.2), INK)
        else: c.put({(15, 19), (16, 19)}, INK)
        c.put({(10, 17), (21, 17)}, "#fbcfe8")
    elif kind == "alien":
        f = "#86efac"; c.shade(set(TORSO), "#cbd5e1", depth=2); c.put(rect(13, 26, 18, 28), "#a855f7")
        c.put(rect(10, 2, 10, 6) | rect(21, 2, 21, 6), f); c.put({(10, 1), (21, 1)}, "#f472b6")
        c.shade(ell(16, 13, 9, 8) | ell(16, 19, 4, 3.5), f)
        if state == "off": c.put(rect(10, 14, 14, 14) | rect(17, 14, 21, 14), INK)
        else: c.put(tri(9, 12, 15, 13, 13, 17) | tri(22, 12, 16, 13, 18, 17), INK); c.put({(11, 13), (20, 13)}, "#ffffff")
        c.put({(15, 20), (16, 20)}, dark(f, .5))
    elif kind == "mushroom":
        c.shade(ell(16, 19, 6, 7) | rect(11, 20, 20, 31), "#f1e4c8"); c.shade({(x, y) for (x, y) in ell(16, 11, 12, 8.5) if y <= 13}, "#dc2626")
        c.put(ell(10, 8, 1.8, 1.6) | ell(17, 5, 2, 1.6) | ell(22, 9, 1.6, 1.6) | ell(13, 12, 1.3, 1.1), "#f4f1ea")
        eyes(c, state, INK, 17, 13, 17); c.put({(14, 21), (17, 21), (15, 22), (16, 22)}, "#8a3b3b"); c.put({(12, 20), (19, 20)}, "#f9a8d4")
    elif kind == "octopus":
        f = "#c084fc"; c.shade(ell(16, 12, 9, 9), f)
        for i, tx in enumerate((8, 11, 14, 17, 20, 23)):
            c.shade(rect(tx, 18, tx + 1, 28 - (i % 2) * 2) | {(tx + (1 if i % 2 else -1), 29 - (i % 2) * 2)}, f)
        eyes(c, state, INK, 12); c.put({(12, 9), (14, 8), (19, 7)}, light(f, .35)); c.put({(15, 16), (16, 16)}, dark(f, .5))
    elif kind == "dragon":
        f = "#16a34a"; body(c, f, "#fde68a")
        c.shade(tri(9, 10, 12, 9, 7, 2) | tri(23, 10, 20, 9, 25, 2), "#f4f1ea")
        c.shade(ell(16, 14, 7.5, 6.5) | ell(16, 19, 5.5, 3.5), f); c.put({(14, 19), (17, 19)}, INK)
        eyes(c, state, "#facc15" if state != "off" else INK, 13); c.put({(13, 21), (14, 22), (17, 22), (18, 21)}, "#f4f1ea")
        c.put({(16, 7), (15, 8), (17, 8)}, "#f97316")
    elif kind == "fuzzy":
        f = "#60a5fa"; g = ell(16, 17, 11, 12)
        c.shade(g, f); c.put({p for p in g if (p[0] * 7 + p[1] * 3) % 11 == 0}, "#a855f7")
        c.shade(tri(9, 8, 12, 7, 8, 1) | tri(23, 8, 20, 7, 24, 1), "#f4f1ea")
        eyes(c, state, INK, 13); c.put(rect(11, 19, 20, 21), INK); c.put({(12, 19), (14, 19), (17, 19), (19, 19)}, "#f4f1ea")
    elif kind == "cyclops":
        f = "#a855f7"; body(c, dark(f, .1))
        c.shade(ell(16, 14, 9, 9), f); c.shade(tri(8, 8, 11, 6, 7, 1) | tri(24, 8, 21, 6, 25, 1), "#f4f1ea")
        r = 3.6 if state == "waiting" else 3.2
        c.put(ell(16, 12, r, r), "#f4f1ea" if state != "off" else "#64748b")
        if state != "off": c.put(ell(16, 12, 1.6, 1.6), INK); c.put({(15, 11)}, "#ffffff")
        c.put(rect(12, 18, 19, 19), INK); c.put({(13, 18), (18, 18)}, "#f4f1ea")
    elif kind == "pumpkin":
        f = "#f97316"; c.shade(ell(16, 17, 12, 10), f); c.put(rect(11, 8, 11, 26) & ell(16, 17, 12, 10), dark(f, .2)); c.put(rect(20, 8, 20, 26) & ell(16, 17, 12, 10), dark(f, .2))
        c.shade(rect(15, 3, 17, 7), "#15803d")
        glow = "#fde047" if state != "off" else "#334155"
        c.put(tri(9, 16, 14, 16, 11.5, 11) | tri(17, 16, 22, 16, 19.5, 11), glow)
        c.put({(9, 20), (10, 21), (11, 22), (12, 21), (13, 22), (14, 21), (15, 22), (16, 21), (17, 22), (18, 21), (19, 22), (20, 21), (21, 22), (22, 20)}, glow)
    return finish(c.px, state)

# People: the bust builder with outfits in colours of their own.
PEOPLE = {
    "knight": P("#64748b", hair="bald", hat="knight", hat_c="#cbd5e1", outfit="armor"),
    "ninja": P("#27272a", hair="bald", hat="ninja", hat_c="#27272a", outfit="shirt"),
    "viking": P("#7c5a3a", hair="long", hair_c="ginger", hat="horned", hat_c="#9ca3af", beard="beard", beard_c="ginger", outfit="armor"),
    "chef": P("#f4f1ea", hair="short", hair_c="dark", hat="chef", beard="curly_mustache", beard_c="dark", outfit="labcoat"),
    "punk": P("#27272a", hair="mohawk", hair_c="#ec4899", outfit="jacket", extra="piercing"),
    "cowboy": P("#b45309", hair="short", hair_c="brown", hat="cowboy", hat_c="#92400e", beard="stubble", beard_c="brown", outfit="vest"),
    "astronaut": P("#2563eb", hair="short", hair_c="dark", hat="helmet", outfit="spacesuit"),
    "detective": P("#78716c", hair="short", hair_c="dark", hat="deerstalker", hat_c="#a08060", outfit="coat", prop="magnifier"),
    "pirate": P("#991b1b", hair="long", hair_c="black", hat="tricorn", hat_c="#27272a", glasses="eyepatch", beard="beard", beard_c="black", outfit="coat"),
    "wizard": P("#4338ca", hair="long", hair_c="grey", hat="wizard", hat_c="#4338ca", beard="long_beard", beard_c="grey", outfit="robe", prop="staff"),
    "scientist": P("#0891b2", hair="wild", hair_c="white", glasses="goggles", outfit="labcoat", prop="flask"),
    "princess": P("#ec4899", hair="long", hair_c="blond", hat="tiara", hat_c="#e5e7eb", outfit="dress", extra="blush"),
    "king": P("#b91c1c", hair="short", hair_c="brown", hat="crown", hat_c="#f2b33d", beard="beard", beard_c="brown", outfit="robe"),
    "vampire": P("#7f1d1d", skin="pale", hair="slick", hair_c="black", outfit="cape+suit", extra="fangs"),
    "hacker": P("#16a34a", hair="messy", hair_c="dark", outfit="hoodie", glasses="square", prop="laptop"),
    "gamer": P("#7c3aed", hair="spiky", hair_c="#22d3ee", outfit="hoodie", prop="headset"),
}

# ── queens: what a queen's chat can pick (the cast queens, and queen styles)
def draw_crown(c, y, colour="#f2b33d", gem="#dc2626"):
    """A small crown sitting with its band at row y+4."""
    band = rect(10, y + 3, 21, y + 4)
    pts = tri(10, y + 4, 13, y + 4, 11.5, y - 1) | tri(14.5, y + 4, 17.5, y + 4, 16, y - 2) | tri(18, y + 4, 21, y + 4, 19.5, y - 1)
    c.shade(band | pts, colour); c.put({(13, y + 3), (18, y + 3)}, gem); c.put({(16, y + 3)}, "#3b82f6")

def queen_icon(kind, state):
    c = Canvas()
    if kind == "crown":
        g = "#f2b33d"
        base = rect(6, 20, 25, 25); pts = tri(6, 21, 11, 21, 6, 7) | tri(10, 21, 22, 21, 16, 4) | tri(21, 21, 26, 21, 26, 7)
        c.shade(base | pts, g); c.put(rect(6, 26, 25, 27), dark(g, .25))
        c.put(ell(16, 23, 1.6, 1.6), "#dc2626"); c.put(ell(10, 23, 1.2, 1.2) | ell(22, 23, 1.2, 1.2), "#3b82f6")
        c.put(ell(6.5, 6.5, 1.5, 1.5) | ell(16.5, 3.5, 1.5, 1.5) | ell(25.5, 6.5, 1.5, 1.5), "#f4f1ea")
        eyes(c, state, INK, 15, 12, 18)
    elif kind == "heart":
        r = "#e11d48"; h = ell(11, 14, 6, 6) | ell(21, 14, 6, 6) | tri(5, 15, 27, 15, 16, 29)
        c.shade(h, r); c.put({(8, 11), (9, 10), (10, 10)}, light(r, .5)); eyes(c, state, INK, 16, 12, 18)
        c.put({(15, 21), (16, 21)} if state != "waiting" else ell(16, 21.5, 1.2, 1.4), dark(r, .5)); draw_crown(c, 4)
    elif kind == "bee":  # the Hive's own
        y, k = "#f5c542", "#1f1a1c"
        c.put(ell(8, 15, 5, 3.5) | ell(24, 15, 5, 3.5), "#dbeafe")
        b = ell(16, 20, 8.5, 9); c.shade(b, y); c.put({p for p in b if p[1] in (21, 22, 26, 27)}, k)
        c.shade(ell(16, 12, 6, 5.5), y); eyes(c, state, k, 12, 13, 17); c.put({(12, 15), (19, 15)}, "#f9a8d4")
        c.put({(13, 5), (12, 4), (19, 5), (20, 4)}, k); draw_crown(c, 3)
    elif kind == "chess":
        w = "#f4f1ea"; c.shade(rect(8, 27, 23, 30) | rect(10, 25, 21, 26), w); c.shade(tri(10, 25, 22, 25, 16, 12) | rect(13, 14, 18, 25), w)
        c.shade(ell(16, 11, 4.5, 3.5), w); c.put({(11, 7), (14, 6), (16, 5), (18, 6), (21, 7)}, w); c.put(ell(16, 4, 1.4, 1.4), "#f2b33d")
        c.put(rect(11, 16, 20, 16) | rect(10, 24, 21, 24), dark(w, .25)); eyes(c, state, INK, 10, 13, 17)
    elif kind == "card":  # the queen of hearts card: hearts in the corners, a crowned heart in the middle
        card = rect(7, 2, 24, 29) - {(7, 2), (24, 2), (7, 29), (24, 29)}
        c.shade(card, "#f4f1ea", hi=False); q = "#dc2626"
        small = lambda x, y: {(x, y), (x + 2, y)} | rect(x, y + 1, x + 2, y + 1) | {(x + 1, y + 2)}
        c.put(small(9, 4) | small(20, 25), q)
        c.put(ell(14, 17, 3, 3) | ell(18, 17, 3, 3) | tri(11, 18, 21, 18, 16, 25), q); draw_crown(c, 9)
    elif kind == "jewel":
        g = "#a855f7"; c.shade(tri(6, 14, 26, 14, 16, 28) | rect(9, 10, 22, 14) - {(9, 10), (22, 10)}, g)
        c.put(tri(9, 14, 14, 14, 16, 26) | rect(12, 10, 15, 13), light(g, .35)); eyes(c, state, INK, 16, 13, 17); draw_crown(c, 2)
    elif kind in ("robot", "cat"):
        return robot("capsule", "#f2b33d", state, crown=0) if kind == "robot" else animal("cat", state, crown=1)
    return finish(c.px, state)

QUEEN_PEOPLE = {
    "royal": P("#7c3aed", hair="long", hair_c="brown", hat="crown", outfit="robe+pearls", extra="blush"),
    "ice": P("#67e8f9", skin="pale", hair="long", hair_c="platinum", hat="tiara", hat_c="#a5f3fc", hat_c2="#67e8f9", outfit="dress"),
    "dark": P("#3b0764", skin="pale", hair="long", hair_c="black", hat="crown", hat_c="#52525b", hat_c2="#a855f7", outfit="cape+dress", extra="liner"),
    "pharaoh": P("#d4a017", skin="tan", hair="bald", hat="nemes", hat_c="#1e40af", outfit="dress+pearls", extra="liner"),
    "fairy": P("#f9a8d4", skin="pale", hair="long", hair_c="#c4b5fd", hat="flowers", outfit="dress", extra="pointy_ears+blush"),
    "warrior": P("#9ca3af", hair="long", hair_c="red", hat="circlet", hat_c="#f2b33d", outfit="armor", extra="paint"),
}
QUEENS = {f"queen:{k}": (lambda st, d, k=k: queen_icon(k, st)) for k in ("crown", "heart", "bee", "chess", "card", "jewel", "robot", "cat")}
QUEENS.update({f"queen:{k}": (lambda st, d, k=k: draw(k, QUEEN_PEOPLE[k], st)) for k in QUEEN_PEOPLE})


LIBRARY = {f"robot:{k}": (lambda st, d, k=k: robot(k, d or "#94a3b8", st)) for k in ROBOTS}
LIBRARY.update({f"animal:{k}": (lambda st, d, k=k: animal(k, st)) for k in ("cat", "dog", "fox", "owl", "frog", "bear", "panda", "penguin", "bunny", "duck")})
LIBRARY.update({f"monster:{k}": (lambda st, d, k=k: monster(k, st)) for k in ("slime", "ghost", "alien", "mushroom", "octopus", "dragon", "fuzzy", "cyclops", "pumpkin")})
LIBRARY.update({f"people:{k}": (lambda st, d, k=k: draw(k, PEOPLE[k], st)) for k in PEOPLE})
LIBRARY.update(QUEENS)
# (The cast's queens, so a queen can wear another's look.)
LIBRARY.update({f"queen:{slug(n)}": (lambda st, d, n=n: draw(n, CAST[n], st)) for n in CAST if CAST[n][0] == "queen"})


# ── your own looks: pixel/custom.json and pixel/custom/<slug>.png
# custom.json maps a name to a library icon ("Yoda": "animal:frog"), or to bust parts that change its
# look ("Mario": {"hat_c": "#2563eb"}; a new name needs a "job" too: {"job": "builder", "hair": "afro"}).
# A PNG at custom/<slug>.png wins over both: any size, drawn as-is (its waiting and off made from it).
def job_of(name):
    return CAST[name][0] if name in CAST else None

def custom_png(src, name):
    from PIL import Image
    im = Image.open(src).convert("RGBA").resize((128, 128), Image.LANCZOS)
    im.save(os.path.join(HERE, f"{slug(name)}-working.png"))
    grey = im.convert("LA").convert("RGBA")
    grey = Image.merge("RGBA", [b.point(lambda v: v * .55 + 20) if i < 3 else b for i, b in enumerate(grey.split())])
    grey.save(os.path.join(HERE, f"{slug(name)}-off.png"))
    wait = im.copy(); badge = {}
    finish(badge, "waiting")  # the "!" bubble alone, at 4x
    for (x, y), v in badge.items():
        for dx in range(4):
            for dy in range(4): wait.putpixel((x * 4 + dx, y * 4 + dy), rgb(v) + (255,))
    wait.save(os.path.join(HERE, f"{slug(name)}-waiting.png"))


# ── a tiny 3x5 font for the gallery's labels
FONT = {c: g for c, g in zip("abcdefghijklmnopqrstuvwxyz0123456789:-",
    ["010101111101101", "110101110101110", "011100100100011", "110101101101110", "111100110100111", "111100110100100",
     "011100101101011", "101101111101101", "111010010010111", "001001001101010", "101101110101101", "100100100100111",
     "101111111101101", "110101101101101", "010101101101010", "110101110100100", "010101101110011", "110101110101101",
     "011100010001110", "111010010010010", "101101101101111", "101101101101010", "101101111111101", "101101010101101",
     "101101010010010", "111001010100111", "111101101101111", "010110010010111", "110001010100111", "110001010001110",
     "101101111001001", "111100110001110", "011100110101010", "111001010010010", "010101010101010", "010101011001110",
     "000010000010000", "000000111000000"])}

def label(sheet, text, ox, oy, colour="#d4d4d8"):
    for i, ch in enumerate(text.lower()[:16]):
        g = FONT.get(ch)
        if not g: continue
        for k, bit in enumerate(g):
            if bit == "1": sheet[(ox + i * 4 + k % 3, oy + k // 3)] = colour

def sheet_png(px, path, W, H, scale=3, bg="#2a2d35"):
    out = []
    for y in range(H * scale):
        row = bytearray([0])
        for x in range(W * scale):
            v = px.get((x // scale, y // scale)); row += bytes(rgb(v or bg) + (255,))
        out.append(bytes(row))
    def chunk(t, d): return struct.pack(">I", len(d)) + t + d + struct.pack(">I", zlib.crc32(t + d) & 0xffffffff)
    with open(path, "wb") as f:
        f.write(b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", W * scale, H * scale, 8, 6, 0, 0, 0)) + chunk(b"IDAT", zlib.compress(b"".join(out), 9)) + chunk(b"IEND", b""))




if __name__ == "__main__":
    os.makedirs(os.path.join(HERE, "bot"), exist_ok=True); os.makedirs(os.path.join(HERE, "lib"), exist_ok=True)
    try: custom = json.load(open(os.path.join(HERE, "custom.json")))
    except FileNotFoundError: custom = {}
    cast = dict(CAST)
    looks = {}  # name -> a library id it uses
    for name, v in custom.items():
        if name.startswith("_"): continue  # notes
        if isinstance(v, str) and v in LIBRARY: looks[name] = v; cast.pop(name, None)
        elif isinstance(v, dict):
            base = cast.get(name, (v.get("job", "assistant"), {}))
            cast[name] = (v.get("job", base[0]), {**base[1], **{k: x for k, x in v.items() if k != "job"}})
        else: print(f"custom.json: {name}: not a library id or a set of parts, skipped")
    names = []
    for name, spec in cast.items():
        for state in ("working", "waiting", "off"): png(draw(name, spec, state), os.path.join(HERE, f"{slug(name)}-{state}.png"))
        names.append(name)
    for name, lid in looks.items():
        job = (custom.get(name) if isinstance(custom.get(name), dict) else {}).get("job") or job_of(name)
        for state in ("working", "waiting", "off"): png(LIBRARY[lid](state, JOB.get(job)), os.path.join(HERE, f"{slug(name)}-{state}.png"))
        names.append(name)
    cdir = os.path.join(HERE, "custom")
    for f in sorted(os.listdir(cdir)) if os.path.isdir(cdir) else []:
        if not f.lower().endswith(".png"): continue
        stem = f[:-4]; name = next((n for n in list(cast) + list(looks) + list(custom) if slug(n) == stem), stem)
        custom_png(os.path.join(cdir, f), name)
        if name not in names: names.append(name)
    # The default for everyone else: a robot in the bot's job colour (or steel, for no job).
    for job, d in list(JOB.items()) + [("none", "#94a3b8")]:
        for i, k in enumerate(ROBOTS):
            for state in ("working", "waiting", "off"): png(robot(k, d, state), os.path.join(HERE, "bot", f"{job}-{i}-{state}.png"))
    for lid, fn in LIBRARY.items():
        for state in ("working", "waiting", "off"): png(fn(state, None), os.path.join(HERE, "lib", f"{lid.replace(':', '-')}-{state}.png"))
    with open(os.path.join(HERE, "..", "pixel-names.js"), "w") as f:
        f.write("// Generated by pixel/build.py: who has a look of their own in pixel/ (everyone else is a robot\n")
        f.write("// from pixel/bot/<job>-<n>-<state>.png), and how many robot designs there are.\n")
        f.write("export const PIXEL_NAMES = " + json.dumps(names) + ";\n")
        f.write(f"export const ROBOT_KINDS = {len(ROBOTS)};\n")
        f.write("// Every library icon's id (pixel/lib/<group>-<name>-<state>.png): what a chat's face can be set to.\n")
        f.write("export const LIBRARY_IDS = " + json.dumps(list(LIBRARY)) + ";\n")
    if len(sys.argv) > 1:  # the gallery: every library icon with its id, then the robots per job, then the cast
        out, gap, per = {}, 8, 9
        cell_w, cell_h = 74, 46
        y = 0
        def put(px, ox, oy):
            for (x, yy), v in px.items(): out[(ox + x, oy + yy)] = v
        ids = list(LIBRARY)
        for i, lid in enumerate(ids):
            ox, oy = (i % per) * cell_w + 16, (i // per) * cell_h + 4
            put(LIBRARY[lid]("working", None), ox, oy); label(out, lid, ox - 16, oy + 36)
        y = ((len(ids) - 1) // per + 1) * cell_h + 8
        for j, (job, d) in enumerate(list(JOB.items()) + [("none", "#94a3b8")]):
            label(out, job, 4, y + j * 36 + 14)
            for i, k in enumerate(ROBOTS): put(robot(k, d, "working"), 52 + i * 36, y + j * 36)
            for i, st in enumerate(("waiting", "off")): put(robot(ROBOTS[j % len(ROBOTS)], d, st), 52 + (len(ROBOTS) + i) * 36 + 12, y + j * 36)
        y += (len(JOB) + 1) * 36 + 8
        for i, n in enumerate(names[:len(CAST)]):
            ox, oy = (i % 18) * 36, y + (i // 18) * 36
            spec = cast.get(n)
            put(draw(n, spec, "working") if spec else LIBRARY[looks[n]]("working", JOB.get(job_of(n))), ox, oy)
        H = y + ((len(CAST) - 1) // 18 + 1) * 36
        sheet_png(out, sys.argv[1], max(per * cell_w, 18 * 36), H)
    print(f"{len(names)} characters, {len(LIBRARY)} library icons, {len(ROBOTS) * (len(JOB) + 1)} robots")
