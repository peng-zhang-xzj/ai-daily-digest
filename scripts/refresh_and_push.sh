#!/usr/bin/env bash
# Refresh data locally and push to GitHub so the dashboard stays current.
# Reads the GitHub token from ~/.gh_token (never hardcoded). Safe to run daily.
# Exits 0 even if push is skipped/fails, so the digest step still proceeds.
set -uo pipefail

# Resolve the repo root from this script's own location (robust to being moved).
REPO="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$REPO" || exit 1

echo "[refresh] fetching sources..."
python3 scripts/fetch.py || { echo "[refresh] fetch failed"; exit 0; }

TOKEN_FILE="$HOME/.gh_token"
if [ ! -s "$TOKEN_FILE" ]; then
  echo "[refresh] no ~/.gh_token -> skip push (data refreshed locally only)"
  exit 0
fi
TOKEN="$(tr -d '\r\n' < "$TOKEN_FILE")"
REMOTE="https://peng-zhang-xzj:${TOKEN}@github.com/peng-zhang-xzj/ai-daily-digest.git"

# Snapshot freshly fetched data/*.json BEFORE syncing with remote so remote stale/empty
# data commits (or 3-way JSON merges) can never overwrite or corrupt local fresh data.
TMP_DATA="$(mktemp -d)"
trap 'rm -rf "$TMP_DATA"' EXIT
cp -f data/*.json "$TMP_DATA/"

if ! git fetch -q "$REMOTE" main >/dev/null 2>&1; then
  echo "[refresh] WARNING: fetch failed (token revoked/network?) — data refreshed locally, online dashboard NOT synced"
  exit 0
fi

# Reset working-tree data/ to HEAD (handles both modified and newly added untracked data/*.json)
# so rebase onto FETCH_HEAD never fails on data/.
rm -f data/*.json
git checkout -- data/ >/dev/null 2>&1 || true

if ! git rebase -q FETCH_HEAD >/dev/null 2>&1; then
  git rebase --abort >/dev/null 2>&1 || true
  if [ -z "$(git status --porcelain -- . ':!data/*.json')" ] && \
     git diff --quiet HEAD FETCH_HEAD -- . ':!data/*.json'; then
    # Only unpushed data commits differed from remote and worktree outside data/ is clean.
    git reset --hard -q FETCH_HEAD
  else
    cp -f "$TMP_DATA"/*.json data/
    echo "[refresh] WARNING: rebase conflict or unpushed/dirty changes outside data/ — data refreshed locally, online dashboard NOT synced"
    exit 0
  fi
fi

# Always lay freshly fetched local data/*.json cleanly on top of latest remote main.
cp -f "$TMP_DATA"/*.json data/

git add data/*.json
if git diff --cached --quiet; then
  echo "[refresh] no data change, nothing to push"
  exit 0
fi
git -c user.name="daily-digest-bot" -c user.email="noreply@local" \
    commit -q -m "data: auto refresh $(date -u +%Y-%m-%dT%H:%MZ)"

if git push "$REMOTE" main >/dev/null 2>&1; then
  echo "[refresh] pushed OK"
else
  echo "[refresh] WARNING: push failed (token revoked/network?) — data refreshed locally, online dashboard NOT synced"
fi
exit 0
