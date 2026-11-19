"""Fits the pipeline layout into one view: the Hive sidebar on the left and the board or a session on
the right (one stack), with no bar across the top: the running agents are in the board's bottom bar,
and the top bar's tools (chat toggle, prompt copy) sit in the status bar. Herdr's own sidebar is
hidden (ctrl-shift-b brings it back). Idempotent."""
import json, sys

p = sys.argv[1]
d = json.load(open(p))

def find(n, id):
    if n.get("id") == id:
        return n
    for c in n.get("children", []):
        f = find(c, id)
        if f:
            return f

def parent(n, id):
    for c in n.get("children", []):
        if c.get("id") == id:
            return n
        f = parent(c, id)
        if f:
            return f

if not find(d, "hive"):
    find(d, "sidebar")["hidden"] = True
    d["children"].insert(1, {"id": "hive", "type": "block", "content": {"mod": "pipeline-board", "props": {"part": "sidebar"}},
                             "size": {"px": 248}, "min": 60, "max": 600, "background": "canvas"})
    work = find(d, "work")
    tabs_row = find(d, "tabs-row")
    extras = [c for c in tabs_row["children"] if c.get("id") != "tabs"]
    parent(d, "tabs-row")["children"].remove(tabs_row)
    work["children"].insert(0, {"id": "strip-row", "type": "row", "size": {"px": 44}, "resizable": False, "children": [
        {"id": "agent-strip", "type": "block", "content": {"mod": "pipeline-board", "props": {"part": "strip"}}, "window_drag": True},
        *extras]})
    find(d, "board")["content"] = {"mod": "pipeline-board", "props": {"part": "main"}}
    json.dump(d, open(p, "w"), indent=2)
    print("  pipeline layout: one view")

# No top bar: its tools move to the status bar (before the view toggle), still dragging the window.
strip = find(d, "strip-row")
if strip:
    parent(d, "strip-row")["children"].remove(strip)
    status = find(d, "status-row")
    at = next((i for i, c in enumerate(status["children"]) if c.get("id") == "view-toggle"), len(status["children"]))
    for c in [c for c in strip["children"] if c.get("id") != "agent-strip"]:
        c["window_drag"] = True
        status["children"].insert(at, c)
        at += 1
    find(d, "status")["window_drag"] = True
    json.dump(d, open(p, "w"), indent=2)
    print("  pipeline layout: no top bar")

# The chat dock: a resizable panel on the right of the board (and sessions), hidden until a chat opens.
# The board fills it with layout.set (which bot, its header, the board's backdrop behind it).
if not find(d, "dock"):
    work = find(d, "work")
    stack = find(d, "work-stack")
    at = work["children"].index(stack)
    work["children"][at] = {"id": "work-row", "type": "row", "children": [
        stack,
        {"id": "dock", "type": "column", "size": {"px": 440}, "min": 320, "max": 900, "hidden": True,
         "background": "#0a0a0a", "padding": [10, 10], "children": [
            {"id": "dock-card", "type": "column", "radius": 18, "border": {"width": 1, "color": "border"}, "shadow": "lg",
             "background": "background", "resizable": False, "children": [
                {"id": "dock-bar", "type": "block", "size": {"px": 52}, "radius": 18,
                 "content": {"mod": "pipeline-board", "props": {"chatBar": None, "docked": True}}},
                {"id": "dock-chat", "type": "block", "radius": 18,
                 "content": {"mod": "pipeline-board", "props": {"docked": True, "side": "right"}}},
            ]},
        ]},
    ]}
    json.dump(d, open(p, "w"), indent=2)
    print("  pipeline layout: chat dock")

# Window drag strips (there's no title bar): one above the Hive sidebar, where the window buttons sit,
# and one across the top of the board, shown only while the sidebar is collapsed (the board toggles it).
hive = find(d, "hive")
if hive and hive.get("type") == "block" and not find(d, "titlebar"):
    body = {"id": "hive-body", "type": "block", "content": hive["content"], "background": hive.get("background", "canvas")}
    top = {"id": "hive-top", "type": "block", "size": {"px": 30}, "window_drag": True, "background": "canvas",
           "content": {"mod": "pipeline-board", "props": {"part": "drag"}}}
    keep = {k: v for k, v in hive.items() if k not in ("content", "type")}
    hive.clear()
    hive.update(keep, type="column", resizable=False, children=[top, body])
    work = find(d, "work")
    work["children"].insert(0, {"id": "work-top", "type": "block", "size": {"px": 30}, "window_drag": True, "hidden": not keep.get("hidden", False),
                                "content": {"mod": "pipeline-board", "props": {"part": "drag"}}})
    json.dump(d, open(p, "w"), indent=2)
    print("  pipeline layout: window drag strips")

