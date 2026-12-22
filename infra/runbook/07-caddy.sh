#!/usr/bin/env bash
# infra-push target: ct
# Step 7: Caddy from its official apt repository, with the production site (:80, plus /probe/
# and its beacon in Step A) and the staging site (:8080). docs/06 §3.4, §3.9.
# Idempotent. RE-RUN after step 12a, once SALON_TS_FQDN is set: the tailnet names are added.
# The new Caddyfile is validated before it replaces the live one.
# Run: ./infra/bin/infra-push.sh --ct 110 07-caddy infra/runbook/07-caddy.sh
# Doc: docs/06-infrastructure.md §8, step 7
[ -n "${SALON_PUSH:-}" ] || { echo "Run this through infra/bin/infra-push.sh" >&2; exit 2; }
in_salon_ct

say "Package"
if ! command -v caddy >/dev/null 2>&1; then
	install -d -m 0755 /usr/share/keyrings
	curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/gpg.key' |
		gpg --batch --yes --dearmor -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
	curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt' -o /etc/apt/sources.list.d/caddy-stable.list
	chmod 0644 /usr/share/keyrings/caddy-stable-archive-keyring.gpg /etc/apt/sources.list.d/caddy-stable.list
	grep -q 'signed-by=/usr/share/keyrings/caddy-stable-archive-keyring.gpg' /etc/apt/sources.list.d/caddy-stable.list ||
		stop "the Caddy repository line has no signed-by keyring; review it"
	apt-get update
	apt-get -y install caddy
fi
caddy version
apt-cache policy caddy | sed -n '1,8p' # the origin string for unattended-upgrades (docs/06 §6.2)

say "Configuration"
install -d -m 0755 -o caddy -g caddy /var/log/caddy
install -m 0644 "$BUNDLE/ct/salon/etc/caddy/Caddyfile" /etc/caddy/Caddyfile.new
# Validate as the caddy user: validation opens the log files, and files it creates as root
# would stop the service (running as caddy) from writing them.
chown -R caddy:caddy /var/log/caddy
if ! runuser -u caddy -- caddy validate --config /etc/caddy/Caddyfile.new --adapter caddyfile; then
	rm -f /etc/caddy/Caddyfile.new
	fail "caddy validate rejected the rendered Caddyfile; the live one is unchanged"
fi
if cmp -s /etc/caddy/Caddyfile.new /etc/caddy/Caddyfile; then
	rm -f /etc/caddy/Caddyfile.new
	ok "Caddyfile unchanged"
else
	mv -f /etc/caddy/Caddyfile.new /etc/caddy/Caddyfile
	ok "Caddyfile installed"
fi
systemctl enable caddy
systemctl restart caddy # `reload` doesn't work with `admin off`
wait_for 10 "Caddy answers on :80" sh -c "curl -s -o /dev/null -m 2 http://127.0.0.1/"

