#!/usr/bin/env bash
# Upstream compatibility report: every change since the upstream release we track must live in Sedra's
# extension area (foulad/, .github/workflows/foulad-*). Exit 1 if an upstream file was modified.
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"
BASE="${1:-v2.23.1}"
git rev-parse -q --verify "refs/tags/$BASE" >/dev/null || git fetch -q upstream "refs/tags/$BASE:refs/tags/$BASE"
OUT=$(git diff --name-only "$BASE" HEAD -- . ':(exclude)foulad/**' ':(exclude).github/workflows/foulad-*.yml' || true)
echo "Base: $BASE  Head: $(git rev-parse --short HEAD)"
echo "Sedra files changed: $(git diff --name-only "$BASE" HEAD -- foulad .github/workflows | wc -l | tr -d ' ')"
if [ -n "$OUT" ]; then echo "UPSTREAM FILES MODIFIED:"; echo "$OUT"; exit 1; fi
echo "Upstream files modified: 0"
git diff --quiet "$BASE" HEAD -- LICENSE ENTERPRISE-LICENSE.md && echo "Upstream licence files: unchanged"
