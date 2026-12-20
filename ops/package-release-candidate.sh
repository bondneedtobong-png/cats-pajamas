#!/usr/bin/env bash
# This script packages only; it does not read production settings or open a connection.
set -euo pipefail
[[ $# -eq 1 && "${1:-}" = /* ]] || { echo 'usage: package-release-candidate.sh /absolute/new-output-directory' >&2; exit 2; }
root=$(git rev-parse --show-toplevel)
cd "$root"
target=$1
commit=$(git rev-parse --verify HEAD)
[[ "$commit" =~ ^[a-f0-9]{40}$ ]]
git diff --quiet HEAD -- .
git diff --cached --quiet HEAD -- .
for required in dist/index.html dist/404.html dist/menu/index.html; do
  [[ -f "$required" && ! -L "$required" && -s "$required" ]] || { echo "missing $required" >&2; exit 1; }
done
[[ -d dist/assets && ! -L dist && ! -L dist/assets ]]
if find dist -mindepth 1 \( ! -type f ! -type d -o -name '.*' -o -name '*.pem' -o -name '*.key' -o -name '*.dump' -o -name '*.sql' -o -name '*.tar*' -o -name '*.zip' -o -name '*.map' \) -print -quit | grep -q .; then
  echo 'frontend contains an unexpected file type, private naming pattern, or symbolic link' >&2
  exit 1
fi
if git ls-tree -r "$commit" -- api src server.js bot-start.js package.json package-lock.json |
   awk '$1 != "100644" && $1 != "100755" { unexpected=1 } END { exit !unexpected }'; then
  echo 'backend source tree contains a symlink or submodule' >&2
  exit 1
fi
# Validate archived path names too: no dotfiles, private key files, data archives or database state.
if git ls-tree -r --name-only "$commit" -- api src server.js bot-start.js package.json package-lock.json |
  LC_ALL=C grep -Ei -e '(^|/)\.[^/]' -e '\.(pem|key|pfx|dump|tar|gz|zip|sql)$'; then
  echo 'backend source tree contains unexpected file naming' >&2
  exit 1
fi
umask 077
mkdir -- "$target"
# Preserve the deployed allowlist; these legacy draft PNGs are tracked but not served.
tar -C dist -czf "$target/frontend.tar.gz" --exclude-from="$root/ops/frontend-release-exclusions.txt" .
git archive --format=tar.gz --output="$target/backend-source.tar.gz" "$commit" -- \
  api src server.js bot-start.js package.json package-lock.json
printf '%s\n' "$commit" > "$target/COMMIT"
(
  cd "$target"
  sha256sum COMMIT frontend.tar.gz backend-source.tar.gz > SHA256SUMS
  sha256sum -c SHA256SUMS
)
