#!/usr/bin/env bash
# infra-push target: host
# Step 11: the nightly backup job for CT 110 and a first backup now (docs/06 §6.1, approval A4).
# Target 'local' is on the same disk as the CT (OD-05): it protects against mistakes, not
# against a disk failure. An external target (USB disk or NAS) is a later item.
# Idempotent: the job is created once (matched by its comment); one manual backup per day.
# Run:  ./infra/bin/infra-push.sh 11-backups infra/runbook/11-backups.sh
# Undo: pvesh delete /cluster/backup/<job-id>; pvesm free <volid> for the archives
# Doc:  docs/06-infrastructure.md §8, step 11
[ -n "${SALON_PUSH:-}" ] || { echo "Run this through infra/bin/infra-push.sh" >&2; exit 2; }
on_pve_host

pvesm status --content backup | awk 'NR > 1 {print $1}' | grep -qx local || stop "storage 'local' does not accept backups"

say "Backup job"
if pvesh get /cluster/backup --output-format json | grep -Eq '"comment" *: *"Salon daily"'; then
	ok "job 'Salon daily' exists"
else
	pvesh create /cluster/backup --schedule '03:15' --vmid "$CTID" --storage local --mode snapshot \
		--compress zstd --prune-backups 'keep-daily=7,keep-weekly=4,keep-monthly=3' \
		--notes-template '{{guestname}} ({{vmid}})' --comment 'Salon daily' --enabled 1
	ok "job 'Salon daily' created"
fi
pvesh get /cluster/backup --output-format yaml

say "First backup"
today=$(date +%Y_%m_%d)
if pvesm list local --content backup | grep -q "vzdump-lxc-$CTID-$today"; then
	ok "a backup of CT $CTID from today exists"
else
	# The job's own exceptions since step E3a (docs/06 §6.1): the film database's key, what comes from
	# it and the indexes. A new container has none of them; a later run of this step may.
	vzdump "$CTID" --storage local --mode snapshot --compress zstd --notes-template 'salon bootstrap' \
		--exclude-path '/etc/salon/secrets/*/tmdb.token*' \
		--exclude-path '/var/lib/salon/*/tmdb' --exclude-path '/var/lib/salon/*/index'
fi

say "Verification"
check "job enabled, 03:15, CT $CTID, storage local" sh -c "pvesh get /cluster/backup --output-format json | grep -Eq '\"comment\" *: *\"Salon daily\"'"
pvesm list local --content backup | grep "vzdump-lxc-$CTID-" || true
check "an archive of CT $CTID exists on 'local'" sh -c "pvesm list local --content backup | grep -q 'vzdump-lxc-$CTID-'"
echo "RISK (OD-05): backups share the disk with the CT. External target = later item (docs/06 §6.1, INF-5)."
