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
SLOTS=2                            # heavy commands at once; with 3 full checks, a test timed out
PNPM=12.23.0                       # packageManager in package.json
[ -n "$BUILD_IP" ] || stop "BUILD_IP is empty in infra/local.env (<salon-build-address>, docs/06 §1.1)"
[ -n "$NODE_MAJOR" ] || stop "NODE_MAJOR is empty in infra/local.env"
[ -f "$BUNDLE/ct/salon/home/deploy/.ssh/authorized_keys" ] || stop "no laptop key in the bundle (~/.ssh/salon_deploy.pub)"
pve-firewall status | grep -q 'enabled/running' || stop "the Proxmox guest firewall is off: CT $ID would not be isolated"
TEMPLATE_VOL=$(pveam list local |
	awk '$1 ~ /^local:vztmpl\/debian-13-standard_.*_amd64\.tar\.zst$/ {print $1}' | sort -V | tail -n 1)
[ -n "$TEMPLATE_VOL" ] || stop "no Debian 13 template on 'local': run step 2 first"

say "Ours, or free"
exists=0
if pct status "$ID" >/dev/null 2>&1; then
	exists=1
	name=$(pct config "$ID" | awk '/^hostname:/ {print $2}')
	[ "$name" = "$NAME" ] || stop "CT $ID exists with hostname '$name': not ours"
	ok "CT $ID already exists ($NAME)"
else
	! ping -c1 -W1 "$BUILD_IP" >/dev/null 2>&1 || stop "the address in BUILD_IP answers ping: it is in use"
	! ip neigh show | grep -qE "^${BUILD_IP//./\\.} .*lladdr" || stop "the address in BUILD_IP has a neighbour entry: it is in use"
	ok "CT $ID and its address are free"
fi
if [ -s "/etc/pve/firewall/$ID.fw" ] && ! grep -q 'CT 112 "salon-build"' "/etc/pve/firewall/$ID.fw"; then
	stop "/etc/pve/firewall/$ID.fw exists and isn't ours"
fi

say "Firewall rules, then the container"
cp "$BUNDLE/proxmox/firewall/$ID.fw" "/etc/pve/firewall/$ID.fw" # plain cp: pmxcfs has fixed modes
if [ "$exists" = 0 ]; then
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
		--onboot 0 --startup order=3
	ok "CT $ID created"
fi
# Before the start, and once the container exists: pve-firewall reads only existing guests' files.
# A rule it can't read is only a warning, and the others still apply.
if ! pve-firewall compile >"$BUNDLE/fw-compiled.txt" 2>"$BUNDLE/fw-errors.txt" || grep -q "/$ID\.fw" "$BUNDLE/fw-errors.txt"; then
	cat "$BUNDLE/fw-errors.txt" >&2
	pct stop "$ID" >/dev/null 2>&1 || true
	stop "pve-firewall doesn't accept $ID.fw; CT $ID isn't running"
fi
ok "pve-firewall accepts $ID.fw"
# Off until the last check: a container that failed one must not come back at the next boot.
pct set "$ID" --onboot 0 --cores "$CORES" --cpuunits "$UNITS" --memory "$MEM" --swap 0
pct status "$ID" | grep -q 'status: running' || pct start "$ID"
# ct <command...>: run it in the container without this step's environment (the values of local.env).
ct() { pct exec "$ID" --keep-env 0 -- env PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin HOME=/root LC_ALL=C.UTF-8 "$@"; }
wait_for 60 "commands run in CT $ID" ct true
wait_for 60 "CT $ID has its address on eth0" ct sh -c "ip -4 -br addr show eth0 | grep -q ' $BUILD_IP/'"
sleep 20 # pve-firewall applies a new guest's rules within about 10 s

say "Isolation (before anything is installed)"
tcp() { timeout 4 bash -c "exec 3<>/dev/tcp/$1/$2" >/dev/null 2>&1; }
# refused <what> <host> <port> [<the host as pve1 writes it>]: the port answers pve1, and a
# connection from the container must fail. If it succeeds, the rules don't act: the container is
# stopped at once.
refused() {
	if ! tcp "${4:-$2}" "$3"; then
		warn "$1 doesn't answer pve1 either: this check proves nothing"
		silent="$silent, $1"
	fi
	if ct timeout 4 bash -c "exec 3<>/dev/tcp/$2/$3" >/dev/null 2>&1; then
		pct stop "$ID"
		fail "$1 answers from CT $ID: its firewall rules don't act; the container is stopped"
	fi
	ok "$1 can't be reached"
}
silent=""
check "the test itself works: the container reaches the internet" ct timeout 8 bash -c "exec 3<>/dev/tcp/deb.debian.org/80"
refused "pve1's web interface" "$PVE_HOST" 8006
refused "pve1's SSH" "$PVE_HOST" 22
refused "Salon (production)" "$CT_IP" 80
refused "Salon (staging)" "$CT_IP" 8080
refused "Salon's SSH" "$CT_IP" 22
refused "the router's web interface" "$GW" 80
if [ -n "$silent" ]; then
	pct stop "$ID"
	stop "the isolation isn't proven for: ${silent#, }; the container is stopped"
