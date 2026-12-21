#!/usr/bin/env bash
# infra-push target: ct
# Step 8: SSH for the unprivileged deploy user (key only, LAN and tailnet only), sshd
# hardening, and /usr/local/bin/salon-activate (docs/06 §5.2). No sudo rule in v0.1: the
# deploy user only switches symlinks. Idempotent.
# Before: on the laptop, `ssh-keygen -t ed25519 -f ~/.ssh/salon_deploy -C salon-deploy`
#         (a passphrase is recommended), so render.sh puts the public key in the bundle.
# Run:    ./infra/bin/infra-push.sh --ct 110 08-deploy-user infra/runbook/08-deploy-user.sh
# Doc:    docs/06-infrastructure.md §8, step 8
[ -n "${SALON_PUSH:-}" ] || { echo "Run this through infra/bin/infra-push.sh" >&2; exit 2; }
in_salon_ct

id deploy >/dev/null 2>&1 || stop "user deploy is missing: run step 5 first"
[ -f "$BUNDLE/ct/salon/home/deploy/.ssh/authorized_keys" ] ||
	stop "no deploy public key in the bundle: create ~/.ssh/salon_deploy on the laptop (see the header), then re-run"

say "Deploy key"
install -d -m 0700 -o deploy -g deploy /home/deploy/.ssh
put_file ct/salon/home/deploy/.ssh/authorized_keys /home/deploy/.ssh/authorized_keys deploy deploy 0600

say "sshd"
install -d -m 0755 /etc/ssh/sshd_config.d
put_file ct/salon/etc/ssh/sshd_config.d/10-salon.conf /etc/ssh/sshd_config.d/10-salon.conf root root 0644
install -d -m 0755 /run/sshd # sshd -t needs it when ssh.service isn't running
sshd -t || fail "sshd -t rejects the configuration"
# Debian 13 uses ssh.socket (Accept=no) handing port 22 to ssh.service. A reload (SIGHUP)
# makes sshd re-exec and try to bind port 22 itself, which fails ("Cannot bind any address").
# A restart gets the socket from systemd again; open sessions survive (KillMode=process).
systemctl reset-failed ssh.service >/dev/null 2>&1 || true
systemctl restart ssh.service
wait_for 10 "sshd running with the new configuration" systemctl is-active ssh.service

say "Deploy tooling"
put_file ct/salon/usr/local/bin/salon-activate /usr/local/bin/salon-activate root root 0755

say "Verification"
eff=$(sshd -T 2>/dev/null)
check "PermitRootLogin no" has_line "$eff" '^permitrootlogin no$'
check "PasswordAuthentication no" has_line "$eff" '^passwordauthentication no$'
check "AllowUsers deploy" has_line "$eff" '^allowusers deploy$'
check "no TCP or agent forwarding" sh -c "printf '%s\n' \"\$1\" | grep -qx 'allowtcpforwarding no' && printf '%s\n' \"\$1\" | grep -qx 'allowagentforwarding no'" _ "$eff"
check "authorized_keys restricted with from= and no forwarding" \
	grep -Eq '^from="[^"]+",no-port-forwarding,no-agent-forwarding,no-X11-forwarding ssh-ed25519 ' /home/deploy/.ssh/authorized_keys
check "salon-activate is root-owned and not writable by deploy" sh -c "[ \"\$(stat -c '%U %a' /usr/local/bin/salon-activate)\" = 'root 755' ]"
if [ -f /etc/sudoers.d/salon-deploy ]; then
	echo "deploy's sudo rule comes from step E2 (v0.2), which checks it"
else
	check "deploy has no sudo rights in v0.1" sh -c "! sudo -l -U deploy 2>/dev/null | grep -q 'may run'"
fi
runuser -u deploy -- /usr/local/bin/salon-activate --list
echo "Host key fingerprint (compare on the laptop's first 'ssh salon'):"
ssh-keygen -lf /etc/ssh/ssh_host_ed25519_key.pub
echo "Next on the laptop: infra/bin/check-from-laptop.sh (deploy login works, root login refused)."
