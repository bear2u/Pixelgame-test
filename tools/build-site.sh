#!/usr/bin/env bash
# build-site.sh [out=_site]: every game in games/ as ONE self-contained HTML (pixelcore build-single), plus the landing
# page from site/. The same script runs locally and in .github/workflows/pages.yml.
set -euo pipefail
cd "$(dirname "$0")/.."
OUT="${1:-_site}"; ROOT="$PWD"
rm -rf "$OUT"; mkdir -p "$OUT"
for g in games/*/; do
  id="$(basename "$g")"; mkdir -p "$OUT/$id"
  (cd "$g" && node "$ROOT/tools/pixelcore/build-single.mjs" index.html --out "$ROOT/$OUT/$id/index.html")
  cp "$OUT/$id/index.html" "$OUT/$id/$id.html"                      # the same file under its own name, to download
  for f in manifest.webmanifest icon-192.png icon-512.png; do [ -f "$g$f" ] && cp "$g$f" "$OUT/$id/"; done
done
cp -R site/. "$OUT/"
touch "$OUT/.nojekyll"
echo "site -> $OUT"; ls "$OUT"
