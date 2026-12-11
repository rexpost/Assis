#!/usr/bin/env bash
# JVM-only policy checks. This does not compile or exercise Android plugins.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."
command -v kotlinc >/dev/null
command -v java >/dev/null
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
workspace=apps/desktop/src-tauri/android-workspace
device=apps/desktop/src-tauri/android-device
kotlinc "$workspace/SafPolicy.kt" "$workspace/SafVersionCache.kt" "$workspace/SafEditPolicy.kt" \
  "$device/DevicePolicy.kt" "$device/TermuxPolicy.kt" "$device/VoicePolicy.kt" \
  "$device/OrganizerPolicy.kt" tests/android/*PolicyTest.kt \
  -jvm-target 1.8 -include-runtime -d "$tmp/policies.jar"
for source in tests/android/*PolicyTest.kt; do
  name=${source##*/}
  java -cp "$tmp/policies.jar" "com.forgeai.app.${name%.kt}Kt"
done
