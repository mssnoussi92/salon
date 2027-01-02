#!/usr/bin/env bash
# scripts/android-app.sh: sign "Salon staging" on the laptop and put it on a device (INF-4a).
# docs/06-infrastructure.md §5.3 and ADR-0021 §10: GitHub Actions builds it unsigned, the key stays here.
#
# Usage:
#   scripts/android-app.sh key                 make the test app's key, once (never over an existing one)
#   scripts/android-app.sh fetch <run id>      the unsigned app of a green run on main, to out/apk/
#   scripts/android-app.sh sign <unsigned.apk> out/apk/salon-staging.apk, aligned, signed and checked
#   scripts/android-app.sh install [<apk>]     on the one device that adb sees (-r: its data stays)
#
# Only "Salon staging" (household.salon.app.staging). The household's own "Salon" has another key, with
# its two copies (INF-4b), and isn't signed by this script.
# `key` and `install` need the owner's word each time. Nothing here prints a password, a path of the
# home folder, or a device's serial number or address.
# Environment:
#   SALON_SIGNING   the key's folder (default ~/.local/share/salon-signing): never in the repository
#   ANDROID_HOME    default ~/Android/Sdk;   JAVA_HOME  default ~/tools/jdk
set -euo pipefail

REPO=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)
OUT=$REPO/out/apk
SIGNING=${SALON_SIGNING:-$HOME/.local/share/salon-signing}
KEY=$SIGNING/salon-staging.p12
PASS=$SIGNING/salon-staging.pass
ALIAS=salon-staging
APP=household.salon.app.staging
BUILD_TOOLS=${ANDROID_HOME:-$HOME/Android/Sdk}/build-tools/36.0.0 # docs/toolchain-lock.md
export JAVA_HOME=${JAVA_HOME:-$HOME/tools/jdk}
export PATH=$JAVA_HOME/bin:$PATH

die() {
	printf 'android-app.sh: %s\n' "$*" >&2
	exit 1
}
say() { printf 'android-app.sh: %s\n' "$*"; }
usage() {
	sed -n '6,9p' "$0" | sed 's/^# \{0,1\}//' >&2
	exit 2
}

need_tools() {
	command -v keytool > /dev/null || die "no keytool: set JAVA_HOME"
	[ -x "$BUILD_TOOLS/apksigner" ] || die "no Android build-tools 36.0.0: set ANDROID_HOME"
}

# The SHA-256 of the key's certificate, in small letters without colons, as apksigner prints it.
key_print() {
	[ -f "$KEY" ] || die "the test app has no key yet: scripts/android-app.sh key"
	keytool -exportcert -keystore "$KEY" -storepass:file "$PASS" -alias "$ALIAS" 2> /dev/null |
		sha256sum | cut -d' ' -f1 || die "the test app's key can't be read"
}

# Refuses whatever isn't "Salon staging", built for release.
check_app() {
	local badging
	badging=$("$BUILD_TOOLS/aapt2" dump badging "$1" 2> /dev/null) || die "$(basename "$1") can't be read as an app"
	grep -q "^package: name='$APP' " <<< "$badging" || die "$(basename "$1") isn't $APP"
	! grep -q '^application-debuggable' <<< "$badging" || die "$(basename "$1") is a debuggable build"
	version=$(sed -n "s/^package:.* versionName='\([^']*\)'.*/\1/p" <<< "$badging")
}

# Refuses an app that is signed by another key, or by none.
check_signature() {
	local certs print
	print=$(key_print)
	certs=$("$BUILD_TOOLS/apksigner" verify --print-certs "$1" 2> /dev/null) || die "$(basename "$1") isn't signed"
	grep -qi "certificate SHA-256 digest: $print\$" <<< "$certs" ||
		die "$(basename "$1") is signed by another key"
}

make_key() {
	need_tools
	if [ -e "$KEY" ] || [ -e "$PASS" ]; then die "the test app has its key already: nothing changed"; fi
	local print
	install -d -m 0700 "$SIGNING"
	work=$(mktemp -d "$SIGNING/.new-XXXXXX") # not local: the trap runs after this function
	trap 'rm -rf "$work"' EXIT
	head -c 32 /dev/urandom | base64 > "$work/pass"
	keytool -genkeypair -storetype PKCS12 -keystore "$work/key" -storepass:file "$work/pass" \
		-alias "$ALIAS" -keyalg RSA -keysize 4096 -validity 10000 -dname "CN=Salon staging" 2> /dev/null ||
		die "keytool failed: no key was made"
	print=$(KEY=$work/key PASS=$work/pass key_print) || exit 1
	chmod 0600 "$work/pass" "$work/key"
	mv "$work/pass" "$PASS"
	mv "$work/key" "$KEY"
	say "the test app's key is made. Certificate SHA-256: $print"
	say "without it, the next version can't take the place of the installed one"
}

