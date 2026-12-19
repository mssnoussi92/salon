#!/usr/bin/env bash
# infra-push target: ct
# Step 5: the deploy user and the /srv/salon tree (docs/06 §3.2, §3.3).
# Both channels share one releases folder per tree; the companion trees stay empty until v0.2.
# Idempotent: re-applies owners and modes.
# Run: ./infra/bin/infra-push.sh --ct 110 05-users-dirs infra/runbook/05-users-dirs.sh
# Doc: docs/06-infrastructure.md §8, step 5
[ -n "${SALON_PUSH:-}" ] || { echo "Run this through infra/bin/infra-push.sh" >&2; exit 2; }
in_salon_ct

say "Users"
if id deploy >/dev/null 2>&1; then
	ok "user deploy exists"
else
	adduser --disabled-password --comment "Salon deploy" deploy
fi

say "Directories"
install -d -m 0755 -o root -g root /srv/salon /etc/salon
install -d -m 0755 -o deploy -g deploy \
	/srv/salon/web /srv/salon/web/releases \
	/srv/salon/companion /srv/salon/companion/releases \
	/srv/salon/.channels
install -d -m 0750 -o deploy -g deploy /srv/salon/.incoming

say "Verification"
stat -c '%U:%G %a %n' /srv/salon /srv/salon/web /srv/salon/web/releases /srv/salon/companion \
	/srv/salon/companion/releases /srv/salon/.channels /srv/salon/.incoming /etc/salon
check "deploy owns the web tree" test "$(stat -c %U /srv/salon/web/releases)" = deploy
check "deploy owns the companion tree" test "$(stat -c %U /srv/salon/companion/releases)" = deploy
check ".incoming is 0750" test "$(stat -c %a /srv/salon/.incoming)" = 750
check "/srv/salon itself is root-owned" test "$(stat -c %U /srv/salon)" = root
check "deploy has no usable password (SSH key only, step 8)" sh -c "getent shadow deploy | cut -d: -f2 | grep -Eq '^[!*]'"
