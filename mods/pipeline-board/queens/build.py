# The queens: names, crowns and colours. bees/build.py draws them (as crowned bees) into this folder;
# running this file instead writes the older portrait style. Each queen is a crown (rows 0-3) over a face and hair style (rows 4-15).
# Slug: the name lowercased, non-alphanumerics as "-" (e.g. "Elizabeth I" -> elizabeth-i).
import os, re

HERE = os.path.dirname(os.path.abspath(__file__))
BASE = {"K": "#16181d", "E": "#1b1b1f", "W": "#f4f1ea", "C": "#f2b33d", "c": "#c98a1b"}

CROWNS = {
    "spikes":   ["....C.C..C.C....", "....CCCCCCCC....", "....CJCCCCJC....", "...KCCCCCCCCK..."],
    "uraeus":   ["................", ".......CC.......", ".......JC.......", "...KCCCCCCCCK..."],
    "tall":     ["....KBBBBBBK....", "....KBBBBBBK....", "....KBCCCCBK....", "...KBBBBBBBBK..."],
    "tiara":    ["................", "................", ".......CC.......", "....KCCJJCCK...."],
    "wild":     ["..H..H...H..H...", "...H.HH.HH.H....", "..HHHHHHHHHH....", "...KHHHHHHHHK..."],
    "imperial": [".......CC.......", "......CJJC......", ".....CWWWWC.....", "...KCJCJCJCCK..."],
    "pouf":     [".....HHHHHH.....", "....HHHHHhHH....", "....HHhHHHHH....", "...KHHHHHHHHK..."],
    "heart":    ["....C.C..C.C....", "....CCCCCCCC....", "....CCCRRCCC....", "...KCCCCCCCCK..."],
    "ice":      ["...W..W..W..W...", "...WIWWIWWIWWI..", "....IIIIIIII....", "...KIWIIIIWIK..."],
    "flowers":  ["................", "................", "...P.G.P.G.P....", "...KGPGGPGGPK..."],
    "circlet":  ["................", "................", "................", "...KCCCJCCCCK..."],
}
HAIR = {
    "long": ["...KHHHHHHHHK...", "..KHHSSSSSSHHK..", "..KHSSSSSSSSHK..", "..KHSEESSEESHK..",
             "..KHSSSSSSSSHK..", "..KHSSSssSSSHK..", "..KHHSSLLSSHHK..", "..KHHHSSSSHHHK..",
             ".KHHHKKSSKKHHHK.", ".KHHKDDSSDDKHHK.", "KHHKDDDJJDDDKHHK", "KHKDDDDDDDDDDKHK"],
    "updo": ["...KHHHHHHHHK...", "..KHHSSSSSSHHK..", "..KHSSSSSSSSHK..", "..KHSEESSEESHK..",
             "..KSSSSSSSSSSK..", "..KSSSSssSSSSK..", "...KSSLLLLSSK...", "....KSSSSSSK....",
             "...KDKKSSKKDK...", "..KDDDDSSDDDDK..", ".KDDDDDJJDDDDDK.", "KDDDDDDDDDDDDDDK"],
    "bob":  ["...KHHHHHHHHK...", "..KHHHHHHHHHHK..", "..KHHSSSSSSHHK..", "..KHSEESSEESHK..",
             "..KHSSSSSSSSHK..", "..KHSSSssSSSHK..", "..KHHSSLLSSHHK..", "..KHHHSSSSHHHK..",
             "..KKKKKSSKKKKK..", "..KDDDDSSDDDDK..", ".KDDDDDJJDDDDDK.", "KDDDDDDDDDDDDDDK"],
}
# name: (crown, hair, palette). Order is the order projects get them.
QUEENS = {
    "Cleopatra":           ("uraeus",   "bob",  {"S": "#c58c5c", "s": "#a06d43", "L": "#8e3b2e", "H": "#111114", "J": "#2b6cb0", "D": "#e7b743"}),
    "Elizabeth I":         ("spikes",   "long", {"S": "#f6e1d3", "s": "#e2bfa9", "L": "#c2413a", "H": "#c0392b", "J": "#f4f1ea", "D": "#7a1f2b"}),
    "Nefertiti":           ("tall",     "updo", {"S": "#a86b3c", "s": "#8a532b", "L": "#6b2c22", "H": "#1f4fa3", "B": "#1f4fa3", "J": "#d94f3d", "D": "#e7b743"}),
    "Snow Queen":          ("ice",      "long", {"S": "#e8f1fb", "s": "#c9dbef", "L": "#7fa6d6", "H": "#f4f8ff", "I": "#8fd3ff", "J": "#8fd3ff", "D": "#5aa9e6"}),
    "Victoria":            ("tiara",    "updo", {"S": "#f3dccb", "s": "#ddbba5", "L": "#a8504a", "H": "#4a3b30", "J": "#3b6fd1", "D": "#2a2a30"}),
    "Queen of Hearts":     ("heart",    "updo", {"R": "#e0213f", "S": "#f7e4d8", "s": "#e6c2ae", "L": "#d81e3a", "H": "#151517", "J": "#151517", "D": "#d81e3a"}),
    "Boudica":             ("wild",     "long", {"S": "#efd2bd", "s": "#d7ae94", "L": "#a8504a", "H": "#d9661f", "J": "#f2b33d", "D": "#2e7d32"}),
    "Catherine the Great": ("imperial", "updo", {"S": "#f3dccb", "s": "#ddbba5", "L": "#b24a4a", "H": "#c9c9cf", "J": "#d0314c", "D": "#1e4fa0"}),
    "Titania":             ("flowers",  "long", {"S": "#f1dccb", "s": "#d9bba6", "L": "#c25b7a", "H": "#e8c35a", "P": "#f28cb1", "G": "#5fae4f", "J": "#f28cb1", "D": "#3f8f4a"}),
    "Marie Antoinette":    ("pouf",     "updo", {"S": "#f8e6dc", "s": "#ebcbbb", "L": "#d4677e", "H": "#f3ecf2", "h": "#e88fb4", "J": "#f4f1ea", "D": "#e88fb4"}),
    "Isabella":            ("spikes",   "long", {"S": "#ecd0b6", "s": "#d4b094", "L": "#a8443d", "H": "#5a3a22", "J": "#2f9e57", "D": "#a3192e"}),
    "Guinevere":           ("circlet",  "long", {"S": "#f4dfd0", "s": "#dfbfab", "L": "#b5545a", "H": "#b8834a", "J": "#7b4fd1", "D": "#6a3fb5"}),
}

slug = lambda name: re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-")

def grid(crown, hair):
    return CROWNS[crown] + HAIR[hair]

if __name__ == "__main__":
    for name, (crown, hair, pal) in QUEENS.items():
        g = grid(crown, hair)
        assert len(g) == 16, (name, len(g))
        for i, row in enumerate(g):
            assert len(row) == 16, (name, i, row, len(row))
        colors = {**BASE, **pal}
        rects = "".join(f'<rect x="{x}" y="{y}" width="1" height="1" fill="{colors[c]}"/>'
                        for y, row in enumerate(g) for x, c in enumerate(row) if c != ".")
        open(os.path.join(HERE, f"{slug(name)}.svg"), "w").write(
            f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" width="64" height="64" shape-rendering="crispEdges">{rects}</svg>\n')
    print("ok", len(QUEENS))