# Only main, and only what was merged or started by hand there: a pull request's branch can have any name.
fetch() {
	local run=$1 repo facts
	[[ $run =~ ^[0-9]+$ ]] || usage
	repo=$(git -C "$REPO" remote get-url origin) || die "no remote named origin"
	facts=$(gh run view "$run" --repo "$repo" --json conclusion,workflowName,headBranch,event,headSha \
		--jq '[.workflowName,.conclusion,.headBranch,.event,.headSha]|join(" ")') || die "run $run can't be read"
	[[ $facts =~ ^Android\ success\ main\ (push|workflow_dispatch)\ ([0-9a-f]+)$ ]] ||
		die "run $run isn't a green run of android.yml on main"
	mkdir -p "$OUT"
	rm -f "$OUT/salon-staging-unsigned.apk"
	gh run download "$run" --repo "$repo" -n salon-staging-unsigned -D "$OUT" || die "run $run has no app to fetch"
	say "out/apk/salon-staging-unsigned.apk, commit ${BASH_REMATCH[2]}"
}

sign() {
	local in=$1 signed=$OUT/salon-staging.apk
	# Before the line below, which would delete what was asked to be signed.
	! [ "$in" -ef "$signed" ] || die "that is the signed app itself: give the unsigned one"
	rm -f "$signed" # whatever is refused from here on, an older one can't be taken for the new
	need_tools
	[ -f "$in" ] || die "no such file"
	check_app "$in"
	key_print > /dev/null
	mkdir -p "$OUT"
	work=$(mktemp -d "$OUT/.sign-XXXXXX") # not local: the trap runs after this function
	trap 'rm -rf "$work"' EXIT
	"$BUILD_TOOLS/zipalign" -p -f 4 "$in" "$work/aligned.apk" # before the signature, which covers it
	"$BUILD_TOOLS/apksigner" sign --ks "$KEY" --ks-key-alias "$ALIAS" --ks-pass "file:$PASS" \
		--v4-signing-enabled false --out "$work/signed.apk" "$work/aligned.apk"
	check_signature "$work/signed.apk"
	mv "$work/signed.apk" "$signed"
	say "out/apk/salon-staging.apk, version $version, SHA-256 $(sha256sum "$signed" | cut -d' ' -f1)"
}

install_app() {
	need_tools
	local apk=${1:-$OUT/salon-staging.apk} devices serial state model result
	[ -f "$apk" ] || die "no such file"
	check_app "$apk"
	check_signature "$apk"
	# Every line counts, whatever its state: with a phone that hasn't agreed yet, the TV isn't the one.
	devices=$(adb devices 2> /dev/null | sed -n '/^List of/,$p' | sed '1d;/^[[:space:]]*$/d') ||
		die "adb doesn't answer"
	case $(grep -c . <<< "$devices") in
	0) die "adb sees no device" ;;
	1) ;;
	*) die "adb sees several devices: leave only the right one connected" ;;
	esac
	read -r serial state <<< "$devices"
	[ "$state" = device ] || die "the device isn't ready: has it agreed to this laptop?"
	model=$(adb -s "$serial" shell getprop ro.product.model < /dev/null 2> /dev/null | tr -d '\r') ||
		die "the device doesn't answer"
	say "installing version $version on a $model"
	# Its own words can hold the serial number: only the reason's name is kept.
	if ! result=$(adb -s "$serial" install -r "$apk" 2>&1) || ! grep -q '^Success' <<< "$result"; then
		die "not installed: $(grep -oE 'INSTALL_[A-Z_]+' <<< "$result" | head -1 || true)"
	fi
	say "installed"
}

case "${1:-} $#" in
"key 1") make_key ;;
"fetch 2") fetch "$2" ;;
"sign 2") sign "$2" ;;
"install 1" | "install 2") install_app "${2:-}" ;;
*) usage ;;
esac
