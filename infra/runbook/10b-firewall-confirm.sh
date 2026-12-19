#!/usr/bin/env bash
# infra-push target: host
# Step 10b: keep the firewall. Reaching this script at all needed a NEW SSH connection to
# pve1 after step 10, which proves host SSH is unaffected. It then disarms the dead man's
# switch armed by step 10.
# Run: ./infra/bin/infra-push.sh 10b-firewall-confirm infra/runbook/10b-firewall-confirm.sh
# Doc: docs/06-infrastructure.md §8, step 10
[ -n "${SALON_PUSH:-}" ] || { echo "Run this through infra/bin/infra-push.sh" >&2; exit 2; }
on_pve_host

say "Dead man's switch"
if grep -qx 'enable: 1' /etc/pve/firewall/cluster.fw 2>/dev/null; then
	systemctl stop salon-fw-deadman.timer >/dev/null 2>&1 || true
	systemctl reset-failed salon-fw-deadman.service salon-fw-deadman.timer >/dev/null 2>&1 || true
	ok "disarmed"
else
	stop "cluster.fw no longer says 'enable: 1': the dead man's switch already reverted it. Re-run step 10 when ready."
fi

say "Verification"
check "new SSH session to pve1 works (this script runs)" true
check "dead man's timer gone" sh -c "! systemctl is-active --quiet salon-fw-deadman.timer"
check "firewall enabled and running" sh -c "pve-firewall status | grep -q 'enabled/running'"
check "cluster.fw is ours" cmp -s "$BUNDLE/proxmox/firewall/cluster.fw" /etc/pve/firewall/cluster.fw
