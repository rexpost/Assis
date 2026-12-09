#!/usr/bin/env bash
set -euo pipefail
f=tests/e2e/onboarding.spec.ts
[ -f "$f" ] || exit 0
sed -i "/greeting\.ts/{/\.first()/!s/{ exact: true })/{ exact: true }).first()/}" "$f"
sed -i "s/{ name: 'تنظیمات' }/{ name: 'تنظیمات', exact: true }/" "$f"
m=apps/desktop/src/features/models/ModelPicker.tsx
if [ -f "$m" ]; then
  sed -i "s#/\[\\\\r\\\\n\\\\u0000-\\\\u001f\]/\.test(id)#id.split('').some(ch => ch.charCodeAt(0) < 32)#" "$m"
fi
