#!/usr/bin/env bash
# infra-push target: ct
# Step 9: the placeholder release on both channels, the /srv/salon/probe directory for the
# G0a probe page (deployed later by the deploy user, docs/06 §5.2), and the health timer.
# Idempotent: never repoints a channel that already serves a real release.
# Run: ./infra/bin/infra-push.sh --ct 110 09-web-probe infra/runbook/09-web-probe.sh
# Doc: docs/06-infrastructure.md §8, step 9 (and §6.3)
[ -n "${SALON_PUSH:-}" ] || { echo "Run this through infra/bin/infra-push.sh" >&2; exit 2; }
in_salon_ct

say "Placeholder release 'bootstrap'"
install -d -m 0755 -o deploy -g deploy /srv/salon/web/releases/bootstrap
put_file ct/salon/srv/salon/web/releases/bootstrap/index.html /srv/salon/web/releases/bootstrap/index.html deploy deploy 0644
put_file ct/salon/srv/salon/web/releases/bootstrap/version.json /srv/salon/web/releases/bootstrap/version.json deploy deploy 0644
for link in current staging; do
	if [ -e "/srv/salon/web/$link" ] || [ -L "/srv/salon/web/$link" ]; then
		ok "web/$link already points at $(readlink "/srv/salon/web/$link")"
	else
		runuser -u deploy -- ln -s releases/bootstrap "/srv/salon/web/$link"
		ok "web/$link -> releases/bootstrap"
	fi
done

say "Probe directory"
install -d -m 0755 -o deploy -g deploy /srv/salon/probe
if [ -e /srv/salon/probe/index.html ]; then
	ok "probe page present (not touched)"
else
	put_file ct/salon/srv/salon/probe/index.html /srv/salon/probe/index.html deploy deploy 0644
fi

say "Health check"
put_file ct/salon/usr/local/bin/salon-healthcheck /usr/local/bin/salon-healthcheck root root 0755
put_file ct/salon/etc/systemd/system/salon-healthcheck.service /etc/systemd/system/salon-healthcheck.service root root 0644
put_file ct/salon/etc/systemd/system/salon-healthcheck.timer /etc/systemd/system/salon-healthcheck.timer root root 0644
systemctl daemon-reload
systemctl enable --now salon-healthcheck.timer

say "Verification"
check "production serves a buildId" sh -c "curl -fsS -m 5 -H 'Host: $CT_IP' http://127.0.0.1/version.json | jq -e '.buildId | strings' >/dev/null"
check "staging serves a buildId" sh -c "curl -fsS -m 5 -H 'Host: $CT_IP:8080' http://127.0.0.1:8080/version.json | jq -e '.buildId | strings' >/dev/null"
web_header_checks 80 "$CT_IP"
web_header_checks 8080 "$CT_IP:8080"
if [ "$SALON_PROBE" = 1 ]; then
	h=$(curl -sI -m 5 -H "Host: $CT_IP" http://127.0.0.1/probe/ | tr -d '\r')
	check "/probe/ answers 200" has_line "$h" '^HTTP/[0-9.]+ 200'
	check "/probe/ carries the probe CSP" has_line "$h" "^content-security-policy: default-src 'none';"
	check "/probe redirects to /probe/" test "$(http_code -H "Host: $CT_IP" http://127.0.0.1/probe)" = 308
fi
check "/r/bootstrap/version.json is immutable (staging)" sh -c "curl -sI -m 5 -H 'Host: $CT_IP:8080' http://127.0.0.1:8080/r/bootstrap/version.json | tr -d '\r' | grep -qi '^cache-control: public, max-age=31536000, immutable'"
# Production never serves a release's own pages under /r/ (ADR-0009 §4: test-mode builds stay off production).
check "production refuses /r/bootstrap/index.html" test "$(http_code -H "Host: $CT_IP" http://127.0.0.1/r/bootstrap/index.html)" = 404
check "production refuses /r/bootstrap/" test "$(http_code -H "Host: $CT_IP" http://127.0.0.1/r/bootstrap/)" = 404
systemctl start salon-healthcheck.service || true
check "health timer active" systemctl is-active --quiet salon-healthcheck.timer
check "last health run succeeded" sh -c "[ \"\$(systemctl show -P Result salon-healthcheck.service)\" = success ]"
journalctl -u salon-healthcheck.service -n 5 -o cat --no-pager
