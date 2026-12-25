#!/system/bin/sh
# AND-00 (never merged): runs on the TV, as adb's shell user, so that a part goes on when the laptop
# is gone. It starts the app once per step, waits for the app's `state`, and takes what only the
# shell may read (SurfaceFlinger, memory). It touches this app only, and changes no setting: only
# the log level of this app's two tags, which --remove or the next start of the TV clears.
#   sh on-tv.sh setup|feel|1|2|3|4|5|6 [short]      (feel goes on with part 1 by itself)
# Using the TV (Home, Back, another app, the power key) stops the part: the app says `stopped`, or
# this script sees it between two steps, and ends. A later run of the same part does the steps that
# are missing.
PART="$1"
SHORT="$2"
P=household.salon.measure
A="$P/.MeasureActivity"
D=/data/local/tmp/salon-measure
F="/sdcard/Android/data/$P/files"
S="$D/samples.txt"
mkdir -p "$D"

if [ -n "$SHORT" ]; then
  RUN=40; LONG=80; WINDOW=20; MOVES=20; HOLDS=2; COLD=2; ZAPS=4; AWAY=6
else
  RUN=300; LONG=7200; WINDOW=300; MOVES=100; HOLDS=5; COLD=10; ZAPS=20; AWAY=20
fi

# Parts 3, 4 and 6 have an end: 30 minutes, whatever happens (seconds since the TV started; 0: no end).
END=0
LIMIT=1800

# Milliseconds since the TV started, the clock of Android's elapsedRealtime.
now() {
  read -r up _ < /proc/uptime
  echo "${up%.*}${up#*.}0"
}

note() { echo "@ $token $1 $(now)" >> "$S"; }

# What the app says, read as it comes: the state's last line, and the report for the laptop.
# Some makers silence Android's log (log.tag); a tag with a level of its own is still written.
listen() {
  setprop log.tag.SalonState V
  setprop log.tag.SalonMeasure V
  touch "$D/hear-$PART"
  hear SalonState "$D/state.log" &
  hear SalonMeasure "$D/report.jsonl" &
  look &
  trap 'deaf' EXIT
}
# `-T 1`: the last line, then what comes. With a time in its place a silenced log gives nothing.
# Android ends a reader that is too slow: the next one starts further back (the table drops the
# lines that came twice).
hear() {
  back=1
  while :; do
    logcat -T "$back" -v raw -s "$1:I" >> "$2" 2>/dev/null
    [ -e "$D/hear-$PART" ] || return
    back=2000
    sleep 1
  done
}
# A reader may also stay there and hear nothing more (seen on Android 11): the state is looked up at
# the end of the log as well, and so are a step's own lines when it ends.
look() {
  while [ -e "$D/hear-$PART" ]; do
    logcat -d -t 2000 -v raw -s SalonState:I 2>/dev/null | grep -v '^---' >> "$D/state.log"
    sleep 10
  done
}
lines() { logcat -d -v raw -s SalonMeasure:I 2>/dev/null | grep "\"$token\"" >> "$D/report.jsonl"; }
# Never `kill` these loops: Android's shell passes the signal on to this whole script.
deaf() {
  sleep 1
  rm -f "$D/hear-$PART"
  pkill -9 -f 'logcat.*Salon[SM]'
}
state() {
  if [ -s "$D/state.log" ]; then
    # Logcat adds lines of its own ("--------- beginning of crash") when any app crashes.
    tail -n 4 "$D/state.log" | grep -v '^---' | tail -n 1
  else
    cat "$F/state" 2>/dev/null
  fi
}
app() { pidof "$P"; }
renderers() { ps -A -o PID,NAME 2>/dev/null | grep sandboxed_process | while read -r id _; do echo "$id"; done; }
front() { dumpsys activity activities 2>/dev/null | grep -m 1 -E 'mResumedActivity|topResumedActivity' | sed -e 's/.* u[0-9]* //' -e 's/[ }].*//'; }

stopped() {
  echo "@ $token stopped $(now)" >> "$S"
  echo stopped > "$D/part$PART.state"
  exit 0
}

