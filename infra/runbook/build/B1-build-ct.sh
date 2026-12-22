#!/usr/bin/env bash
# infra-push target: host
# Step B1 (OD-18): CT 112 "salon-build", the container that runs the agents' tests and builds.
# Not part of Salon: no secret, no household account, no backup, and it can be destroyed any time.
# Needs BUILD_IP in infra/local.env and step 2's Debian template. Idempotent: an existing CT 112
# named "salon-build" is kept, its settings are applied again.
# Run:  ./infra/bin/infra-push.sh B1-build-ct infra/runbook/build/B1-build-ct.sh
# Undo: pct stop 112 && pct destroy 112, then remove /etc/pve/firewall/112.fw
# Doc:  docs/06-infrastructure.md §1.8
[ -n "${SALON_PUSH:-}" ] || { echo "Run this through infra/bin/infra-push.sh" >&2; exit 2; }
on_pve_host

ID=112 NAME=salon-build
CORES=6 UNITS=50 MEM=16384 DISK=40 # Salon's CT 110 has cpuunits 200: it wins any contention
SLOTS=3                            # heavy commands at once
PNPM=12.23.0                       # packageManager in package.json
[ -n "$BUILD_IP" ] || stop "BUILD_IP is empty in infra/local.env (<salon-build-address>, docs/06 §1.1)"
[ -n "$NODE_MAJOR" ] || stop "NODE_MAJOR is empty in infra/local.env"
[ -f "$BUNDLE/ct/salon/home/deploy/.ssh/authorized_keys" ] || stop "no laptop key in the bundle (~/.ssh/salon_deploy.pub)"
pve-firewall status | grep -q 'enabled/running' || stop "the Proxmox guest firewall is off: CT $ID would not be isolated"
TEMPLATE_VOL=$(pveam list local |
	awk '$1 ~ /^local:vztmpl\/debian-13-standard_.*_amd64\.tar\.zst$/ {print $1}' | sort -V | tail -n 1)
[ -n "$TEMPLATE_VOL" ] || stop "no Debian 13 template on 'local': run step 2 first"

say "Firewall rules (before the container starts)"
if [ -s "/etc/pve/firewall/$ID.fw" ] && ! grep -q 'CT 112 "salon-build"' "/etc/pve/firewall/$ID.fw"; then
	stop "/etc/pve/firewall/$ID.fw exists and isn't ours"
fi
cp "$BUNDLE/proxmox/firewall/$ID.fw" "/etc/pve/firewall/$ID.fw" # plain cp: pmxcfs has fixed modes
ok "$ID.fw"

say "Create"
if pct status "$ID" >/dev/null 2>&1; then
	name=$(pct config "$ID" | awk '/^hostname:/ {print $2}')
	[ "$name" = "$NAME" ] || stop "CT $ID exists with hostname '$name': not ours"
	ok "CT $ID already exists ($NAME): create skipped"
else
	! ping -c1 -W1 "$BUILD_IP" >/dev/null 2>&1 || stop "the address in BUILD_IP answers ping: it is in use"
	pct create "$ID" "$TEMPLATE_VOL" \
		--hostname "$NAME" \
		--description "Salon build container (OD-18): the agents' tests and builds. No secrets, not backed up, safe to destroy. docs/06-infrastructure.md section 1.8" \
		--tags salon \
		--unprivileged 1 \
		--features nesting=1 \
		--cores "$CORES" --cpuunits "$UNITS" \
		--memory "$MEM" --swap 0 \
		--rootfs "local-zfs:$DISK" \
		--net0 "name=eth0,bridge=vmbr0,ip=$BUILD_IP/${LAN_CIDR#*/},gw=$GW,firewall=1" \
		--timezone host \
		--onboot 1 --startup order=3
	ok "CT $ID created"
fi
pct set "$ID" --cores "$CORES" --cpuunits "$UNITS" --memory "$MEM" --swap 0
pct status "$ID" | grep -q 'status: running' || pct start "$ID"
wait_for 60 "CT $ID has its address on eth0" pct exec "$ID" -- sh -c "ip -4 -br addr show eth0 | grep -q ' $BUILD_IP/'"
sleep 20 # pve-firewall applies a new guest's rules within about 10 s

say "Isolation (before anything is installed)"
# refused <what> <host> <port>: a TCP connection from the container must fail. Each of these answers
# on that port, so a success means the rules don't act: the container is stopped at once.
refused() {
	if pct exec "$ID" -- timeout 4 bash -c "exec 3<>/dev/tcp/$2/$3" >/dev/null 2>&1; then
		pct stop "$ID"
		fail "$1 answers from CT $ID: its firewall rules don't act; the container is stopped"
	fi
	ok "$1 can't be reached"
}
check "the test itself works: the container reaches the internet" pct exec "$ID" -- timeout 8 bash -c "exec 3<>/dev/tcp/deb.debian.org/80"
refused "pve1's web interface" "$PVE_HOST" 8006
refused "pve1's SSH" "$PVE_HOST" 22
refused "Salon (production)" "$CT_IP" 80
refused "Salon (staging)" "$CT_IP" 8080
refused "Salon's SSH" "$CT_IP" 22
refused "the router's web interface" "$GW" 80

say "Inside the container"
cat >"$BUNDLE/build-inner.sh" <<'INNER'
set -euo pipefail
umask 022
export PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin HOME=/root LC_ALL=C.UTF-8 DEBIAN_FRONTEND=noninteractive
# IPv6 off on the LAN side: 112.fw blocks the household by its IPv4 subnet only.
echo 'net.ipv6.conf.eth0.disable_ipv6 = 1' >/etc/sysctl.d/90-salon-build.conf
sysctl -q -p /etc/sysctl.d/90-salon-build.conf