# The Hive sidebar as a card like the chat dock: inset 10px, rounded, bordered, the board's backdrop
# around it (the board sets that background, as it does the dock's). The drag strip stays on top.
hive = find(d, "hive")
if hive and not find(d, "hive-card"):
    top, body = find(d, "hive-top"), find(d, "hive-body")
    top["size"] = {"px": 24}
    top.pop("background", None)
    body["radius"] = 18
    body.pop("background", None)
    hive["children"] = [top, {"id": "hive-card", "type": "column", "radius": 18, "border": {"width": 1, "color": "border"},
                              "shadow": "lg", "background": "canvas", "resizable": False, "children": [body]}]
    hive["padding"] = [8, 10]
    hive["background"] = "#0a0a0a"
    hive["size"] = {"px": 268}
    json.dump(d, open(p, "w"), indent=2)
    print("  pipeline layout: sidebar card")

# Resizable dividers show a swaying white wave as the pointer comes near (divider.hover: a Herdr built
# from herdrdev/herdr-app with the divider-hover change; other builds ignore it).
HOVER = {"color": "#ffffffd9", "width": 2, "reach": 48, "style": "wave"}
# The dividers themselves are see-through: the window's backdrop (on the root, set by the board) runs on
# behind every panel and the gaps between them.
DIVIDER = {"width": 1, "color": "#00000000", "hover": HOVER}
for node_id in ("main-row" if find(d, "main-row") else "root", "work-row"):
    n = find(d, node_id)
    if n is not None and n.get("divider") != DIVIDER:
        n["divider"] = DIVIDER
        json.dump(d, open(p, "w"), indent=2)
        print(f"  pipeline layout: {node_id} divider")
for node_id in ("hive", "dock"):
    n = find(d, node_id)
    if n is not None and "background" in n:
        del n["background"]
        json.dump(d, open(p, "w"), indent=2)

# No status bar along the bottom (machine, copy, chat/terminal and view toggles): the board's own
# bottom bar and sidebar cover it; ctrl-shift-o still switches between the board and sessions.
status_row = find(d, "status-row")
if status_row is not None and not status_row.get("hidden"):
    status_row["hidden"] = True
    json.dump(d, open(p, "w"), indent=2)
    print("  pipeline layout: no status bar")

# The drag strips say which they are (the board places its "← Board" button past the window buttons).
for node_id, where in (("hive-top", "hive"), ("work-top", "work"), ("titlebar", "title")):
    n = find(d, node_id)
    if n is not None and n["content"].get("props", {}).get("where") != where:
        n["content"] = {"mod": "pipeline-board", "props": {"part": "drag", "where": where}}
        json.dump(d, open(p, "w"), indent=2)

# One title strip across the whole window, always: the window buttons (traffic lights) sit in it, so no
# panel ever runs under them, whatever its width; it drags the window and, while a session shows, holds
# "← Board". It replaces the per-panel strips (hive-top, work-top).
if not find(d, "titlebar"):
    for strip_id in ("hive-top", "work-top"):
        holder = parent(d, strip_id)
        if holder is not None:
            holder["children"] = [c for c in holder["children"] if c.get("id") != strip_id]
    hive = find(d, "hive")
    if hive is not None and len(hive.get("children", [])) == 1:
        hive["padding"] = [10, 10]  # as the chat dock
    row = {"id": "main-row", "type": "row", "divider": d.pop("divider", None), "children": d.pop("children")}
    if row["divider"] is None:
        del row["divider"]
    d["type"] = "column"
    d["children"] = [
        {"id": "titlebar", "type": "block", "size": {"px": 32}, "window_drag": True, "resizable": False,
         "content": {"mod": "pipeline-board", "props": {"part": "drag", "where": "title"}}},
        row,
    ]
    d["resizable"] = False
    json.dump(d, open(p, "w"), indent=2)
    print("  pipeline layout: one title strip")

