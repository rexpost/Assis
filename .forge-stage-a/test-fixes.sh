#!/usr/bin/env bash
set -euo pipefail
f=tests/e2e/onboarding.spec.ts
[ -f "$f" ] || exit 0
sed -i "/greeting\.ts/{/\.first()/!s/{ exact: true })/{ exact: true }).first()/}" "$f"
sed -i "s/{ name: 'تنظیمات' }/{ name: 'تنظیمات', exact: true }/" "$f"
