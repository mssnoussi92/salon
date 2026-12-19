#!/usr/bin/env bash
# infra-push target: ct
# Step 12a: Tailscale inside CT 110, kernel TUN mode, tagged tag:salon (docs/06 §4.3).
#
# OWNER, BEFORE THIS STEP: merge the tailnet policy draft (infra/tailscale/policy.hujson.example,
# docs/06 §4.4) in the Tailscale admin console. Otherwise the tag is refused.
# OWNER, DURING THIS STEP: `tailscale up` prints a login link and waits up to 15 minutes. The
# orchestrator runs this step in the background, reads the link from the raw transcript
# (infra/transcripts/raw/…-12a-tailscale.log) and sends it to the owner, who opens it on the
# laptop as tailnet admin and approves the machine (and approves the device if device
# approval is on).
#
# Idempotent: an already running node is only verified.
# Run:  ./infra/bin/infra-push.sh --ct 110 12a-tailscale infra/runbook/12a-tailscale.sh
# Then: set SALON_TS_FQDN in infra/local.env, re-run step 7, run infra/bin/check-from-laptop.sh,
#       then step 12b.
# Doc:  docs/06-infrastructure.md §8, step 12
[ -n "${SALON_PUSH:-}" ] || { echo "Run this through infra/bin/infra-push.sh" >&2; exit 2; }
in_salon_ct

[ -c /dev/net/tun ] || stop "/dev/net/tun is missing in the CT: docs/06 §1.6 fallback 1 (never userspace networking)"

say "Package"
if ! command -v tailscale >/dev/null 2>&1; then
	curl -fsSL https://pkgs.tailscale.com/stable/debian/trixie.noarmor.gpg -o /usr/share/keyrings/tailscale-archive-keyring.gpg
	curl -fsSL https://pkgs.tailscale.com/stable/debian/trixie.tailscale-keyring.list -o /etc/apt/sources.list.d/tailscale.list
	chmod 0644 /usr/share/keyrings/tailscale-archive-keyring.gpg /etc/apt/sources.list.d/tailscale.list
	grep -q 'signed-by=/usr/share/keyrings/tailscale-archive-keyring.gpg' /etc/apt/sources.list.d/tailscale.list ||
		stop "the Tailscale repository line has no signed-by keyring; review it"
	apt-get update
	apt-get -y install tailscale
fi
tailscale version | head -n 1
apt-cache policy tailscale | sed -n '1,8p' # the origin string for unattended-upgrades (docs/06 §6.2)
systemctl enable --now tailscaled

say "Join the tailnet"
state=$(tailscale status --json 2>/dev/null | jq -r '.BackendState // "unknown"')
if [ "$state" = Running ]; then
	ok "already joined"
else
	echo ">>> OWNER ACTION: open the login link below on the laptop (signed in as tailnet admin) and approve."
	echo ">>> Waiting up to 15 minutes."
	tailscale up --hostname=salon --advertise-tags=tag:salon --accept-dns=false --timeout=15m ||
		stop "tailscale up did not finish: not approved in time, or tag:salon refused (is the policy from docs/06 §4.4 merged?)"
fi

say "Verification"
tailscale status --peers=false
st=$(tailscale status --json)
check "backend running" test "$(jq -r '.BackendState' <<<"$st")" = Running
check "node carries tag:salon" bash -c "jq -r '.Self.Tags[]?' <<<\"\$1\" | grep -qx 'tag:salon'" _ "$st"
dns=$(jq -r '.Self.DNSName' <<<"$st")
[[ $dns =~ ^salon\.[a-z0-9-]+\.ts\.net\.$ ]] ||
	stop "the node is called '$dns', not salon.<tailnet>.ts.net.: another device holds the name 'salon'. Rename or remove it in the admin console, then re-run."
ok "node name is salon.<tailnet>.ts.net"
check "a 100.x address on tailscale0" sh -c "ip -4 -br addr show tailscale0 | grep -q ' 100\.'"
check "our nftables table survived tailscaled" sh -c "nft list tables | grep -qx 'table inet salon'"
nft list tables
echo
echo "NEXT on the laptop: put this value in infra/local.env, then re-run step 7:"
echo "SALON_TS_FQDN=${dns%.}"
