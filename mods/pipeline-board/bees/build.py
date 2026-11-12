# python3 -I build.py — the hive's bees (16x16 pixel art): one look per job, a hat on a bee.
# Writes bees/<role>.svg, and robots/<slug>.svg for every bee name, where the board's cards look.
# The names per job are pipe's ROBOTS; keep the two lists in step.
import os, re

HERE = os.path.dirname(os.path.abspath(__file__))
ROBOTS = os.path.join(HERE, "..", "robots")
BASE = {"K": "#16181d", "Y": "#f5c542", "B": "#2b2b30", "E": "#16181d", "W": "#f4f1ea", "w": "#cfe6f7"}

HEAD = ["...KYYYYYYYYK...", "..KYYYYYYYYYYK..", "..KYEEYYYYEEYK..", "..KYEWYYYYEWYK..",
        "..KYYYYYYYYYYK..", "..KYYYKKKKYYYK..", "...KYYYYYYYYK...", "www.KKKKKKKK.www",
        ".wwKYYYYYYYYKww.", "..KBBBBBBBBBBK..", ".KYYYYYYYYYYYYK.", "KBBBBBBBBBBBBBBK"]
VISOR = {2: "..KYCCCCCCCCYK..", 3: "..KYCWCCCCCCYK.."}
ANTENNAE = ["...{t}........{t}...", "....K......K....", ".....K....K.....", "................"]

JOBS = {
    # job: (top rows 0-3, palette, face changes)
    "builder":  (["................", ".....HHHHHH.....", "....HHhHHHHH....", "..HHHHHHHHHHHH.."], {"H": "#f28c28", "h": "#ffd08a"}, {}),
    "shepherd": ([".......G........", "....GGGGGGGG....", "...GGGGGGGGGG...", "..gGGGGGGGGGGg.."], {"G": "#3f8f4a", "g": "#2c6b35"}, {}),
    "qa":       (["................", ".....DDDDDD.....", "....DdDDDDdD....", "..DDDDDDDDDDDD.."], {"D": "#8b5a2b", "d": "#c08a52"}, {}),
    "release":  ([r.format(t="R") for r in ANTENNAE], {"R": "#e5484d", "C": "#5ee7ff"}, VISOR),
    "monitor":  ([r.format(t="G") for r in ANTENNAE], {"G": "#3fae6a"}, {}),
}
# Bee names per job (pipe's ROBOTS); each gets its job's look.
NAMES = {
    "shepherd": ["Clover", "Hazel", "Mabel", "Poppy", "Juniper"],
    "builder": ["Buzz", "Bumble", "Waxwing", "Honeycomb", "Pollen", "Nectar", "Drizzle", "Hexley", "Bramble", "Fuzz"],
    "qa": ["Stinger", "Sentry", "Warden", "Keeper"],
    "release": ["Zephyr", "Swift", "Comet"],
    "monitor": ["Lookout"],
}

slug = lambda name: re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-")

def svg(job):
    top, pal, face = JOBS[job]
    grid = top + [face.get(i, row) for i, row in enumerate(HEAD)]
    assert len(grid) == 16 and all(len(r) == 16 for r in grid), (job, [len(r) for r in grid])
    colors = {**BASE, **pal}
    rects = "".join(f'<rect x="{x}" y="{y}" width="1" height="1" fill="{colors[c]}"/>'
                    for y, row in enumerate(grid) for x, c in enumerate(row) if c != ".")
    return f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" width="64" height="64" shape-rendering="crispEdges">{rects}</svg>\n'

if __name__ == "__main__":
    os.makedirs(ROBOTS, exist_ok=True)
    for job in JOBS:
        art = svg(job)
        open(os.path.join(HERE, f"{job}.svg"), "w").write(art)
        for name in NAMES[job]:
            open(os.path.join(ROBOTS, f"{slug(name)}.svg"), "w").write(art)
    print("ok", len(JOBS), sum(map(len, NAMES.values())))
