# python3 -I build.py — the queens as crowned bees (16x16 pixel art). Workers and captains are
# characters now (characters/build.py); `everything(workers=True)` still draws the older bee versions:
#   worker bees (builder, shepherd, qa, release, monitor): the job's hat, a colour per bee
#   queens: a crowned bee, her crown and dress colours from queens/build.py
#   milestone captains: famous captains as bees: Starfleet, pirate or naval
# Writes bees/<job>.svg, robots/<slug>.svg per bee and captain name, and queens/<slug>.svg per queen.
# The names per job are pipe's ROBOTS and CAPTAINS; keep the lists in step.
import importlib.util, os, re

HERE = os.path.dirname(os.path.abspath(__file__))
ROBOTS = os.path.join(HERE, "..", "robots")
QUEENS_DIR = os.path.join(HERE, "..", "queens")
BASE = {"K": "#16181d", "Y": "#f5c542", "B": "#2b2b30", "E": "#16181d", "W": "#f4f1ea", "w": "#cfe6f7", "L": "#d23c4f", "P": "#f29bb0", "C": "#f2b33d", "c": "#c98a1b"}

# The head and body (rows 4-15). B: the stripes, recoloured per character.
HEAD = ["...KYYYYYYYYK...", "..KYYYYYYYYYYK..", "..KYEEYYYYEEYK..", "..KYEWYYYYEWYK..",
        "..KYYYYYYYYYYK..", "..KYYYKKKKYYYK..", "...KYYYYYYYYK...", "www.KKKKKKKK.www",
        ".wwKYYYYYYYYKww.", "..KBBBBBBBBBBK..", ".KYYYYYYYYYYYYK.", "KBBBBBBBBBBBBBBK"]
# A lady bee: lashes, blush and lipstick.
FEMALE = {1: "..KKYYYYYYYYKK..", 4: "..KPYYYYYYYYPK..", 5: "..KYYYLLLLYYYK.."}
VISOR = {2: "..KYCCCCCCCCYK..", 3: "..KYCWCCCCCCYK.."}
ANTENNAE = lambda t: ["...{t}........{t}...".format(t=t), "....K......K....", ".....K....K.....", "................"]

# Worker bees: the job's hat (H/h, recoloured per bee), plus face changes.
HATS = {
    "builder":  (["................", ".....HHHHHH.....", "....HHhHHHHH....", "..HHHHHHHHHHHH.."], {}),
    "shepherd": ([".......H........", "....HHHHHHHH....", "...HHHHHHHHHH...", "..hHHHHHHHHHHh.."], {}),
    "qa":       (["................", ".....HHHHHH.....", "....HhHHHHhH....", "..HHHHHHHHHHHH.."], {}),
    "release":  (ANTENNAE("H"), VISOR),
    "monitor":  (ANTENNAE("H"), {}),
}
# Bee names per job, each with its hat colours (H, h): shades of the job's colour (look.js JOB_COLOR),
# so a job reads at a glance and two bees of one job still differ. Release: h is the visor.
NAMES = {
    "builder": [("Buzz", "#fb923c", "#fed7aa"), ("Bumble", "#f97316", "#ffedd5"), ("Waxwing", "#ea580c", "#fdba74"), ("Honeycomb", "#fdba74", "#fff7ed"),
                ("Pollen", "#c2410c", "#fb923c"), ("Nectar", "#ffb27a", "#ffe4cc"), ("Drizzle", "#d9631a", "#fed7aa"), ("Hexley", "#f59e5b", "#fff1e0"),
                ("Bramble", "#b45309", "#fcd9a8"), ("Fuzz", "#fb8c4a", "#ffd9bd")],
    "shepherd": [("Clover", "#34d399", "#059669"), ("Hazel", "#10b981", "#047857"), ("Mabel", "#6ee7b7", "#10b981"), ("Poppy", "#059669", "#065f46"), ("Juniper", "#a7f3d0", "#34d399")],
    "qa": [("Stinger", "#c084fc", "#e9d5ff"), ("Sentry", "#a855f7", "#d8b4fe"), ("Warden", "#9333ea", "#c084fc"), ("Keeper", "#d8b4fe", "#f3e8ff")],
    "release": [("Zephyr", "#22d3ee", "#a5f3fc"), ("Swift", "#06b6d4", "#cffafe"), ("Comet", "#67e8f9", "#ecfeff")],
    "monitor": [("Lookout", "#a3e635", None)],
}

