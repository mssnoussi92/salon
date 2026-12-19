#!/usr/bin/env bash
# infra-push target: ct
# Step 4: base system inside CT 110: updates, the few packages we need, no MTA, root
# password locked, journald limits, unattended upgrades, needrestart.
# Idempotent.
# Run: ./infra/bin/infra-push.sh --ct 110 04-base-system infra/runbook/04-base-system.sh
# Doc: docs/06-infrastructure.md §8, step 4 (and §6.2, §6.4)
[ -n "${SALON_PUSH:-}" ] || { echo "Run this through infra/bin/infra-push.sh" >&2; exit 2; }
in_salon_ct

say "Packages"
apt-get update
apt-get -y -o Dpkg::Options::=--force-confdef -o Dpkg::Options::=--force-confold full-upgrade
apt-get -y install --no-install-recommends \
	ca-certificates curl gnupg jq less nftables rsync sudo unattended-upgrades needrestart
for p in postfix exim4-daemon-light exim4-base; do
	if dpkg -s "$p" >/dev/null 2>&1; then apt-get -y purge "$p"; fi
done
apt-get -y autoremove --purge
# The template ships postfix running; purging the package can leave its master process alive
# (its binary shows as "(deleted)"), still listening on 127.0.0.1:25. Stop that leftover.
if pkill -f '^/usr/lib/postfix/sbin/master' 2>/dev/null; then
	sleep 1
	ok "stopped a leftover postfix master process"
fi

say "Accounts"
passwd -l root >/dev/null
ok "root password locked (administration only through pct enter / pct exec)"

say "Configuration"
install -d -m 0755 /etc/systemd/journald.conf.d /etc/needrestart/conf.d
put_file ct/salon/etc/systemd/journald.conf.d/salon.conf /etc/systemd/journald.conf.d/salon.conf root root 0644
put_file ct/salon/etc/apt/apt.conf.d/52salon-unattended-upgrades /etc/apt/apt.conf.d/52salon-unattended-upgrades root root 0644
put_file ct/salon/etc/needrestart/conf.d/salon.conf /etc/needrestart/conf.d/salon.conf root root 0644
systemctl restart systemd-journald
systemctl enable --now apt-daily.timer apt-daily-upgrade.timer

say "Verification"
check "root password is locked" sh -c "passwd -S root | awk '{print \$2}' | grep -qx L"
check "no MTA installed" sh -c "! dpkg -s postfix >/dev/null 2>&1 && ! dpkg -s exim4-daemon-light >/dev/null 2>&1"
check "journal is persistent" test -d /var/log/journal
check "apt timers active" systemctl is-active --quiet apt-daily.timer apt-daily-upgrade.timer
unattended-upgrade --dry-run --debug 2>&1 | grep -E 'Allowed origins|Checking|pkgs that look like' | head -n 15 || true
echo "TCP listeners:"
ss -Htln
others=$(ss -Htln | awk '{n=split($4, a, ":"); print a[n]}' | sort -u | grep -vx 22 || true)
[ -z "$others" ] || fail "unexpected TCP listeners on ports: $(echo "$others" | tr '\n' ' ')(only sshd on 22 is expected now)"
ok "only sshd listens (port 22)"
