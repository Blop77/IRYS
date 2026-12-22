#!/usr/bin/env bash
# Builds Irys's Blackboard MCP with document versions added, and runs its tests.
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
OUT="$HERE/irys"
COMMIT=df4904836f9132288ecc110192798d59ab00f943

if [ -e "$OUT" ]; then
  echo "$OUT already exists. Delete it to build again." >&2
  exit 1
fi
git init -q "$OUT"
cd "$OUT"
git fetch -q --depth 1 https://github.com/dl1683/irys-stateful-swarms "$COMMIT"
git -c advice.detachedHead=false checkout -q FETCH_HEAD
git apply "$HERE/document-versions.patch"

cd packages/blackboard-mcp
# The patch carries copies of these files. They must not drift from the originals.
for f in text facts match depend; do
  sed 's/\.ts";$/.js";/' "$HERE/../packages/core/src/$f.ts" | diff - "src/match/$f.ts"
done
npm ci --silent
npm run -s build
npm test
echo
echo "Add it to Claude Code with:"
echo "  claude mcp add blackboard -- node \"$PWD/dist/index.js\""
