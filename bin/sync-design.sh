#!/usr/bin/env bash
#
# Pull the Anthias design system into src/styles/vendor/.
#
# The styles are copied rather than shared, so this script exists to make
# a resync a diff instead of an archaeology session. It records the ref
# it pulled from in src/styles/vendor/ANTHIAS_REF.
#
# Usage:
#   bin/sync-design.sh                 # clone Anthias at ANTHIAS_REF
#   ANTHIAS_REPO=../Anthias bin/sync-design.sh   # use a local checkout
#
set -euo pipefail

ANTHIAS_REMOTE="${ANTHIAS_REMOTE:-https://github.com/Screenly/Anthias.git}"
ANTHIAS_REF="${ANTHIAS_REF:-master}"
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
VENDOR="$ROOT/src/styles/vendor"
STATIC="src/anthias_server/app/static"

cleanup() { [ -n "${TMP:-}" ] && rm -rf "$TMP"; }
trap cleanup EXIT

if [ -n "${ANTHIAS_REPO:-}" ]; then
  SRC="$(cd "$ANTHIAS_REPO" && pwd)"
  REF="$(git -C "$SRC" rev-parse --short HEAD 2>/dev/null || echo 'local')"
  echo "Syncing from local checkout $SRC ($REF)"
else
  TMP="$(mktemp -d)"
  echo "Cloning $ANTHIAS_REMOTE at $ANTHIAS_REF"
  git clone --depth 1 --branch "$ANTHIAS_REF" "$ANTHIAS_REMOTE" "$TMP/anthias" >/dev/null 2>&1
  SRC="$TMP/anthias"
  REF="$(git -C "$SRC" rev-parse --short HEAD)"
fi

mkdir -p "$VENDOR" "$ROOT/public/icons"

cp "$SRC/$STATIC/sass/_variables.scss" "$VENDOR/_variables.scss"
cp "$SRC/$STATIC/sass/_styles.scss" "$VENDOR/_styles.scss"

# Only the @theme block travels. The @source globs upstream declares
# point at Django templates, which do not exist here.
awk '
  /^@theme[[:space:]]*\{/ { inside = 1 }
  inside { print }
  inside && /^\}/ { inside = 0 }
' "$SRC/$STATIC/src/tailwind.css" > "$VENDOR/_tokens.css"

if [ ! -s "$VENDOR/_tokens.css" ]; then
  echo "error: no @theme block found in upstream tailwind.css" >&2
  exit 1
fi

cp "$SRC/$STATIC/img/"*.svg "$ROOT/public/icons/"

printf '%s\n' "$REF" > "$VENDOR/ANTHIAS_REF"
echo "Synced design system from Anthias $REF"
