#!/system/bin/sh
# AND-00 (never merged): runs on the TV, as adb's shell user, so that a part goes on when the laptop
# is gone. It starts the app once per step, waits for the app's `state`, and takes what only the
# shell may read (SurfaceFlinger, memory). It touches this app only, and changes no setting.
#   sh on-tv.sh setup|feel|1|2 [short]
# Using the TV (Home or Back) stops the part: the app says `stopped`, this script ends. A later run
# of the same part does the steps that are missing.
PART="$1"
SHORT="$2"
P=household.salon.measure
A="$P/.MeasureActivity"
D=/data/local/tmp/salon-measure
F="/sdcard/Android/data/$P/files"
S="$D/samples.txt"
mkdir -p "$D"

if [ -n "$SHORT" ]; then
  RUN=40; LONG=60; MOVES=20; HOLDS=2; COLD=2; ZAPS=4; AWAY=6
else
  RUN=300; LONG=7200; MOVES=100; HOLDS=5; COLD=10; ZAPS=20; AWAY=20
fi

# Milliseconds since the TV started, the clock of Android's elapsedRealtime.
now() {
  read -r up _ < /proc/uptime
  echo "${up%.*}${up#*.}0"
}

note() { echo "@ $token $1 $(now)" >> "$S"; }
state() { cat "$F/state" 2>/dev/null; }
app() { pidof "$P"; }
renderers() { ps -A -o PID,NAME 2>/dev/null | grep sandboxed_process | while read -r id _; do echo "$id"; done; }
front() { dumpsys activity activities 2>/dev/null | grep -m 1 -E 'mResumedActivity|topResumedActivity' | sed -e 's/.* u[0-9]* //' -e 's/[ }].*//'; }

begin() { # step, extras…
  step="$1"
  shift
  token="$PART-$step-$(date +%s)"
  am force-stop "$P"
  sleep 2
  before=" $(renderers | tr '\n' ' ') "
  echo "@ $token begin $(now)" >> "$S"
  am start -n "$A" --es step "$kind_step" --es token "$token" "$@" > /dev/null 2>&1
}

# The renderer processes that appeared with this step: this app's, not another one's.
ours() {
  for id in $(renderers); do
    case "$before" in *" $id "*) ;; *) echo "$id" ;; esac
  done
}

memory() {
  note memory
  for id in $(app) $(ours); do
    echo "pid $id" >> "$S"
    dumpsys meminfo "$id" 2>/dev/null | grep -E 'TOTAL|Graphics:|Native Heap:|Java Heap:' >> "$S"
  done
}

layer() {
  dumpsys SurfaceFlinger --list 2>/dev/null | grep "$P" | grep SurfaceView | grep -v -i background | while read -r name; do
    # The name that has frames: some versions list a container beside it.
    if [ "$(dumpsys SurfaceFlinger --latency "$name" 2>/dev/null | grep -c -v '^0')" -gt 5 ]; then
      echo "$name"
      break
    fi
  done
}

latency() {
  note latency
  dumpsys SurfaceFlinger --latency "$1" >> "$S" 2>/dev/null
}

composer() {
  note composer
  dumpsys SurfaceFlinger 2>/dev/null | grep -A 4 "$P" | grep -E "SurfaceView|DEVICE|CLIENT|$A" | head -n 30 >> "$S"
}

# Waits for the end of the step. $1: the longest wait in seconds; $2: what to read meanwhile.
finish() {
  until_="$(($(now) / 1000 + $1))"
  watch="$2"
  name=""
  tick=0
  while :; do
    tick_start="$(now)"
    case "$(state)" in
      "$token done") echo "$step" >> "$D/part$PART.done"; return 0 ;;
      "$token stopped") echo "@ $token stopped $(now)" >> "$S"; echo stopped > "$D/part$PART.state"; exit 0 ;;
      "$token failed") echo "@ $token failed $(now)" >> "$S"; return 1 ;;
      "$token running")
        case "$watch" in
          frames)
            [ -z "$name" ] && name="$(layer)" && echo "@ $token layer ${name:-none}" >> "$S"
            [ -n "$name" ] && latency "$name"
            [ $((tick % 15)) -eq 7 ] && composer
            [ $((tick % 30)) -eq 12 ] && memory
            ;;
          long) [ $((tick % 150)) -eq 12 ] && memory ;;
        esac
        ;;
    esac
    # No process and no last word: Android killed it in front of the person, or it crashed.
    if [ "$tick" -gt 5 ] && [ -z "$(app)" ]; then
      sleep 1
      case "$(state)" in "$token done" | "$token stopped" | "$token failed") continue ;; esac
      echo "@ $token killed $(now)" >> "$S"
      return 1
    fi
    [ "$(($(now) / 1000))" -gt "$until_" ] && echo "@ $token late $(now)" >> "$S" && return 1
    tick=$((tick + 1))
    # Two seconds from start to start: --latency keeps 128 frames, 2.5 s at 50 a second.
    left=$((2000 - $(now) + tick_start))
    [ "$left" -gt 0 ] && sleep "$((left / 1000)).$(printf '%03d' $((left % 1000)))"
  done
}

