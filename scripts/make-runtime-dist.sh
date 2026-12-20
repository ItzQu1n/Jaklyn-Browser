#!/bin/sh
# Assembles the trimmed Electron runtime dist from our engine build.
# Usage: scripts/make-runtime-dist.sh [output-dir]
#
# Env:
#   JAKLYN_ELECTRON_OUT  engine build dir (default ~/electron-src/src/out/Release)
set -e

OUT_DIR="${1:-$HOME/electron-build/dist-runtime}"
SRC="${JAKLYN_ELECTRON_OUT:-$HOME/electron-src/src/out/Release}"

# Languages kept in the runtime; everything else is dropped.
KEEP_LOCALES="en-US en-GB es es-419 fr de pt-BR ru zh-CN zh-TW ja ko hi ar"

[ -x "$SRC/electron" ] || { echo "No engine build at $SRC" >&2; exit 1; }

rm -rf "$OUT_DIR"
mkdir -p "$OUT_DIR"

for file in electron chrome_100_percent.pak chrome_200_percent.pak resources.pak \
  chrome_crashpad_handler icudtl.dat libEGL.so libGLESv2.so libffmpeg.so \
  libvk_swiftshader.so libvulkan.so.1 snapshot_blob.bin v8_context_snapshot.bin \
  vk_swiftshader_icd.json; do
  [ -f "$SRC/$file" ] && cp "$SRC/$file" "$OUT_DIR/"
done
cp "$SRC/chrome_sandbox" "$OUT_DIR/chrome-sandbox" 2>/dev/null || true
cp -r "$SRC/locales" "$SRC/resources" "$OUT_DIR/" 2>/dev/null || true

# Our engine source has no git tags, so the binary reports v0.0.0; tell
# electron-builder the Electron version it was built from.
printf '33.4.11\n' > "$OUT_DIR/version"

# Strip symbols (282 MB -> ~176 MB) - runtime does not need them.
strip --strip-unneeded "$OUT_DIR/electron"

# Drop languages that realistically won't be used.
for pak in "$OUT_DIR"/locales/*.pak; do
  name=$(basename "$pak" .pak)
  keep=false
  for lang in $KEEP_LOCALES; do
    [ "$lang" = "$name" ] && keep=true
  done
  if [ "$keep" = false ]; then
    rm -f "$pak" "$pak.info"
  fi
done

echo "Runtime dist: $OUT_DIR ($(du -sh "$OUT_DIR" | cut -f1)), locales kept: $(ls "$OUT_DIR/locales" | grep -c '\.pak$')"
