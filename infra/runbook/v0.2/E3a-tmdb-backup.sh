#!/usr/bin/env bash
# infra-push target: host
# v0.2 EXTENSION, step E3, first half (CMP-06, ADR-0024 §9): the nightly backup of CT 110 leaves out
# the film database's key, what comes from TMDB and the search indexes, so that no archive keeps
# them after their six months or after the key is taken away. It comes before E3b: the key can't be
# typed until this step has looked into an archive and found none of the three.
#
# 1. The job "Salon daily" (step 11) gets one --exclude-path for each; everything else of it stays.
#    The job is read back and compared.
# 2. A marked file is put in each place, one backup is made with the paths as the job gives them
#    back, and the archive is read. The marks are removed.
# 3. A file in the container says which archive was looked into. E3b and salon-tmdb-key ask for it.
# Run again on another day, it makes no backup: it looks into the newest archive, the night's own.
# If that one has something in it, only a later one of the job's without it opens the way again: an
# archive made here by hand proves nothing more then.
#
# Go on with E3b only when the transcript has the line "GO ON" and ends with exit=0.
# STOP (exit 3): nothing more is done, the key isn't typed, the owner is told.
# Run:  ./infra/bin/infra-push.sh E3a-tmdb-backup infra/runbook/v0.2/E3a-tmdb-backup.sh
# Undo: only without a key (salon-tmdb-key --remove): pvesh set /cluster/backup/<job-id>
#       --delete exclude-path; pct exec 110 -- rm -rf /var/lib/salon/backup-check
# Doc:  docs/06-infrastructure.md §6.1, §8.5
# shellcheck disable=SC2016 # the Perl lines, in single quotes
[ -n "${SALON_PUSH:-}" ] || { echo "Run this through infra/bin/infra-push.sh" >&2; exit 2; }
on_pve_host

# No slash at the end: tar, which makes the archive, would match nothing (Proxmox's documentation,
# "File Exclusions"). `*` in the first one also covers the file salon-tmdb-key writes beside it.
LEFT_OUT=('/etc/salon/secrets/*/tmdb.token*' '/var/lib/salon/*/tmdb' '/var/lib/salon/*/index')
CHECK=/var/lib/salon/backup-check
# Both in a folder that the backups leave out (see salon-tmdb-key): so the night's own archive always
# had something to leave out, also when there is no key and no index yet.
PASSED=$CHECK/tmdb/passed # the archive that had none of the three
FAILED=$CHECK/tmdb/failed # the one that had some, although the job was told

in_ct() { pct exec "$CTID" -- "$@" </dev/null; }

