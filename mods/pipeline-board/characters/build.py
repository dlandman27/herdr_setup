# python3 -I build.py — the pipeline's characters (16x16 pixel portraits), one family per job, each
# dressed in its job's colour (D: look.js JOB_COLOR), written to robots/<slug>.svg where the board
# looks. Queens stay crowned bees (bees/build.py). The names per job are pipe's ROBOTS and CAPTAINS;
# keep the lists in step.
import os, re

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, "..", "robots")
JOB = {"assistant": "#f472b6", "builder": "#fb923c", "qa": "#c084fc", "shepherd": "#34d399", "release": "#22d3ee", "monitor": "#a3e635", "captain": "#818cf8"}
BASE = {"K": "#16181d", "E": "#16181d", "S": "#f1c79e", "s": "#d9a77c", "L": "#9a4a42", "W": "#f4f1ea", "C": "#f2b33d", "H": "#4a3222"}

# A face (rows 4-15). D is the job colour; the rest is skin (S), eyes (E), hair (H), mouth (L).
FACE = ["...KHHHHHHHHK...", "..KHSSSSSSSSHK..", "..KSSSSSSSSSSK..", "..KSEESSSSEESK..",
        "..KSSSSSSSSSSK..", "..KSSSSssSSSSK..", "...KSSLLLLSSK...", "....KSSSSSSK....",
        "...KDKKSSKKDK...", "..KDDDDSSDDDDK..", ".KDDDDDDDDDDDDK.", "KDDDDDDDDDDDDDDK"]
NONE = ["................"] * 4

