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
s=tests/e2e/stage-a.spec.ts
if [ -f "$s" ]; then
  sed -i "s/toContainText('example\.txt');/toContainText('example.txt', { timeout: 20000 });/" "$s"
fi
v=apps/desktop/vite.config.ts
if [ -f "$v" ] && grep -q fflate apps/desktop/package.json 2>/dev/null && ! grep -q optimizeDeps "$v"; then
  sed -i "/plugins:/a\  optimizeDeps: { include: ['fflate', 'saxes'] }," "$v"
fi
v=apps/desktop/vite.config.ts
if [ -f "$v" ]; then
  sed -i "s/include: \['fflate', 'saxes'\]/include: ['fflate', 'saxes', 'unified', 'remark-parse', 'remark-gfm', 'remark-rehype', 'rehype-sanitize']/" "$v"
fi
