#!/usr/bin/env bash
# infra/bin/review-transcript.sh: make the reviewed copy of a raw step transcript, the only form
# in which a transcript may be quoted (a pull request, an issue or a report is public, OD-12).
# docs/06-infrastructure.md §8.1 (OD-02 D-6, CTO m-13).
#
# Usage: infra/bin/review-transcript.sh infra/transcripts/raw/<file>.log
#
# Writes infra/transcripts/<file>.log, git-ignored like raw/: transcripts stay on the laptop and
# are never committed (OD-12). Household identifiers are replaced:
#   the tailnet name (any *.ts.net)           -> <tailnet>
#   Tailscale login links                     -> https://login.tailscale.com/a/<redacted>
#   tailnet addresses (100.64.0.0/10, fd7a:…) -> 100.x.y.z / fd7a:115c:a1e0::<redacted>
#   global IPv6 addresses (2000::/3)          -> <ipv6>
#   MAC addresses                             -> XX:XX:XX:XX:XX:XX
#   Tailscale node keys                       -> nodekey:<redacted>
# Then it greps the copy for anything that still looks sensitive and exits 1 if it finds some.
# It does not replace LAN addresses or home-folder paths: quote no line that holds one. A human
# (or the orchestrator) still reads the copy before quoting from it: this is a filter, not a
# guarantee.
set -euo pipefail

INFRA=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)
raw=${1:?usage: review-transcript.sh infra/transcripts/raw/<file>.log}
[ -f "$raw" ] || {
	echo "no such file: $raw" >&2
	exit 2
}
out=$INFRA/transcripts/$(basename "$raw")

sed -E \
	-e 's#https://login\.tailscale\.com/a/[A-Za-z0-9]+#https://login.tailscale.com/a/<redacted>#g' \
	-e 's#([A-Za-z0-9-]+)\.[A-Za-z0-9-]+\.ts\.net#\1.<tailnet>.ts.net#gI' \
	-e 's#(^|[^A-Za-z0-9.-])[A-Za-z0-9-]+\.ts\.net#\1<tailnet>.ts.net#gI' \
	-e 's#(^|[^0-9.])100\.(6[4-9]|[7-9][0-9]|1[01][0-9]|12[0-7])\.[0-9]{1,3}\.[0-9]{1,3}#\1100.x.y.z#g' \
	-e 's#fd7a:115c:a1e0:[0-9a-fA-F:]*#fd7a:115c:a1e0::<redacted>#g' \
	-e 's#(^|[^0-9A-Fa-f:])2[0-9a-fA-F]{3}:[0-9a-fA-F:]{2,}(/[0-9]+)?#\1<ipv6>#g' \
	-e 's#([0-9A-Fa-f]{2}:){5}[0-9A-Fa-f]{2}#XX:XX:XX:XX:XX:XX#g' \
	-e 's#nodekey:[0-9a-f]+#nodekey:<redacted>#g' \
	"$raw" >"$out"

# The last pattern catches any tailnet name left over: after the substitutions, every .ts.net
# name must read <tailnet>.ts.net (a bare MagicDNS suffix such as tailXXXX.ts.net included).
suspicious=$(grep -nEi 'password=|passwd=|username=|tskey-|authkey|BEGIN [A-Z ]*PRIVATE KEY|player_api\.php|get\.php\?|[A-Za-z0-9-]\.ts\.net' "$out" || true)
if [ -n "$suspicious" ]; then
	echo "Still looks sensitive, fix by hand before quoting from ${out#"$INFRA"/../}:" >&2
	echo "$suspicious" >&2
	exit 1
fi
echo "reviewed copy: ${out#"$INFRA"/../}  (git-ignored; read it once before quoting from it)"
