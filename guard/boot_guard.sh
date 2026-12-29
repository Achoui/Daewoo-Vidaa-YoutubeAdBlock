#!/bin/sh
# Native YouTube (appId 3 / Cobalt) ad-block cache guard, v3.
# Runs as root at boot (from /OAD/start-kilby.sh hook) before YouTube starts,
# and keeps a light watcher that re-runs guard.js when YouTube is not running
# and state.txt no longer matches the cached base bundles.
export PATH=/bin:/sbin:/usr/bin:/usr/sbin:/usr/local/bin:/usr/local/sbin:$PATH
D=/APPS/.ytadblock
CACHE=/var/local/youtube/.cache/cobalt
UNCOMP=$CACHE/uncompiled_js
STATE=$D/state.txt
LOG=$D/boot_guard.log
LOCK=/var/run/ytadblock_watch.pid
UMASK=022
umask $UMASK

mkdir -p "$D" 2>/dev/null

NODE=""
for p in \
  /opt/pkgs/tv.vidaa.app.phoenix/CHA/bin/phoenix \
  /mnt/tvroot/opt/pkgs/tv.vidaa.app.phoenix/CHA/bin/phoenix \
  /APPS/pkgs/tv.vidaa.app.phoenix/CHA/bin/phoenix
do
  if [ -x "$p" ]; then NODE="$p"; break; fi
done

echo "=== boot_guard v3 start $(date) node=$NODE ===" >> "$LOG"

# Wait for mounts and the phoenix node binary (up to 30s).
i=0
while [ $i -lt 30 ]; do
  if [ -d "$UNCOMP" ] && [ -n "$NODE" ] && [ -f "$D/guard.js" ] && [ -f "$D/hook.js" ]; then
    break
  fi
  sleep 1
  i=$((i+1))
done

if [ -z "$NODE" ] || [ ! -x "$NODE" ]; then
  echo "boot_guard: phoenix node missing; abort" >> "$LOG"
  exit 0
fi
if [ ! -f "$D/guard.js" ] || [ ! -f "$D/hook.js" ]; then
  echo "boot_guard: guard.js/hook.js missing; abort" >> "$LOG"
  exit 0
fi

run_guard() {
  "$NODE" --max-old-space-size=64 "$D/guard.js" >> "$LOG" 2>&1
  return $?
}

list_sig() {
  ls -1 "$UNCOMP" 2>/dev/null | tr '\n' ','
}

# state.txt lines are "<sha256> <entry-name>" for every active base entry.
state_matches() {
  [ -f "$STATE" ] || return 1
  while read -r sha name; do
    [ -n "$sha" ] || continue
    [ -n "$name" ] || return 1
    [ -f "$UNCOMP/$name" ] || return 1
    set -- $(sha256sum "$UNCOMP/$name" 2>/dev/null)
    [ "$1" = "$sha" ] || return 1
  done < "$STATE"
  return 0
}

# Let SystemUI settle; YouTube is not launched automatically at boot.
sleep 8
run_guard
grc=$?
last_sig=$(list_sig)
[ "$grc" = "0" ] || last_sig=""

# Single watcher instance.
if [ -f "$LOCK" ]; then
  oldpid=$(cat "$LOCK" 2>/dev/null)
  if [ -n "$oldpid" ] && kill -0 "$oldpid" 2>/dev/null; then
    exit 0
  fi
fi
echo $$ > "$LOCK"

while true; do
  sleep 60
  yt=0
  for p in /proc/[0-9]*; do
    c=$(tr '\0' ' ' < "$p/cmdline" 2>/dev/null)
    case "$c" in
      */opt/youtube/bin/youtube*) yt=1; break ;;
    esac
  done
  [ "$yt" = "1" ] && continue
  [ -d "$UNCOMP" ] || continue
  need=0
  now_sig=$(list_sig)
  if [ "$now_sig" != "$last_sig" ]; then need=1; fi
  if [ "$need" = "0" ]; then
    mkdir -p "$D" 2>/dev/null
    if [ -f "$D/guard.js" ] && [ -f "$D/hook.js" ]; then
      state_matches || need=1
    fi
  fi
  if [ "$need" = "1" ]; then
    echo "--- $(date) watcher trigger" >> "$LOG"
    run_guard
    grc=$?
    last_sig=$(list_sig)
    [ "$grc" = "0" ] || last_sig=""
  fi
done
