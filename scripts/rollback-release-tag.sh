#!/usr/bin/env bash
# A pushed tag necessarily already exists before CI starts. If CI fails,
# delete only the exact triggering tag when no GitHub release references it.
set -euo pipefail
: "${GH_TOKEN:?}" "${REPO:?}" "${TAG:?}" "${SOURCE_SHA:?}"
[[ "$TAG" =~ ^v(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)$ ]] || exit 0
snapshot=$(gh api --paginate "repos/$REPO/releases?per_page=100" | jq -sc --arg tag "$TAG" '[.[][] | select(.tag_name == $tag)]')
[[ "$snapshot" == '[]' ]] || { echo 'Release exists; tag retained.'; exit 0; }
# Use a list endpoint so an absent tag is not mistaken for a network failure.
refs=$(gh api --paginate "repos/$REPO/git/matching-refs/tags/$TAG" | jq -sr --arg ref "refs/tags/$TAG" '.[][] | select(.ref == $ref) | .object.sha')
[[ -n "$refs" ]] || exit 0
if [[ "$refs" == "$SOURCE_SHA" || "$refs" == "${PUSHED_OBJECT:-}" ]]; then
  gh api --method DELETE "repos/$REPO/git/refs/tags/$TAG" --silent
else
  echo 'Tag changed since trigger; retained.' >&2
  exit 1
fi