# name: (job, top rows 0-3, {face row: override}, palette)
CAST = {
    # Builders: they build things.
    "Bob the Builder": ("builder", ["................", ".....YYYYYY.....", "....YYYyYYYY....", "..YYYYYYYYYYYY.."], {}, {"Y": "#f5c542", "y": "#fff1b8", "H": "#6b4423"}),
    "Wreck-It Ralph": ("builder", ["...H..H..H..H...", "..HHHHHHHHHHHH..", ".HHHHHHHHHHHHHH.", ".HHHHHHHHHHHHHH."],
                       {0: ".HKHHHHHHHHHHKH.", 2: "..KSHHSSSSHHSK.."}, {"H": "#7a4a2a"}),
    "Mario": ("builder", ["................", "....RRRRRRR.....", "...RRRWWRRRR....", "..RRRRRRRRRRRRR."],
              {6: "...KHHHHHHHHK...", 7: "....KSLLLLSK...."}, {"R": "#e5484d", "H": "#3a2414"}),
    "Tony Stark": ("builder", NONE[:2] + [".....HHHHHH.....", "....HHHHHHHH...."],
                   {6: "...KSSHHHHSSK...", 7: "....KSSHHSSK....", 10: ".KDDDDDCCDDDDDK."}, {"H": "#2a1d16", "C": "#7fe3ff"}),
    "Wallace": ("builder", NONE[:3] + ["....KKKKKKKK...."],
                {0: "...KSSSSSSSSK...", 1: "..KHSSSSSSSSHK..", 6: "...KWWWWWWWWK..."}, {"H": "#c9773a"}),
    "Handy Manny": ("builder", NONE[:2] + [".....HHHHHH.....", "....HHHHHHHH...."], {}, {"H": "#1d1410", "S": "#c58c5c", "s": "#a06d43"}),
    # QA: they find what's wrong.
    "Sherlock": ("qa", ["................", ".....BBBBBB.....", "....BbBBBBbB....", "..BBBBBBBBBBBB.."], {}, {"B": "#b08850", "b": "#7a5a30", "H": "#2a1d16"}),
    "Poirot": ("qa", NONE[:2] + ["....HHHHHHHH....", "...HHHHHHHHHH..."], {6: "..HHHHHHHHHHHH..", 7: "....KSLLLLSK...."}, {"H": "#16181d"}),
    "Miss Marple": ("qa", ["......GGGG......", ".....GGGGGG.....", "....GGGGGGGG....", "...GGGGGGGGGG..."],
                    {0: "...KGGGGGGGGK...", 1: "..KGSSSSSSSSGK..", 8: "...KWKKSSKKWK..."}, {"G": "#d4d4d8", "L": "#c25b7a"}),
    "Columbo": ("qa", NONE[:2] + ["....H.HHHH.H....", "...HHHHHHHHHH..."], {6: "...KSSLLLLSSKWW."}, {"H": "#3a2a1e"}),
    "Scooby-Doo": ("qa", ["................", "....K......K....", "...KBK....KBK...", "...KBBKKKKBBK..."], {}, {}),
    "Inspector Gadget": ("qa", ["................", ".....FFFFFF.....", "....FFFFFFFF....", "..FFFfffffFFFF.."], {}, {"F": "#6b7280", "f": "#374151"}),
    # Shepherds: guides who see one quest through.
    "Gandalf": ("shepherd", [".......G........", "......GGG.......", ".....GGGGG......", "..GGGGGGGGGGGG.."],
                {0: "...KWWWWWWWWK...", 1: "..KWSSSSSSSSWK..", 6: "...KWWWWWWWWK...", 7: "...KWWWWWWWWK...", 8: "...KWWWWWWWWK...", 9: "..KDDWWWWWWDDK.."},
                {"G": "#9ca3af", "W": "#e5e7eb"}),
    "Yoda": ("shepherd", NONE, {0: "....KSSSSSSK....", 1: "...KSSSSSSSSK...", 2: "KSSSSSSSSSSSSSSK", 3: ".KSSEESSSSEESSK.",
                                 4: ".KSSSSSSSSSSSSK."}, {"S": "#8fbf5a", "s": "#6f9a40", "E": "#16181d"}),
    "Dumbledore": ("shepherd", [".......P........", "......PPP.......", ".....PCPPP......", "..PPPPPPPPPPPP.."],
                   {0: "...KWWWWWWWWK...", 1: "..KWSSSSSSSSWK..", 3: "..KSCCSSSSCCSK..", 6: "...KWWWWWWWWK...", 7: "...KWWWWWWWWK...",
                    8: "...KWWWWWWWWK...", 9: "..KDDWWWWWWDDK.."}, {"P": "#7c3aed", "W": "#d4d4d8", "C": "#c9a227"}),
    "Mr. Miyagi": ("shepherd", NONE[:2] + ["....HHHHHHHH....", "..WWWWWWWWWWWW.."], {0: "...KHHHHHHHHK...", 7: "....KSSHHSSK...."}, {"H": "#9ca3af", "S": "#e0b48a"}),
    "Mary Poppins": ("shepherd", ["................", ".....MMMMMM.....", "....MMMMRMMM....", "..MMMMMMMMMMMM.."], {}, {"M": "#3b3b4a", "R": "#e5484d", "H": "#2a1d16", "L": "#c25b7a"}),
    # Release: launches.
    "Buzz Lightyear": ("release", ["....KKKKKKKK....", "...KwwwwwwwwK...", "..KwwwwwwwwwwK..", "..KwPPPPPPPPwK.."],
                       {0: "..KPPPPPPPPPPK..", 1: "..KPSSSSSSSSPK..", 2: "..KPSSSSSSSSPK..", 3: "..KPEESSSSEEPK..", 4: "..KPSSSSSSSSPK..", 5: "..KPSSSssSSSPK.."},
                       {"w": "#cfe6f7", "P": "#8b5cf6"}),
    "Neil Armstrong": ("release", ["....KKKKKKKK....", "...KWWWWWWWWK...", "..KWWWWWWWWWWK..", "..KWWWWWWWWWWK.."],
                       {0: "..KWWWWWWWWWWK..", 1: "..KWCCCCCCCCWK..", 2: "..KWCCCCCCCCWK..", 3: "..KWCcCCCCCCWK..", 4: "..KWCCCCCCCCWK..",
                        5: "..KWWWWWWWWWWK..", 6: "...KWWWWWWWWK...", 7: "....KWWWWWWK...."}, {"c": "#fff1b8"}),
    "Major Tom": ("release", ["....KKKKKKKK....", "...KWWWWWWWWK...", "..KWWWWWWWWWWK..", "..KWWWWWWWWWWK.."],
                  {0: "..KWHHHHHHHHWK..", 1: "..KWSSSSSSSSWK..", 2: "..KWSSSSSSSSWK..", 3: "..KWEESSSSEEWK..", 4: "..KWSSSSSSSSWK..",
                   5: "..KWSSSssSSSWK..", 6: "..KWWSLLLLSWWK..", 7: "...KWWWWWWWWK..."}, {"H": "#c9a227"}),
    "Ripley": ("release", ["....HHHHHHHH....", "...HHHHHHHHHH...", "..HHHHHHHHHHHH..", "..HHHHHHHHHHHH.."],
               {0: "..HHHHHHHHHHHH..", 1: "..HHSSSSSSSSHH..", 2: "..HSSSSSSSSSSH..", 3: "..HSEESSSSEESH..", 4: "..HSSSSSSSSSSH.."}, {"H": "#3a2414"}),
    # Monitor: always watching.
    "Heimdall": ("monitor", ["..C..........C..", "..CC..CCCC..CC..", "...CCCCCCCCCC...", "..KCCCCCCCCCCK.."],
                 {0: "...KCCCCCCCCK..."}, {"S": "#8a5a3c", "s": "#6e4630", "E": "#f2b33d"}),
    # Captains: famous ones.
    "Picard": ("captain", NONE[:3] + ["....KKKKKKKK...."], {0: "...KSSSSSSSSK...", 1: "..KHSSSSSSSSHK..", 10: ".KDDDDCDDDDDDDK."}, {"H": "#9ca3af"}),
    "Jack Sparrow": ("captain", ["................", "................", "....RRRRRRRR....", "...RRRRRRRRRRRR."],
                     {0: "..HHHHHHHHHHHH..", 1: "..HHSSSSSSSSHH..", 2: "..HSSSSSSSSSSH..", 3: "..HSEESSSSEESH..", 7: "....KSSHHSSK...."},
                     {"R": "#c8102e", "H": "#2a1d16", "S": "#d9a77c"}),
    "Nemo": ("captain", ["................", "....WWWWWWWW....", "...WWWWWWWWWW...", "..KNNNNCCNNNNK.."],
             {6: "...KHHHHHHHHK...", 7: "....KHHHHHHK...."}, {"N": "#1e3a5f", "H": "#d4d4d8"}),
    "Kirk": ("captain", NONE[:2] + [".....HHHHHH.....", "....HHHHHHHH...."], {10: ".KDDDDCDDDDDDDK."}, {"H": "#6b4423"}),
    "Hook": ("captain", ["......W.........", "...RRRRRRRRR....", "..RRRRRRRRRRRR..", ".RRRRRRRRRRRRRR."],
             {0: "..HKHHHHHHHHKH..", 1: "..HKSSSSSSSSKH..", 2: "..HKSSSSSSSSKH..", 6: "...KHHSSSSHHK..."}, {"R": "#8b1a1a", "H": "#16181d"}),
    "Janeway": ("captain", ["......HHHH......", ".....HHHHHH.....", "....HHHHHHHH....", "...HHHHHHHHHH..."], {10: ".KDDDDCDDDDDDDK."}, {"H": "#8b3a1a", "L": "#c25b7a"}),
    "Haddock": ("captain", ["................", "....NNNNNNNN....", "...NNNNNNNNNN...", "..KNNNNCCNNNNK.."],
                {5: "..KSSSSssSSSSK..", 6: "..KHHHHHHHHHHK..", 7: "...KHHHHHHHHK...", 8: "...KDKHHHHKDK..."}, {"N": "#1e2a44", "H": "#16181d"}),
    "Ahab": ("captain", ["................", ".....AAAAAA.....", "....AAAAAAAA....", "..AAAAAAAAAAAA.."],
             {6: "..KHHSSSSSSHHK..", 7: "...KHHHHHHHHK...", 8: "...KDKHHHHKDK..."}, {"A": "#3a2a1e", "H": "#9ca3af"}),
}

