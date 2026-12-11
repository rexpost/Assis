#!/usr/bin/env bash
# Print a canonical, complete checksum manifest for a flat release asset directory.
# Only known deliverable types, safe filenames and nonempty regular files are accepted.
set -euo pipefail
export LC_ALL=C
: "${1:?asset directory required}"
cd -- "$1"
shopt -s dotglob nullglob
payloads=()
exe=0
apk=0
msi=0
aab=0
for file in *; do
  [[ -f "$file" && ! -L "$file" && -s "$file" ]] || { echo 'Unexpected or empty release entry.' >&2; exit 1; }
  [[ "$file" =~ ^[A-Za-z0-9][A-Za-z0-9._-]*$ ]] || { echo 'Unsafe release asset filename.' >&2; exit 1; }
  case "$file" in
    SHA256SUMS.txt) continue ;;
    *.exe) exe=$((exe + 1)) ;;
    *.apk) apk=$((apk + 1)) ;;
    *.msi) msi=$((msi + 1)) ;;
    *.aab) aab=$((aab + 1)) ;;
    *) echo 'Unexpected release asset type.' >&2; exit 1 ;;
  esac
  payloads+=("$file")
done
[[ "$exe" == 1 && "$apk" == 1 && "$msi" -le 1 && "$aab" -le 1 ]] || { echo 'Unexpected native asset count.' >&2; exit 1; }
sha256sum -- "${payloads[@]}"
