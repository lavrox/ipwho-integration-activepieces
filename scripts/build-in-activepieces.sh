#!/usr/bin/env bash
# Builds, lints, tests and bundles this piece inside a pinned checkout of the
# Activepieces repository. A piece cannot be built on its own: it depends on the
# Activepieces framework packages, and the published file has them inlined.
#
#   scripts/build-in-activepieces.sh          # needs git, node, npm and bun
#
# Output: .out/ipwho-piece-ipwho-org-<version>.tgz (the file that goes to npm).
# Heavy: it installs the whole Activepieces workspace (several GB of disk).
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
# Activepieces main when this piece was written. Raise it on purpose, then re-run.
UPSTREAM_SHA="9fac8f00cee4e3d70ead17c06ee7f75b0cff6db3"
# Kept OUTSIDE this repo: the test tooling looks for tsconfig files upwards and gets confused by a nested copy.
WORK="${WORK_DIR:-${RUNNER_TEMP:-$(dirname "$ROOT")}/ipwho-activepieces-upstream}"
OUT="$ROOT/.out"

if [ ! -d "$WORK/.git" ]; then
  git init -q "$WORK"
  git -C "$WORK" remote add origin https://github.com/activepieces/activepieces.git
  git -C "$WORK" fetch -q --depth 1 origin "$UPSTREAM_SHA"
  git -C "$WORK" checkout -q FETCH_HEAD
fi

PIECE="$WORK/packages/pieces/community/ipwho-org"
rm -rf "$PIECE"
mkdir -p "$PIECE"
(cd "$ROOT" && cp -r package.json tsconfig.json tsconfig.lib.json .eslintrc.json vitest.config.ts src test "$PIECE"/)

cd "$WORK"
echo "--- install (Activepieces workspace)"
bun install --ignore-scripts

echo "--- build the framework packages the piece uses"
for p in core/utils core/piece-types pieces/framework pieces/common; do
  (cd "packages/$p" && npm run build)
done

cd "$PIECE"
echo "--- build the piece"
npm run build
echo "--- lint"
npx eslint 'src/**/*.ts' 'test/**/*.ts'
echo "--- tests"
npx vitest run

echo "--- bundle (Activepieces' own publish step, minus the upload)"
cat > "$WORK/ipwho-bundle.ts" <<'TS'
import { preparePieceDistForPublish } from './packages/cli/src/lib/utils/prepare-piece-utils'
preparePieceDistForPublish(process.argv[2]).then(() => console.log('BUNDLE OK')).catch((e: unknown) => { console.error('BUNDLE FAIL', e); process.exit(1) })
TS
(cd "$WORK" && bun run ipwho-bundle.ts "$PIECE")

echo "--- check the built file"
node -e "
const m = require('$PIECE/dist/src/index.js');
const p = m.ipwhoOrg;
const names = Object.keys(p.actions());
console.log(p.displayName, names.join(','));
const want = ['lookup_ip', 'bulk_lookup', 'lookup_my_ip', 'custom_api_call'];
if (want.some((n) => !names.includes(n)) || names.length !== want.length) { console.error('unexpected actions'); process.exit(1); }
"
mkdir -p "$OUT"
rm -f "$OUT"/*.tgz
(cd "$PIECE/dist" && npm pack --pack-destination "$OUT" >/dev/null)
FILES="$(tar -tzf "$OUT"/*.tgz | sort | tr '\n' ' ')"
echo "files in package: $FILES"
[ "$FILES" = "package/package.json package/src/index.js " ] || { echo "unexpected package contents"; exit 1; }
sha256sum "$OUT"/*.tgz
