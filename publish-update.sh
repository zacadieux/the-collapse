#!/bin/sh
# Publish the current version of The Collapse to the Cadieux Creations launcher.
#   ./publish-update.sh "What changed in this version"
# Packs app/ into update/the-collapse-<version>.zip (version from package.json)
# and writes update/latest.json. Commit and push afterwards; launchers pick
# it up within about 30 minutes, or right away with Check for updates.
set -e
cd "$(dirname "$0")"
node build.mjs
ver=$(node -p "require('./package.json').version" 2>/dev/null || sed -n 's/.*"version": *"\([^"]*\)".*/\1/p' package.json | head -1)
notes=$(printf '%s' "${1:-}" | sed 's/\\/\\\\/g; s/"/\\"/g')
name="the-collapse-$ver.zip"
mkdir -p update
rm -f update/the-collapse-*.zip
(cd app && zip -qrX "../update/$name" . -x '.*')
sum=$(sha256sum "update/$name" | cut -d' ' -f1)
build=$(echo "$ver" | awk -F. '{print $1 * 10000 + $2 * 100 + $3}')
cat > update/latest.json <<JSON
{
 "build": $build,
 "version": "$ver",
 "notes": "$notes",
 "web": { "file": "$name", "sha256": "$sum" }
}
JSON
echo "Wrote update/$name and update/latest.json for $ver."
echo "Now: git add -A && git commit -m \"The Collapse $ver\" && git push"
