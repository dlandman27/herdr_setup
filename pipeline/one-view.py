"""Fits the pipeline layout into one view: the Hive sidebar on the left, a strip of running agents
across the top, and the board or a session below (one stack). Herdr's own sidebar is hidden
(ctrl-shift-b brings it back). Idempotent."""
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
                             "size": {"px": 248}, "min": 200, "max": 400, "background": "canvas"})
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
