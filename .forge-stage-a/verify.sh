#!/usr/bin/env bash
set -Eeuo pipefail
BASE=816d153f8cfd9fbaa415fdf83790af4a2779efe3
HERE=$(cd -- "$(dirname -- "$0")" && pwd)
ROOT=$(git rev-parse --show-toplevel)
cd "$ROOT"
OUT=${FORGE_STAGE_OUT:-"$ROOT/../ForgeAI-Stage-A-Results"}
mkdir -p "$OUT"
OUT=$(cd "$OUT" && pwd)
REPORT="$OUT/STAGE-A-REPORT.md"
cp "$HERE/docs/STAGE-A-REPORT.md" "$REPORT"
STEP=preflight
trap 'rc=$?; if [ "$rc" -ne 0 ]; then printf "\n## Verification stopped\n\nFailed step: %s (exit %s). Later items and release remain unverified.\n" "$STEP" "$rc" >> "$REPORT"; rm -f "$OUT/ForgeAI-Stage-A.bundle"; fi' EXIT
exec > >(tee "$OUT/verification.log") 2>&1
[[ "$(git rev-parse HEAD)" == "$BASE" ]] || { echo "Expected base $BASE; refusing to alter a different checkout."; exit 1; }
[[ -z "$(git status --porcelain)" ]] || { echo 'Working tree must be clean.'; exit 1; }
[[ $(git branch --show-current) == stage-a-verified-candidate ]] || { echo 'Use a fresh stage-a-verified-candidate branch.'; exit 1; }
export CI=true
printf '\n## Actual verifier results\n\n' >> "$REPORT"
checks() {
  npm run check
  node --test tests/security/*.test.mjs tests/build/*.test.mjs
  git diff --check
}
STEP=baseline-docs
cat docs/PHASE2-REPORT.md docs/ROADMAP.md
STEP=baseline-dependencies
npm ci --no-audit --no-fund
STEP=baseline-streaming-fix
git apply --include='apps/desktop/src/hooks/tokenBatch.ts' "$HERE/patches/A1.patch"
python3 "$HERE/baseline-fix.py"
git diff --check
git diff > "$OUT/baseline-prerequisite.diff"
printf '\nBaseline corrected with guarded language updates, memoized messages and batched streaming before measurement.\n' >> "$REPORT"
STEP=baseline-checks
checks
printf -- '- Base lint/typecheck/unit/i18n/build/security checks: passed.\n' >> "$REPORT"
STEP=browser-install
npx playwright install --with-deps chromium
STEP=baseline-performance
cp "$HERE/perf-audit.mjs" scripts/perf-audit.mjs
node scripts/perf-audit.mjs --out "$OUT/baseline.json"
node --input-type=module - "$OUT/baseline.json" <<'JS'
import fs from 'node:fs';
const b=JSON.parse(fs.readFileSync(process.argv[2],'utf8'));
if(b.rows?.length !== 10 || !b.summary?.en || !b.summary?.fa || Object.values(b.summary).some(row=>Object.values(row).some(v=>typeof v!=='number'||!Number.isFinite(v)))) throw Error('Missing valid baseline metrics');
JS
printf -- '- Baseline benchmark: completed; see baseline.json and baseline.md.\n' >> "$REPORT"
STEP=restore-original-before-A1
git restore --source="$BASE" -- apps/desktop/src/app/App.tsx \
  apps/desktop/src/features/chat/ChatView.tsx \
  apps/desktop/src/features/chat/ChatMessageItem.tsx \
  apps/desktop/src/hooks/useChat.ts
rm -f apps/desktop/src/hooks/tokenBatch.ts

for stage in A1 A2 A3 A4; do
  STEP="$stage patch"
  git apply --check "$HERE/patches/$stage.patch"
  git apply "$HERE/patches/$stage.patch"
  bash "$HERE/test-fixes.sh"
  STEP="$stage dependencies"
  if ! git diff --quiet -- apps/desktop/package.json; then
    npm install --package-lock-only --ignore-scripts --no-audit --no-fund
    npm ci --no-audit --no-fund
  fi
  STEP="$stage checks"
  checks
  git diff --exit-code "$BASE" -- packages/permissions packages/providers/src/http.ts apps/desktop/src-tauri/capabilities
  STEP="$stage browser tests"
  npm run test:e2e
  if [[ "$stage" == A1 ]]; then
    STEP=A1-performance-regression
    node scripts/perf-audit.mjs --out "$OUT/after-a1.json" --compare "$OUT/baseline.json"
    { printf '# Performance measurements\n\n## Baseline\n\n'; cat "$OUT/baseline.md"; printf '\n## A1 candidate\n\n'; cat "$OUT/after-a1.md"; } > docs/PERF.md
  fi
  if [[ "$stage" == A4 ]]; then
    STEP=A4-final-performance
    node scripts/perf-audit.mjs --out "$OUT/after-a4.json"
    node --input-type=module - "$OUT/after-a4.json" <<'JS'
import fs from 'node:fs';
const b=JSON.parse(fs.readFileSync(process.argv[2],'utf8'));
if(b.rows?.length!==10 || Object.values(b.summary).some(x=>!(x.firstContentfulPaintMs<1500&&x.inputToNextPaintP95Ms<50&&x.streamFps>=57)) || b.rows.some(r=>r.horizontalOverflow||r.composerBottom>r.viewportHeight+2)) throw Error('Final performance or layout budget missed');
JS
    { printf '\n## Final A4 candidate\n\n'; cat "$OUT/after-a4.md"; } >> docs/PERF.md
  fi
  printf -- '- %s: patch, lint/typecheck/unit/i18n/build/security and browser suite passed.\n' "$stage" >> "$REPORT"
  if [[ "$stage" == A1 ]]; then printf -- '- A1 synthetic performance regression gate: passed.\n' >> "$REPORT"; fi
  if [[ "$stage" == A4 ]]; then printf -- '- A4 final synthetic performance and layout budgets: passed.\n' >> "$REPORT"; fi
  cp "$REPORT" docs/STAGE-A-REPORT.md
  STEP="$stage commit"
  git add -A
  git diff --cached --check
  git commit -m "feat(stage-${stage,,}): verified candidate $stage"
  printf '%s %s\n' "$stage" "$(git rev-parse HEAD)" >> "$OUT/commits.txt"
done
STEP=bundle
cp docs/PERF.md "$OUT/PERF.md"
git bundle create "$OUT/ForgeAI-Stage-A.bundle" refs/heads/stage-a-verified-candidate
git bundle verify "$OUT/ForgeAI-Stage-A.bundle"
printf '\nAutomated candidate gate passed. Physical device and live-provider acceptance remain unverified.\n' >> "$REPORT"
