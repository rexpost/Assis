#!/usr/bin/env bash
# Called only by the publishing job after both native builds have succeeded.
set -euo pipefail
[[ "${VERIFY_ONLY:-false}" != true ]] || { echo "Build-only run cannot publish." >&2; exit 1; }
: "${GH_TOKEN:?}" "${REPO:?}" "${TAG:?}" "${VERSION:?}" "${SOURCE_SHA:?}" "${GITHUB_RUN_ID:?}"
[[ "$TAG" == "v$VERSION" && "$VERSION" =~ ^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)$ ]]
[[ "$SOURCE_SHA" =~ ^[0-9a-f]{40}$ ]]
[[ -f release-assets/SHA256SUMS.txt && ! -L release-assets/SHA256SUMS.txt ]]
# Recompute the complete canonical manifest before any remote mutation.
# Never trust an incomplete manifest, a duplicate entry or an external path.
manifest=$(bash "$(dirname "${BASH_SOURCE[0]}")/release-assets.sh" release-assets)
printf '%s\n' "$manifest" | cmp - release-assets/SHA256SUMS.txt

release_snapshot() { gh api --paginate "repos/$REPO/releases?per_page=100" | jq -sc --arg tag "$TAG" '[.[][] | select(.tag_name == $tag)]'; }
existing=$(release_snapshot)
[[ "$existing" == '[]' ]] || { echo 'A release with this tag already exists; refusing overwrite.' >&2; exit 1; }
draft_title="ForgeAI $VERSION (draft run $GITHUB_RUN_ID)"
created_tag=false
notes_file=
cleanup_on_failure() {
  code=$?
  trap - EXIT
  if [[ -n "$notes_file" ]]; then rm -f "$notes_file" || true; fi
  if [[ "$code" == 0 ]]; then return; fi
  # Only delete this run's unpublished draft. Never touch a published release.
  snapshot=$(release_snapshot) || exit "$code"
  draft_id=$(jq -r --arg title "$draft_title" '.[] | select(.draft == true and .name == $title) | .id' <<< "$snapshot")
  if [[ -n "$draft_id" ]]; then
    gh api --method DELETE "repos/$REPO/releases/$draft_id" --silent || exit "$code"
  fi
  snapshot=$(release_snapshot) || exit "$code"
  if [[ "$created_tag" == true && "$snapshot" == '[]' ]]; then
    current=$(gh api "repos/$REPO/git/ref/tags/$TAG" --jq '.object.sha') || exit "$code"
    if [[ "$current" == "$SOURCE_SHA" ]]; then gh api --method DELETE "repos/$REPO/git/refs/tags/$TAG" --silent || true; fi
  fi
  exit "$code"
}
trap cleanup_on_failure EXIT
if [[ "$GITHUB_EVENT_NAME" == workflow_dispatch ]]; then
  # POST is atomic: an existing tag causes failure, never an update.
  gh api --method POST "repos/$REPO/git/refs" -f "ref=refs/tags/$TAG" -f "sha=$SOURCE_SHA" --silent
  created_tag=true
else
  current=$(gh api "repos/$REPO/git/ref/tags/$TAG" --jq '.object.sha')
  [[ "$current" == "$SOURCE_SHA" || "$current" == "$PUSHED_OBJECT" ]] || { echo 'Tag moved after the build.' >&2; exit 1; }
fi
notes_file=$(mktemp)
range="$SOURCE_SHA"
if [[ -n "${PREVIOUS_TAG:-}" ]]; then
  git merge-base --is-ancestor "${PREVIOUS_TAG}^{commit}" "$SOURCE_SHA"
  range="${PREVIOUS_TAG}^{commit}..$SOURCE_SHA"
fi
{
  printf '## Changes in ForgeAI %s\n\n' "$VERSION"
  git log --no-show-signature --format='- %h %s' "$range"
} > "$notes_file"
gh release create "$TAG" release-assets/* --repo "$REPO" --verify-tag --draft --title "$draft_title" --notes-file "$notes_file"
# Check exact asset count, name, byte size and server-reported digest before publishing.
snapshot=$(release_snapshot)
assets=(release-assets/*)
jq -e --arg title "$draft_title" --argjson count "${#assets[@]}" 'length == 1 and any(.[]; .draft == true and .name == $title and (.assets | length) == $count)' <<< "$snapshot" >/dev/null
for file in "${assets[@]}"; do
  name=${file##*/}
  size=$(stat -c %s -- "$file")
  [[ "$size" -gt 0 ]]
  digest=$(sha256sum -- "$file")
  digest="sha256:${digest%% *}"
  # The GitHub REST API reports the server-calculated digest of uploaded bytes.
  # Missing digests or non-uploaded assets are not sufficient for publication.
  jq -e --arg title "$draft_title" --arg name "$name" --argjson size "$size" --arg digest "$digest" 'any(.[]; .draft == true and .name == $title and any(.assets[]; .name == $name and .size == $size and .state == "uploaded" and .digest == $digest))' <<< "$snapshot" >/dev/null
done
current=$(gh api "repos/$REPO/git/ref/tags/$TAG" --jq '.object.sha')
if [[ "$GITHUB_EVENT_NAME" == workflow_dispatch ]]; then
  [[ "$current" == "$SOURCE_SHA" ]]
else
  [[ "$current" == "$SOURCE_SHA" || "$current" == "$PUSHED_OBJECT" ]]
fi
gh release edit "$TAG" --repo "$REPO" --draft=false --title "ForgeAI $VERSION"
