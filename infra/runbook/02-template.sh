#!/usr/bin/env bash
# infra-push target: host
# Step 2: download the newest official Debian 13 container template to 'local'.
# Idempotent: skips the download when that template is already there.
# Run: ./infra/bin/infra-push.sh 02-template infra/runbook/02-template.sh
# Doc: docs/06-infrastructure.md §8, step 2
[ -n "${SALON_PUSH:-}" ] || { echo "Run this through infra/bin/infra-push.sh" >&2; exit 2; }
on_pve_host

say "Template index"
pveam update || stop "pveam update failed (no internet on pve1?)"
TEMPLATE=$(pveam available --section system |
	awk '$2 ~ /^debian-13-standard_.*_amd64\.tar\.zst$/ {print $2}' | sort -V | tail -n 1)
[ -n "$TEMPLATE" ] || stop "no debian-13-standard template in the official index; don't fall back to an unofficial one"
echo "newest: $TEMPLATE   (expected on 2026-12-07: debian-13-standard_13.6-1_amd64.tar.zst)"

say "Download"
if pveam list local | awk '{print $1}' | grep -qxF "local:vztmpl/$TEMPLATE"; then
	ok "already on 'local': $TEMPLATE"
else
	pveam download local "$TEMPLATE" || stop "download failed; report the output, don't use another source"
fi

say "Verification"
pveam list local | grep debian-13
check "template present on 'local'" bash -c "pveam list local | awk '{print \$1}' | grep -qxF 'local:vztmpl/$TEMPLATE'"
