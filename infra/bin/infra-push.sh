#!/usr/bin/env bash
# infra/bin/infra-push.sh: the ONLY way a runbook step reaches pve1 (OD-02 D-6, CTO m-13).
# docs/06-infrastructure.md §8.1.
#
# Usage: infra/bin/infra-push.sh [--ct <id>] [--dry-run] <step-name> <script-file>
#
#   no --ct     the script runs on pve1 as root   (ssh root@$PVE_HOST bash -s)
#   --ct 110    the script runs inside CT 110 as root (pct push + pct exec 110 -- bash, from pve1)
#   --dry-run   build the payload into infra/out/, say what would run, connect to nothing
#
# What it does:
#   1. Renders the configuration (infra/render.sh --quiet), so the bundle is never stale.
#   2. Builds one payload: the local.env values as exports, infra/runbook/lib.sh, the bundle
#      (a base64 tar, extracted to a temp dir as $BUNDLE), the step script, and a done marker.
#   3. Sends it over the owner's existing root SSH with BatchMode (no passwords, no prompts).
#      The remote side first stores the payload in a 0600 temp file, then runs it with stdin
#      from /dev/null, so no command inside a step can swallow the rest of the script.
#   4. Tees everything to infra/transcripts/raw/<YYYYMMDD-HHMMSS>-<step>.log (git-ignored)
#      and prints the exit code: 0 = done, 3 = STOP, anything else = failed.
#      Exit 0 without the done marker is reported as 4 (the step didn't run to its end).
# It never prints the payload, local.env values or keys. Transcripts stay on the laptop (OD-12):
# quote one only from its redacted copy, infra/bin/review-transcript.sh <raw-log>.
#
# The payload and the wrapper below are bash code written for the remote side: single quotes
# and literal backslashes in those echo lines are intended.
# shellcheck disable=SC2016,SC2028
set -euo pipefail

INFRA=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)
REPO=$(cd "$INFRA/.." && pwd)

die() {
	printf 'infra-push: %s\n' "$*" >&2
	exit 2
}
usage() {
	sed -n '2,22p' "$0" | sed 's/^# \{0,1\}//'
	exit 2
}

ct=""
dry=0
while [ $# -gt 0 ]; do
	case $1 in
	--ct)
		ct=${2:-}
		shift 2 || usage
		;;
	--dry-run)
		dry=1
		shift
		;;
	-h | --help) usage ;;
	--*) die "unknown option $1" ;;
	*) break ;;
	esac
done
[ $# -eq 2 ] || usage
step=$1
script=$2

[[ $step =~ ^[0-9A-Za-z][0-9A-Za-z._-]{0,40}$ ]] || die "step name must be [0-9A-Za-z._-], at most 41 characters"
[ -f "$script" ] || die "no such script: $script"
script=$(cd "$(dirname "$script")" && pwd)/$(basename "$script")
[ -z "$ct" ] || [[ $ct =~ ^[0-9]+$ ]] || die "--ct needs a numeric container ID"

target=$(sed -n 's/^# infra-push target: *\([a-z]*\).*/\1/p' "$script" | head -n 1)
case $target in
host) [ -z "$ct" ] || die "${script#"$REPO"/} runs on the host: drop --ct" ;;
ct) [ -n "$ct" ] || die "${script#"$REPO"/} runs inside the CT: add --ct 110" ;;
*) die "${script#"$REPO"/} has no '# infra-push target: host|ct' line" ;;
esac
grep -q 'trap .* EXIT' "$script" && die "step scripts must not set an EXIT trap (the preamble owns it)"

# shellcheck source=SCRIPTDIR/../lib/env.sh
. "$INFRA/lib/env.sh"
salon_env_load "$INFRA/local.env"
[ -z "$ct" ] || [ "$ct" = "$CTID" ] || die "--ct $ct differs from CTID=$CTID in infra/local.env"

"$INFRA/render.sh" --quiet
bundle_sha=$(cut -d' ' -f1 "$INFRA/out/bundle.sha256")
script_sha=$(sha256sum "$script" | cut -d' ' -f1)
rev=$(git -C "$REPO" rev-parse --short HEAD 2>/dev/null || echo "no-commit")
if [ -n "$(git -C "$REPO" status --porcelain -- infra 2>/dev/null | grep -v '^?? infra/out/' || true)" ]; then
	rev="$rev (+ uncommitted changes under infra/)"
fi

tag=$(od -An -N12 -tx1 /dev/urandom | tr -d ' \n')
P_END="__SALON_P_${tag}__"
B_END="__SALON_B_${tag}__"
DONE_MARKER="__SALON_STEP_DONE__ $step"

work=$(mktemp -d "$INFRA/out/push.XXXXXX")
[ "$dry" = 1 ] || trap 'rm -rf "$work"' EXIT
payload=$work/payload.sh
wrapper=$work/wrapper.sh

