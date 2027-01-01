#!/usr/bin/env bash
# infra-push target: ct
# v0.2, measure M1 (CMP-06, US-72): what share of the films and series TMDB recognises, from what the
# staging companion has on the disk. Only infra/bin/tmdb-share.sh sends this step: it puts the program,
# one JavaScript file made of the companion's own readers, in the place of the line PROGRAM below.
#
# Read-only. The program runs as salon-staging, never as root, and Node lets it read the index files
# and TMDB's answers alone: not the key, no writing, no network, no other process. It comes through a
# pipe, so no file of it stays. The companions go on. Root reads the journal for it, one kind of line.
# Lowest priority; it is the first to go if memory runs out, and it ends after 15 minutes.
# Run:  ./infra/bin/tmdb-share.sh [--dry-run]
# Undo: nothing to undo
[ -n "${SALON_PUSH:-}" ] || { echo "Run this through infra/bin/tmdb-share.sh" >&2; exit 2; }
in_salon_ct

user=salon-staging
indexes=/var/lib/salon/staging/index
titles=/var/lib/salon/staging/tmdb/titles.bin
# Of the release before (CMP-08), as long as it is there.
answers=/var/lib/salon/staging/tmdb/answers.bin

say "Before"
if [ ! -d "$indexes" ] || { [ ! -f "$titles" ] && [ ! -f "$answers" ]; }; then
	stop "the staging has no index files, or no answers of TMDB"
fi
free_mb=$(($(sed -n 's/^MemAvailable: *\([0-9]*\) kB$/\1/p' /proc/meminfo) / 1024))
[ "$free_mb" -ge 450 ] || stop "only $free_mb MB of memory are free, the measure wants 450: try later"
ok "$free_mb MB of memory are free"

# The program's own words are numbers and ours. Node's, when it dies, could name a file: not shown.
stretches() {
	journalctl -u salon-companion@staging.service --since '2 days ago' -o cat --no-pager 2>/dev/null |
		grep -F 'film database stretch ended' || true
}
measure() (
	echo 1000 >/proc/self/oom_score_adj
	exec runuser -u "$user" -- env -i "PATH=$PATH" timeout -k 5 900 nice -n 19 ionice -c 3 \
		node --max-old-space-size=192 --permission \
		"--allow-fs-read=$indexes/" "--allow-fs-read=$titles" "--allow-fs-read=$answers" \
		--input-type=module - "$indexes" "$titles" 3< <(stretches) 2> >(grep '^tmdb-share: ' >&2)
)

say "The measure"
cd /
measure <<'SALON_PROGRAM' || fail "the measure didn't come to its end"
@@PROGRAM@@
SALON_PROGRAM
ok "nothing was asked, written or restarted"
