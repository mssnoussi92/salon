#!/usr/bin/env bash
# scripts/deploy.sh: put a Salon build live on a channel, from the laptop (INF-2).
# docs/06-infrastructure.md §5.2 (deploy, promote, roll back) and §3.9 (channels).
#
# Usage:
#   scripts/deploy.sh --channel staging [--no-build] [--test-build] [--dry-run]
#       build (pnpm build, or pnpm build:test with --test-build), pnpm build:check, upload
#       dist/web/ to .incoming/<buildId>/web/ as deploy, and dist/companion/ to
#       .incoming/<buildId>/companion/ when staging has the companion installed (docs/06 E2),
#       salon-activate --channel staging, then a smoke test from the laptop.
#       --no-build deploys dist/ as it is (still checked).
#   scripts/deploy.sh --channel staging --build-id <id> [--dry-run]
#       put a release already on the server live on staging again: no build, no upload.
#   scripts/deploy.sh --channel prod --build-id <id> [--dry-run]
#       promote: production takes a buildId staging has shown, in production mode. Nothing is
#       built or uploaded. Refuses a dirty working tree.
# Options:
#   --env FILE    household values (default infra/local.env; CT_IP is read from it)
#   --web-only    leave the companion part out: the channel keeps the companion it runs
#   --dry-run     print the plan, check the arguments and the tree, connect to nothing
# Environment:
#   SALON_SSH     the SSH alias of deploy@CT 110 (default salon; salon-ts over the tailnet)
#
# It logs in only as the unprivileged deploy user (it checks), never as root, never to pve1.
# Output names the origins "LAN" and "tailnet", never by address or tailnet name.
set -euo pipefail

REPO=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)
DIST=$REPO/dist/web
COMPANION=$REPO/dist/companion
ENV_FILE=$REPO/infra/local.env
SSH_HOST=${SALON_SSH:-salon}
SSH_OPTS=(-o BatchMode=yes -o ConnectTimeout=10)
ACTIVATE=/usr/local/bin/salon-activate
ID_RE='^[0-9]{8}-[0-9]{4}-[0-9a-f]{7,12}$' # the same as salon-activate and tools/build-id.ts

die() {
	printf 'deploy.sh: %s\n' "$*" >&2
	exit 1
}
say() { printf 'deploy.sh: %s\n' "$*"; }
step() { printf '\n== %s\n' "$*"; }
usage() {
	sed -n '5,22p' "$0" | sed 's/^# \{0,1\}//'
	exit 2
}

channel=""
build_id=""
no_build=0
test_build=0
web_only=0
dry_run=0
while [ $# -gt 0 ]; do
	case $1 in
	--channel)
		[ $# -ge 2 ] || usage
		channel=$2
		shift 2
		;;
	--build-id)
		[ $# -ge 2 ] || usage
		build_id=$2
		shift 2
		;;
	--env)
		[ $# -ge 2 ] || usage
		ENV_FILE=$2
		shift 2
		;;
	--no-build) no_build=1 && shift ;;
	--test-build) test_build=1 && shift ;;
	--web-only) web_only=1 && shift ;;
	--dry-run) dry_run=1 && shift ;;
	-h | --help) usage ;;
	*) die "unknown argument $1 (see --help)" ;;
	esac
done

case $channel in
staging | prod) ;;
*) usage ;;
esac
[ -z "$build_id" ] || [[ $build_id =~ $ID_RE ]] || die "a buildId looks like YYYYMMDD-HHMM-<sha> (got '$build_id')"
case $SSH_HOST in
*@*) die "SALON_SSH is an alias from ~/.ssh/config (User deploy), not user@host" ;;
esac
if [ "$channel" = prod ]; then
	[ -n "$build_id" ] || die "--channel prod needs --build-id: production takes a buildId staging has shown"
	if [ "$no_build" = 1 ] || [ "$test_build" = 1 ]; then
		die "--channel prod builds nothing: --no-build and --test-build are for staging"
	fi
elif [ -n "$build_id" ] && { [ "$no_build" = 1 ] || [ "$test_build" = 1 ]; }; then
	die "--build-id re-activates a release already on the server: no build, so no --no-build or --test-build"
fi
if [ "$web_only" = 1 ] && [ -n "$build_id" ]; then
	die "--web-only is for an upload: a release already on the server is put live with the parts it has"