# job <perl>: runs it on the job as Proxmox gives it ($j), and prints what it prints. Proxmox itself
# is written in Perl, so the host has it; jq it may not have.
job() {
	pvesh get /cluster/backup --output-format json | perl -MJSON::PP -0777 -ne '
		my @all = @{ decode_json($_) };
		our ($j, @other) = grep { ($_->{comment} // "") eq "Salon daily" } @all;
		exit 3 if !$j || @other;
		our @more = grep { $_ != $j } @all;
		'"$1"
}
job_paths() {
	job 'my $p = $j->{"exclude-path"} // []; exit 4 if ref $p ne "ARRAY"; print "$_\n" for @$p;'
}
job_rest() { # everything but the paths and the time of the next run
	job 'delete @$j{"exclude-path", "next-run"}; print JSON::PP->new->canonical->encode($j);'
}

newest_archive() {
	pvesm list local --content backup | awk '{ print $1 }' | grep "/vzdump-lxc-$CTID-" | sort | tail -n 1 || true
}
# look_into <archive>: "<settings files> <the file that is kept> <what should have stayed out>", in
# numbers. The first shows that the list was really read.
look_into() {
	local path
	path=$(pvesm path "$1")
	tar -tf "$path" | awk '
		/^\.\/etc\/salon\/(prod|staging)\.env$/ { settings++ }
		/^\.\/var\/lib\/salon\/backup-check\/kept$/ { kept++ }
		/^\.\/etc\/salon\/secrets\/.*tmdb\.token/ { out++ }
		/^\.\/var\/lib\/salon\/[^\/]+\/(tmdb|index)(\/|$)/ { out++ }
		END { print settings + 0, kept + 0, out + 0 }'
}

say "Before"
pct status "$CTID" | grep -q 'status: running' || stop "CT $CTID isn't running"
in_ct test -f /etc/salon/prod.env -a -f /etc/salon/staging.env ||
	stop "the companion's settings aren't in CT $CTID: run E2 first"
id=$(job 'print $j->{id};') || stop "there isn't exactly one job 'Salon daily': run step 11 first"
others=$(job 'print scalar grep {
	$_->{pool} || ($_->{all} && ($_->{exclude} // "") !~ /\b'"$CTID"'\b/) || ($_->{vmid} // "") =~ /\b'"$CTID"'\b/
} @more;')
[ "$others" = 0 ] || stop "$others other backup job(s) may save CT $CTID too, and would keep the key: exclude the container there first"
paths=$(job_paths) || stop "the job gives its excluded paths back in a form this step doesn't know"
rest=$(job_rest)
ok "job 'Salon daily' found; it leaves out $(grep -c . <<<"$paths" || true) path(s)"

say "The job leaves out the key, what comes from TMDB and the indexes"
args=()
while IFS= read -r p; do [ -z "$p" ] || args+=(--exclude-path "$p"); done <<<"$paths" # its own stay
missing=0
for p in "${LEFT_OUT[@]}"; do
	grep -qxF -- "$p" <<<"$paths" && continue
	args+=(--exclude-path "$p")
	missing=1
done
if [ "$missing" = 0 ]; then
	ok "already set"
else
	in_ct rm -f "$PASSED" # E3b and salon-tmdb-key refuse until an archive was looked into
	if in_ct sh -c 'ls /etc/salon/secrets/*/tmdb.token >/dev/null 2>&1'; then
		warn "a key is there already: the archives made since then may hold it. Tell the owner: a new key at TMDB, and those archives deleted"
	fi
	pvesh set "/cluster/backup/$id" "${args[@]}"
	ok "set"
fi
paths=$(job_paths) || stop "the job doesn't give its excluded paths back as a list"
for p in "${LEFT_OUT[@]}"; do
	grep -qxF -- "$p" <<<"$paths" || stop "the job doesn't give back $p"
	ok "the job gives back $p"
done
[ "$(job_rest)" = "$rest" ] || stop "something else of the job changed: compare it with step 11"
ok "nothing else of the job changed"

say "An archive without them"
passed=$(in_ct cat "$PASSED" 2>/dev/null || true)
failed=$(in_ct cat "$FAILED" 2>/dev/null || true)
archive=$(newest_archive)
next="After the next night, run E3a once more: it looks into the job's own archive."
if [ -z "$failed" ] && [ -n "$passed" ] && [ "$archive" = "$passed" ]; then
	ok "the newest archive was looked into already (run this again after 03:15 for the night's own)"
elif [ -n "$failed" ] && [[ ! $archive > $failed ]]; then # their names have the date and the time
	stop "the archive looked into last had what the job was told to leave out, and there is no newer one: when the cause is found, run this again after the next night"
elif [ -n "$passed$failed" ]; then
	seen=$(look_into "$archive") || stop "the newest archive can't be read"
	read -r settings _ out <<<"$seen"
	if [ "$settings" != 2 ] || [ "$out" != 0 ]; then
		in_ct sh -c "echo '$archive' >$FAILED && rm -f $PASSED"
		[ "$out" != 0 ] || stop "the newest archive doesn't have what it should have: this look proves nothing"
		stop "the newest archive has $out thing(s) that the job was told to leave out: the owner takes the key away (salon-tmdb-key --remove), and that archive has to go"
	fi
	in_ct sh -c "echo '$archive' >$PASSED && rm -f $FAILED"
	ok "the newest archive, made since the last time, has none of the three"
	next="If E3b is done already, nothing more is to do for the backups."
else
	in_ct sh -c "umask 077 && rm -rf $CHECK /etc/salon/secrets/backup-check &&
		mkdir -p $CHECK/index $CHECK/tmdb /etc/salon/secrets/backup-check &&
		echo 'step E3a: not a key' | tee $CHECK/kept $CHECK/index/mark $CHECK/tmdb/mark >/etc/salon/secrets/backup-check/tmdb.token"
	args=()
	while IFS= read -r p; do args+=(--exclude-path "$p"); done <<<"$paths"
	made=0
	vzdump "$CTID" --storage local --mode snapshot --compress zstd --notes-template 'salon E3a' --quiet 1 "${args[@]}" ||
		made=$?
	in_ct rm -rf "$CHECK" /etc/salon/secrets/backup-check
	[ "$made" = 0 ] || stop "the backup failed: its log is /var/log/vzdump/lxc-$CTID.log on the host"
	before=$archive
	archive=$(newest_archive)
	if [ -z "$archive" ] || [ "$archive" = "$before" ]; then stop "no new archive on 'local'"; fi
	seen=$(look_into "$archive") || stop "the new archive can't be read"
	read -r settings kept out <<<"$seen"
	if [ "$settings" != 2 ] || [ "$kept" != 1 ]; then stop "the new archive doesn't have what it should have: this look proves nothing"; fi
	[ "$out" = 0 ] || stop "the new archive has $out thing(s) that it was told to leave out: --exclude-path doesn't work here. Don't run E3b; the key can't be typed"
	in_ct sh -c "umask 022 && mkdir -p $CHECK/tmdb && echo '$archive' >$PASSED"
	ok "the new archive has the file that is kept, and none of the three marked ones"
fi

say "Verification"
check "the marks are gone" in_ct sh -c "[ ! -e $CHECK/kept ] && [ ! -e $CHECK/index ] && [ ! -e /etc/salon/secrets/backup-check ]"
check "the container knows which archive was looked into" in_ct test -s "$PASSED"
echo "GO ON  with E3b. $next"
