#!/bin/sh
# Root redeploy for ytadblock guard v3 (dynamic plain-body hook patching).
D=/APPS/.ytadblock
LOG=$D/redeploy.out
DONE=$D/redeploy.done
CACHE=/var/local/youtube/.cache/cobalt
UNCOMP=$CACHE/uncompiled_js
TARGET_NAME=07a4c24d3c7bbe00_0
TARGET=$UNCOMP/$TARGET_NAME
ORIG=$D/backup/07a4c24d3c7bbe00_0.orig
PLAIN_SHA=4ba86f2e727bb07feada6a89fad5626357832b878c2af4e19f8cbc7a63533478
ORIG_SHA=52e3107dc1220895cbfe1370f0475a58cb8f624ba94e9bc4c4e23f3627a0e931
LEGACY_V1_SHA=76ac7fcff6b6986dc118ffcdcf36a8614d079c4b4b8f3c589b500bc20965ace1
HOOK_SHA=7a247bd0d94ffedace2c84faaf1164077432136ab1aff465d26dc8774eafdebb
ORIG_BODY_LEN=340266
PLAIN_BODY_LEN=1125796
LEGACY_BODY_LEN=310327
T=$D/selftest
export PATH=/bin:/sbin:/usr/bin:/usr/sbin:/usr/local/bin:/usr/local/sbin:$PATH
exec >"$LOG" 2>&1
umask 022
echo "=== REDEPLOY_START $(date) uid=$(id -u) ==="

fail() {
  echo "FAIL $1"
  rm -rf "$T" 2>/dev/null
  if [ -f "$D/boot_guard.sh" ] && [ ! -s /var/run/ytadblock_watch.pid ]; then
    SETSID=$(command -v setsid 2>/dev/null)
    if [ -n "$SETSID" ]; then
      "$SETSID" /bin/sh "$D/boot_guard.sh" </dev/null >/dev/null 2>&1 &
    else
      ( /bin/sh "$D/boot_guard.sh" </dev/null >/dev/null 2>&1 & )
    fi
  fi
  printf 'FAIL %s\n' "$1" > "$DONE"
  chmod 644 "$DONE" "$LOG" 2>/dev/null
  echo "=== REDEPLOY_END FAIL ==="
  exit 0
}
meta() {
  set -- $(ls -ln "$1" 2>/dev/null)
  echo "$3:$4:$1"
}
sha_eq() {
  got=$(sha256sum "$1" 2>/dev/null)
  case "$got" in "$2 "*) return 0 ;; *) return 1 ;; esac
}
reset_selftest_indexes() {
  rm -rf "$T/cache/compiled_js" "$T/cache/uncompiled_js/index" "$T/cache/uncompiled_js/index-dir"
  mkdir -p "$T/cache/compiled_js" "$T/cache/uncompiled_js/index-dir"
  echo x > "$T/cache/compiled_js/keep"
  echo x > "$T/cache/uncompiled_js/index"
  echo x > "$T/cache/uncompiled_js/index-dir/dummy"
}
run_selftest_guard() {
  YTADBLOCK_DIR="$T/apps" YTADBLOCK_CACHE="$T/cache" YTADBLOCK_FORCE=1 YTADBLOCK_NO_LOCK=1 \
    "$NODE" --max-old-space-size=64 "$D/guard.js"
}

NODE=""
for p in \
  /opt/pkgs/tv.vidaa.app.phoenix/CHA/bin/phoenix \
  /mnt/tvroot/opt/pkgs/tv.vidaa.app.phoenix/CHA/bin/phoenix \
  /APPS/pkgs/tv.vidaa.app.phoenix/CHA/bin/phoenix
do
  if [ -x "$p" ]; then NODE="$p"; break; fi
done
[ -n "$NODE" ] || fail "phoenix node missing"
echo "NODE=$NODE"
"$NODE" --version 2>&1 | head -n 2

echo "--- staged files (not yet active)"
ls -la "$D/.stage_guard.js" "$D/.stage_boot_guard.sh" "$D/.stage_hook.js" 2>&1
sha256sum "$D/.stage_guard.js" "$D/.stage_boot_guard.sh" "$D/.stage_hook.js" 2>&1
"$NODE" --check "$D/.stage_guard.js" 2>&1 || fail "staged guard.js syntax error"
"$NODE" --check "$D/.stage_hook.js" 2>&1 || fail "staged hook.js syntax error"
/bin/sh -n "$D/.stage_boot_guard.sh" 2>&1 || fail "staged boot_guard.sh syntax error"
grep -q "var GUARD_VERSION = 3;" "$D/.stage_guard.js" || fail "staged guard.js not v3"
grep -q "brotliCompressSync" "$D/.stage_guard.js" && fail "staged guard.js references brotliCompressSync"
grep -q "__ytadblockInstalled" "$D/.stage_hook.js" || fail "staged hook.js marker missing"
grep -q "stat -c" "$D/.stage_boot_guard.sh" && fail "staged boot_guard.sh still uses missing stat"
sha_eq "$D/.stage_hook.js" "$HOOK_SHA" || fail "staged hook.js sha mismatch"

