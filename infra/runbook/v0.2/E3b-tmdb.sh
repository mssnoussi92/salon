#!/usr/bin/env bash
# infra-push target: ct
# v0.2 EXTENSION, step E3, second half (CMP-06, ADR-0024 §9): the settings of the film database TMDB
# for the two companions, and the command with which the owner types its key. No key passes here:
# this step has no input and a transcript.
# Needs SALON_TMDB=1 in infra/local.env, E2, and E3a's look into a backup.
# Idempotent: it restarts a companion only when its settings changed, and never touches a key.
#
# The first time it ends with STOP and the line for the owner: that is expected. When the owner has
# typed the key, run it again. E3 is finished when the transcript has the line "GO ON" and ends
# with exit=0. After a restore or a rebuild of the container, the same: the backups have no key.
# Run:  ./infra/bin/infra-push.sh --ct 110 E3b-tmdb infra/runbook/v0.2/E3b-tmdb.sh
# Undo: the owner runs `salon-tmdb-key --remove`; set SALON_TMDB=0 in infra/local.env and run E2,
#       which writes the settings again; then rm /usr/local/sbin/salon-tmdb-key
# Doc:  docs/06-infrastructure.md §3.8, §8.5
[ -n "${SALON_PUSH:-}" ] || { echo "Run this through infra/bin/infra-push.sh" >&2; exit 2; }
in_salon_ct
[ "$SALON_TMDB" = 1 ] || stop "set SALON_TMDB=1 in infra/local.env first"

say "Before"
for inst in prod staging; do
	if [ ! -f "/etc/salon/$inst.env" ] || [ ! -d "/etc/salon/secrets/$inst" ]; then
		stop "the companion's settings aren't there: run E2 first"
	fi
done
[ -s /var/lib/salon/backup-check/tmdb/passed ] ||
	stop "no backup was seen to leave the key out: run E3a first (after a restore too)"
ok "a backup was seen to leave the key out"
code=$(http_code https://api.themoviedb.org/3/authentication) # without a key: 401
[ "$code" != 000 ] || stop "TMDB can't be reached from the container: a key couldn't be checked"
ok "TMDB answers the container ($code)"

say "Settings and command"
changed=()
for inst in prod staging; do
	cmp -s "$BUNDLE/ct/salon/etc/salon/$inst.env" "/etc/salon/$inst.env" || changed+=("$inst")
	put_file "ct/salon/etc/salon/$inst.env" "/etc/salon/$inst.env" root "salon-$inst" 0640
done
put_file ct/salon/usr/local/sbin/salon-tmdb-key /usr/local/sbin/salon-tmdb-key root root 0755
for inst in "${changed[@]}"; do
	unit=salon-companion@$inst.service
	systemctl is-active --quiet "$unit" || continue # production, until its first release
	systemctl restart "$unit"
	if [ "$inst" = prod ]; then port=80 host=$CT_IP; else port=8080 host=$CT_IP:8080; fi
	wait_for 20 "the $inst companion answers again" \
		curl -fsS -m 2 -o /dev/null -H "Host: $host" "http://127.0.0.1:$port/api/v1/health"
done

say "Verification"
check "the switch is on for both" sh -c "grep -qx 'SALON_TMDB=1' /etc/salon/prod.env && grep -qx 'SALON_TMDB=1' /etc/salon/staging.env"
for inst in prod staging; do
	key=/etc/salon/secrets/$inst/tmdb.token
	[ ! -e "$key" ] ||
		check "the $inst key is root's, and only that companion reads it" sh -c "[ \"\$(stat -c '%U:%G %a' $key)\" = 'root:salon-$inst 640' ]"
	systemctl is-active --quiet "salon-companion@$inst.service" || continue
	if [ "$inst" = prod ]; then port=80 host=$CT_IP; else port=8080 host=$CT_IP:8080; fi
	echo "the $inst companion says: $(curl -fsS -m 5 -H "Host: $host" "http://127.0.0.1:$port/api/v1/health" | jq -r '.tmdbKey // "nothing (a release from before CMP-06)"')"
done
known=0
salon-tmdb-key --check || known=$?
case $known in
0) echo "GO ON  E3 is finished: the key is in place, and TMDB accepts it." ;;
4 | 5)
	echo
	echo "All the rest is in place. Only the owner types the key, in their own terminal; no agent does:"
	echo
	echo "  ssh -t root@<pve-host> pct exec 110 -- /usr/local/sbin/salon-tmdb-key"
	echo
	echo "Then run this step again. (Taken away on purpose? Set SALON_TMDB=0 in infra/local.env instead.)"
	if [ "$known" = 5 ]; then stop "TMDB refuses the key that is there"; fi
	stop "the key isn't there yet: the line above, then E3b again"
	;;
*) stop "TMDB didn't say whether the key is good: run this step again later" ;;
esac