fi

for tool in git ssh rsync curl jq getent; do
	command -v "$tool" >/dev/null || die "$tool is missing on the laptop (docs/06 §5.1 prerequisites)"
done

# shellcheck source=SCRIPTDIR/../infra/lib/env.sh
. "$REPO/infra/lib/env.sh"
salon_env_load "$ENV_FILE"

# ---- the working tree ----
dirty=$(git -C "$REPO" status --porcelain)
if [ -n "$dirty" ]; then
	if [ "$channel" = prod ]; then
		die "the working tree has uncommitted changes; promote from a clean tree (git status)"
	elif [ -z "$build_id" ]; then
		say "warning: uncommitted changes: the buildId's git hash won't describe this build; don't promote it"
	fi
fi

# ---- origins for the smoke test ----
if [ "$channel" = prod ]; then port_suffix="" port_label=":80"; else port_suffix=":8080" port_label=":8080"; fi
lan_origin="http://$CT_IP$port_suffix"
tailnet_origin="http://salon$port_suffix"

# ---- the plan ----
if [ "$channel" = prod ]; then
	mode=promote
elif [ -n "$build_id" ]; then
	mode=existing
else
	mode=new
fi
id_shown=${build_id:-<buildId>} # a new build's ID is known once dist/web/version.json exists
if [ "$mode" = new ] && [ "$no_build" = 1 ] && [ -f "$DIST/version.json" ]; then
	id_shown=$(jq -r '.buildId // "<buildId>"' "$DIST/version.json")
fi
build_cmd="pnpm build"
build_mode=production
if [ "$test_build" = 1 ]; then build_cmd="pnpm build:test" build_mode=test; fi

say "plan for channel $channel$([ "$dry_run" = 1 ] && echo ' (dry run: nothing is built, uploaded or switched)')"
n=0
plan() {
	n=$((n + 1))
	printf '  %d. %-10s %s\n' "$n" "$1" "$2"
}
case $mode in
new)
	if [ "$no_build" = 1 ]; then
		plan build "skipped (--no-build): dist/ as it is"
		plan checks "pnpm build:check; dist/web/version.json has a buildId"
	else
		plan build "$build_cmd ($build_mode mode)"
		plan checks "pnpm build:check; dist/web/version.json has a buildId and mode $build_mode"
	fi
	plan preflight "ssh $SSH_HOST: the user is deploy, salon-activate is installed, $id_shown is new"
	plan upload "rsync dist/web/ -> $SSH_HOST:/srv/salon/.incoming/$id_shown/web/ (without .vite/)"
	if [ "$web_only" = 1 ]; then
		plan companion "left out (--web-only): staging keeps the companion it runs"
	else
		plan companion "if installed on staging: rsync dist/companion/ -> $SSH_HOST:/srv/salon/.incoming/$id_shown/companion/; if not, web only"
	fi
	plan activate "ssh $SSH_HOST salon-activate --channel staging $id_shown"
	;;
existing)
	plan build "none: $build_id is already on the server"
	plan preflight "ssh $SSH_HOST: the user is deploy, salon-activate is installed, release $build_id exists"
	plan activate "ssh $SSH_HOST salon-activate --channel staging $build_id"
	;;
promote)
	plan checks "the working tree is clean (git status)"
	plan preflight "ssh $SSH_HOST: the user is deploy; salon-activate --list shows $build_id proven on staging, not a test build"
	plan promote "ssh $SSH_HOST salon-activate --channel prod $build_id (nothing built or uploaded)"
	;;
esac
plan smoke "LAN $port_label, and tailnet $port_label if the laptop is on the tailnet: /version.json says $id_shown; / answers 200 with a CSP header and loads /r/$id_shown/; that asset answers 200; with a companion part, /api/v1/health says $id_shown and /api/v1/capabilities answers 200"
[ "$test_build" = 0 ] || say "note: a test-mode build runs on staging only; production refuses it (ADR-0009 §4)"
if [ "$dry_run" = 1 ]; then
	say "dry run: done"
	exit 0
fi

started=$(date +%s)
# The arguments are fixed words and a buildId checked against ID_RE, so expanding them here is safe.
# shellcheck disable=SC2029
remote() { ssh "${SSH_OPTS[@]}" "$SSH_HOST" "$@"; }

