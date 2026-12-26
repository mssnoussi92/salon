#!/usr/bin/env bash
# infra-push target: ct
# Step 12c (OD-32): the way out through home. A device of the tailnet can choose CT 110 as its exit
# node; its traffic then leaves from the home's internet connection, over IPv4, and reaches nothing
# at home. Installs no package. Idempotent.
# NOT USED since OD-33: run once on 2026-12-26, never approved in the console, to be undone.
#
# OWNER, AFTER THIS STEP, in the Tailscale admin console:
#   1. Access controls: a grant from "autogroup:member" to "autogroup:internet" (no longer in the example),
#      unless the policy lets members reach everything already.
#   2. Machines, "salon", Edit route settings: tick "Use as exit node".
#   Then, in the Tailscale app of the device: Exit node, "salon".
#
# Run:  ./infra/bin/infra-push.sh --ct 110 12c-exit-node infra/runbook/12c-exit-node.sh
# Undo: in CT 110: tailscale set --advertise-exit-node=false; rm /etc/sysctl.d/90-salon-exit.conf;
#       sysctl -w net.ipv4.ip_forward=0
# Doc:  docs/06-infrastructure.md §4.10
[ -n "${SALON_PUSH:-}" ] || { echo "Run this through infra/bin/infra-push.sh" >&2; exit 2; }
in_salon_ct

running() { [ "$(tailscale status --json | jq -r .BackendState)" = Running ]; }
sites() {
	[ "$(http_code -H "Host: $CT_IP" http://127.0.0.1/version.json)" = 200 ] &&
		[ "$(http_code -H "Host: $CT_IP:8080" http://127.0.0.1:8080/version.json)" = 200 ]
}

say "Before"
check "Tailscale runs" running
check "both sites answer" sites
ip6=$(ip -6 -br addr show dev eth0 scope global)

say "Rules first, then the forwarding"
rules=$BUNDLE/ct/salon/etc/nftables.conf
! grep -v '^[[:space:]]*#' "$rules" | grep -q 'flush ruleset' || fail "the rendered nftables.conf contains 'flush ruleset'"
nft -c -f "$rules" || fail "nft rejects the rendered rules"
put_file ct/salon/etc/nftables.conf /etc/nftables.conf root root 0755
systemctl reload nftables
check "the forward chain drops what no rule names" sh -c "nft list chain inet salon forward | grep -q 'policy drop'"
check "nothing at home can be reached through it" sh -c "nft list chain inet salon forward | grep -q '@lan4 reject' && nft list chain inet salon forward | grep -q '@notPublic4 reject'"
put_file ct/salon/etc/sysctl.d/90-salon-exit.conf /etc/sysctl.d/90-salon-exit.conf root root 0644
sysctl -q -p /etc/sysctl.d/90-salon-exit.conf

say "The offer"
# It warns that IPv6 isn't forwarded: that is meant (docs/06 §4.10).
tailscale set --advertise-exit-node
prefs=$(tailscale debug prefs)

say "Verification"
check "IPv4 is forwarded" test "$(sysctl -n net.ipv4.ip_forward)" = 1
check "IPv6 isn't" test "$(sysctl -n net.ipv6.conf.all.forwarding)" = 0
check "the node offers a way out" jq -e '.AdvertiseRoutes | index("0.0.0.0/0")' <<<"$prefs"
check "and no route to the home network" jq -e '.AdvertiseRoutes - ["0.0.0.0/0", "::/0"] == []' <<<"$prefs"
check "Tailscale rewrites the source address (no NoSNAT)" jq -e '.NoSNAT == false' <<<"$prefs"
check "Tailscale still runs" running
check "Tailscale's own tables are there" sh -c "nft list tables | grep -v 'inet salon' | grep -q ."
check "our table is there" sh -c "nft list tables | grep -qx 'table inet salon'"
check "eth0 kept its IPv6 addresses" test "$(ip -6 -br addr show dev eth0 scope global)" = "$ip6"
check "both sites still answer" sites
check "no failed unit" sh -c "[ -z \"\$(systemctl --failed --no-legend --plain)\" ]"
echo "NEXT, the owner: approve the exit node in the Tailscale admin console (the head of this file)."