fi
refused "the router's fallback address" 169.254.1.1 80
ll=$(ip -6 -o addr show dev vmbr0 scope link | awk '{sub("/.*", "", $4); print $4; exit}')
if [ -z "$ll" ]; then
	echo "      pve1 over IPv6: not tested, the bridge has no IPv6 address"
elif [ -z "$(ct ip -6 -o addr show eth0)" ]; then
	echo "      pve1 over IPv6: not tested, IPv6 is off in the container since the first run"
else
	refused "pve1 over IPv6" "$ll%eth0" 8006 "$ll%vmbr0"
fi

say "Inside the container"
cat >"$BUNDLE/build-inner.sh" <<'INNER'
set -euo pipefail
umask 022
export PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin HOME=/root LC_ALL=C.UTF-8 DEBIAN_FRONTEND=noninteractive
# IPv6 off on the LAN side, so programs don't try it: 112.fw drops all of it.
echo 'net.ipv6.conf.eth0.disable_ipv6 = 1' >/etc/sysctl.d/90-salon-build.conf
sysctl -q -p /etc/sysctl.d/90-salon-build.conf
# localhost is 127.0.0.1 only, as on the laptop: the template also gives the name to ::1, and a test
# server bound to localhost then listens where its test doesn't look.
sed -i -E '/^::1[[:space:]]/ s/[[:space:]]localhost([[:space:]]|$)/\1/' /etc/hosts

apt-get update
apt-get -y -o Dpkg::Options::=--force-confdef -o Dpkg::Options::=--force-confold full-upgrade
# From xvfb on: what `playwright install-deps chromium` 1.65.1 installs on Debian 13, plus Noto Sans:
# without a common sans-serif, the layout tests measure text in a Chinese font.
apt-get -y install --no-install-recommends \
	ca-certificates curl git gnupg jq less procps rsync shellcheck unattended-upgrades xz-utils \
	xvfb fonts-noto-color-emoji fonts-unifont libfontconfig1 libfreetype6 xfonts-scalable \
	fonts-liberation fonts-ipafont-gothic fonts-wqy-zenhei fonts-tlwg-loma-otf fonts-freefont-ttf \
	libasound2t64 libatk-bridge2.0-0t64 libatk1.0-0t64 libatspi2.0-0t64 libcairo2 libcups2t64 \
	libdbus-1-3 libdrm2 libgbm1 libglib2.0-0t64 libnspr4 libnss3 libpango-1.0-0 libx11-6 libxcb1 \
	libxcomposite1 libxdamage1 libxext6 libxfixes3 libxkbcommon0 libxrandr2 \
	fonts-noto-core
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
# As builder, not as root: root would follow a link that builder made in its own home folder.
runuser -u builder -- sh -c 'umask 077 && mkdir -p ~builder/.ssh ~builder/work && cat >~builder/.ssh/authorized_keys' \
	</root/.salon-build/authorized_keys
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
ct install -d -m 0700 /root/.salon-build
pct push "$ID" "$BUNDLE/build-authorized_keys" /root/.salon-build/authorized_keys --perms 0600
pct push "$ID" "$BUNDLE/ct/salon-build/etc/ssh/sshd_config.d/10-salon-build.conf" /root/.salon-build/10-salon-build.conf
pct push "$ID" "$BUNDLE/ct/salon-build/usr/local/bin/salon-build-run" /root/.salon-build/salon-build-run
pct push "$ID" "$BUNDLE/build-inner.sh" /root/.salon-build/inner.sh
ct env NODE_MAJOR="$NODE_MAJOR" PNPM="$PNPM" SLOTS="$SLOTS" bash /root/.salon-build/inner.sh

say "Verification"
conf=$(pct config "$ID")
for line in 'unprivileged: 1' "cores: $CORES" "memory: $MEM" 'swap: 0' "cpuunits: $UNITS"; do
	check "$line" has_line "$conf" "^$line\$"
done
check "firewall=1 on net0" has_line "$conf" '^net0:.*firewall=1'
check "no IPv6 address on eth0" test -z "$(ct ip -6 -o addr show eth0)"
check "root password is locked" has_line "$(ct passwd -S root)" '^root L '
check "builder has no sudo and no privileged group" lacks_line "$(ct id -nG builder)" '(^| )(sudo|root|adm|disk)( |$)'
check "pnpm $PNPM for builder" test "$(ct runuser -l builder -c 'pnpm --version')" = "$PNPM"
check "it reaches the npm registry" ct curl -fsS -m 10 -o /dev/null https://registry.npmjs.org/-/ping
check "localhost isn't ::1" lacks_line "$(ct cat /etc/hosts)" '^::1[[:space:]]+(.*[[:space:]])?localhost([[:space:]]|$)'
check "sans-serif is Noto Sans" has_line "$(ct fc-match sans-serif)" 'Noto Sans'
job=$(pvesh get /cluster/backup --output-format json)
check "no backup job takes it" lacks_line "$job" "\"vmid\" *: *\"([0-9]+,)*${ID}[,\"]|\"all\" *: *\"?1"
check "Salon still answers" test "$(http_code -H "Host: $CT_IP" "http://$CT_IP/version.json")" = 200
pct set "$ID" --onboot 1
ok "it starts with pve1"
echo "Host key (compare it on the laptop's first connection):"
ct ssh-keygen -lf /etc/ssh/ssh_host_ed25519_key.pub
echo "Next on the laptop: infra/bin/build-box.sh --status"