# ── More of the cast, built from parts (hair, hats, beards, glasses) so there are enough names that
# none ever repeats while in use. part(...) returns (top rows, face overrides, palette).
HAIR = {
    "short":  (NONE[:2] + [".....HHHHHH.....", "....HHHHHHHH...."], {}),
    "swept":  (NONE[:2] + ["......HHHHHH....", "....HHHHHHHHH..."], {}),
    "long":   (NONE[:1] + [".....HHHHHH.....", "....HHHHHHHH....", "...HHHHHHHHHH..."], {1: "..HHSSSSSSSSHH..", 2: "..HSSSSSSSSSSH..", 3: "..HSEESSSSEESH..", 4: "..HSSSSSSSSSSH..", 5: "..HSSSSssSSSSH.."}),
    "curly":  (["................", "....H.HH.HH.....", "...HHHHHHHHHH...", "..HHHHHHHHHHHH.."], {0: "..HHHHHHHHHHHH.."}),
    "bun":    (["......HHHH......", ".....HHHHHH.....", "....HHHHHHHH....", "...HHHHHHHHHH..."], {}),
    "bald":   (NONE[:3] + ["....KKKKKKKK...."], {0: "...KSSSSSSSSK...", 1: "..KHSSSSSSSSHK.."}),
    "spiky":  (["....H..H..H.....", "....HHHHHHHH....", "...HHHHHHHHHH...", "..HHHHHHHHHHHH.."], {}),
    "mohawk": (["......HHH.......", "......HHH.......", "......HHH.......", "....KKHHHKKK...."], {0: "...KSSSSSSSSK..."}),
}
HAT = {
    "cap":     ["................", ".....AAAAAA.....", "....AAAAAAAA....", "..AAAAAAAAAAAAA."],
    "beanie":  ["................", "......AAAA......", "....AAAAAAAA....", "...AAAAAAAAAA..."],
    "fedora":  ["................", ".....AAAAAA.....", "....AaaaaaaA....", "..AAAAAAAAAAAA.."],
    "wizard":  [".......A........", "......AAA.......", ".....AAAAA......", "..AAAAAAAAAAAA.."],
    "helmet":  ["....KKKKKKKK....", "...KAAAAAAAAK...", "..KAAAAAAAAAAK..", "..KAAaaaaaaAAK.."],
    "beret":   ["................", "................", ".....AAAAAAAA...", "...AAAAAAAAAA..."],
    "headband": NONE[:2] + ["....HHHHHHHH....", "..AAAAAAAAAAAA.."],
    "tiara":   ["................", "................", ".......CC.......", "....KCCCCCCK...."],
}
BEARD = {
    "full":     {6: "...KHHLLLLHHK...", 7: "....KHHHHHHK....", 8: "...KDKHHHHKDK..."},
    "white":    {6: "...KWWWWWWWWK...", 7: "...KWWWWWWWWK...", 8: "...KWWWWWWWWK...", 9: "..KDDWWWWWWDDK.."},
    "goatee":   {6: "...KSSHHHHSSK...", 7: "....KSSHHSSK...."},
    "mustache": {6: "...KHHHHHHHHK..."},
    "stubble":  {6: "...KsSLLLLSsK...", 7: "....KssssssK...."},
}
GLASSES = {3: "..KSKKSSSSKKSK.."}
SKIN = {"light": ("#f1c79e", "#d9a77c"), "tan": ("#d9a77c", "#b98a5f"), "brown": ("#a86b3c", "#8a532b"),
        "dark": ("#7a4a2a", "#5e3820"), "pale": ("#f7e0d0", "#e6c2ae"), "green": ("#8fbf5a", "#6f9a40")}