# Captains: a hat, the stripes' colour, and whether she's a lady.
CAP_HATS = {
    "starfleet": (ANTENNAE("C"), {}),  # gold tips, like the badge
    "tricorn":   (["................", "...T........T...", "...TTTTTTTTTT...", "..TTTTTWWTTTTT.."], {}),
    "naval":     (["................", "....WWWWWWWW....", "...WWWWWWWWWW...", "..KNNNNCCNNNNK.."], {}),
    "bandana":   (["................", "................", "....RRRRRRRR....", "...RRRRRRRRRRRR."], {}),
}
CAPTAINS = [  # name, hat, stripes, lady, extra colours
    ("Picard", "starfleet", "#c8102e", False, {}),
    ("Jack Sparrow", "bandana", "#5a3a22", False, {"R": "#c8102e"}),
    ("Nemo", "naval", "#1e3a5f", False, {"N": "#1e3a5f", "C": "#f2b33d"}),
    ("Kirk", "starfleet", "#d4a017", False, {}),
    ("Hook", "tricorn", "#b91c1c", False, {"T": "#5a3a22"}),
    ("Janeway", "starfleet", "#c8102e", True, {}),
    ("Haddock", "naval", "#2b4c7e", False, {"N": "#16181d", "C": "#f2b33d"}),
    ("Ahab", "naval", "#4b5563", False, {"N": "#4b5563", "C": "#c9ccd2"}),
]

slug = lambda name: re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-")


def svg(top, face, palette, stripes=None, female=False):
    rows = {**(FEMALE if female else {}), **face}
    grid = top + [rows.get(i, row) for i, row in enumerate(HEAD)]
    assert len(grid) == 16 and all(len(r) == 16 for r in grid), [len(r) for r in grid]
    colors = {**BASE, **({"B": stripes} if stripes else {}), **palette}
    rects = "".join(f'<rect x="{x}" y="{y}" width="1" height="1" fill="{colors[c]}"/>'
                    for y, row in enumerate(grid) for x, c in enumerate(row) if c != ".")
    return f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" width="64" height="64" shape-rendering="crispEdges">{rects}</svg>\n'


def queens():
    spec = importlib.util.spec_from_file_location("queens", os.path.join(QUEENS_DIR, "build.py"))
    q = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(q)
    return q


def everything(workers=False):
    """The queens (and, with workers=True, the older worker and captain bees): [(path, svg)].
    Workers and captains are characters now (characters/build.py), so they're left out by default."""
    out = []
    for job, (top, face) in (HATS.items() if workers else []):
        for i, (name, hat, hat2) in enumerate(NAMES[job]):
            # Release bees: h is their visor's colour (C).
            art = svg(top, face, {"H": hat, "h": hat2 or hat, **({"C": hat2} if job == "release" else {})})
            out.append((os.path.join(ROBOTS, f"{slug(name)}.svg"), art))
            if i == 0:
                out.append((os.path.join(HERE, f"{job}.svg"), art))
    q = queens()
    for name, (crown, _hair, pal) in q.QUEENS.items():
        out.append((os.path.join(QUEENS_DIR, f"{slug(name)}.svg"),
                    svg(q.CROWNS[crown], {}, {**pal, "Y": BASE["Y"]}, stripes=pal.get("D"), female=True)))
    for name, hat, stripes, lady, extra in (CAPTAINS if workers else []):
        top, face = CAP_HATS[hat]
        out.append((os.path.join(ROBOTS, f"{slug(name)}.svg"), svg(top, face, extra, stripes=stripes, female=lady)))
    if workers:
        out.append((os.path.join(HERE, "captain.svg"), out[-len(CAPTAINS)][1]))
    return out


if __name__ == "__main__":
    os.makedirs(ROBOTS, exist_ok=True)
    arts = everything()
    for path, art in arts:
        open(path, "w").write(art)
    print("ok", len(arts))