# preflight <new|existing|promote> <buildId>: one SSH session. It prints "companion" when staging
# has the companion installed (new) or when the release has a companion part (existing), and
# salon-activate --list for promote.
preflight() {
	remote bash -s -- "$1" "$2" <<'EOF'
set -eu
mode=$1 id=$2
user=$(id -un)
[ "$user" = deploy ] || { echo "the SSH alias logs in as $user, not deploy: stop" >&2; exit 3; }
[ -x /usr/local/bin/salon-activate ] || { echo "salon-activate is not installed (runbook step 8)" >&2; exit 3; }
case $mode in
new)
	[ ! -e "/srv/salon/web/releases/$id" ] ||
		{ echo "release $id is already on the server; a buildId is never reused (build again in a minute, or use --build-id $id)" >&2; exit 3; }
	# A companion part left by an upload that stopped must not go live with this one.
	rm -rf -- "/srv/salon/.incoming/$id/companion"
	mkdir -p "/srv/salon/.incoming/$id"
	# The same question as salon-activate's: it refuses a companion part without the unit.
	if systemctl cat salon-companion@staging.service >/dev/null 2>&1; then echo companion; fi
	;;
existing)
	[ -d "/srv/salon/web/releases/$id" ] || { echo "release $id is not on the server" >&2; exit 3; }
	if [ -d "/srv/salon/companion/releases/$id" ]; then echo companion; fi
	;;
promote)
	/usr/local/bin/salon-activate --list
	;;
esac
EOF
}

upload() { # <local dir> <part> [rsync options]: one part of the release into .incoming/<buildId>/
	local from=$1 part=$2
	shift 2
	rsync -rlt --safe-links --delete --chmod=D755,F644 "$@" \
		-e "ssh ${SSH_OPTS[*]}" "$from/" "$SSH_HOST:/srv/salon/.incoming/$build_id/$part/" ||
		die "upload failed; nothing is live (the partial upload waits in .incoming/$build_id/)"
	say "uploaded"
}

with_companion=0 # 1 when the release put live has a companion part

# ---- staging: build, check, upload ----
if [ "$mode" = new ]; then
	if [ "$no_build" = 0 ]; then
		step "build: $build_cmd"
		pnpm --dir "$REPO" "${build_cmd#pnpm }"
	fi
	step "checks: pnpm build:check"
	[ -f "$DIST/version.json" ] || die "$DIST/version.json is missing: build first (drop --no-build)"
	pnpm --dir "$REPO" build:check
	build_id=$(jq -r '.buildId // empty' "$DIST/version.json")
	got_mode=$(jq -r '.mode // empty' "$DIST/version.json")
	[[ $build_id =~ $ID_RE ]] || die "dist/web/version.json has no valid buildId (got '$build_id')"
	if [ "$no_build" = 0 ] && [ "$got_mode" != "$build_mode" ]; then
		die "dist/web/version.json says mode '$got_mode', expected '$build_mode'"
	fi
	say "buildId $build_id, mode $got_mode"

	step "preflight: ssh $SSH_HOST"
	installed=$(preflight new "$build_id") || die "preflight failed: nothing was uploaded"
	say "deploy can upload $build_id"
	if [ "$web_only" = 1 ]; then
		say "web only (--web-only)"
	elif [ "$installed" = companion ]; then
		with_companion=1
	else
		say "web only: the companion isn't installed on staging (docs/06, runbook v0.2/E2)"
	fi

	step "upload: dist/web/ -> .incoming/$build_id/web/"
	upload "$DIST" web --exclude=/.vite/
	if [ "$with_companion" = 1 ]; then
		step "upload: dist/companion/ -> .incoming/$build_id/companion/"
		upload "$COMPANION" companion
	fi
fi

# ---- switch the channel ----
case $mode in
new | existing)
	if [ "$mode" = existing ]; then
		step "preflight: ssh $SSH_HOST"
		parts=$(preflight existing "$build_id") || die "preflight failed: nothing changed"
		[ "$parts" != companion ] || with_companion=1
	fi
	step "activate: salon-activate --channel staging $build_id"
	remote "$ACTIVATE" --channel staging "$build_id" ||
		die "salon-activate refused or failed (above); it puts staging back itself when its check fails"
	;;