def part(job, hair="short", hair_c="#4a3222", hat=None, hat_c="#3a3a48", hat_c2=None, beard=None, beard_c=None,
         glasses=False, skin="light", lips=None, extra=None):
    top, face = HAIR[hair]
    face = dict(face)
    if hat:
        top = HAT[hat]
    if beard:
        face.update(BEARD[beard])
    if glasses:
        face.update(GLASSES)
    pal = {"H": hair_c, "A": hat_c, "a": hat_c2 or hat_c, "S": SKIN[skin][0], "s": SKIN[skin][1]}
    if beard == "white":
        pal["W"] = beard_c or "#e5e7eb"
    elif beard:
        pal["H"] = beard_c or hair_c
    if lips:
        pal["L"] = lips
    pal.update(extra or {})
    return (job, top, face, pal)


MORE = {
    # Builders
    "Luigi": part("builder", hat="cap", hat_c="#3fae6a", beard="mustache", beard_c="#3a2414"),
    "MacGyver": part("builder", hair="curly", hair_c="#a86b2c"),
    "Rosie the Riveter": part("builder", hair="bun", hair_c="#5a3a22", hat="headband", hat_c="#e5484d", lips="#c8102e"),
    "Geppetto": part("builder", hair="bald", hair_c="#d4d4d8", beard="mustache", beard_c="#d4d4d8", glasses=True),
    "Emmet": part("builder", hat="cap", hat_c="#f5c542", hair_c="#6b4423"),
    "Scotty": part("builder", hair="swept", hair_c="#3a2a1e", beard="mustache", beard_c="#3a2a1e"),
    "Q": part("builder", hair="short", hair_c="#2a1d16", glasses=True),
    "Steve": part("builder", hair="short", hair_c="#3a2414", beard="stubble", skin="tan"),
    "Hiro": part("builder", hair="spiky", hair_c="#16181d", skin="tan"),
    "Doc Brown": part("builder", hair="spiky", hair_c="#e5e7eb", glasses=True),
    "Gru": part("builder", hair="bald", hair_c="#f1c79e"),
    "Tim Taylor": part("builder", hair="swept", hair_c="#6b4423"),
    "Ada Lovelace": part("builder", hair="bun", hair_c="#3a2414", lips="#c25b7a"),
    "Fix-It Felix": part("builder", hat="cap", hat_c="#3f5bd6", hair_c="#3a2414"),
    # Shepherds
    "Obi-Wan": part("shepherd", hair="swept", hair_c="#a86b2c", beard="full", beard_c="#a86b2c"),
    "Merlin": part("shepherd", hat="wizard", hat_c="#3f5bd6", beard="white"),
    "Morpheus": part("shepherd", hair="bald", hair_c="#7a4a2a", skin="dark", glasses=True),
    "Professor X": part("shepherd", hair="bald", hair_c="#f1c79e"),
    "Uncle Iroh": part("shepherd", hair="bald", hair_c="#d4d4d8", beard="white", skin="tan"),
    "Glinda": part("shepherd", hair="long", hair_c="#f2d16b", hat="tiara", lips="#e88fb4"),
    "Fairy Godmother": part("shepherd", hair="bun", hair_c="#d4d4d8", lips="#c25b7a"),
    "Alfred": part("shepherd", hair="bald", hair_c="#9ca3af", beard="mustache", beard_c="#9ca3af"),
    "Hagrid": part("shepherd", hair="curly", hair_c="#2a1d16", beard="full", beard_c="#2a1d16"),
    "Professor Oak": part("shepherd", hair="swept", hair_c="#9ca3af"),
    "Elrond": part("shepherd", hair="long", hair_c="#2a1d16", hat="tiara"),
    "Haymitch": part("shepherd", hair="long", hair_c="#c9a227", beard="stubble"),
    "Galadriel": part("shepherd", hair="long", hair_c="#f2e08a", lips="#c25b7a", skin="pale"),
    "Leia": part("shepherd", hair="bun", hair_c="#3a2414", lips="#c25b7a"),
    "Mentor Mac": part("shepherd", hat="beanie", hat_c="#3fae6a", beard="full", beard_c="#6b4423"),
    # QA
    "Nancy Drew": part("qa", hair="long", hair_c="#c9773a", lips="#c25b7a"),
    "Velma": part("qa", hair="short", hair_c="#8b3a1a", glasses=True, lips="#c25b7a"),
    "Watson": part("qa", hair="short", hair_c="#c9a227", beard="mustache", beard_c="#c9a227"),
    "Dick Tracy": part("qa", hat="fedora", hat_c="#f5c542", hat_c2="#16181d"),
    "Clouseau": part("qa", hat="fedora", hat_c="#d4d4d8", hat_c2="#3b3b4a", beard="mustache", beard_c="#2a1d16"),
    "Jessica Fletcher": part("qa", hair="curly", hair_c="#d4d4d8", lips="#c25b7a"),
    "Mulder": part("qa", hair="swept", hair_c="#3a2414"),
    "Batman": part("qa", hat="helmet", hat_c="#2d2d38", hat_c2="#2d2d38"),
    "Monk": part("qa", hair="curly", hair_c="#2a1d16"),
    "Veronica Mars": part("qa", hair="long", hair_c="#f2d16b", lips="#c25b7a"),
    # Release
    "Sally Ride": part("release", hair="curly", hair_c="#6b4423", lips="#c25b7a"),
    "Yuri Gagarin": part("release", hat="helmet", hat_c="#f4f1ea", hat_c2="#e5484d"),
    "Han Solo": part("release", hair="swept", hair_c="#6b4423"),
    "Lando": part("release", hair="short", hair_c="#16181d", beard="mustache", beard_c="#16181d", skin="brown"),
    "Valentina": part("release", hat="helmet", hat_c="#f4f1ea", hat_c2="#3f5bd6", lips="#c25b7a"),
    "Chris Hadfield": part("release", hair="short", hair_c="#6b4423", beard="mustache", beard_c="#6b4423"),
    "Mae Jemison": part("release", hair="short", hair_c="#16181d", skin="dark", lips="#9a4a42"),
    "Leeloo": part("release", hair="short", hair_c="#f28c28", skin="pale"),
    # Monitors
    "Argus": part("monitor", hair="mohawk", hair_c="#9ca3af", glasses=True),
    "Hawkeye": part("monitor", hair="short", hair_c="#c9a227"),
    "Nick Fury": part("monitor", hair="bald", hair_c="#7a4a2a", skin="dark"),
}
CAST.update(MORE)