apt-get update
apt-get -y -o Dpkg::Options::=--force-confdef -o Dpkg::Options::=--force-confold full-upgrade
# From xvfb on: what `playwright install-deps chromium` 1.65.1 installs on Debian 13.
apt-get -y install --no-install-recommends \
	ca-certificates curl git gnupg jq less procps rsync shellcheck unattended-upgrades xz-utils \
	xvfb fonts-noto-color-emoji fonts-unifont libfontconfig1 libfreetype6 xfonts-scalable \
	fonts-liberation fonts-ipafont-gothic fonts-wqy-zenhei fonts-tlwg-loma-otf fonts-freefont-ttf \
	libasound2t64 libatk-bridge2.0-0t64 libatk1.0-0t64 libatspi2.0-0t64 libcairo2 libcups2t64 \
	libdbus-1-3 libdrm2 libgbm1 libglib2.0-0t64 libnspr4 libnss3 libpango-1.0-0 libx11-6 libxcb1 \
	libxcomposite1 libxdamage1 libxext6 libxfixes3 libxkbcommon0 libxrandr2
if dpkg -s postfix >/dev/null 2>&1; then apt-get -y purge postfix; fi
apt-get -y autoremove --purge
passwd -l root >/dev/null

# Node only starts pnpm: every script of the workspace runs on the Node that package.json pins.
install -d -m 0755 /etc/apt/keyrings
curl -fsSL https://deb.nodesource.com/gpgkey/nodesource-repo.gpg.key |
	gpg --batch --yes --dearmor -o /etc/apt/keyrings/nodesource.gpg
chmod 0644 /etc/apt/keyrings/nodesource.gpg
echo "deb [signed-by=/etc/apt/keyrings/nodesource.gpg] https://deb.nodesource.com/node_${NODE_MAJOR}.x nodistro main" \
	>/etc/apt/sources.list.d/nodesource.list
apt-get update
apt-get -y install nodejs
[ "$(pnpm --version 2>/dev/null || true)" = "$PNPM" ] || npm install --global --no-fund --no-audit "pnpm@$PNPM"

id builder >/dev/null 2>&1 || adduser --disabled-password --gecos '' builder
install -d -m 0700 -o builder -g builder /home/builder/.ssh /home/builder/work
install -m 0600 -o builder -g builder /root/.salon-build/authorized_keys /home/builder/.ssh/authorized_keys
install -m 0644 -o root -g root /root/.salon-build/10-salon-build.conf /etc/ssh/sshd_config.d/10-salon-build.conf
install -m 0755 -o root -g root /root/.salon-build/salon-build-run /usr/local/bin/salon-build-run
echo "$SLOTS" >/etc/salon-build-slots
install -d -m 0755 /run/sshd
sshd -t
systemctl reset-failed ssh.service >/dev/null 2>&1 || true
systemctl restart ssh.service
INNER
# The laptop's key for deploy@CT 110 also opens builder@CT 112, from the LAN only.
sed -E 's/^from="([^",]+)[^"]*"/from="\1"/; s/ salon-deploy$/ salon-build/' \
	"$BUNDLE/ct/salon/home/deploy/.ssh/authorized_keys" >"$BUNDLE/build-authorized_keys"
grep -qF "from=\"$LAN_CIDR\"," "$BUNDLE/build-authorized_keys" || fail "the key line isn't restricted to the LAN"
pct exec "$ID" -- install -d -m 0700 /root/.salon-build
pct push "$ID" "$BUNDLE/build-authorized_keys" /root/.salon-build/authorized_keys --perms 0600
pct push "$ID" "$BUNDLE/ct/salon-build/etc/ssh/sshd_config.d/10-salon-build.conf" /root/.salon-build/10-salon-build.conf
pct push "$ID" "$BUNDLE/ct/salon-build/usr/local/bin/salon-build-run" /root/.salon-build/salon-build-run
pct push "$ID" "$BUNDLE/build-inner.sh" /root/.salon-build/inner.sh
pct exec "$ID" -- env NODE_MAJOR="$NODE_MAJOR" PNPM="$PNPM" SLOTS="$SLOTS" bash /root/.salon-build/inner.sh

say "Verification"
conf=$(pct config "$ID")
for line in 'unprivileged: 1' "cores: $CORES" "memory: $MEM" 'swap: 0' "cpuunits: $UNITS"; do
	check "$line" has_line "$conf" "^$line\$"
done
check "firewall=1 on net0" has_line "$conf" '^net0:.*firewall=1'
check "no IPv6 address on eth0" test -z "$(pct exec "$ID" -- ip -6 -o addr show eth0)"
check "root password is locked" has_line "$(pct exec "$ID" -- passwd -S root)" '^root L '
check "builder has no sudo and no privileged group" lacks_line "$(pct exec "$ID" -- id -nG builder)" '(^| )(sudo|root|adm|disk)( |$)'
check "pnpm $PNPM for builder" test "$(pct exec "$ID" -- runuser -u builder -- pnpm --version)" = "$PNPM"
check "it reaches the npm registry" pct exec "$ID" -- curl -fsS -m 10 -o /dev/null https://registry.npmjs.org/pnpm
job=$(pvesh get /cluster/backup --output-format json)
check "no backup job takes it" lacks_line "$job" "\"vmid\" *: *\"([0-9]+,)*${ID}[,\"]|\"all\" *: *\"?1"
check "Salon still answers" test "$(http_code -H "Host: $CT_IP" "http://$CT_IP/version.json")" = 200
echo "Host key (compare it on the laptop's first connection):"
pct exec "$ID" -- ssh-keygen -lf /etc/ssh/ssh_host_ed25519_key.pub
echo "Next on the laptop: infra/bin/build-box.sh --status"
