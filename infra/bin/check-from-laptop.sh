#!/usr/bin/env bash
# infra/bin/check-from-laptop.sh: the laptop side of the bootstrap verification
# (docs/06-infrastructure.md §8.2, V1–V6 and V9 prerequisites). Read-only: HTTP requests to
# the CT and the hypervisor UI, and one SSH login as the unprivileged deploy user. It never
# opens a root session on pve1 (that happens only through infra-push.sh).
# Run after steps 7, 8, 10 and 12 (the tailnet checks run once SALON_TS_FQDN is set).
# Output names the tailnet origin only as "tailnet"; a copy goes to infra/transcripts/raw/.
#
# Usage: infra/bin/check-from-laptop.sh
set -uo pipefail

INFRA=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)
# shellcheck source=SCRIPTDIR/../lib/env.sh
. "$INFRA/lib/env.sh"
salon_env_load "$INFRA/local.env"
KEY=${SALON_DEPLOY_KEY:-$HOME/.ssh/salon_deploy}

mkdir -p "$INFRA/transcripts/raw"
log=$INFRA/transcripts/raw/$(date +%Y%m%d-%H%M%S)-laptop-checks.log
exec > >(tee "$log") 2>&1

pass=0
failed=0
res() { # <0|1> <label>
	if [ "$1" = 0 ]; then
		printf 'PASS  %s\n' "$2"
		pass=$((pass + 1))
	else
		printf 'FAIL  %s\n' "$2"
		failed=$((failed + 1))
	fi
}
code() { curl -s -o /dev/null -m 5 -w '%{http_code}' "$@" 2>/dev/null || true; }
build_of() { curl -fsS -m 5 "$1" 2>/dev/null | jq -r '.buildId // empty' 2>/dev/null || true; }
blocked() { # <url>: no HTTP answer at all (filtered or refused)
	local c
	c=$(code "$1")
	[ "$c" = 000 ]
}
fast_fail() { # <url>: the connection fails within 2 s (443 is reset, not left to time out)
	local start end
	start=$(date +%s%N)
	curl -s -o /dev/null -m 5 -k "$1" >/dev/null 2>&1 && return 1
	end=$(date +%s%N)
	[ $(((end - start) / 1000000)) -lt 2000 ]
}
hdrs() { curl -sI -m 5 "$1" 2>/dev/null | tr -d '\r'; }

check_origin() { # <label> <base-url> <channel>
	local label=$1 base=$2 ch=$3 b h
	b=$(build_of "$base/version.json")
	[ -n "$b" ]
	res $? "[$label $ch] /version.json answers (buildId ${b:-none})"
	h=$(hdrs "$base/")
	grep -qi "^content-security-policy:.*worker-src 'self';" <<<"$h"
	res $? "[$label $ch] CSP with worker-src 'self' (no blob: worker)"
	grep -qi '^referrer-policy: no-referrer' <<<"$h"
	res $? "[$label $ch] Referrer-Policy no-referrer"
	! grep -qi '^server:' <<<"$h"
	res $? "[$label $ch] no Server header"
}

echo "== LAN origins (V1, V3)"
check_origin LAN "http://$CT_IP" production
check_origin LAN "http://$CT_IP:8080" staging
[ "$(code -H 'Host: rebind.example' "http://$CT_IP/")" = 421 ]
res $? "[LAN] unknown Host on :80 gets 421"
[ "$(code -H 'Host: rebind.example' "http://$CT_IP:8080/")" = 421 ]
res $? "[LAN] unknown Host on :8080 gets 421"
fast_fail "https://$CT_IP/"
res $? "[LAN] port 443 fails at once (reset)"
if [ "$SALON_PROBE" = 1 ]; then
	hdrs "http://$CT_IP/probe/" | grep -qi "^content-security-policy: default-src 'none'"
	res $? "[LAN] /probe/ is served with the probe CSP"
fi

echo "== Blocked ports (V4)"
for p in 8787 8788 2019; do
	blocked "http://$CT_IP:$p/"
	res $? "[LAN] port $p not reachable"
done

echo "== SSH (V5)"
if [ -f "$KEY" ]; then
	ssh -i "$KEY" -o IdentitiesOnly=yes -o BatchMode=yes -o ConnectTimeout=5 -o StrictHostKeyChecking=accept-new \
		"deploy@$CT_IP" true >/dev/null 2>&1
	res $? "[LAN] deploy logs in with the deploy key"
	echo "      (first connection: compare the host key fingerprint with the one printed by step 8)"
else
	echo "SKIP  deploy login: no key at $KEY yet"
fi
! ssh -o BatchMode=yes -o ConnectTimeout=5 -o StrictHostKeyChecking=no -o UserKnownHostsFile=/dev/null \
	"root@$CT_IP" true >/dev/null 2>&1
res $? "[LAN] root login to the CT is refused"

echo "== The hypervisor is unchanged for the laptop"
c=$(code -k "https://$PVE_HOST:8006/")
[ "$c" = 200 ]
res $? "[LAN] pve1 web UI answers ($c)"

if [ -n "$SALON_TS_FQDN" ]; then
	echo "== Tailnet origins (V2; the laptop must be on the tailnet)"
	check_origin tailnet "http://$SALON_TS_FQDN" production
	check_origin tailnet "http://$SALON_TS_FQDN:8080" staging
	# The short name is what people type (OD-07): it resolves through the MagicDNS search domain.
	short=${SALON_TS_FQDN%%.*}
	check_origin tailnet-short "http://$short" production
	check_origin tailnet-short "http://$short:8080" staging
	if [ -n "$SALON_TS_IP" ]; then
		check_origin tailnet-ip "http://$SALON_TS_IP" production
		check_origin tailnet-ip "http://$SALON_TS_IP:8080" staging
	fi
	fast_fail "https://$SALON_TS_FQDN/"
	res $? "[tailnet] port 443 fails at once (reset)"
	for p in 8787 8788; do
		blocked "http://$SALON_TS_FQDN:$p/"
		res $? "[tailnet] port $p not reachable"
	done
else
	echo "SKIP  tailnet checks: SALON_TS_FQDN is empty (until step 12a)"
fi

echo
echo "passed: $pass  failed: $failed"
echo "transcript: ${log#"$INFRA"/../}"
[ "$failed" = 0 ]
