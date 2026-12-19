#!/usr/bin/env bash
# infra-push target: host
# Step 12b: close the bootstrap. Checks the tailnet origin works (GI-1), reboots CT 110 and
# checks everything comes back by itself (V7), compares the CT config with the reference,
# takes the 'bootstrap-done' snapshot and sets protection.
# Before: SALON_TS_FQDN set in infra/local.env, step 7 re-run, and
#         infra/bin/check-from-laptop.sh passed (it requests the tailnet URL that GI-1 looks for).
# Run:  ./infra/bin/infra-push.sh 12b-finish infra/runbook/12b-finish.sh
# Doc:  docs/06-infrastructure.md §8, step 12
[ -n "${SALON_PUSH:-}" ] || { echo "Run this through infra/bin/infra-push.sh" >&2; exit 2; }
on_pve_host

[ -n "$SALON_TS_FQDN" ] || stop "SALON_TS_FQDN is empty in infra/local.env: finish step 12a and re-run step 7 first"
pct exec "$CTID" -- grep -q "http://$SALON_TS_FQDN" /etc/caddy/Caddyfile ||
	stop "the live Caddyfile has no tailnet site: re-run step 7 after setting SALON_TS_FQDN"

say "GI-1: Caddy sees real tailnet client addresses (kernel TUN mode)"
if pct exec "$CTID" -- sh -c "journalctl -u caddy -S -2h -o cat | jq -rR 'fromjson? | .request.remote_ip // empty' 2>/dev/null | grep -q '^100\.'"; then
	ok "a 100.x client address is in Caddy's log"
else
	stop "no 100.x client address in Caddy's log of the last 2 h: run infra/bin/check-from-laptop.sh (laptop on the tailnet) first; if it did run, kernel TUN mode is not working (docs/06 §1.6, GI-1)"
fi

say "V7: reboot the CT; services and Tailscale must come back by themselves"
pct reboot "$CTID"
wait_for 90 "production site back" pct exec "$CTID" -- curl -fsS -m 2 -o /dev/null -H "Host: $CT_IP" http://127.0.0.1/version.json
wait_for 30 "staging site back" pct exec "$CTID" -- curl -fsS -m 2 -o /dev/null -H "Host: $CT_IP:8080" http://127.0.0.1:8080/version.json
wait_for 60 "Tailscale running again" pct exec "$CTID" -- sh -c "tailscale status --json | jq -e '.BackendState == \"Running\"' >/dev/null"
check "nftables table back" pct exec "$CTID" -- sh -c "nft list tables | grep -qx 'table inet salon'"
check "no failed units" pct exec "$CTID" -- sh -c "[ -z \"\$(systemctl --failed --no-legend --plain)\" ]"
echo "listeners (docs/06 §3.1: tcp 22, 80, 8080; udp 41641; tailscaled's own on 100.x):"
pct exec "$CTID" -- ss -Htlnu

say "CT configuration against infra/proxmox/lxc-110.conf.reference"
cfg=$(pct config "$CTID")
missing=0
while IFS= read -r line; do
	case $line in '' | '#'* | protection:* | net0:*) continue ;; esac
	if ! grep -qxF "$line" <<<"$cfg"; then
		warn "differs: expected '$line'"
		missing=1
	fi
done <"$BUNDLE/proxmox/lxc-110.conf.reference"
want_net=$(grep '^net0:' "$BUNDLE/proxmox/lxc-110.conf.reference" | sed 's/hwaddr=[^,]*,//')
have_net=$(grep '^net0:' <<<"$cfg" | sed 's/hwaddr=[^,]*,//')
[ "$want_net" = "$have_net" ] || {
	warn "net0 differs: have '$have_net'"
	missing=1
}
[ "$missing" = 0 ] || stop "CT $CTID differs from the reference: review before snapshotting"
ok "matches the reference (hwaddr aside)"

say "Snapshot and protection"
if pct listsnapshot "$CTID" | grep -q 'bootstrap-done'; then
	ok "snapshot bootstrap-done exists"
else
	pct snapshot "$CTID" bootstrap-done --description 'Step A bootstrap complete (docs/06 section 8)'
fi
pct set "$CTID" --protection 1

say "Verification"
check "protection on" sh -c "pct config $CTID | grep -qx 'protection: 1'"
check "snapshot bootstrap-done present" sh -c "pct listsnapshot $CTID | grep -q bootstrap-done"
check "onboot set" sh -c "pct config $CTID | grep -qx 'onboot: 1'"
echo "Bootstrap complete. Handover: docs/06 §8.2 (Handover). Commit infra/; the transcripts stay on the laptop (OD-12)."