echo "--- stop old watcher processes"
oldpid=$(cat /var/run/ytadblock_watch.pid 2>/dev/null)
echo "old watcher pid file: '$oldpid'"
for p in /proc/[0-9]*; do
  c=$(tr '\0' ' ' < "$p/cmdline" 2>/dev/null)
  case "$c" in
    *boot_guard*)
      pid=${p#/proc/}
      echo "killing boot_guard pid=$pid cmd=$c"
      kill "$pid" 2>/dev/null
      ;;
  esac
done
if [ -n "$oldpid" ] && kill -0 "$oldpid" 2>/dev/null; then
  sleep 1
  kill -9 "$oldpid" 2>/dev/null
fi
sleep 1
rm -f /var/run/ytadblock_watch.pid

echo "--- install guard v3 files"
mv -f "$D/.stage_guard.js" "$D/guard.js" || fail "install guard.js"
mv -f "$D/.stage_boot_guard.sh" "$D/boot_guard.sh" || fail "install boot_guard.sh"
mv -f "$D/.stage_hook.js" "$D/hook.js" || fail "install hook.js"
chmod 644 "$D/guard.js" "$D/hook.js" || fail "chmod guard.js/hook.js"
chmod 755 "$D/boot_guard.sh" || fail "chmod boot_guard.sh"
ls -la "$D/guard.js" "$D/boot_guard.sh" "$D/hook.js" 2>&1
sha256sum "$D/guard.js" "$D/boot_guard.sh" "$D/hook.js" 2>&1

echo "--- verify backups / legacy fixture"
[ -f "$ORIG" ] || fail "original backup missing: $ORIG"
sha_eq "$ORIG" "$ORIG_SHA" || fail "original backup sha mismatch"
if [ -f "$D/patched_entry.bin" ]; then
  LEGACY_SRC="$D/patched_entry.bin"
elif [ -f "$D/backup/patched_entry.bin" ]; then
  LEGACY_SRC="$D/backup/patched_entry.bin"
else
  fail "legacy v1 entry missing (needed for selftest C)"
fi
sha_eq "$LEGACY_SRC" "$LEGACY_V1_SHA" || fail "legacy v1 sha mismatch: $LEGACY_SRC"
echo "legacy v1 source=$LEGACY_SRC"

echo "--- stop native YouTube before touching real cache"
ytpids=""
for p in /proc/[0-9]*; do
  c=$(tr '\0' ' ' < "$p/cmdline" 2>/dev/null)
  case "$c" in
    */opt/youtube/bin/youtube*) ytpids="$ytpids ${p#/proc/}" ;;
  esac
done
echo "youtube pids before:$ytpids"
for pid in $ytpids; do kill "$pid" 2>/dev/null; done
i=0
while [ $i -lt 12 ]; do
  alive=0
  for pid in $ytpids; do
    if kill -0 "$pid" 2>/dev/null; then alive=1; fi
  done
  [ "$alive" = "0" ] && break
  sleep 1
  i=$((i+1))
done
for pid in $ytpids; do kill -9 "$pid" 2>/dev/null; done
if [ -n "$ytpids" ]; then sleep 1; fi
ytleft=""
for p in /proc/[0-9]*; do
  c=$(tr '\0' ' ' < "$p/cmdline" 2>/dev/null)
  case "$c" in
    */opt/youtube/bin/youtube*) ytleft="$ytleft ${p#/proc/}" ;;
  esac
done
[ -z "$ytleft" ] || fail "youtube still running:$ytleft"
echo "youtube stopped (waited=${i}s)"

echo "--- real target before guard"
ls -la "$TARGET" 2>&1
echo "meta=$(meta "$TARGET")"
sha256sum "$TARGET" 2>&1
cat "$D/state.txt" 2>/dev/null

echo "--- run guard v3 on real cache"
"$NODE" --max-old-space-size=64 "$D/guard.js"
grc=$?
echo "real guard rc=$grc"
[ "$grc" = "0" ] || fail "real guard rc=$grc"