# One step, unless a former run of this part has done it.
do_step() { # name, longest wait, watch, app step, extras…
  name_="$1"; wait_="$2"; watch_="$3"; kind_step="$4"
  shift 4
  grep -q -x "$name_" "$D/part$PART.done" 2>/dev/null && return 0
  begin "$name_" "$@"
  finish "$wait_" "$watch_"
}

cold() {
  n=1
  while [ "$n" -le "$COLD" ]; do
    if ! grep -q -x "cold-$n" "$D/part1.done" 2>/dev/null; then
      kind_step=cold
      step="cold-$n"
      token="$PART-$step-$(date +%s)"
      am force-stop "$P"
      sleep 4
      before=""
      am start -n "$A" --es step cold --es token "$token" --es from "$(now)" > /dev/null 2>&1
      finish 90 ""
    fi
    n=$((n + 1))
  done
}

# `adb shell input` against the app's own keys.
agree() {
  grep -q -x "agree-$1" "$D/part1.done" 2>/dev/null && return 0
  kind_step=agree
  begin "agree-$1" --es kind "$1"
  while [ "$(state)" != "$token running" ]; do
    [ "$(state)" = "$token failed" ] && return 1
    sleep 1
  done
  n=0
  while [ "$n" -lt "$((MOVES / 5))" ]; do
    input keyevent 20
    sleep 0.4
    n=$((n + 1))
  done
  am start -n "$A" --es order end > /dev/null 2>&1
  finish 30 ""
}

# Three trips Home. Android may kill the app meanwhile: the same screen must be there again.
trips() {
  grep -q -x trips "$D/part1.done" 2>/dev/null && return 0
  kind_step=trips
  begin trips
  while [ "$(state)" != "$token running" ]; do
    [ "$(state)" = "$token failed" ] && return 1
    sleep 1
  done
  n=0
  while [ "$n" -lt 3 ]; do
    [ "$(state)" = "$token stopped" ] && finish 5 ""
    am start -n "$A" --es order home > /dev/null 2>&1
    sleep 3
    there="$(front)"
    sleep "$AWAY"
    if [ "$(front)" != "$there" ]; then
      # Someone opened something else: the TV is theirs.
      echo "@ $token stopped $(now)" >> "$S"
      echo stopped > "$D/part$PART.state"
      exit 0
    fi
    am start -n "$A" --es step trips --es token "$token" --es order back > /dev/null 2>&1
    sleep 8
    n=$((n + 1))
  done
  am start -n "$A" --es order end > /dev/null 2>&1
  finish 60 ""
}

echo running > "$D/part$PART.state"
case "$PART" in
  setup)
    rm -f "$D/partsetup.done"
    do_step facts 60 "" facts
    do_step signin 180 "" signin && do_step checks 120 "" checks
    ;;
  feel)
    rm -f "$D/partfeel.done"
    do_step feel 1800 "" feel
    ;;
  1)
    cold
    for kind in page native; do
      for screen in list wall; do
        for video in false true; do
          do_step "focus-$kind-$screen-$video" 400 "" focus --es kind "$kind" --es screen "$screen" \
            --ez video "$video" --ei moves "$MOVES" --ei holds "$HOLDS"
        done
      done
      agree "$kind"
    done
    for kind in page none native; do
      do_step "steady-$kind" "$((RUN + 200))" frames steady --es kind "$kind" --ei seconds "$RUN"
    done
    do_step zaps 400 "" zaps --ei zaps "$ZAPS"
    trips
    ;;
  2) do_step long "$((LONG + 300))" long steady --es kind page --ei seconds "$LONG" ;;
esac
am force-stop "$P"
echo "done" > "$D/part$PART.state"