say "Verification"
run=step07-$(date +%s) # new in each run, so a line from an earlier run can't pass a check
ss -Htln | grep -E ':(80|8080)\b' || true
check "listening on :80 and :8080" sh -c "ss -Htln | grep -q ':80 ' && ss -Htln | grep -q ':8080 '"
check "unknown Host on :80 -> 421" test "$(http_code -H 'Host: rebind.example' http://127.0.0.1/)" = 421
check "unknown Host on :8080 -> 421" test "$(http_code -H 'Host: rebind.example' http://127.0.0.1:8080/)" = 421
prod=$(http_code -H "Host: $CT_IP" http://127.0.0.1/version.json)
staging=$(http_code -H "Host: $CT_IP:8080" http://127.0.0.1:8080/version.json)
check "production site answers ($prod; 404 is expected before step 9)" has_line "$prod" '^(200|404)$'
check "staging site answers ($staging; 404 is expected before step 9)" has_line "$staging" '^(200|404)$'
if [ "$prod" = 200 ] && [ "$staging" = 200 ]; then
	web_header_checks 80 "$CT_IP"
	web_header_checks 8080 "$CT_IP:8080"
else
	echo "header checks run in step 9, once both channels serve the placeholder release"
fi

if [ "$SALON_PROBE" = 1 ]; then
	say "Probe beacon (Step A)"
	# Self-test beacon. decode-reports.mjs should skip dev=salon-selftest.
	q="dev=salon-selftest&run=$run&seq=1&of=1&d=e30"
	check "beacon answers 204" test "$(http_code -H "Host: $CT_IP" "http://127.0.0.1/probe/r?$q")" = 204
	h=$(curl -sI -m 5 -H "Host: $CT_IP" "http://127.0.0.1/probe/r?$q" | tr -d '\r')
	check "probe CSP on /probe/*" has_line "$h" "^content-security-policy: default-src 'none'; script-src 'self';"
	wait_for 5 "beacon written with its query to /var/log/caddy/probe-report.log (GI-11)" \
		grep -q "dev=salon-selftest&run=$run" /var/log/caddy/probe-report.log
	check "probe log is 0644, so deploy can fetch it" test "$(stat -c %a /var/log/caddy/probe-report.log)" = 644
	check "beacon kept out of the main access log (GI-11)" sh -c "! journalctl -u caddy -S -5min -o cat | grep -q 'salon-selftest'"
else
	check "probe beacon disabled (SALON_PROBE=0)" test "$(http_code -H "Host: $CT_IP" 'http://127.0.0.1/probe/r?x=1')" != 204
fi

say "QA beacon (staging only)"
check "QA beacon on staging answers 204" test "$(http_code -H "Host: $CT_IP:8080" "http://127.0.0.1:8080/qa/r?dev=salon-selftest&run=$run&seq=1&of=1&d=e30")" = 204
wait_for 5 "QA beacon written to /var/log/caddy/qa-report.log" grep -q "run=$run" /var/log/caddy/qa-report.log
check "no QA beacon on production" test "$(http_code -H "Host: $CT_IP" 'http://127.0.0.1/qa/r?x=1')" != 204
check "the main access log strips query strings" sh -c "! journalctl -u caddy -S -5min -o cat | grep -q 'x=1'"

if [ "$SALON_COMPANION" = 1 ]; then
	say "API route (v0.2)"
	# 502 is right while a channel has no companion release; 404 means the route is missing.
	prod_api=$(http_code -H "Host: $CT_IP" http://127.0.0.1/api/v1/health)
	check "production routes /api to its companion ($prod_api; 502 is expected before its first release)" has_line "$prod_api" '^(200|502)$'
	api=$(http_code -H "Host: $CT_IP:8080" http://127.0.0.1:8080/api/v1/health)
	check "staging routes /api to its companion ($api; 502 is expected before its first release)" has_line "$api" '^(200|502)$'
	if [ "$prod_api" = 200 ]; then
		echo "log check of a failed /api request skipped: production has a companion, so the request wouldn't fail inside Caddy"
	else
		# A request that fails inside Caddy. No other request uses its path, so the line looked
		# for below can only be its own.
		token=selftest$(date +%s)
		since=$(date '+%F %T')
		http_code -H "Host: $CT_IP" -H "X-Poll-Token: $token" "http://127.0.0.1/api/v1/selftest/$token?t=$token" >/dev/null
		sleep 2
		lines=$(journalctl -u caddy -S "$since" -o cat)
		has_line "$lines" '"uri": ?"/api/v1/selftest"' || warn "no line for the failed /api request in Caddy's log: the next check proves nothing"
		check "a failed /api request leaves no header, path detail or query in Caddy's log" lacks_line "$lines" "$token"
	fi
fi

if [ -n "$SALON_TS_FQDN" ]; then
	say "Tailnet names (after step 12a)"
	for h in "${SALON_TS_FQDN%%.*}" "$SALON_TS_FQDN" ${SALON_TS_IP:+"$SALON_TS_IP"}; do
		case $h in
		"$SALON_TS_IP") kind=ip ;;
		*.*) kind=full ;;
		*) kind=short ;;
		esac
		check "tailnet production site configured ($kind name)" test "$(http_code -H "Host: $h" http://127.0.0.1/version.json)" != 421
		check "tailnet staging site configured ($kind name)" test "$(http_code -H "Host: $h:8080" http://127.0.0.1:8080/version.json)" != 421
	done
fi
