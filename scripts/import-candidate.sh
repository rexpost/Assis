#!/usr/bin/env bash
# Import this source archive into a real checkout without rewriting remote history.
# Usage: bash /path/to/candidate/scripts/import-candidate.sh /path/to/real/Assis [--push]
set -euo pipefail
if [[ $# -lt 1 || $# -gt 2 || ( $# -eq 2 && "$2" != --push ) ]]; then
  echo 'Usage: import-candidate.sh /path/to/real/Assis [--push]' >&2; exit 2
fi
source_repo=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd -P)
target_repo=$(cd "$1" && pwd -P)
[[ "$source_repo" != "$target_repo" ]]
original=eade6ab8b298da5d009f6f191c3f8aa64781fd76
snapshot=c9b47ef3e3c31eda6603ab4b61295389002f8d23
src() { git -C "$source_repo" "$@"; }
dst() { git -C "$target_repo" "$@"; }
fail() { echo "$*" >&2; exit 1; }
[[ -z "$(src status --porcelain --untracked-files=normal)" ]] || fail 'Candidate checkout is dirty.'
[[ -z "$(dst status --porcelain --untracked-files=normal)" ]] || fail 'Target checkout is dirty.'
[[ "$(dst symbolic-ref --quiet HEAD)" == refs/heads/main ]] || fail 'Target must already be on main.'
remote=$(dst remote get-url origin)
case "$remote" in
  https://github.com/rexpost/Assis|https://github.com/rexpost/Assis.git|git@github.com:rexpost/Assis.git|ssh://git@github.com/rexpost/Assis.git) ;;
  *) fail 'Target origin is not rexpost/Assis.';;
esac
dst fetch --no-tags origin main
[[ "$(dst rev-parse HEAD)" == "$original" && "$(dst rev-parse FETCH_HEAD)" == "$original" ]] || fail 'Main has changed; reconcile instead of overwriting.'
[[ "$(src rev-parse "$snapshot^{tree}")" == "$(dst rev-parse "$original^{tree}")" ]] || fail 'Source snapshot does not match the real base tree.'
src merge-base --is-ancestor "$snapshot" HEAD || fail 'Candidate history is not based on the supplied snapshot.'
[[ -z "$(src rev-list --merges "$snapshot..HEAD")" ]] || fail 'Candidate history must be linear.'
# Fetch the source objects locally, but do not merge its reconstructed root commit.
expected=$(src rev-parse HEAD)
dst fetch --no-tags "$source_repo" HEAD
[[ "$(dst rev-parse FETCH_HEAD)" == "$expected" ]] || fail 'Candidate changed while importing.'
parent=$original
while IFS= read -r commit; do
  [[ -n "$commit" ]] || continue
  tree=$(dst rev-parse "$commit^{tree}")
  # Replay each reviewed complete tree on the actual original main commit.
  # Preserve commit messages; commit identity is the authenticated operator's local Git identity.
  parent=$(dst log -1 --format=%B "$commit" | dst commit-tree "$tree" -p "$parent")
done < <(dst rev-list --reverse "$snapshot..$expected")
[[ "$(dst rev-parse "$parent^{tree}")" == "$(src rev-parse HEAD^{tree})" ]] || fail 'Candidate tree mismatch.'
[[ "$(dst rev-parse HEAD)" == "$original" && -z "$(dst status --porcelain --untracked-files=normal)" ]] || fail 'Target changed during import.'
dst merge --ff-only "$parent"
if [[ ${2:-} == --push ]]; then
  dst push origin refs/heads/main:refs/heads/main
fi
printf 'Imported candidate onto original main history: %s\n' "$parent"