echo "--- real target after guard"
ls -la "$TARGET" 2>&1
meta_after=$(meta "$TARGET")
echo "meta=$meta_after"
sha256sum "$TARGET" 2>&1
echo "state.txt:"
cat "$D/state.txt" 2>&1
sha_eq "$TARGET" "$PLAIN_SHA" || fail "real target sha mismatch (want $PLAIN_SHA)"
[ "$meta_after" = "321:321:-rw-------" ] || fail "real target owner/mode changed: $meta_after"
grep -q "^$PLAIN_SHA $TARGET_NAME$" "$D/state.txt" || fail "state.txt missing real target entry"
[ ! -e "$CACHE/compiled_js" ] || fail "real compiled_js not cleared after conversion"
[ ! -e "$UNCOMP/index" ] || fail "real uncompiled index not cleared"
[ ! -e "$UNCOMP/index-dir" ] || fail "real uncompiled index-dir not cleared"

echo "--- selftest setup"
rm -rf "$T"
mkdir -p "$T/apps/backup" "$T/cache/uncompiled_js" || fail "selftest mkdir"
cp "$D/guard.js" "$T/apps/guard.js" || fail "copy guard.js"
cp "$D/hook.js" "$T/apps/hook.js" || fail "copy hook.js"

echo "--- selftest A: fresh original brotli -> plain v2, backup, state, indexes cleared"
cp "$ORIG" "$T/cache/uncompiled_js/$TARGET_NAME" || fail "A copy orig"
chown 321:321 "$T/cache/uncompiled_js/$TARGET_NAME" || fail "A chown"
chmod 600 "$T/cache/uncompiled_js/$TARGET_NAME" || fail "A chmod"
reset_selftest_indexes
run_selftest_guard
rcA=$?
shaA=$(sha256sum "$T/cache/uncompiled_js/$TARGET_NAME" 2>/dev/null)
metaA=$(meta "$T/cache/uncompiled_js/$TARGET_NAME")
echo "A rc=$rcA sha=$shaA meta=$metaA backup=$(sha256sum "$T/apps/backup/$TARGET_NAME.orig" 2>/dev/null)"
echo "A state: $(cat "$T/apps/state.txt" 2>/dev/null | tr '\n' ';')"
[ "$rcA" = "0" ] || fail "A rc=$rcA"
case "$shaA" in "$PLAIN_SHA "*) ;; *) fail "A sha mismatch: $shaA" ;; esac
[ "$metaA" = "321:321:-rw-------" ] || fail "A owner/mode changed: $metaA"
sha_eq "$T/apps/backup/$TARGET_NAME.orig" "$ORIG_SHA" || fail "A backup orig sha mismatch"
grep -q "^$PLAIN_SHA $TARGET_NAME$" "$T/apps/state.txt" || fail "A state missing target line"
[ ! -e "$T/cache/compiled_js" ] || fail "A compiled_js not cleared"
[ ! -e "$T/cache/uncompiled_js/index" ] || fail "A index not cleared"
[ ! -e "$T/cache/uncompiled_js/index-dir" ] || fail "A index-dir not cleared"
grep -q "patched $TARGET_NAME srcEnc=br body=$ORIG_BODY_LEN->$PLAIN_BODY_LEN s0=5836->5836" "$T/apps/guard.log" || fail "A log missing patched line"

echo "--- selftest B: already patched current -> skip, indexes untouched"
reset_selftest_indexes
run_selftest_guard
rcB=$?
shaB=$(sha256sum "$T/cache/uncompiled_js/$TARGET_NAME" 2>/dev/null)
echo "B rc=$rcB sha=$shaB keep=$([ -e "$T/cache/compiled_js/keep" ] && echo yes || echo no)"
[ "$rcB" = "0" ] || fail "B rc=$rcB"
case "$shaB" in "$PLAIN_SHA "*) ;; *) fail "B sha mismatch: $shaB" ;; esac
[ -e "$T/cache/compiled_js/keep" ] || fail "B compiled_js cleared on skip"
[ -e "$T/cache/uncompiled_js/index" ] || fail "B index cleared on skip"
[ -e "$T/cache/uncompiled_js/index-dir/dummy" ] || fail "B index-dir cleared on skip"
grep -q "done v3 ok=true changed=0 current=1 warnings=0 errors=0" "$T/apps/guard.log" || fail "B log missing skip done line"

