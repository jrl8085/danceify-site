#!/bin/sh
# kit-sync.sh: copies the design kit files the site loads from the design-taste-frontend skill, byte for byte,
# and writes assets/KIT-VERSION.txt (the skill's version and the sha256 of every copied file).
#
#   sh tools/kit-sync.sh <skill folder>           copy the files listed in tools/kit-files.txt
#   sh tools/kit-sync.sh <skill folder> --check   copy nothing; exit 1 when a listed file differs from the skill's,
#                                                 KIT-VERSION.txt is out of date, or a kit file sits in assets/
#                                                 without being on the list
#
# <skill folder> is the folder that holds the skill's SKILL.md and assets/. The kit files must never be edited:
# the skill's gate fails a page that loads an edited copy (or a copy from an older skill version).
set -eu

root=$(cd "$(dirname "$0")/.." && pwd)
skill=${1:-}
mode=${2:-copy}
if [ -z "$skill" ] || [ ! -f "$skill/SKILL.md" ] || [ ! -d "$skill/assets" ]; then
  echo "usage: sh tools/kit-sync.sh <skill folder> [--check]   (the folder holding SKILL.md and assets/)" >&2
  exit 2
fi
case "$mode" in copy|--check) ;; *) echo "kit-sync: unknown option $mode" >&2; exit 2 ;; esac

list="$root/tools/kit-files.txt"
version=$(sed -n 's/.*tasteskill \([0-9][0-9.]*[0-9]\).*/\1/p' "$skill/SKILL.md" | head -n 1)
[ -n "$version" ] || { echo "kit-sync: no version found in $skill/SKILL.md" >&2; exit 2; }

if command -v sha256sum >/dev/null 2>&1; then sha() { sha256sum "$1" | cut -d ' ' -f 1; }
else sha() { shasum -a 256 "$1" | cut -d ' ' -f 1; }; fi

files=$(sed -e 's/[[:space:]]*$//' -e '/^#/d' -e '/^$/d' "$list")
problems=0
expected="tasteskill $version
files copied byte for byte from the skill's assets/ by tools/kit-sync.sh (list: tools/kit-files.txt)"

for f in $files; do
  src="$skill/assets/$f"
  dst="$root/assets/$f"
  if [ ! -f "$src" ]; then echo "kit-sync: the skill has no assets/$f" >&2; problems=$((problems + 1)); continue; fi
  if [ "$mode" = copy ]; then
    mkdir -p "$(dirname "$dst")"
    cp "$src" "$dst"
  fi
  if [ ! -f "$dst" ]; then echo "kit-sync: assets/$f is missing" >&2; problems=$((problems + 1)); continue; fi
  if ! cmp -s "$src" "$dst"; then echo "kit-sync: assets/$f differs from the skill's copy" >&2; problems=$((problems + 1)); continue; fi
  expected="$expected
$(sha "$dst")  assets/$f"
done

if [ "$mode" = copy ] && [ "$problems" -eq 0 ]; then
  printf '%s\n' "$expected" > "$root/assets/KIT-VERSION.txt"
fi
if [ "$(cat "$root/assets/KIT-VERSION.txt" 2>/dev/null)" != "$expected" ]; then
  echo "kit-sync: assets/KIT-VERSION.txt is out of date" >&2; problems=$((problems + 1))
fi

# a kit file (same path as one in the skill's assets/) that is not on the list was copied by hand
for dst in $(cd "$root" && find assets -type f \( -name '*.js' -o -name '*.css' \) 2>/dev/null); do
  f=${dst#assets/}
  if [ -f "$skill/assets/$f" ] && ! printf '%s\n' "$files" | grep -qx "$f"; then
    echo "kit-sync: assets/$f is a kit file but not on tools/kit-files.txt" >&2; problems=$((problems + 1))
  fi
done

n=$(printf '%s\n' "$files" | grep -c .)
if [ "$problems" -gt 0 ]; then echo "kit-sync: $problems problem(s)" >&2; exit 1; fi
if [ "$mode" = copy ]; then echo "kit-sync: $n files copied from tasteskill $version, all byte-identical"
else echo "kit-sync: $n files byte-identical to tasteskill $version"; fi
