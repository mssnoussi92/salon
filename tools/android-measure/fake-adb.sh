#!/bin/sh
# AND-00 (never merged): adb and a TV in one, for measure.test.ts. It keeps what matters of the real
# ones: `connect` says "failed to authenticate" to a computer the TV doesn't know, "already
# connected" on a link that waits for its answer, and the TV asks its question once per link.
# $FAKE_TV is a folder: `link` (none, unauthorized, offline, device), what the TV is (files that are
# there or not, see measure.test.ts), `tv/` its own files, and `calls`, every command it was given.
cd "$FAKE_TV" || exit 2
echo "$*" >> calls
if [ "$1" = -s ]; then
  address="$2"
  shift 2
else address="$2"; fi
verb="$1"
link="$(cat link)"
less() { echo $(($(cat "$1") - 1)) > "$1"; }
no() {
  echo "$1" >&2
  exit 1
}

case "$verb" in
  disconnect)
    echo none > link
    rm -f asking
    echo "disconnected $address"
    exit
    ;;
  connect)
    [ -e reachable ] || no "failed to connect to '$address': Connection refused"
    if [ "$link" != none ]; then echo "already connected to $address" && exit; fi
    if [ "$(cat asleep)" -gt 0 ]; then
      less asleep
      echo offline > link
    elif [ -e knows ]; then
      echo device > link
    else
      echo unauthorized > link
      touch asking
      no "failed to authenticate to $address"
    fi
    echo "connected to $address"
    exit
    ;;
esac
# The person's yes, at the n-th look.
if [ "$link" = unauthorized ] && [ -e asking ] && [ -e yes-after ]; then
  if [ "$(cat yes-after)" -le 0 ]; then
    link=device
    echo device > link
  fi
  less yes-after
fi
[ "$link" = none ] && no "error: device '$address' not found"
[ "$link" = device ] || no "error: device $link."

case "$verb" in
  get-state) echo device ;;
  install)
    sha256sum "$3" > app
    echo Success
    ;;
  uninstall)
    [ -e keeps-app ] && no 'Failure [DELETE_FAILED_INTERNAL_ERROR]'
    rm -f app
    echo Success
    ;;
  pull)
    [ -e "tv/${2##*/}" ] || no "adb: error: failed to stat remote object '$2'"
    cat "tv/${2##*/}" > "$3"
    ;;
  shell)
    case "$2" in
      'dumpsys webviewupdate') echo '  Current WebView package (name, version): (com.example.webview, 90.0.1.1)' ;;
      'dumpsys power') echo 'mWakefulness=Awake' ;;
      'pm path '*)
        [ -e app ] && echo 'package:/data/app/base.apk'
        case "$2" in *'echo looked') echo looked ;; esac
        ;;
      'sha256sum '*) [ -e app ] && cat app ;;
      'dumpsys package '*) echo "    versionCode=$(cat version) minSdk=30" ;;
      'cat '*)
        for path in $2; do
          case "$path" in /data/local/tmp/*) cat "tv/${path##*/}" 2> /dev/null ;; esac
        done
        ;;
      'rm -rf '*) rm -f tv/* ;;
      'cmd package compile'*) echo Success ;;
      'nohup setsid '*)
        part="${2#*on-tv.sh }"
        part="${part%% *}"
        if [ -e "ends-$part" ]; then
          cp "ends-$part" "tv/part$part.state"
          cp report tv/report.jsonl
        fi
        ;;
    esac
    ;;
esac
exit 0
