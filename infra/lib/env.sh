# shellcheck shell=bash
# infra/lib/env.sh: parse infra/local.env safely. The file is parsed, never sourced,
# so it can't run code. Sourced by infra/render.sh, infra/bin/infra-push.sh and
# infra/bin/check-from-laptop.sh. docs/06-infrastructure.md §3.7.

# Keys allowed in local.env. Anything else is rejected, which catches typos.
SALON_ENV_KEYS=(PVE_HOST CTID CT_IP LAN_CIDR GW CT_MEM CT_CORES SALON_TS_FQDN SALON_TS_IP SALON_PROBE SALON_COMPANION SALON_TMDB NODE_MAJOR BUILD_IP)
SALON_ENV_REQUIRED=(PVE_HOST CTID CT_IP LAN_CIDR GW CT_MEM CT_CORES)

salon_env_die() {
	printf 'local.env: %s\n' "$*" >&2
	exit 2
}

salon_env_known() {
	local k
	for k in "${SALON_ENV_KEYS[@]}"; do
		[ "$k" = "$1" ] && return 0
	done
	return 1
}

salon_ip2int() {
	local IFS=. a b c d
	read -r a b c d <<<"$1"
	printf '%s\n' "$(((a << 24) | (b << 16) | (c << 8) | d))"
}

salon_is_ipv4() {
	local re='^(25[0-5]|2[0-4][0-9]|1[0-9][0-9]|[1-9]?[0-9])(\.(25[0-5]|2[0-4][0-9]|1[0-9][0-9]|[1-9]?[0-9])){3}$'
	[[ $1 =~ $re ]]
}

# salon_in_cidr <ip> <cidr>
salon_in_cidr() {
	local net=${2%/*} len=${2#*/} mask
	mask=$(((0xFFFFFFFF << (32 - len)) & 0xFFFFFFFF))
	[ $(($(salon_ip2int "$1") & mask)) -eq $(($(salon_ip2int "$net") & mask)) ]
}

