# shellcheck shell=bash
# infra/runbook/lib.sh: helpers that infra/bin/infra-push.sh prepends to every step,
# after the exported values of infra/local.env and the extracted bundle ($BUNDLE).
# Not run on its own. docs/06-infrastructure.md §8.1.
#
# Exit codes of a step: 0 = done and verified, 3 = STOP (report to the owner, change
# nothing more), anything else = failed. A step that ends without printing the done
# marker counts as failed, whatever its exit code.

# What no archive of CT 110 may keep (CMP-06; docs/06 §6.1): the film database's key, what comes from
# it and the search indexes. The only list: step 11 creates the job and makes its first archive with
# it, step E3a puts it on a job that was there before and looks into an archive.
# No slash at the end: tar, which makes the archive, would match nothing (Proxmox's documentation,
# "File Exclusions"). `*` in the first one also covers the file salon-tmdb-key writes beside it.
# shellcheck disable=SC2034 # the steps read it
BACKUP_LEFT_OUT=('/etc/salon/secrets/*/tmdb.token*' '/var/lib/salon/*/tmdb' '/var/lib/salon/*/index')

say() { printf '\n== %s\n' "$*"; }
ok() { printf 'OK    %s\n' "$*"; }
warn() { printf 'WARN  %s\n' "$*" >&2; }
fail() {
	printf 'FAIL  %s\n' "$*" >&2
	exit 1
}
stop() {
	printf 'STOP  %s\n' "$*" >&2
	exit 3
}

# check <description> <command...>: run a verification; fail the step if it fails.
check() {
	local what=$1
	shift
	if "$@"; then ok "$what"; else fail "$what"; fi
}

# wait_for <seconds> <description> <command...>: retry once a second until it succeeds.
wait_for() {
	local secs=$1 what=$2 i
	shift 2
	for ((i = 0; i < secs; i++)); do
		if "$@" >/dev/null 2>&1; then
			ok "$what"
			return 0
		fi
		sleep 1
	done
	fail "$what (not within ${secs}s)"
}

# put_file <bundle-path> <dest> <owner> <group> <mode>: install a rendered file from the
# bundle. Prints whether it changed. Parent directories must already exist with the right
# owner (create them first with install -d); this never creates directories.
put_file() {
	local src=$BUNDLE/$1 dst=$2
	[ -f "$src" ] || fail "missing in bundle: $1"
	[ -d "$(dirname "$dst")" ] || fail "parent directory of $dst does not exist"
	if [ -f "$dst" ] && cmp -s "$src" "$dst"; then
		install -o "$3" -g "$4" -m "$5" "$src" "$dst"
		ok "unchanged $dst"
	else
		install -o "$3" -g "$4" -m "$5" "$src" "$dst"
		ok "installed $dst"
	fi
}

# http_code <curl args...>: prints the HTTP status, 000 when there is no answer.
http_code() {
	curl -s -o /dev/null -m 5 -w '%{http_code}' "$@" || true
}

# has_line <text> <extended-regex> / lacks_line <text> <extended-regex> (case-insensitive)
has_line() { grep -Eqi -- "$2" <<<"$1"; }
lacks_line() { ! grep -Eqi -- "$2" <<<"$1"; }

# web_header_checks <port> <host-header>: the response headers of an app site (docs/06 §3.4).
# Needs a release behind the site (step 9 onwards), so the request gets a 200.
web_header_checks() {
	local port=$1 host=$2 h
	h=$(curl -sI -m 5 -H "Host: $host" "http://127.0.0.1:$port/" | tr -d '\r')
	check "[$host] / answers 200" has_line "$h" '^HTTP/[0-9.]+ 200'
	check "[$host] CSP has worker-src 'self' and no blob: worker (C-3)" has_line "$h" "^content-security-policy:.*worker-src 'self';"
	check "[$host] CSP keeps media-src blob: for MSE (C-3)" has_line "$h" "^content-security-policy:.*media-src 'self' http: https: blob:"
	check "[$host] Referrer-Policy no-referrer" has_line "$h" '^referrer-policy: no-referrer'
	check "[$host] X-Content-Type-Options nosniff" has_line "$h" '^x-content-type-options: nosniff'
	check "[$host] Cache-Control no-cache on /" has_line "$h" '^cache-control: no-cache'
	check "[$host] no Server header" lacks_line "$h" '^server:'
}

# in_salon_ct: STOP unless this runs inside CT 110 (a --ct step pointed at the wrong place).
in_salon_ct() {
	[ "$(hostname)" = salon ] || stop "expected to run inside CT $CTID (hostname salon), got '$(hostname)'"
}

# on_pve_host: STOP unless this runs on the Proxmox host.
on_pve_host() {
	if ! command -v pct >/dev/null 2>&1 || [ ! -d /etc/pve ]; then
		stop "expected to run on the Proxmox host (pve1)"
	fi
}