awake() { dumpsys power 2>/dev/null | grep -q 'mWakefulness=Awake'; }

# Between two steps the app isn't in front, so it can't see that the person took the TV back:
# another app is open, or the screen is off.
ours_still() {
  awake || stopped
  case "$(front)" in
    "" | "$P"/* | "$HOME_APP"/* | "$UNDER") ;;
    *) stopped ;;
  esac
}

begin() { # step, extras…
  step="$1"
  shift
  token="$PART-$step-$(date +%s)"
  am force-stop "$P"
  sleep 2
  ours_still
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

# `--local`: read from outside. Without it Android asks the process itself, and that alone makes a
# recent WebView's renderer crash (seen with WebView 109, every time).
memory() {
  note memory
  for id in $(app) $(ours); do
    echo "pid $id" >> "$S"
    dumpsys meminfo --local "$id" 2>/dev/null | grep -E 'TOTAL|Graphics:|Native Heap:|Java Heap:' >> "$S"
  done
}

# Android's own word on the heat: 0 is none, 3 and above slows the TV down.
heat() {
  note heat
  dumpsys thermalservice 2>/dev/null | grep -m 1 'Thermal Status' >> "$S"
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

# A step that failed, was killed or never ended: it is tried once more after the others.
miss() { MISSED=$((MISSED + 1)); }

# Waits for the end of the step. $1: the longest wait in seconds; $2: what to read meanwhile.
finish() {
  watch_end "$@"
  ended=$?
  lines
  [ "$ended" -eq 0 ] && return 0
  miss
  return 1
}
watch_end() {
  until_="$(($(now) / 1000 + $1))"
  [ "$END" -gt 0 ] && [ "$until_" -gt "$END" ] && until_="$END"
  watch="$2"
  name=""
  tick=0
  shown=""
  while :; do
    tick_start="$(now)"
    case "$(state)" in
      "$token done") echo "$step" >> "$D/part$PART.done"; return 0 ;;
      "$token stopped") stopped ;;
      "$token failed") echo "@ $token failed $(now)" >> "$S"; return 1 ;;
      "$token running")
        # The readings are counted from the moment the screen is ready, however long it took.
        [ -z "$shown" ] && shown=yes && tick=0
        case "$watch" in
          frames)
            [ -z "$name" ] && name="$(layer)" && echo "@ $token layer ${name:-none}" >> "$S"
            [ -n "$name" ] && latency "$name"
            [ $((tick % 15)) -eq 7 ] && composer
            [ $((tick % 30)) -eq 12 ] && memory
            ;;
          # Every 5 minutes: always on the list, as the film began again with it (part 2).
          long) [ $((tick % 150)) -eq 12 ] && memory && heat ;;
          # Every 2 minutes and a half: on the list, then on the wall.
          both) [ $((tick % 75)) -eq 12 ] && memory && heat ;;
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
      ours_still
      before=""
      note begin
      am start -n "$A" --es step cold --es token "$token" --es from "$(now)" > /dev/null 2>&1
      finish 90 ""
    fi
    n=$((n + 1))
  done
}

# Waits until the step is on the screen.
ready() {
  until_ready="$(($(now) / 1000 + 120))"
  while :; do
    case "$(state)" in
      "$token running") return 0 ;;
      "$token stopped") stopped ;;
      "$token failed") miss; return 1 ;;
    esac
    if [ "$(($(now) / 1000))" -gt "$until_ready" ]; then
      note late
      miss
      return 1
    fi
    sleep 1
  done
}

# `adb shell input` against the app's own keys.
agree() {
  grep -q -x "agree-$1" "$D/part1.done" 2>/dev/null && return 0
  kind_step=agree
  begin "agree-$1" --es kind "$1"
  ready || return 1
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
  ready || return 1
  n=0
  while [ "$n" -lt 3 ]; do
    [ "$(state)" = "$token stopped" ] && finish 5 ""
    am start -n "$A" --es order home > /dev/null 2>&1
    sleep 3
    there="$(front)"
    sleep "$AWAY"
    if [ "$(front)" != "$there" ] || ! awake; then
      # Someone opened something else, or switched the TV off: it is theirs.
      stopped
    fi
    am start -n "$A" --es step trips --es token "$token" --es order back > /dev/null 2>&1
    sleep 8
    n=$((n + 1))
  done
  am start -n "$A" --es order end > /dev/null 2>&1
  finish 60 ""
}

# The arrow on both lists, without and over the video.
looks() {
  kind="$1"
  for screen in list wall; do
    for video in false true; do
      do_step "focus-$kind-$screen-$video" 400 "" focus --es kind "$kind" --es screen "$screen" \
        --ez video "$video" --ei moves "$MOVES" --ei holds "$HOLDS"
    done
  done
  agree "$kind"
}
# Part 3: how fast can a page be on this TV? A lighter look and a bare page. The page as it is and
# Compose come back on the wall only, so that the figures of one day are compared.
# What doesn't fit any more before the end is left for another run of this part.
fits() { # seconds the step needs
  [ "$(($(now) / 1000 + $1))" -le "$END" ] && return 0
  token="$PART-$2-$(date +%s)"
  note "no-time"
  miss
  return 1
}
floor_step() { # name, seconds it needs, longest wait, watch, app step, extras…
  floor_name="$1"; needs="$2"
  shift 2
  grep -q -x "$floor_name" "$D/part$PART.done" 2>/dev/null && return 0
  fits "$needs" "$floor_name" && do_step "$floor_name" "$@"
}
# Both lists without the video: 100 arrows and 5 held ones on each.
idle() { # look, seconds it needs, list or wall when it is one of them, held arrows
  floor_step "idle-$1" "$2" 400 "" focus --es kind "$1" --es screen "${3:-list,wall}" \
    --ez video false --ez costs true --ei moves "$MOVES" --ei holds "${4:-$HOLDS}"
}
# The same over the video, then single arrows until the 5 minutes are over: the memory with it.
film() {
  floor_step "film-$1" "$((RUN + 20))" "$((RUN + 200))" frames steady --es kind "$1" --ei seconds "$RUN" \
    --ez arrows true --ez costs true --ei moves "$MOVES" --ei holds "$HOLDS"
}
reference() { # look, held arrows
  floor_step "film-$1" "$((MOVES + 30))" 300 "" focus --es kind "$1" --es screen wall \
    --ez video true --ez costs true --ei moves "$MOVES" --ei holds "$2"
}
floors() {
  END="$((PART_START + LIMIT))"
  # An app that was just installed has no account.
  do_step signin 180 "" signin
  idle bare "$((MOVES + 70))"
  film bare
  idle light "$((MOVES + 100))"
  film light
  # The page needs 15 s for each held arrow on the wall: three of them, not five.
  reference page "$((HOLDS < 3 ? HOLDS : 3))"
  idle page "$MOVES" wall "$((HOLDS < 3 ? HOLDS : 3))"
  reference native "$HOLDS"
  idle native "$MOVES" wall
}
# Part 4: the lists and walls drawn again for the TV (UI-21), with the real look. The same film with
# the page hidden, for the frames that the film loses by itself. Then what the look costs, and the
# bare page and the page of before on the wall, so that the figures of one day are compared.
rebuilt() {
  END="$((PART_START + LIMIT))"
  do_step signin 180 "" signin
  idle next "$((MOVES + 70))"
  film next
  floor_step film-none "$((RUN + 20))" "$((RUN + 200))" "" steady --es kind none --ei seconds "$RUN"
  floor_step film-flat "$((2 * MOVES))" 400 "" focus --es kind flat --es screen list,wall \
    --ez video true --ez costs true --ei moves "$MOVES" --ei holds "$HOLDS"
  reference bare "$HOLDS"
  reference page "$((HOLDS < 3 ? HOLDS : 3))"
  rail next
  rail page
  idle bare "$MOVES" wall
  idle page "$MOVES" wall "$((HOLDS < 3 ? HOLDS : 3))"
}
# The 1,800 categories of several accounts together, beside the channels, over the video.
rail() { # look
  floor_step "rail-$1" "$((MOVES + 30))" 300 "" focus --es kind "$1" --es screen rail \
    --ez video true --ez costs true --ei moves "$MOVES" --ei holds "$((HOLDS < 3 ? HOLDS : 3))"
}
# Part 6: what parts 4 and 5 left open (UI-21b). The film alone, and the page over it on its rows, both
# without a reading of this script; the same page with all of them: do the readings lose the frames?
# Meanwhile the page, a worker of it and the app say when they stood still (`beat`). Then the rail with
# full categories, at the plan's pace and at one that lets each category open; then what pictures cost.
over() { # name, look, watch
  floor_step "over-$1" "$((RUN + 20))" "$((RUN + 200))" "$3" steady --es kind "$2" --ei seconds "$RUN" --ez beat true
}
open_questions() {
  END="$((PART_START + LIMIT))"
  do_step signin 180 "" signin
  over quiet next ""
  over read next frames
  over none none ""
  floor_step rail-fast "$((MOVES + 30))" 300 "" focus --es kind next --es screen rail \
    --ez video true --ez costs true --ei moves "$MOVES" --ei holds "$((HOLDS < 3 ? HOLDS : 3))"
  floor_step rail-slow "$((MOVES + 20))" 300 "" focus --es kind next --es screen rail \
    --ez video true --ez costs true --ei moves "$((MOVES / 2))" --ei pace 1500 --ei holds 0
  for look_ in next nopics; do
    floor_step "pictures-$look_" "$((MOVES + 50))" 400 "" focus --es kind "$look_" --es screen list,wall \
      --ez video true --ez costs true --ei moves "$MOVES" --ei holds 1
  done
}
steady() { do_step "steady-$1" "$((RUN + 200))" frames steady --es kind "$1" --ei seconds "$RUN"; }

PART_START="$(($(now) / 1000))"
echo $$ > "$D/pid"
echo running > "$D/part$PART.state"
listen
token="$PART-start"
# What is behind the app: the TV's home screen, or what was open when the part was started.
HOME_APP="$(cmd package resolve-activity --brief -a android.intent.action.MAIN -c android.intent.category.HOME 2>/dev/null | tail -n 1)"
HOME_APP="${HOME_APP%%/*}"
am force-stop "$P"
sleep 2
UNDER="$(front)"
steps() {
  case "$PART" in
    setup)
      do_step facts 60 "" facts
      do_step signin 180 "" signin && do_step checks 120 "" checks
      ;;
    feel) do_step feel 1800 "" feel ;;
    1)
      # The question that decides comes first: what the page costs the video.
      cold
      looks page
      steady page
      steady none
      looks native
      steady native
      do_step zaps 400 "" zaps --ei zaps "$ZAPS"
      trips
      ;;
    3) floors ;;
    4) rebuilt ;;
    6) open_questions ;;
    5)
      do_step signin 180 "" signin &&
        do_step long "$((LONG + 300))" both steady --es kind next --ei seconds "$LONG" --ei window "$WINDOW"
      ;;
    2) do_step long "$((LONG + 300))" long steady --es kind page --ei seconds "$LONG" --ei window "$WINDOW" ;;
  esac
}

case "$PART" in setup | feel) rm -f "$D/part$PART.done" ;; esac
MISSED=0
steps
if [ "$MISSED" -gt 0 ] && [ "$PART" != 2 ] && [ "$PART" != 5 ] && [ "$PART" != feel ]; then
  MISSED=0
  steps
fi
am force-stop "$P"
if [ "$MISSED" -eq 0 ]; then echo "done" > "$D/part$PART.state"; else echo partial > "$D/part$PART.state"; fi
# The laptop may be gone: the person has pressed OK, part 1 follows.
if [ "$PART" = feel ] && grep -q -x feel "$D/partfeel.done" 2>/dev/null; then
  deaf
  exec sh "$D/on-tv.sh" 1 $SHORT
fi
