# The attention dot, and why this mod can't clear it (yet)

Notes from an investigation on 2026-11-09 (Herdr 0.1.14, Claude Code 2.1.319). Kept because the
conclusion is "don't do this yet", and the next person deserves the measurements rather than the idea.

## The problem

Reading a reply in the chat pane never clears Herdr's attention dot. You have to swap to the terminal.

## How the dot works

Two independent pieces of state:

- **The agent's status** — `working` / `blocked` / `idle` / `done`, reported by Claude Code over OSC 7501.
  The chat pane already reads this correctly (status row, "Waiting for you", Stop button).
- **`herdr.seen`** — a label on the terminal holding a monotonic watermark: how many attention events the
  person has acknowledged. Not documented in AGENTS.md or herdr.d.ts.

The dot shows while the agent's event count is past the watermark. Herdr advances the watermark only when
the **terminal pane** is on screen — never for the chat pane, which is a different pane it knows nothing about.

## What was measured

A sampler polled `hc get --json t8` and `herdr-app status` twice a second:

| Time | seen | state | pane | |
|---|---|---|---|---|
| 14:27:11 | 6 | done | chat | event lands, watermark unmoved |
| 14:27:41 | **7** | done | terminal | swap acknowledges it |
| 14:28:22 | 7 | done | terminal | event lands while already looking |
| 14:28:27 | **8** | done | terminal | self-acks ~5s later, no focus change |
| 14:30:40 | 8 | done | chat | event 9 |
| 14:30:48 | 8 | done | chat | event 10 |
| 14:30:56 | **10** | done | terminal | one swap, **+2** |

So: it counts events, not looks, and a single acknowledgement covers everything outstanding.

## Why writing to it failed

A "Mark read" control was built on that model: count arrivals at `done` while the chat is showing, then write
`base + pending`. It wrote 14 → 16 correctly on its first press, and then **suppressed the next real dot** —
the watermark was ahead of Herdr's true event count, so a genuine finish raised nothing.

The counting was wrong, not the writing. Most likely cause: the app-level status read from `terminals()` moves
`done → idle → done` (AGENTS.md: "done turns idle once someone looks at it on any Herdr client"), so one turn
end can register as two events.

**This is the asymmetry that matters.** Undershooting leaves a stale dot, which a swap clears. Overshooting
silently swallows the next finish — you stop being told your agent is done, and nothing indicates why.
The watermark is monotonic, so an overshoot does not heal on its own.

The control was removed and the label put back to 14, the last value Herdr set itself.

## The lead worth following

`hc get --json <terminal>` also reports **`turn`** — a counter herdr-core keeps per terminal (17 when the
watermark was 14). If Herdr derives attention events from that, the correct target is computable rather than
reconstructed by watching transitions, and the whole counting problem disappears.

Anyone picking this up: establish the relationship between `turn` and `herdr.seen` across a dozen turns first,
with the terminal visible and hidden, before writing a single label.