# --- the payload: runs on pve1 (host steps) or inside the CT (--ct steps) ---
{
	echo '#!/usr/bin/env bash'
	echo 'set -euo pipefail'
	echo 'umask 022'
	echo 'export PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin HOME=/root LC_ALL=C.UTF-8 DEBIAN_FRONTEND=noninteractive'
	echo "export SALON_PUSH=1 STEP=$step DONE_MARKER='$DONE_MARKER'"
	salon_env_exports
	cat "$INFRA/runbook/lib.sh"
	{
		echo 'finish() { printf '"'"'%s\n'"'"' "$DONE_MARKER"; exit 0; }'
		echo 'BUNDLE=$(mktemp -d /tmp/salon-bundle.XXXXXX)'
		echo 'trap '"'"'rm -rf "$BUNDLE"'"'"' EXIT'
		echo "base64 -d >\"\$BUNDLE/bundle.tgz\" <<'$B_END'"
		base64 -w 76 "$INFRA/out/bundle.tgz"
		echo "$B_END"
		echo 'tar -xzf "$BUNDLE/bundle.tgz" -C "$BUNDLE" && rm -f "$BUNDLE/bundle.tgz"'
		echo 'export BUNDLE'
		echo "printf '>> step %s on %s (bundle %s)\\n' \"\$STEP\" \"\$(hostname)\" '${bundle_sha:0:12}'"
	}
	echo "# ---- step script: ${script#"$REPO"/} ----"
	cat "$script"
	echo
	echo '# ---- end of step script ----'
	echo 'finish'
} >"$payload"

# --- the wrapper: what `bash -s` on pve1 reads from the SSH channel ---
{
	echo 'set -u'
	echo 'umask 077'
	echo 'f=$(mktemp /tmp/salon-step.XXXXXX)'
	echo "cat >\"\$f\" <<'$P_END'"
	cat "$payload"
	echo "$P_END"
	echo 'rc=0'
	if [ -z "$ct" ]; then
		echo 'bash "$f" </dev/null || rc=$?'
	else
		echo "if ! pct status $ct 2>/dev/null | grep -q 'status: running'; then"
		echo "  echo 'STOP  CT $ct does not exist or is not running' >&2; rm -f \"\$f\"; exit 3"
		echo 'fi'
		echo "pct push $ct \"\$f\" /root/.salon-step.sh --perms 0700 </dev/null || rc=\$?"
		echo "if [ \"\$rc\" -eq 0 ]; then pct exec $ct -- bash /root/.salon-step.sh </dev/null || rc=\$?; fi"
		echo "pct exec $ct -- rm -f /root/.salon-step.sh </dev/null || true"
	fi
	echo 'rm -f "$f"'
	echo 'exit "$rc"'
} >"$wrapper"

where="pve1 ($PVE_HOST)"
[ -z "$ct" ] || where="CT $ct, through pve1 ($PVE_HOST)"

if [ "$dry" = 1 ]; then
	echo "dry run: nothing sent"
	echo "  step:    $step"
	echo "  runs on: $where"
	echo "  script:  ${script#"$REPO"/} (sha256 ${script_sha:0:16}…)"
	echo "  bundle:  sha256 ${bundle_sha:0:16}…"
	echo "  payload: ${payload#"$REPO"/} ($(wc -c <"$payload") bytes)"
	echo "  wrapper: ${wrapper#"$REPO"/}"
	echo "  would run: ssh -o BatchMode=yes root@$PVE_HOST bash -s < wrapper"
	exit 0
fi

mkdir -p "$INFRA/transcripts/raw"
log=$INFRA/transcripts/raw/$(date +%Y%m%d-%H%M%S)-$step.log
{
	echo "# Salon infra-push transcript (raw, stays on the laptop; quote only a copy made by infra/bin/review-transcript.sh)"
	echo "# step:     $step"
	echo "# runs on:  $where"
	echo "# script:   ${script#"$REPO"/}  sha256 $script_sha"
	echo "# bundle:   sha256 $bundle_sha"
	echo "# repo:     $rev"
	echo "# started:  $(date -Iseconds)"
	echo "#"
} | tee "$log"

start=$(date +%s)
set +e
ssh -o BatchMode=yes -o ConnectTimeout=10 -o ServerAliveInterval=30 -o ServerAliveCountMax=4 \
	"root@$PVE_HOST" 'bash -s' <"$wrapper" 2>&1 | tee -a "$log"
rc=${PIPESTATUS[0]}
set -e

if [ "$rc" -eq 0 ] && ! grep -qxF "$DONE_MARKER" "$log"; then
	rc=4
fi
case $rc in
0) meaning="done and verified" ;;
3) meaning="STOP: report to the owner, change nothing more" ;;
4) meaning="FAILED: the step did not reach its end (no done marker)" ;;
255) meaning="FAILED: SSH to pve1 failed (window closed, key, or host unreachable)" ;;
*) meaning="FAILED" ;;
esac
{
	echo
	echo "# finished: $(date -Iseconds)  duration: $(($(date +%s) - start))s"
	echo "# exit=$rc ($meaning)"
} | tee -a "$log"
echo "transcript: ${log#"$REPO"/}"
exit "$rc"
