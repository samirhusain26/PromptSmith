#!/usr/bin/env bash
# Build dist/PromptSmith-<version>.zip with runtime files only.
set -euo pipefail
cd "$(dirname "$0")/.."

version=$(sed -n 's/.*"version": *"\([^"]*\)".*/\1/p' manifest.json | head -1)
[ -n "$version" ] || { echo "no version in manifest.json" >&2; exit 1; }

files=(manifest.json *.js *.html *.css icons)
# Optional assets: ship only if the manifest or code references them.
for f in usage.mov PRIVACY_POLICY.md; do
  [ -f "$f" ] && grep -qF "$f" manifest.json *.js *.html && files+=("$f")
done

out="dist/PromptSmith-$version.zip"
mkdir -p dist && rm -f "$out"
zip -rq "$out" "${files[@]}" -x '*.DS_Store'
echo "$out"