# salon_env_load <file>: sets the allowed keys as shell variables (not exported).
salon_env_load() {
	local file=$1 raw line key value n=0
	[ -f "$file" ] || salon_env_die "$file not found (cp infra/local.env.example infra/local.env, then adjust)"
	for key in "${SALON_ENV_KEYS[@]}"; do
		unset "$key"
	done
	while IFS= read -r raw || [ -n "$raw" ]; do
		n=$((n + 1))
		line=${raw%%#*}
		line="${line#"${line%%[![:space:]]*}"}"
		line="${line%"${line##*[![:space:]]}"}"
		[ -z "$line" ] && continue
		[[ $line =~ ^([A-Z][A-Z0-9_]*)=(.*)$ ]] || salon_env_die "$file:$n: expected KEY=VALUE"
		key=${BASH_REMATCH[1]}
		value=${BASH_REMATCH[2]}
		salon_env_known "$key" || salon_env_die "$file:$n: unknown key $key"
		[[ $value =~ ^[A-Za-z0-9._/:-]*$ ]] || salon_env_die "$file:$n: $key may contain only letters, digits and . _ / : -"
		printf -v "$key" '%s' "$value"
	done <"$file"

	: "${SALON_TS_FQDN:=}" "${SALON_TS_IP:=}" "${SALON_PROBE:=1}" "${SALON_COMPANION:=0}" "${SALON_TMDB:=0}" "${NODE_MAJOR:=}" "${BUILD_IP:=}"
	salon_env_validate
}

salon_env_validate() {
	local k
	for k in "${SALON_ENV_REQUIRED[@]}"; do
		[ -n "${!k:-}" ] || salon_env_die "$k is required"
	done
	[ "$CTID" = 110 ] || salon_env_die "CTID must be 110 (docs/06 §1.1 numbering; 110.fw is named after it)"
	for k in PVE_HOST CT_IP GW; do
		salon_is_ipv4 "${!k}" || salon_env_die "$k=${!k} is not an IPv4 address"
	done
	[[ $LAN_CIDR =~ ^([0-9.]+)/([0-9]+)$ ]] || salon_env_die "LAN_CIDR=$LAN_CIDR is not a.b.c.d/len"
	local net=${BASH_REMATCH[1]} len=${BASH_REMATCH[2]}
	salon_is_ipv4 "$net" || salon_env_die "LAN_CIDR network is not an IPv4 address"
	if [ "$len" -lt 8 ] || [ "$len" -gt 30 ]; then salon_env_die "LAN_CIDR prefix must be 8..30"; fi
	for k in PVE_HOST CT_IP GW; do
		salon_in_cidr "${!k}" "$LAN_CIDR" || salon_env_die "$k=${!k} is outside LAN_CIDR=$LAN_CIDR"
	done
	if [ "$CT_IP" = "$PVE_HOST" ] || [ "$CT_IP" = "$GW" ]; then
		salon_env_die "CT_IP must differ from PVE_HOST and GW"
	fi
	if ! [[ $CT_MEM =~ ^[0-9]+$ ]] || [ "$CT_MEM" -lt 512 ]; then
		salon_env_die "CT_MEM must be a number of MB >= 512"
	fi
	[[ $CT_CORES =~ ^[1-8]$ ]] || salon_env_die "CT_CORES must be 1..8"
	[ -z "$SALON_TS_FQDN" ] || [[ $SALON_TS_FQDN =~ ^salon\.[a-z0-9-]+\.ts\.net$ ]] ||
		salon_env_die "SALON_TS_FQDN must look like salon.<tailnet>.ts.net (the node must be named exactly 'salon')"
	if [ -n "$SALON_TS_IP" ]; then
		[ -n "$SALON_TS_FQDN" ] || salon_env_die "SALON_TS_IP needs SALON_TS_FQDN"
		if ! salon_is_ipv4 "$SALON_TS_IP" || ! salon_in_cidr "$SALON_TS_IP" 100.64.0.0/10; then
			salon_env_die "SALON_TS_IP must be the node's tailnet IPv4 address (100.64.0.0/10)"
		fi
	fi
	[[ $SALON_PROBE =~ ^[01]$ ]] || salon_env_die "SALON_PROBE must be 0 or 1"
	[[ $SALON_COMPANION =~ ^[01]$ ]] || salon_env_die "SALON_COMPANION must be 0 or 1"
	[[ $SALON_TMDB =~ ^[01]$ ]] || salon_env_die "SALON_TMDB must be 0 or 1 (the key itself is never in this file)"
	[ "$SALON_TMDB" = 0 ] || [ "$SALON_COMPANION" = 1 ] || salon_env_die "SALON_TMDB=1 needs SALON_COMPANION=1"
	[ -z "$NODE_MAJOR" ] || [[ $NODE_MAJOR =~ ^[0-9]{2}$ ]] || salon_env_die "NODE_MAJOR must be a two-digit major"
	if [ -n "$BUILD_IP" ]; then
		if ! salon_is_ipv4 "$BUILD_IP" || ! salon_in_cidr "$BUILD_IP" "$LAN_CIDR"; then
			salon_env_die "BUILD_IP must be an IPv4 address inside LAN_CIDR"
		fi
		for k in PVE_HOST CT_IP GW; do
			[ "$BUILD_IP" != "${!k}" ] || salon_env_die "BUILD_IP must differ from $k"
		done
	fi
	if [ "$SALON_COMPANION" = 1 ]; then
		[ -n "$NODE_MAJOR" ] || salon_env_die "SALON_COMPANION=1 needs NODE_MAJOR"
		[ -n "$SALON_TS_FQDN" ] || salon_env_die "SALON_COMPANION=1 needs SALON_TS_FQDN (the v0.2 extension runs after step 12)"
	fi
}

# salon_env_exports: prints "export KEY=VALUE" lines for the step preamble.
# Values were checked against [A-Za-z0-9._/:-], so they need no quoting.
salon_env_exports() {
	local k
	for k in "${SALON_ENV_KEYS[@]}"; do
		printf 'export %s=%s\n' "$k" "${!k}"
	done
}
