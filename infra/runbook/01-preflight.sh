#!/usr/bin/env bash
# infra-push target: host
# Step 1: preflight on pve1. READ-ONLY: changes nothing.
# DONE on 2026-12-07 (facts in docs/decisions-log.md OD-05). Safe to re-run at the start of
# any later window; after the bootstrap it recognises CT 110 and our own firewall files.
# Run: ./infra/bin/infra-push.sh 01-preflight infra/runbook/01-preflight.sh
# Doc: docs/06-infrastructure.md §8, step 1
[ -n "${SALON_PUSH:-}" ] || { echo "Run this through infra/bin/infra-push.sh" >&2; exit 2; }
on_pve_host

say "Proxmox version and guests"
pveversion
pct list
qm list
echo "threads: $(nproc)   memory: $(free -g | awk '/^Mem:/ {print $2}') GB"

say "Storage"
pvesm status
pvesm status --content backup
pvesm status --content vztmpl
zfs list -o name,used,avail,mountpoint | head -n 20

say "Network"
ip -br addr
ip route show default
grep -E '^(nameserver|search)' /etc/resolv.conf || true

say "Devices"
ls -l /dev/net/tun /dev/dri/ 2>&1 || true

say "Firewall files"
ls -l /etc/pve/firewall/ 2>&1 || true
NODE=$(hostname)
for f in /etc/pve/firewall/cluster.fw "/etc/pve/nodes/$NODE/host.fw" "/etc/pve/firewall/$CTID.fw"; do
	if [ -s "$f" ]; then
		echo "--- $f"
		cat "$f"
	else
		echo "--- $f: absent or empty"
	fi
done
pve-firewall status 2>&1 || true

say "Backup jobs and templates"
pvesh get /cluster/backup --output-format yaml 2>&1 || true
pveam list local

say "Candidate addresses"
for ip in "$CT_IP" "${CT_IP%.*}.12" "${CT_IP%.*}.13"; do
	if ping -c1 -W1 "$ip" >/dev/null 2>&1; then echo "$ip ANSWERS"; else echo "$ip no reply"; fi
done
ip neigh show | grep -E "^${CT_IP%.*}\.(11|12|13) " || echo "no neighbour entries for .11-.13"

say "STOP checks"
gw=$(ip route show default | awk '/^default/ {print $3; exit}')
[ "$gw" = "$GW" ] || stop "default gateway is '$gw', expected GW=$GW (adjust infra/local.env, then 110.fw renders the new value)"
ok "default gateway is $GW"

ours=0
if pct status "$CTID" >/dev/null 2>&1; then
	[ "$(pct config "$CTID" | awk '/^hostname:/ {print $2}')" = salon ] || stop "CT $CTID exists and is not 'salon'"
	ours=1
	ok "CT $CTID exists and is ours (address checks skipped)"
fi
if [ "$ours" = 0 ]; then
	! ping -c1 -W1 "$CT_IP" >/dev/null 2>&1 || stop "$CT_IP answers ping: the address is in use"
	! ip neigh show | grep -qE "^${CT_IP//./\\.} .*lladdr" || stop "$CT_IP has a neighbour entry: the address is in use"
	ok "$CT_IP is free"
fi

pvesm status --content backup | awk 'NR > 1 {print $1}' | grep -qx local || stop "storage 'local' does not accept backups"
ok "storage 'local' accepts backups"
pvesm status | awk 'NR > 1 && $1 == "local-zfs" && $3 == "active"' | grep -q . || stop "storage 'local-zfs' is not active"
ok "storage 'local-zfs' is active"
[ -c /dev/net/tun ] || stop "/dev/net/tun is missing on the host"
ok "/dev/net/tun present"

# Firewall files: absent (OD-05) or byte-identical to ours from an earlier run.
for pair in "cluster.fw:/etc/pve/firewall/cluster.fw" "host.fw:/etc/pve/nodes/$NODE/host.fw" "110.fw:/etc/pve/firewall/$CTID.fw"; do
	src=$BUNDLE/proxmox/firewall/${pair%%:*}
	dst=${pair#*:}
	if [ -s "$dst" ] && ! cmp -s "$src" "$dst"; then
		stop "$dst exists with content that isn't ours: review it with the owner before step 10"
	fi
done
ok "no foreign firewall configuration"
