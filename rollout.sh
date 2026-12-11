#!/bin/sh
# Rolls a template change out to packages: for each one, on a new branch from an up-to-date main, runs sync.js,
# commits whatever changed, pushes and opens a pull request. Packages with nothing to change are skipped.
#
#   ./rollout.sh <branch> "<commit message>" ../compound-calc ../hownow ...
set -e

if [ $# -lt 3 ]; then
    echo 'Usage: ./rollout.sh <branch> "<commit message>" <package-dir>...' >&2
    exit 2
fi
branch=$1
message=$2
shift 2
sync="$(cd "$(dirname "$0")" && pwd)/sync.js"

for dir in "$@"; do
    name=$(basename "$dir")
    (
        cd "$dir"
        if [ -n "$(git status --porcelain)" ]; then
            echo "✗ $name: has uncommitted changes, skipped"
            exit 0
        fi
        git switch --quiet main
        git pull --quiet --ff-only
        node "$sync" . >/dev/null || true
        if [ -z "$(git status --porcelain)" ]; then
            echo "✓ $name: already up to date"
            exit 0
        fi
        git switch --quiet --create "$branch"
        git add --all
        git commit --quiet --message "$message"
        git push --quiet --set-upstream origin "$branch"
        left=$(node "$sync" --check . | sed -n '2,$p')
        url=$(gh pr create --base main --head "$branch" --title "$message" \
            --body "Brings the shared templates from cmcnulty/workflows up to date (\`node ../workflows/sync.js\`).")
        git switch --quiet main
        echo "→ $name: $url"
        if [ -n "$left" ]; then
            echo "  still to do by hand:"
            echo "$left"
        fi
    )
done
