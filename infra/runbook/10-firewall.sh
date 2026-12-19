#!/usr/bin/env bash
# infra-push target: host
# Step 10: the Proxmox guest firewall for CT 110 (docs/06 §4.8, approval A2 in OD-02 D-5).
# Order: host.fw (host firewall explicitly OFF) first, then 110.fw, then cluster.fw
# (datacenter ON) last. Host traffic (SSH, :8006) stays unfiltered.
# Safety net: a dead man's switch turns the datacenter firewall off again after 10 minutes
# unless step 10b confirms. 10b runs over a NEW SSH connection, which is itself the proof
# that host SSH is unchanged.
# Run:  ./infra/bin/infra-push.sh 10-firewall infra/runbook/10-firewall.sh
#       then, within 10 minutes: ./infra/bin/infra-push.sh 10b-firewall-confirm infra/runbook/10b-firewall-confirm.sh
# Undo: printf '[OPTIONS]\nenable: 0\n' > /etc/pve/firewall/cluster.fw   (console: pve-firewall stop)
# Doc:  docs/06-infrastructure.md §8, step 10
[ -n "${SALON_PUSH:-}" ] || { echo "Run this through infra/bin/infra-push.sh" >&2; exit 2; }
on_pve_host

NODE=$(hostname)
SRC=$BUNDLE/proxmox/firewall
[ -d "/etc/pve/nodes/$NODE" ] || stop "/etc/pve/nodes/$NODE does not exist; the node name differs from the hostname"
pct config "$CTID" | grep -q '^net0:.*firewall=1' || stop "net0 of CT $CTID has no firewall=1"

say "Existing files (must be absent or ours)"
for pair in "host.fw:/etc/pve/nodes/$NODE/host.fw" "110.fw:/etc/pve/firewall/$CTID.fw" "cluster.fw:/etc/pve/firewall/cluster.fw"; do
	dst=${pair#*:}
	if [ -s "$dst" ] && ! cmp -s "$SRC/${pair%%:*}" "$dst"; then
		cat "$dst"
		stop "$dst exists with other content (an earlier dead man's revert, or the owner's own setup): review with the owner"
	fi
done
ok "nothing foreign"

say "Write (host.fw first, cluster.fw last)"
cp "$SRC/host.fw" "/etc/pve/nodes/$NODE/host.fw" # plain cp: /etc/pve (pmxcfs) has fixed owners and modes
ok "host.fw: host firewall explicitly off"
cp "$SRC/110.fw" "/etc/pve/firewall/$CTID.fw"
ok "$CTID.fw: guest rules"
systemctl stop salon-fw-deadman.timer >/dev/null 2>&1 || true
systemctl reset-failed salon-fw-deadman.service salon-fw-deadman.timer >/dev/null 2>&1 || true
systemd-run --quiet --unit=salon-fw-deadman --on-active=10min --timer-property=AccuracySec=1s \
	/bin/sh -c 'printf "[OPTIONS]\nenable: 0\n" > /etc/pve/firewall/cluster.fw'
ok "dead man's switch armed: the datacenter firewall turns off again in 10 minutes unless 10b runs"
cp "$SRC/cluster.fw" /etc/pve/firewall/cluster.fw
ok "cluster.fw: datacenter firewall on"

say "Compile and wait for the firewall service"
pve-firewall compile >"$BUNDLE/pve-firewall-compiled.txt" || stop "pve-firewall compile failed"
grep -c . "$BUNDLE/pve-firewall-compiled.txt" | sed 's/^/compiled lines: /'
sleep 20
pve-firewall status

say "Verification (from pve1; the laptop side is infra/bin/check-from-laptop.sh)"
check "firewall enabled and running" sh -c "pve-firewall status | grep -q 'enabled/running'"
check "host firewall stays off in host.fw" grep -qx 'enable: 0' "/etc/pve/nodes/$NODE/host.fw"
check "CT reaches its own sites" pct exec "$CTID" -- curl -fsS -m 5 -o /dev/null -H "Host: $CT_IP" http://127.0.0.1/version.json
check "DNS still works from the CT" pct exec "$CTID" -- getent hosts deb.debian.org
check "the CT still reaches the internet (apt)" pct exec "$CTID" -- curl -fsS -m 10 -o /dev/null https://deb.debian.org/debian/dists/trixie/Release
gi4=ok
rc=0
pct exec "$CTID" -- curl -sk -m 3 -o /dev/null "https://$PVE_HOST:8006/" || rc=$?
if [ "$rc" = 0 ]; then gi4=fail; warn "GI-4: the CT reaches the hypervisor UI"; else ok "GI-4: CT -> $PVE_HOST:8006 blocked (curl exit $rc)"; fi
rc=0
pct exec "$CTID" -- curl -s -m 3 -o /dev/null "http://$GW/" || rc=$?
if [ "$rc" = 0 ]; then gi4=fail; warn "GI-4: the CT reaches the router's web interface"; else ok "GI-4: CT -> $GW:80 blocked (curl exit $rc)"; fi
[ "$gi4" = ok ] || stop "GI-4 failed: guest OUT rules don't filter CT -> host/router here. Decide with the owner: keep (and add nftables output rules in the CT, docs/06 §9) or let the dead man's switch revert"
echo
echo "NEXT, within 10 minutes: ./infra/bin/infra-push.sh 10b-firewall-confirm infra/runbook/10b-firewall-confirm.sh"
echo "Then on the laptop: infra/bin/check-from-laptop.sh (LAN URLs, 8787/8788 blocked, :8006 unchanged)."
