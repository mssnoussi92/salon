#!/usr/bin/env bash
# infra/bin/tmdb-share.sh: sends measure M1 (infra/runbook/v0.2/M1-tmdb-share.sh) through
# infra-push.sh, with the program built from this checkout put into it. Orchestrator only, after the
# owner's yes. It refuses files that no commit has: the server's root runs reviewed ones alone.
#
# Usage: infra/bin/tmdb-share.sh [--dry-run]
#   --dry-run   builds the step into infra/out/ and connects to nothing
set -euo pipefail

INFRA=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)
REPO=$(cd "$INFRA/.." && pwd)
STEP=$INFRA/runbook/v0.2/M1-tmdb-share.sh

dry=()
case "$#:${1:-}" in
0:) ;;
1:--dry-run) dry=(--dry-run) ;;
*)
	sed -n '2,7p' "$0" | sed 's/^# \{0,1\}//'
	exit 2
	;;
esac

if [ ${#dry[@]} -eq 0 ]; then
	changed=$(git -C "$REPO" status --porcelain -- infra server packages pnpm-lock.yaml)
	if [ -n "$changed" ]; then
		echo "tmdb-share: this checkout has changes that no commit has" >&2
		exit 2
	fi
fi

out=$INFRA/out/tmdb-share
mkdir -p "$out"
node "$REPO/server/companion/bench/tmdb-share-build.ts" "$out/program.mjs"
echo >>"$out/program.mjs" # the line after it ends the program: it needs one of its own
if grep -qxF SALON_PROGRAM "$out/program.mjs"; then
	echo "tmdb-share: the program has the line that ends it" >&2
	exit 2
fi
sed -e "/^@@PROGRAM@@\$/{r $out/program.mjs" -e 'd}' "$STEP" >"$out/M1-tmdb-share.sh"
exec "$INFRA/bin/infra-push.sh" --ct 110 "${dry[@]}" M1-tmdb-share "$out/M1-tmdb-share.sh"