# The right panel works like the sidebar: open (380px and up), a rail of chat faces (76px), or shut
# (let go under 50px); it slides open and shut (snap: the divider-hover Herdr build).
DOCK_SNAP = {"stops": [76, 380], "close_below": 50}
dock = find(d, "dock")
if dock is not None and (dock.get("snap") != DOCK_SNAP or dock.get("min") != 30 or dock.get("slide")):
    dock["snap"] = DOCK_SNAP
    dock["min"] = 30
    dock.pop("slide", None)
    json.dump(d, open(p, "w"), indent=2)
    print("  pipeline layout: right panel snaps open / rail / shut")

# The sidebar card can hold another view (a page, a chat) in place of the sidebar: a header slot over
# its body, hidden until something is opened there (the board fills both with layout.set).
card = find(d, "hive-card")
if card is not None and not find(d, "hive-bar"):
    card["children"].insert(0, {"id": "hive-bar", "type": "block", "size": {"px": 52}, "radius": 18, "hidden": True,
                                "content": {"mod": "pipeline-board", "props": {"chatBar": None, "docked": True, "side": "left"}}})
    json.dump(d, open(p, "w"), indent=2)
    print("  pipeline layout: sidebar can hold a view")

# The centre can show one agent's session (the board fills it with layout.set): its header, its chat
# (or terminal) in a card, and the bottom bar under it, so the pages stay a click away.
stack = find(d, "work-stack")
if stack is not None and not find(d, "agent"):
    stack["children"].append({"id": "agent", "type": "column", "padding": [10, 10], "children": [
        {"id": "agent-card", "type": "column", "radius": 18, "border": {"width": 1, "color": "border"}, "shadow": "lg",
         "background": "background", "resizable": False, "children": [
            {"id": "agent-head", "type": "block", "size": {"px": 52}, "radius": 18,
             "content": {"mod": "pipeline-board", "props": {"chatBar": None, "docked": True, "side": "center"}}},
            {"id": "agent-chat", "type": "block", "radius": 18,
             "content": {"mod": "claude-chat", "props": {"terminal": None, "skin": "hive", "docked": True}}},
        ]},
        {"id": "agent-bar", "type": "block", "size": {"px": 120}, "content": {"mod": "pipeline-board", "props": {"part": "island"}}},
    ]})
    json.dump(d, open(p, "w"), indent=2)
    print("  pipeline layout: agent view in the centre")

# The Hive sidebar can be dragged nearly shut: under 140px the board collapses it (⌘\ brings it back).
# Three states, never in between (snap: a Herdr built with the divider-hover branch): open (268px
# and up, drag wider freely), collapsed to a rail of icons (76px), or closed (let go under 50px).
SNAP = {"stops": [76, 268], "close_below": 50}
hive = find(d, "hive")
if hive and (hive.get("snap") != SNAP or hive.get("min") != 30):
    hive["snap"] = SNAP
    hive["min"] = 30
    json.dump(d, open(p, "w"), indent=2)
    print("  pipeline layout: sidebar snaps open / rail / closed")
if hive and (hive.get("min") != 30 or hive.get("max") != 600):
    hive["max"] = 600
    hive["min"] = 30
    json.dump(d, open(p, "w"), indent=2)
    print("  pipeline layout: sidebar drags shut")

# The left panel is the app's navigation: flat on the backdrop (no card), always the nav (never a page
# or a chat), with its three stops: closed, the icon rail (76) and open (268).
card = find(d, "hive-card")
if card and any(k in card for k in ("background", "border", "shadow")):
    for k in ("background", "border", "shadow"):
        card.pop(k, None)
    bar, body = find(d, "hive-bar"), find(d, "hive-body")
    if bar: bar["hidden"] = True
    if body:
        body["hidden"] = False
        body["content"] = {"mod": "pipeline-board", "props": {"part": "sidebar"}}
    hive = find(d, "hive")
    hive["size"] = {"px": 268}
    hive["snap"] = {"stops": [76, 268], "close_below": 50}
    json.dump(d, open(p, "w"), indent=2)
    print("  pipeline layout: left panel is the nav")
