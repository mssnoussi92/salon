#!/usr/bin/env bash
# infra/bin/build-box.sh: run a heavy command of this work tree on the build container
# (CT 112 "salon-build", OD-18, docs/06-infrastructure.md §1.8) instead of on the laptop.
#
# Usage, from anywhere in a checkout or an agent's worktree:
#   infra/bin/build-box.sh [--get <ignored folder>]... -- <command> [args...]
#   infra/bin/build-box.sh --status
#
#   infra/bin/build-box.sh -- pnpm verify
#   infra/bin/build-box.sh --get dist -- sh -c 'pnpm build && pnpm build:check'
#   SALON_BUILD_BOX=1 git push …          the pre-push hook runs its checks there
#
# What it sends: the commit (HEAD and origin/main, by git) and the uncommitted changes git would
# list (changed, deleted and new files that no .gitignore covers). So infra/local.env, transcripts,
# node_modules and dist never leave the laptop. Dependencies are installed there from the lockfile.
#   --get brings a git-ignored folder back (dist, a folder of screenshots), replacing the local one.
# Output streams as it comes and the exit code is the command's. 75 = the container isn't set up
# or doesn't answer: run the command on the laptop instead.
set -euo pipefail

INFRA=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)
UNREACHABLE=75

die() {
	printf 'build-box: %s\n' "$*" >&2
	exit 2
}
usage() {
	sed -n '5,10p' "$0" | sed 's/^# \{0,1\}//'
	exit 2
}

get=()
status=0
while [ $# -gt 0 ]; do
	case $1 in
	--get)
		[ $# -ge 2 ] || usage
		get+=("${2%/}")
		shift 2
		;;
	--status) status=1 && shift ;;
	--) shift && break ;;
	*) usage ;;
	esac
done
[ "$status" = 1 ] || [ $# -gt 0 ] || usage

top=$(git rev-parse --show-toplevel) || die "not in a git checkout"
main=$(dirname "$(git -C "$top" rev-parse --path-format=absolute --git-common-dir)")
env_file=${SALON_ENV_FILE:-$main/infra/local.env} # git-ignored: only the main checkout has it
if [ ! -f "$env_file" ]; then
	echo "build-box: no infra/local.env: no build container here" >&2
	exit "$UNREACHABLE"
fi
# shellcheck source=SCRIPTDIR/../lib/env.sh
. "$INFRA/lib/env.sh"
salon_env_load "$env_file"
if [ -z "$BUILD_IP" ]; then
	echo "build-box: BUILD_IP is empty in infra/local.env: no build container here" >&2
	exit "$UNREACHABLE"
fi

key=${SALON_BUILD_KEY:-$HOME/.ssh/salon_deploy}
SSH=(ssh -i "$key" -o IdentitiesOnly=yes -o BatchMode=yes -o ConnectTimeout=5
	-o ServerAliveInterval=30 -o ServerAliveCountMax=4
	-o StrictHostKeyChecking=accept-new -o UserKnownHostsFile="$HOME/.ssh/salon_build_known_hosts")
box=builder@$BUILD_IP
remote() { "${SSH[@]}" "$box" "$@" 9>&-; } # 9 is the lock below: not for children

if ! remote true 2>/dev/null; then
	echo "build-box: the build container doesn't answer: run this on the laptop" >&2
	exit "$UNREACHABLE"
fi
if [ "$status" = 1 ]; then
	# shellcheck disable=SC2016 # expanded on the container
	remote 'uptime; free -m | sed -n 2p; df -h / | tail -1; echo "slots: $(cat /etc/salon-build-slots)"; ls -1 work | wc -l | sed "s/$/ work trees/"'
	exit 0
fi

for p in "${get[@]}"; do
	case /$p/ in *//* | */../* | */./*) die "--get takes a plain path inside the checkout" ;; esac
	git -C "$top" check-ignore -q "$p" || die "--get $p: only a git-ignored folder (it replaces the local one)"
done

name=$(basename "$top" | tr -c 'A-Za-z0-9._\n-' '-')-$(printf '%s' "$top" | sha256sum | cut -c1-8)
work=work/$name

# One command per work tree at a time: a second one would change the files under the first.
exec 9>"${XDG_RUNTIME_DIR:-/tmp}/salon-build-box-$name.lock"
flock -n 9 || die "another build-box command is running for this work tree"

# --- the commit ---
remote "mkdir -p '$work' && cd '$work' && { [ -d .git ] || git init -q -b box; } && git config receive.denyCurrentBranch ignore && git config gc.auto 0"
# The laptop's hooks guard GitHub; this push only copies commits to the container.
GIT_SSH_COMMAND=$(printf '%q ' "${SSH[@]}") git -C "$top" -c core.hooksPath=/dev/null push -q --force \
	"$box:$work" HEAD:refs/heads/box refs/remotes/origin/main:refs/remotes/origin/main
remote "cd '$work' && git symbolic-ref HEAD refs/heads/box && git reset -q --hard && git clean -fdq"

# --- the uncommitted changes ---
list=$(mktemp)
trap 'rm -f "$list"' EXIT
git -C "$top" diff --no-renames --name-only -z --diff-filter=D HEAD >"$list"
# git removes them: it takes only tracked files of that work tree. The reset leaves them unstaged.
if [ -s "$list" ]; then
	remote "cd '$work' && git rm -q -f --ignore-unmatch --pathspec-from-file=- --pathspec-file-nul && git reset -q" <"$list"
fi
{
	git -C "$top" diff --no-renames --name-only -z --diff-filter=d HEAD
	git -C "$top" ls-files --others --exclude-standard -z
} >"$list"
if [ -s "$list" ]; then
	rsync -lptz --from0 --files-from="$list" -e "$(printf '%q ' "${SSH[@]}")" "$top/" "$box:$work/"
fi

# --- run ---
rc=0
remote salon-build-run "$name" "$(printf '%q' "$(printf '%q ' "$@")")" </dev/null || rc=$?
if [ "$rc" = 255 ]; then
	echo "build-box: the connection to the build container broke: no result" >&2
	exit "$UNREACHABLE"
fi

for p in "${get[@]}"; do
	if remote "test -d '$work/$p'"; then
		mkdir -p "$top/$p"
		rsync -rlptz --delete -e "$(printf '%q ' "${SSH[@]}")" "$box:$work/$p/" "$top/$p/"
	else
		echo "build-box: --get $p: the command made no such folder" >&2
	fi
done
exit "$rc"