promote)
	step "preflight: ssh $SSH_HOST"
	listing=$(preflight promote "$build_id") || die "preflight failed: nothing changed"
	line=$(awk -v id="$build_id" '$1 == id' <<<"$listing")
	[ -n "$line" ] || die "$build_id is not on the server (ssh $SSH_HOST salon-activate --list)"
	[[ $line == *"[proven on staging]"* ]] || die "$build_id has never been live on staging; production only takes what staging has shown"
	[[ $line != *"[test build]"* ]] || die "$build_id is a test-mode build; it may run on staging only (ADR-0009 §4)"
	say "$build_id has been live on staging and is a production-mode build"
	[[ $line != *"[+companion]"* ]] || with_companion=1
	step "promote: salon-activate --channel prod $build_id"
	remote "$ACTIVATE" --channel prod "$build_id" ||
		die "salon-activate refused or failed (above); it puts production back itself when its check fails"
	;;
esac

# ---- smoke test from the laptop ----
step "smoke test from the laptop ($channel)"
failed=0
check() { # <label> <command…>: prints PASS or FAIL, never stops the script
	local label=$1
	shift
	if "$@"; then
		printf 'PASS  %s\n' "$label"
	else
		printf 'FAIL  %s\n' "$label"
		failed=$((failed + 1))
	fi
}
has_app_csp() { tr -d '\r' <"$1" 2>/dev/null | grep -qi "^content-security-policy: .*script-src 'self'"; }
smoke() { # <label> <origin>
	local label=$1 base=$2 got="" i tmp code asset
	for i in 1 2 3; do
		got=$(curl -fsS -m 5 "$base/version.json" 2>/dev/null | jq -r '.buildId // empty' 2>/dev/null || true)
		[ "$got" != "$build_id" ] || break
		[ "$i" = 3 ] || sleep 1
	done
	check "[$label] /version.json says $build_id${got:+ (got $got)}" test "$got" = "$build_id"

	tmp=$(mktemp -d)
	code=$(curl -sS -m 5 -D "$tmp/headers" -o "$tmp/body" -w '%{http_code}' "$base/" 2>/dev/null || true)
	check "[$label] / (index.html) answers 200 (got ${code:-none})" test "$code" = 200
	check "[$label] / has the app CSP header" has_app_csp "$tmp/headers"
	asset=$(grep -o "/r/$build_id/[^\"' >]*" "$tmp/body" 2>/dev/null | head -n 1 || true)
	check "[$label] / loads this build's assets (/r/$build_id/…)" test -n "$asset"
	if [ -n "$asset" ]; then
		code=$(curl -s -m 5 -o /dev/null -w '%{http_code}' "$base$asset" 2>/dev/null || true)
		check "[$label] ${asset#/r/"$build_id"/} answers 200 (got ${code:-none})" test "$code" = 200
	fi
	rm -rf "$tmp"

	if [ "$with_companion" = 1 ]; then
		got=$(curl -fsS -m 5 "$base/api/v1/health" 2>/dev/null | jq -r '.buildId // empty' 2>/dev/null || true)
		check "[$label] /api/v1/health says $build_id${got:+ (got $got)}" test "$got" = "$build_id"
		code=$(curl -s -m 5 -o /dev/null -w '%{http_code}' "$base/api/v1/capabilities" 2>/dev/null || true)
		check "[$label] /api/v1/capabilities answers 200 (got ${code:-none})" test "$code" = 200
	fi
}
smoke "LAN $port_label" "$lan_origin"
# The tailnet origin is the MagicDNS short name (OD-07); the laptop reaches it only when it is
# on the tailnet, where `salon` resolves to a 100.64.0.0/10 address.
ts_ip=$(getent ahostsv4 salon 2>/dev/null | awk 'NR == 1 { print $1 }' || true)
if [ -n "$ts_ip" ] && salon_in_cidr "$ts_ip" 100.64.0.0/10; then
	smoke "tailnet $port_label" "$tailnet_origin"
else
	printf 'SKIP  [tailnet %s] salon does not resolve to a tailnet address: the laptop is not on the tailnet\n' "$port_label"
fi

elapsed=$(($(date +%s) - started))
echo
if [ "$failed" != 0 ]; then
	say "$failed smoke check(s) failed after ${elapsed}s. salon-activate saw $build_id on the server; to undo:"
	say "  ssh $SSH_HOST salon-activate --channel $channel --rollback"
	exit 1
fi
say "$channel serves $build_id (${elapsed}s)"