echo "--- selftest C: old hook v1 brotli -> upgraded from backup orig, 321:321 600 preserved"
cp "$LEGACY_SRC" "$T/cache/uncompiled_js/$TARGET_NAME" || fail "C copy legacy"
chown 321:321 "$T/cache/uncompiled_js/$TARGET_NAME" || fail "C chown"
chmod 600 "$T/cache/uncompiled_js/$TARGET_NAME" || fail "C chmod"
reset_selftest_indexes
run_selftest_guard
rcC=$?
shaC=$(sha256sum "$T/cache/uncompiled_js/$TARGET_NAME" 2>/dev/null)
metaC=$(meta "$T/cache/uncompiled_js/$TARGET_NAME")
echo "C rc=$rcC sha=$shaC meta=$metaC backup=$(sha256sum "$T/apps/backup/$TARGET_NAME.orig" 2>/dev/null)"
[ "$rcC" = "0" ] || fail "C rc=$rcC"
case "$shaC" in "$PLAIN_SHA "*) ;; *) fail "C sha mismatch: $shaC" ;; esac
[ "$metaC" = "321:321:-rw-------" ] || fail "C owner/mode changed: $metaC"
[ ! -e "$T/cache/compiled_js" ] || fail "C compiled_js not cleared"
sha_eq "$T/apps/backup/$TARGET_NAME.orig" "$ORIG_SHA" || fail "C backup orig changed"
grep -q "upgraded $TARGET_NAME srcEnc=br body=$LEGACY_BODY_LEN->$PLAIN_BODY_LEN" "$T/apps/guard.log" || fail "C log missing upgraded line"

echo "--- selftest D: damaged target -> repaired in place from backup"
printf 'garbage-not-a-cache-entry' > "$T/cache/uncompiled_js/$TARGET_NAME"
chown 321:321 "$T/cache/uncompiled_js/$TARGET_NAME" || fail "D chown"
chmod 600 "$T/cache/uncompiled_js/$TARGET_NAME" || fail "D chmod"
reset_selftest_indexes
run_selftest_guard
rcD=$?
shaD=$(sha256sum "$T/cache/uncompiled_js/$TARGET_NAME" 2>/dev/null)
metaD=$(meta "$T/cache/uncompiled_js/$TARGET_NAME")
echo "D rc=$rcD sha=$shaD meta=$metaD"
[ "$rcD" = "0" ] || fail "D rc=$rcD"
case "$shaD" in "$PLAIN_SHA "*) ;; *) fail "D sha mismatch: $shaD" ;; esac
[ "$metaD" = "321:321:-rw-------" ] || fail "D owner/mode changed: $metaD"
[ ! -e "$T/cache/compiled_js" ] || fail "D compiled_js not cleared"
grep -q "recreated $TARGET_NAME (missing/invalid entry, in place)" "$T/apps/guard.log" || fail "D log missing in-place recreate line"

echo "--- selftest E: missing target -> recreated as 321:321 600 from backup"
rm -f "$T/cache/uncompiled_js/$TARGET_NAME"
reset_selftest_indexes
run_selftest_guard
rcE=$?
shaE=$(sha256sum "$T/cache/uncompiled_js/$TARGET_NAME" 2>/dev/null)
metaE=$(meta "$T/cache/uncompiled_js/$TARGET_NAME")
echo "E rc=$rcE sha=$shaE meta=$metaE"
[ "$rcE" = "0" ] || fail "E rc=$rcE"
case "$shaE" in "$PLAIN_SHA "*) ;; *) fail "E sha mismatch: $shaE" ;; esac
[ "$metaE" = "321:321:-rw-------" ] || fail "E owner/mode wrong: $metaE"
[ ! -e "$T/cache/compiled_js" ] || fail "E compiled_js not cleared"
grep -q "recreated $TARGET_NAME (missing, new file)" "$T/apps/guard.log" || fail "E log missing new-file recreate line"

