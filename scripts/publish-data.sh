#!/usr/bin/env bash
# 수집된 데이터 폴더를 'data' 브랜치에 커밋 1개짜리로 강제 푸시합니다.
# (매번 히스토리를 새로 만들어 저장소 용량이 커지지 않게 함)
set -euo pipefail
OUT="$1"; MSG="${2:-update}"
: "${GITHUB_REPOSITORY:?GITHUB_REPOSITORY 필요}"
: "${GH_TOKEN:?GH_TOKEN 필요}"
cd "$OUT"
rm -rf .git
cat > README.md <<'MD'
# data branch (자동 생성)
GitHub Actions(`collect.yml`)가 15분마다 덮어쓰는 수집 데이터입니다. 직접 수정하지 마세요.
MD
git init -q -b data
git config user.name "anfield-bot"
git config user.email "41898282+github-actions[bot]@users.noreply.github.com"
git add -A
git commit -qm "data: ${MSG} $(date -u +%Y-%m-%dT%H:%M:%SZ)"
git push -qf "https://x-access-token:${GH_TOKEN}@github.com/${GITHUB_REPOSITORY}.git" data
echo "published data (${MSG})"