# Work assistants (pipeline/assistants.json): one character each.
CAST.update({
    "Ted Lasso": part("assistant", hair="short", hair_c="#c9a227", beard="mustache", beard_c="#c9a227", hat="cap", hat_c="#3f5bd6", glasses=False),
    "Gordon Ramsay": part("assistant", hair="swept", hair_c="#e0b44c", beard="stubble", beard_c="#c9a227"),
})

# Scooby is a dog: his own face.
SCOOBY = ["..KTTTTTTTTTTK..", "..KTTTTTTTTTTK..", "..KTWWTTTTWWTK..", "..KTWETTTTWETK..",
          "..KTTTTTTTTTTTK.", "..KTTTTTTTKKKK..", "..KTTTTTTTTTK...", "...KTTTTTTTK....",
          "...KDDDDDDDK....", "...KDCDDDDDK....", "..KTTTTTTTTTK...", ".KTTTTTTTTTTTK.."]

slug = lambda name: re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-")


def grid(name):
    job, top, face, _ = CAST[name]
    rows = SCOOBY if name == "Scooby-Doo" else [face.get(i, r) for i, r in enumerate(FACE)]
    return top + rows


def svg(name):
    job, _, _, pal = CAST[name]
    g = grid(name)
    assert len(g) == 16 and all(len(r) == 16 for r in g), (name, [len(r) for r in g])
    colors = {**BASE, "D": JOB[job], "T": "#b5813f", "B": "#6b4423", **pal}
    rects = "".join(f'<rect x="{x}" y="{y}" width="1" height="1" fill="{colors[c]}"/>'
                    for y, row in enumerate(g) for x, c in enumerate(row) if c != ".")
    return f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" width="64" height="64" shape-rendering="crispEdges">{rects}</svg>\n'


if __name__ == "__main__":
    os.makedirs(OUT, exist_ok=True)
    for name in CAST:
        open(os.path.join(OUT, f"{slug(name)}.svg"), "w").write(svg(name))
    print("ok", len(CAST))
