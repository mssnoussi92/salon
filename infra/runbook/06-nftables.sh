#!/usr/bin/env bash
# infra-push target: ct
# Step 6: nftables inside CT 110 (docs/06 §4.9): only our own table "inet salon".
# Never "flush ruleset": that would wipe Tailscale's tables. Idempotent.
# Run:  ./infra/bin/infra-push.sh --ct 110 06-nftables infra/runbook/06-nftables.sh
# Undo: pct exec 110 -- systemctl disable --now nftables   (pct exec needs no network: no lock-out)
# Doc:  docs/06-infrastructure.md §8, step 6
[ -n "${SALON_PUSH:-}" ] || { echo "Run this through infra/bin/infra-push.sh" >&2; exit 2; }
in_salon_ct

say "Rules"
# Ignore comment lines: the file's own header warns against "flush ruleset".
! grep -v '^[[:space:]]*#' "$BUNDLE/ct/salon/etc/nftables.conf" | grep -q 'flush ruleset' ||
	fail "the rendered nftables.conf contains 'flush ruleset'"
nft -c -f "$BUNDLE/ct/salon/etc/nftables.conf" || fail "nft rejects the rendered rules"
install -d -m 0755 /etc/systemd/system/nftables.service.d
put_file ct/salon/etc/nftables.conf /etc/nftables.conf root root 0755
put_file ct/salon/etc/systemd/system/nftables.service.d/salon.conf /etc/systemd/system/nftables.service.d/salon.conf root root 0644
systemctl daemon-reload
systemctl enable nftables
if systemctl is-active --quiet nftables; then systemctl reload nftables; else systemctl start nftables; fi

say "Verification"
nft list table inet salon
check "nftables.service active" systemctl is-active --quiet nftables
check "stop no longer flushes the ruleset" sh -c "systemctl show -p ExecStop nftables | grep -q 'delete table inet salon' && ! systemctl show -p ExecStop nftables | grep -q flush"
check "web ports 80 and 8080 accepted from the LAN on eth0" sh -c "nft list chain inet salon input | grep -E 'iifname \"eth0\" ip saddr @lan4 tcp dport \\{ 80, 8080 \\} accept'"
check "SSH accepted from the LAN" sh -c "nft list chain inet salon input | grep -q 'tcp dport 22 accept'"
check "input policy is drop" sh -c "nft list chain inet salon input | grep -q 'policy drop'"
echo "From the laptop after this step: ssh to the CT still connects (it's refused only by sshd until step 8)."
