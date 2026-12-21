#!/usr/bin/env bash
# infra-push target: ct
# v0.2 EXTENSION, step E2: the two companion instances (docs/06 §3.5, §3.9):
#   salon-companion@prod     127.0.0.1:8787  user salon-prod     /var/lib/salon/prod
#   salon-companion@staging  127.0.0.1:8788  user salon-staging  /var/lib/salon/staging  (QA sink on)
# NOT part of the Step A / v0.1 window. Needs SALON_COMPANION=1 in infra/local.env (the
# bundle then carries both env files) and step E1. Afterwards re-run step 7 so /api/* is routed.
# The units are enabled but start only once a release exists (ExecCondition); the first
# `salon-activate --channel staging <buildId>` with a companion part starts staging.
# Idempotent: existing key files are kept.
# Run: ./infra/bin/infra-push.sh --ct 110 E2-companion infra/runbook/v0.2/E2-companion.sh
# Doc: docs/06-infrastructure.md §8.5
[ -n "${SALON_PUSH:-}" ] || { echo "Run this through infra/bin/infra-push.sh" >&2; exit 2; }
in_salon_ct
[ "$SALON_COMPANION" = 1 ] || stop "set SALON_COMPANION=1 in infra/local.env first"
command -v node >/dev/null 2>&1 || stop "Node is missing: run E1 first"

say "Users, secrets and env files"
install -d -m 0711 -o root -g root /etc/salon/secrets
for inst in prod staging; do
	user=salon-$inst
	id "$user" >/dev/null 2>&1 || adduser --system --group --no-create-home --home /nonexistent "$user"
	install -d -m 0750 -o root -g "$user" "/etc/salon/secrets/$inst"
	key=/etc/salon/secrets/$inst/index-hmac.key
	if [ -s "$key" ]; then
		ok "kept $key"
	else
		(umask 077 && head -c 32 /dev/urandom >"$key")
		ok "created $key"
	fi
	chown root:"$user" "$key"
	chmod 0640 "$key"
	put_file "ct/salon/etc/salon/$inst.env" "/etc/salon/$inst.env" root "$user" 0640
done

say "Units"
install -d -m 0755 /etc/systemd/system/salon-companion@prod.service.d /etc/systemd/system/salon-companion@staging.service.d
put_file ct/salon/etc/systemd/system/salon-companion@.service /etc/systemd/system/salon-companion@.service root root 0644
put_file ct/salon/etc/systemd/system/salon-companion@prod.service.d/limits.conf /etc/systemd/system/salon-companion@prod.service.d/limits.conf root root 0644
put_file ct/salon/etc/systemd/system/salon-companion@staging.service.d/limits.conf /etc/systemd/system/salon-companion@staging.service.d/limits.conf root root 0644
systemctl daemon-reload
systemd-analyze verify salon-companion@prod.service salon-companion@staging.service
systemctl enable salon-companion@prod.service salon-companion@staging.service

say "The deploy user may restart the two instances, nothing else"
put_file ct/salon/etc/sudoers.d/salon-deploy /etc/sudoers.d/salon-deploy root root 0440
visudo -cf /etc/sudoers.d/salon-deploy || { rm -f /etc/sudoers.d/salon-deploy; fail "sudoers file rejected and removed"; }

say "Verification"
# Settings only: prod.env names SALON_QA_SINK in a comment, to say it has none.
check "QA sink on in staging only" sh -c "grep -qx 'SALON_QA_SINK=1' /etc/salon/staging.env && ! grep -Eq '^[[:space:]]*(export[[:space:]]+)?SALON_QA_SINK[[:space:]]*=' /etc/salon/prod.env"
check "prod listens on 8787, staging on 8788 (config)" sh -c "grep -qx 'SALON_LISTEN_PORT=8787' /etc/salon/prod.env && grep -qx 'SALON_LISTEN_PORT=8788' /etc/salon/staging.env"
check "MemoryMax per the ADR-0011 table" sh -c "[ \"\$(systemctl show -P MemoryMax salon-companion@prod.service)\" = $((640 * 1024 * 1024)) ] && [ \"\$(systemctl show -P MemoryMax salon-companion@staging.service)\" = $((384 * 1024 * 1024)) ]"
check "staging reads its own key, not the prod one" sh -c "runuser -u salon-staging -- cat /etc/salon/secrets/staging/index-hmac.key >/dev/null && ! runuser -u salon-staging -- cat /etc/salon/secrets/prod/index-hmac.key >/dev/null 2>&1"
# Every rule deploy has, from any file or group: exactly this one line.
check "sudo rule limited to the two restarts" sh -c "[ \"\$(sudo -l -U deploy | sed -n 's/^ *(/(/p')\" = '(root) NOPASSWD: /usr/bin/systemctl restart salon-companion@prod.service, /usr/bin/systemctl restart salon-companion@staging.service' ]"
# The route is there as a comment (#@companion) until step 7 runs with SALON_COMPANION=1.
grep -Eq '^[[:space:]]*reverse_proxy 127\.0\.0\.1:8787' /etc/caddy/Caddyfile ||
	warn "the live Caddyfile has no /api route yet: re-run step 7 now, before any deploy with a companion part"
echo "Sandboxing scores (record them in the repo, docs/06 §7):"
for inst in prod staging; do
	systemd-analyze security "salon-companion@$inst.service" --no-pager | tail -n 1 || true
done
