#!/bin/sh
# Shows a page in Over9k's Preview, from a terminal or an agent:
#   preview.sh <address> [side|full]     e.g. preview.sh 3000, preview.sh localhost:5173/login full
#   preview.sh app [side|full]           the simulator or emulator instead
# It goes to the project (space) of the folder you run it in. Over9k's tab bar
# picks the request up within a second (~/.cache/over9k/preview-request.json).
[ -n "${1:-}" ] || { sed -n '2,6p' "$0" | sed 's/^# \{0,1\}//'; exit 2; }
case "${2:-}" in ""|side|full) ;; *) echo "preview: the view is side or full" >&2; exit 2 ;; esac
dir="${XDG_CACHE_HOME:-$HOME/.cache}/over9k"; mkdir -p "$dir"
esc() { printf '%s' "$1" | sed 's/\\/\\\\/g; s/"/\\"/g'; }
printf '{"target": "%s", "view": "%s", "folder": "%s"}\n' "$(esc "$1")" "${2:-}" "$(esc "$(pwd -P)")" > "$dir/preview-request.json.tmp" &&
  mv "$dir/preview-request.json.tmp" "$dir/preview-request.json"
