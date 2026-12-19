#!/usr/bin/env bash
# infra-push target: ct
# v0.2 EXTENSION, step E1: Node from the NodeSource apt repository, one major, pinned
# (CTO C-6). NOT part of the Step A / v0.1 window: v0.1 runs Caddy only.
# Needs NODE_MAJOR in infra/local.env (the tech-stack document names it). Idempotent.
# Run: ./infra/bin/infra-push.sh --ct 110 E1-node infra/runbook/v0.2/E1-node.sh
# Doc: docs/06-infrastructure.md §8.5
[ -n "${SALON_PUSH:-}" ] || { echo "Run this through infra/bin/infra-push.sh" >&2; exit 2; }
in_salon_ct
[ -n "$NODE_MAJOR" ] || stop "NODE_MAJOR is empty in infra/local.env"

say "NodeSource repository (node_$NODE_MAJOR.x)"
install -d -m 0755 /etc/apt/keyrings
curl -fsSL https://deb.nodesource.com/gpgkey/nodesource-repo.gpg.key |
	gpg --batch --yes --dearmor -o /etc/apt/keyrings/nodesource.gpg
chmod 0644 /etc/apt/keyrings/nodesource.gpg
echo "deb [signed-by=/etc/apt/keyrings/nodesource.gpg] https://deb.nodesource.com/node_${NODE_MAJOR}.x nodistro main" \
	>/etc/apt/sources.list.d/nodesource.list
printf 'Package: nodejs\nPin: origin deb.nodesource.com\nPin-Priority: 600\n' >/etc/apt/preferences.d/nodejs
apt-get update
apt-get -y install nodejs

say "Verification"
node --version
apt-cache policy nodejs | sed -n '1,8p' # origin string for unattended-upgrades (docs/06 §6.2)
check "node major is $NODE_MAJOR" sh -c "node --version | grep -q '^v$NODE_MAJOR\.'"
check "nodejs comes from deb.nodesource.com" sh -c "apt-cache policy nodejs | grep -A1 '\*\*\*' | grep -q deb.nodesource.com"
