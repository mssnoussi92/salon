#!/usr/bin/env bash
# infra-push target: host
# Step 3: create and start CT 110 "salon" (docs/06 §1.2). 2 cores and 1536 MB come from the
# ADR-0011 budget table (CT_CORES, CT_MEM in infra/local.env).
# Idempotent: an existing CT 110 named "salon" is kept; cores and memory are re-applied.
# Run:  ./infra/bin/infra-push.sh 03-ct-create infra/runbook/03-ct-create.sh
# Undo: pct stop 110 && pct destroy 110   (before step 12b sets protection)
# Doc:  docs/06-infrastructure.md §8, step 3
[ -n "${SALON_PUSH:-}" ] || { echo "Run this through infra/bin/infra-push.sh" >&2; exit 2; }
on_pve_host

TEMPLATE_VOL=$(pveam list local |
	awk '$1 ~ /^local:vztmpl\/debian-13-standard_.*_amd64\.tar\.zst$/ {print $1}' | sort -V | tail -n 1)
[ -n "$TEMPLATE_VOL" ] || stop "no Debian 13 template on 'local': run step 2 first"
PREFIX=${LAN_CIDR#*/}

say "Create"
if pct status "$CTID" >/dev/null 2>&1; then
	name=$(pct config "$CTID" | awk '/^hostname:/ {print $2}')
	[ "$name" = salon ] || stop "CT $CTID exists with hostname '$name': not ours"
	ok "CT $CTID already exists (salon): create skipped"
else
	! ping -c1 -W1 "$CT_IP" >/dev/null 2>&1 || stop "$CT_IP answers ping: the address is in use"
	pct create "$CTID" "$TEMPLATE_VOL" \
		--hostname salon \
		--description "Salon app server: Caddy (production :80, staging :8080) and Tailscale; companion instances from v0.2. Runbook: docs/06-infrastructure.md section 8" \
		--tags salon \
		--unprivileged 1 \
		--features nesting=1 \
		--cores "$CT_CORES" --cpuunits 200 \
		--memory "$CT_MEM" --swap 0 \
		--rootfs local-zfs:4 \
		--net0 "name=eth0,bridge=vmbr0,ip=$CT_IP/$PREFIX,gw=$GW,ip6=auto,firewall=1" \
		--timezone host \
		--onboot 1 --startup order=1
	ok "CT $CTID created from $TEMPLATE_VOL"
fi

say "Settings"
pct config "$CTID" | grep -q '^dev0: /dev/net/tun' || pct set "$CTID" --dev0 /dev/net/tun
pct set "$CTID" --cores "$CT_CORES" --memory "$CT_MEM" --swap 0
pct status "$CTID" | grep -q 'status: running' || pct start "$CTID"
wait_for 60 "CT $CTID has $CT_IP on eth0" pct exec "$CTID" -- sh -c "ip -4 -br addr show eth0 | grep -q ' $CT_IP/'"

say "Verification"
pct config "$CTID"
check "unprivileged" sh -c "pct config $CTID | grep -qx 'unprivileged: 1'"
check "nesting=1 only" sh -c "pct config $CTID | grep -qx 'features: nesting=1'"
check "cores $CT_CORES, memory $CT_MEM, swap 0" sh -c "pct config $CTID | grep -qx 'cores: $CT_CORES' && pct config $CTID | grep -qx 'memory: $CT_MEM' && pct config $CTID | grep -qx 'swap: 0'"
check "firewall=1 on net0" sh -c "pct config $CTID | grep -q '^net0:.*firewall=1'"
check "/dev/net/tun is a character device 10,200 in the CT" \
	sh -c "pct exec $CTID -- stat -c '%F %t,%T' /dev/net/tun | grep -qx 'character special file a,c8'"
pct exec "$CTID" -- ip -br addr
check "gateway $GW answers from the CT" pct exec "$CTID" -- ping -c2 -W2 "$GW"
check "DNS works in the CT" pct exec "$CTID" -- getent hosts deb.debian.org
check "pct exec runs a bash file in the CT" sh -c "pct exec $CTID -- bash -c 'echo ct-exec-ok' | grep -qx ct-exec-ok"