echo "--- selftest F: unknown/new base bundle patched dynamically alongside current target"
NEWNAME=1111222233334444_0
cp "$ORIG" "$T/cache/uncompiled_js/$NEWNAME" || fail "F copy new base"
chown 321:321 "$T/cache/uncompiled_js/$NEWNAME" || fail "F chown"
chmod 600 "$T/cache/uncompiled_js/$NEWNAME" || fail "F chmod"
reset_selftest_indexes
run_selftest_guard
rcF=$?
shaF=$(sha256sum "$T/cache/uncompiled_js/$NEWNAME" 2>/dev/null)
shaT=$(sha256sum "$T/cache/uncompiled_js/$TARGET_NAME" 2>/dev/null)
metaF=$(meta "$T/cache/uncompiled_js/$NEWNAME")
echo "F rc=$rcF newsha=$shaF targetsha=$shaT meta=$metaF"
[ "$rcF" = "0" ] || fail "F rc=$rcF"
case "$shaF" in "$PLAIN_SHA "*) ;; *) fail "F new base sha mismatch: $shaF" ;; esac
case "$shaT" in "$PLAIN_SHA "*) ;; *) fail "F target sha mismatch: $shaT" ;; esac
[ "$metaF" = "321:321:-rw-------" ] || fail "F new base owner/mode changed: $metaF"
sha_eq "$T/apps/backup/$NEWNAME.orig" "$ORIG_SHA" || fail "F new base backup mismatch"
grep -q "^$PLAIN_SHA $TARGET_NAME$" "$T/apps/state.txt" || fail "F state missing target"
grep -q "^$PLAIN_SHA $NEWNAME$" "$T/apps/state.txt" || fail "F state missing new base"
grep -q "done v3 ok=true changed=1 current=2 warnings=0 errors=0" "$T/apps/guard.log" || fail "F log missing done changed=1 current=2"
[ ! -e "$T/cache/compiled_js" ] || fail "F compiled_js not cleared"
echo "F state: $(cat "$T/apps/state.txt" 2>/dev/null | tr '\n' ';')"

echo "--- selftest guard.log"
cat "$T/apps/guard.log" 2>&1
rm -rf "$T"
[ ! -e "$T" ] || fail "selftest dir not removed"
echo "selftests OK (A,B,C,D,E,F)"

echo "--- real target after selftests"
meta_final=$(meta "$TARGET")
sha256sum "$TARGET" 2>&1
echo "meta=$meta_final state=$(cat "$D/state.txt" 2>/dev/null | tr '\n' ';')"
sha_eq "$TARGET" "$PLAIN_SHA" || fail "real target changed after selftests"
[ "$meta_final" = "321:321:-rw-------" ] || fail "real target owner/mode changed after selftests: $meta_final"

echo "--- launch watcher with boot_guard v3"
SETSID=$(command -v setsid 2>/dev/null)
echo "setsid=$SETSID"
if [ -n "$SETSID" ]; then
  "$SETSID" /bin/sh "$D/boot_guard.sh" </dev/null >/dev/null 2>&1 &
else
  ( /bin/sh "$D/boot_guard.sh" </dev/null >/dev/null 2>&1 & )
fi
i=0
while [ $i -lt 35 ]; do
  [ -s /var/run/ytadblock_watch.pid ] && break
  sleep 1
  i=$((i+1))
done
newpid=$(cat /var/run/ytadblock_watch.pid 2>/dev/null)
echo "new watcher pid='$newpid' waited=${i}s"
[ -n "$newpid" ] || fail "watcher pid file not written"
kill -0 "$newpid" 2>/dev/null || fail "watcher pid not alive: $newpid"
for p in /proc/[0-9]*; do
  c=$(tr '\0' ' ' < "$p/cmdline" 2>/dev/null)
  case "$c" in
    *boot_guard*) echo "proc ${p#/proc/}: $c" ;;
    */opt/youtube/bin/youtube*) echo "youtube proc ${p#/proc/}: $c" ;;
  esac
done

echo "--- real target after watcher start"
meta_w=$(meta "$TARGET")
sha256sum "$TARGET" 2>&1
echo "meta=$meta_w state=$(cat "$D/state.txt" 2>/dev/null | tr '\n' ';')"
sha_eq "$TARGET" "$PLAIN_SHA" || fail "real target changed after watcher start"
[ "$meta_w" = "321:321:-rw-------" ] || fail "real target owner/mode changed after watcher: $meta_w"
[ ! -e "$CACHE/compiled_js" ] || fail "real compiled_js unexpectedly present"
[ ! -e "$UNCOMP/index" ] || fail "real index unexpectedly present"
[ ! -e "$UNCOMP/index-dir" ] || fail "real index-dir unexpectedly present"

echo "--- guard.log"
cat "$D/guard.log" 2>&1
echo "--- boot_guard.log"
cat "$D/boot_guard.log" 2>&1

echo "--- final dir $D"
ls -la "$D" "$D/backup" 2>&1
echo "OK redeploy complete"
printf 'DONE OK %s\n' "$(date)" > "$DONE"
chmod 644 "$DONE" "$LOG" 2>/dev/null
echo "=== REDEPLOY_END OK ==="
