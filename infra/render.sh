#!/usr/bin/env bash
# infra/render.sh: render infra/ct, infra/proxmox and infra/tailscale with the values
# in infra/local.env into infra/out/, then pack infra/out/bundle.tgz, which
# infra/bin/infra-push.sh sends with every runbook step. Laptop only: no network,
# no server access. docs/06-infrastructure.md §3.7.
#
# Usage: infra/render.sh [--env FILE] [--quiet]
#
# Template rules (every file is rendered, there is no .tmpl suffix):
#   @@NAME@@             replaced by a value from local.env or a derived value (list below)
#   "#@probe " prefix    line kept as a comment unless SALON_PROBE=1, then uncommented
#   "#@companion " prefix line kept as a comment unless SALON_COMPANION=1, then uncommented
# Any @@NAME@@ left after rendering is an error.
set -euo pipefail
shopt -u patsub_replacement 2>/dev/null || true

INFRA=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
ENV_FILE=$INFRA/local.env
QUIET=0
while [ $# -gt 0 ]; do
	case $1 in
	--env)
		ENV_FILE=${2:?--env needs a file}
		shift 2
		;;
	--quiet)
		QUIET=1
		shift
		;;
	-h | --help)
		sed -n '2,14p' "$0" | sed 's/^# \{0,1\}//'
		exit 0
		;;
	*)
		echo "render.sh: unknown argument: $1" >&2
		exit 2
		;;
	esac
done

# shellcheck source=SCRIPTDIR/lib/env.sh
. "$INFRA/lib/env.sh"
salon_env_load "$ENV_FILE"

OUT=$INFRA/out
DEPLOY_PUBKEY=${SALON_DEPLOY_PUBKEY:-$HOME/.ssh/salon_deploy.pub}

# shellcheck disable=SC2034 # used through ${!t} in render_file
# Derived values (docs/06 §4.2): each channel lists only its own origins, the LAN one and the tailnet ones.
LAN_PREFIX=${LAN_CIDR#*/}
PROD_SITES="http://$CT_IP"
STAGING_SITES="http://$CT_IP:8080"
PROD_HOSTS=$CT_IP
STAGING_HOSTS="$CT_IP:8080"
PROD_ORIGINS="http://$CT_IP"
STAGING_ORIGINS="http://$CT_IP:8080"
# Tailnet names (docs/06 §3.1, OD-07): the MagicDNS short name "salon" is the origin people type.
# Chrome 154+ refuses plain HTTP to public-looking names such as salon.<tailnet>.ts.net once its
# HTTPS upgrade fails, but leaves single-label names and IP literals alone. The full name stays
# for tools; the tailnet IP (optional) is the fallback for a device whose MagicDNS fails.
if [ -n "$SALON_TS_FQDN" ]; then
	for h in "${SALON_TS_FQDN%%.*}" "$SALON_TS_FQDN" ${SALON_TS_IP:+"$SALON_TS_IP"}; do
		PROD_SITES+=", http://$h"
		STAGING_SITES+=", http://$h:8080"
		PROD_HOSTS+=",$h"
		STAGING_HOSTS+=",$h:8080"
		PROD_ORIGINS+=",http://$h"
		STAGING_ORIGINS+=",http://$h:8080"
	done
fi
TOKENS=(PVE_HOST CTID CT_IP LAN_CIDR LAN_PREFIX GW CT_MEM CT_CORES NODE_MAJOR SALON_TMDB
	PROD_SITES STAGING_SITES PROD_HOSTS STAGING_HOSTS PROD_ORIGINS STAGING_ORIGINS)

switch_expr() { # <marker> <0|1>
	if [ "$2" = 1 ]; then
		printf 's/^([[:space:]]*)#@%s ?/\\1/' "$1"
	else
		printf 's/^$//' # no-op: the line stays a comment
	fi
}
PROBE_EXPR=$(switch_expr probe "$SALON_PROBE")
COMPANION_EXPR=$(switch_expr companion "$SALON_COMPANION")

render_file() { # <src> <dst>
	local src=$1 dst=$2 content t
	content=$(cat "$src")
	for t in "${TOKENS[@]}"; do
		content=${content//@@$t@@/${!t}}
	done
	printf '%s\n' "$content" | sed -E -e "$PROBE_EXPR" -e "$COMPANION_EXPR" >"$dst"
	chmod --reference="$src" "$dst"
	if grep -nE '@@[A-Z_]+@@' "$dst" >&2; then
		echo "render.sh: unreplaced token in ${src#"$INFRA"/}" >&2
		exit 1
	fi
}

rm -rf "$OUT/ct" "$OUT/proxmox" "$OUT/tailscale" "$OUT/bundle.tgz" "$OUT/bundle.sha256"
mkdir -p "$OUT"
count=0
while IFS= read -r -d '' src; do
	rel=${src#"$INFRA"/}
	mkdir -p "$OUT/$(dirname "$rel")"
	render_file "$src" "$OUT/$rel"
	count=$((count + 1))
done < <(find "$INFRA/ct" "$INFRA/proxmox" "$INFRA/tailscale" -type f -print0 | sort -z)

# The deploy user's key (docs/06 §5.2). The comment of the laptop key is dropped
# (it often carries user@host); the line is restricted to the LAN and the tailnet.
deploy_key=missing
if [ -f "$DEPLOY_PUBKEY" ]; then
	read -r ktype kdata _ <"$DEPLOY_PUBKEY" || true
	if [ "${ktype:-}" != ssh-ed25519 ] || ! [[ ${kdata:-} =~ ^[A-Za-z0-9+/]+=*$ ]]; then
		echo "render.sh: $DEPLOY_PUBKEY is not an ssh-ed25519 public key" >&2
		exit 1
	fi
	mkdir -p "$OUT/ct/salon/home/deploy/.ssh"
	printf 'from="%s,100.64.0.0/10,fd7a:115c:a1e0::/48",no-port-forwarding,no-agent-forwarding,no-X11-forwarding %s %s salon-deploy\n' \
		"$LAN_CIDR" "$ktype" "$kdata" >"$OUT/ct/salon/home/deploy/.ssh/authorized_keys"
	chmod 0600 "$OUT/ct/salon/home/deploy/.ssh/authorized_keys"
	deploy_key=included
fi

# Deterministic archive: same inputs, same sha256 (the transcript records it).
tar --sort=name --mtime=@0 --owner=0 --group=0 --numeric-owner -C "$OUT" -cf - ct proxmox tailscale |
	gzip -n -9 >"$OUT/bundle.tgz"
(cd "$OUT" && sha256sum bundle.tgz >bundle.sha256)

if [ "$QUIET" = 0 ]; then
	echo "rendered $count files into ${OUT#"$PWD"/}"
	echo "tailnet origin: $([ -n "$SALON_TS_FQDN" ] && echo included || echo 'not yet (LAN origins only until step 12)')"
	echo "deploy key:     $deploy_key ($DEPLOY_PUBKEY)"
	echo "switches:       SALON_PROBE=$SALON_PROBE SALON_COMPANION=$SALON_COMPANION SALON_TMDB=$SALON_TMDB"
	echo "bundle:         $(cut -d' ' -f1 "$OUT/bundle.sha256")"
fi
