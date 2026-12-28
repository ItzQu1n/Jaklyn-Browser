#!/bin/bash
# Publish the apt/dnf repository (repo/) to GitHub Pages on the gh-pages branch.
#
# The gh-pages root IS the repo root, so:
#   apt: https://itzqu1n.github.io/Jaklyn-Browser/ (stable/main)
#   dnf: https://itzqu1n.github.io/Jaklyn-Browser/rpm/
#
# Generated metadata files are gitignored on the main branches, so this
# copies the working tree of repo/ (including ignored files) into a gh-pages
# worktree instead of using git subtree.
#
# Usage: ./scripts/repo/publish-pages.sh
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
PAGES_DIR="/tmp/opencode/jaklyn-pages"

cleanup() {
  git -C "$REPO_ROOT" worktree remove --force "$PAGES_DIR" 2>/dev/null || true
  rm -rf "$PAGES_DIR"
}
trap cleanup EXIT

git -C "$REPO_ROOT" fetch origin gh-pages
rm -rf "$PAGES_DIR"
git -C "$REPO_ROOT" worktree add --detach "$PAGES_DIR" origin/gh-pages

# Copy the full repo tree (ignored files included) to the Pages root.
mkdir -p "$PAGES_DIR"
cp -r "$REPO_ROOT/repo/." "$PAGES_DIR/"
touch "$PAGES_DIR/.nojekyll"

cd "$PAGES_DIR"
git add -A
if git diff --cached --quiet; then
  echo "gh-pages already up to date; nothing to publish."
  exit 0
fi
git commit -m "Publish apt/dnf package repository ($(date -u '+%Y-%m-%d %H:%M UTC'))"
git push origin HEAD:gh-pages

echo "=== Published to gh-pages ==="
echo "apt: https://itzqu1n.github.io/Jaklyn-Browser/ (stable main)"
echo "dnf: https://itzqu1n.github.io/Jaklyn-Browser/rpm/"
