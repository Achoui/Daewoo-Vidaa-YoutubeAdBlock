'use strict';
/*
 * Redeploy ytadblock guard v3 (dynamic plain-body hook patching, no runtime
 * brotli compression):
 *  - downloads guard.js, boot_guard.sh and hook.js from PC, verifies SHA-256
 *  - writes them into /APPS/.ytadblock
 *  - writes root redeploy.sh and triggers it via superwatch key 56
 *  - waits for redeploy.done, uploads log + state, cleans injected FaaS modules
 */
var fs = require('fs');
var http = require('http');
var net = require('net');
var path = require('path');
var crypto = require('crypto');

var RUN_ID = '20261228_2105';
var D = '/APPS/.ytadblock';
var FETCH_DIR = '/APPS/pkgs/tv.vidaa.jsservice.basic/CHA/functions/fetch';
var PC = '192.168.1.132';
var PORT = 8799;
var LOG = D + '/redeploy_mod.log';
var FILES = [{"name": "guard.js", "path": "/ytadblock/guard.js", "mode": 420, "sha256": "83427e3ea0e02d59a1dd0965016d0b9152029bb7d02bcf9a92c969ff53d1fe45", "size": 26932}, {"name": "boot_guard.sh", "path": "/ytadblock/boot_guard.sh", "mode": 493, "sha256": "aa2a132a4f525e124f09f79b154a9fb73567dadf541953d83782a12111267668", "size": 2874}, {"name": "hook.js", "path": "/ytadblock/hook.js", "mode": 420, "sha256": "7a247bd0d94ffedace2c84faaf1164077432136ab1aff465d26dc8774eafdebb", "size": 50173}];
var REDEPLOY_SH = "#!/bin/sh\n# Root redeploy for ytadblock guard v3 (dynamic plain-body hook patching).\nD=/APPS/.ytadblock\nLOG=$D/redeploy.out\nDONE=$D/redeploy.done\nCACHE=/var/local/youtube/.cache/cobalt\nUNCOMP=$CACHE/uncompiled_js\nTARGET_NAME=07a4c24d3c7bbe00_0\nTARGET=$UNCOMP/$TARGET_NAME\nORIG=$D/backup/07a4c24d3c7bbe00_0.orig\nPLAIN_SHA=4ba86f2e727bb07feada6a89fad5626357832b878c2af4e19f8cbc7a63533478\nORIG_SHA=52e3107dc1220895cbfe1370f0475a58cb8f624ba94e9bc4c4e23f3627a0e931\nLEGACY_V1_SHA=76ac7fcff6b6986dc118ffcdcf36a8614d079c4b4b8f3c589b500bc20965ace1\nHOOK_SHA=7a247bd0d94ffedace2c84faaf1164077432136ab1aff465d26dc8774eafdebb\nORIG_BODY_LEN=340266\nPLAIN_BODY_LEN=1125796\nLEGACY_BODY_LEN=310327\nT=$D/selftest\nexport PATH=/bin:/sbin:/usr/bin:/usr/sbin:/usr/local/bin:/usr/local/sbin:$PATH\nexec >\"$LOG\" 2>&1\numask 022\necho \"=== REDEPLOY_START $(date) uid=$(id -u) ===\"\n\nfail() {\n  echo \"FAIL $1\"\n  rm -rf \"$T\" 2>/dev/null\n  if [ -f \"$D/boot_guard.sh\" ] && [ ! -s /var/run/ytadblock_watch.pid ]; then\n    SETSID=$(command -v setsid 2>/dev/null)\n    if [ -n \"$SETSID\" ]; then\n      \"$SETSID\" /bin/sh \"$D/boot_guard.sh\" </dev/null >/dev/null 2>&1 &\n    else\n      ( /bin/sh \"$D/boot_guard.sh\" </dev/null >/dev/null 2>&1 & )\n    fi\n  fi\n  printf 'FAIL %s\\n' \"$1\" > \"$DONE\"\n  chmod 644 \"$DONE\" \"$LOG\" 2>/dev/null\n  echo \"=== REDEPLOY_END FAIL ===\"\n  exit 0\n}\nmeta() {\n  set -- $(ls -ln \"$1\" 2>/dev/null)\n  echo \"$3:$4:$1\"\n}\nsha_eq() {\n  got=$(sha256sum \"$1\" 2>/dev/null)\n  case \"$got\" in \"$2 \"*) return 0 ;; *) return 1 ;; esac\n}\nreset_selftest_indexes() {\n  rm -rf \"$T/cache/compiled_js\" \"$T/cache/uncompiled_js/index\" \"$T/cache/uncompiled_js/index-dir\"\n  mkdir -p \"$T/cache/compiled_js\" \"$T/cache/uncompiled_js/index-dir\"\n  echo x > \"$T/cache/compiled_js/keep\"\n  echo x > \"$T/cache/uncompiled_js/index\"\n  echo x > \"$T/cache/uncompiled_js/index-dir/dummy\"\n}\nrun_selftest_guard() {\n  YTADBLOCK_DIR=\"$T/apps\" YTADBLOCK_CACHE=\"$T/cache\" YTADBLOCK_FORCE=1 YTADBLOCK_NO_LOCK=1 \\\n    \"$NODE\" --max-old-space-size=64 \"$D/guard.js\"\n}\n\nNODE=\"\"\nfor p in \\\n  /opt/pkgs/tv.vidaa.app.phoenix/CHA/bin/phoenix \\\n  /mnt/tvroot/opt/pkgs/tv.vidaa.app.phoenix/CHA/bin/phoenix \\\n  /APPS/pkgs/tv.vidaa.app.phoenix/CHA/bin/phoenix\ndo\n  if [ -x \"$p\" ]; then NODE=\"$p\"; break; fi\ndone\n[ -n \"$NODE\" ] || fail \"phoenix node missing\"\necho \"NODE=$NODE\"\n\"$NODE\" --version 2>&1 | head -n 2\n\necho \"--- staged files (not yet active)\"\nls -la \"$D/.stage_guard.js\" \"$D/.stage_boot_guard.sh\" \"$D/.stage_hook.js\" 2>&1\nsha256sum \"$D/.stage_guard.js\" \"$D/.stage_boot_guard.sh\" \"$D/.stage_hook.js\" 2>&1\n\"$NODE\" --check \"$D/.stage_guard.js\" 2>&1 || fail \"staged guard.js syntax error\"\n\"$NODE\" --check \"$D/.stage_hook.js\" 2>&1 || fail \"staged hook.js syntax error\"\n/bin/sh -n \"$D/.stage_boot_guard.sh\" 2>&1 || fail \"staged boot_guard.sh syntax error\"\ngrep -q \"var GUARD_VERSION = 3;\" \"$D/.stage_guard.js\" || fail \"staged guard.js not v3\"\ngrep -q \"brotliCompressSync\" \"$D/.stage_guard.js\" && fail \"staged guard.js references brotliCompressSync\"\ngrep -q \"__ytadblockInstalled\" \"$D/.stage_hook.js\" || fail \"staged hook.js marker missing\"\ngrep -q \"stat -c\" \"$D/.stage_boot_guard.sh\" && fail \"staged boot_guard.sh still uses missing stat\"\nsha_eq \"$D/.stage_hook.js\" \"$HOOK_SHA\" || fail \"staged hook.js sha mismatch\"\n\necho \"--- stop old watcher processes\"\noldpid=$(cat /var/run/ytadblock_watch.pid 2>/dev/null)\necho \"old watcher pid file: '$oldpid'\"\nfor p in /proc/[0-9]*; do\n  c=$(tr '\\0' ' ' < \"$p/cmdline\" 2>/dev/null)\n  case \"$c\" in\n    *boot_guard*)\n      pid=${p#/proc/}\n      echo \"killing boot_guard pid=$pid cmd=$c\"\n      kill \"$pid\" 2>/dev/null\n      ;;\n  esac\ndone\nif [ -n \"$oldpid\" ] && kill -0 \"$oldpid\" 2>/dev/null; then\n  sleep 1\n  kill -9 \"$oldpid\" 2>/dev/null\nfi\nsleep 1\nrm -f /var/run/ytadblock_watch.pid\n\necho \"--- install guard v3 files\"\nmv -f \"$D/.stage_guard.js\" \"$D/guard.js\" || fail \"install guard.js\"\nmv -f \"$D/.stage_boot_guard.sh\" \"$D/boot_guard.sh\" || fail \"install boot_guard.sh\"\nmv -f \"$D/.stage_hook.js\" \"$D/hook.js\" || fail \"install hook.js\"\nchmod 644 \"$D/guard.js\" \"$D/hook.js\" || fail \"chmod guard.js/hook.js\"\nchmod 755 \"$D/boot_guard.sh\" || fail \"chmod boot_guard.sh\"\nls -la \"$D/guard.js\" \"$D/boot_guard.sh\" \"$D/hook.js\" 2>&1\nsha256sum \"$D/guard.js\" \"$D/boot_guard.sh\" \"$D/hook.js\" 2>&1\n\necho \"--- verify backups / legacy fixture\"\n[ -f \"$ORIG\" ] || fail \"original backup missing: $ORIG\"\nsha_eq \"$ORIG\" \"$ORIG_SHA\" || fail \"original backup sha mismatch\"\nif [ -f \"$D/patched_entry.bin\" ]; then\n  LEGACY_SRC=\"$D/patched_entry.bin\"\nelif [ -f \"$D/backup/patched_entry.bin\" ]; then\n  LEGACY_SRC=\"$D/backup/patched_entry.bin\"\nelse\n  fail \"legacy v1 entry missing (needed for selftest C)\"\nfi\nsha_eq \"$LEGACY_SRC\" \"$LEGACY_V1_SHA\" || fail \"legacy v1 sha mismatch: $LEGACY_SRC\"\necho \"legacy v1 source=$LEGACY_SRC\"\n\necho \"--- stop native YouTube before touching real cache\"\nytpids=\"\"\nfor p in /proc/[0-9]*; do\n  c=$(tr '\\0' ' ' < \"$p/cmdline\" 2>/dev/null)\n  case \"$c\" in\n    */opt/youtube/bin/youtube*) ytpids=\"$ytpids ${p#/proc/}\" ;;\n  esac\ndone\necho \"youtube pids before:$ytpids\"\nfor pid in $ytpids; do kill \"$pid\" 2>/dev/null; done\ni=0\nwhile [ $i -lt 12 ]; do\n  alive=0\n  for pid in $ytpids; do\n    if kill -0 \"$pid\" 2>/dev/null; then alive=1; fi\n  done\n  [ \"$alive\" = \"0\" ] && break\n  sleep 1\n  i=$((i+1))\ndone\nfor pid in $ytpids; do kill -9 \"$pid\" 2>/dev/null; done\nif [ -n \"$ytpids\" ]; then sleep 1; fi\nytleft=\"\"\nfor p in /proc/[0-9]*; do\n  c=$(tr '\\0' ' ' < \"$p/cmdline\" 2>/dev/null)\n  case \"$c\" in\n    */opt/youtube/bin/youtube*) ytleft=\"$ytleft ${p#/proc/}\" ;;\n  esac\ndone\n[ -z \"$ytleft\" ] || fail \"youtube still running:$ytleft\"\necho \"youtube stopped (waited=${i}s)\"\n\necho \"--- real target before guard\"\nls -la \"$TARGET\" 2>&1\necho \"meta=$(meta \"$TARGET\")\"\nsha256sum \"$TARGET\" 2>&1\ncat \"$D/state.txt\" 2>/dev/null\n\necho \"--- run guard v3 on real cache\"\n\"$NODE\" --max-old-space-size=64 \"$D/guard.js\"\ngrc=$?\necho \"real guard rc=$grc\"\n[ \"$grc\" = \"0\" ] || fail \"real guard rc=$grc\"\n\necho \"--- real target after guard\"\nls -la \"$TARGET\" 2>&1\nmeta_after=$(meta \"$TARGET\")\necho \"meta=$meta_after\"\nsha256sum \"$TARGET\" 2>&1\necho \"state.txt:\"\ncat \"$D/state.txt\" 2>&1\nsha_eq \"$TARGET\" \"$PLAIN_SHA\" || fail \"real target sha mismatch (want $PLAIN_SHA)\"\n[ \"$meta_after\" = \"321:321:-rw-------\" ] || fail \"real target owner/mode changed: $meta_after\"\ngrep -q \"^$PLAIN_SHA $TARGET_NAME$\" \"$D/state.txt\" || fail \"state.txt missing real target entry\"\n[ ! -e \"$CACHE/compiled_js\" ] || fail \"real compiled_js not cleared after conversion\"\n[ ! -e \"$UNCOMP/index\" ] || fail \"real uncompiled index not cleared\"\n[ ! -e \"$UNCOMP/index-dir\" ] || fail \"real uncompiled index-dir not cleared\"\n\necho \"--- selftest setup\"\nrm -rf \"$T\"\nmkdir -p \"$T/apps/backup\" \"$T/cache/uncompiled_js\" || fail \"selftest mkdir\"\ncp \"$D/guard.js\" \"$T/apps/guard.js\" || fail \"copy guard.js\"\ncp \"$D/hook.js\" \"$T/apps/hook.js\" || fail \"copy hook.js\"\n\necho \"--- selftest A: fresh original brotli -> plain v2, backup, state, indexes cleared\"\ncp \"$ORIG\" \"$T/cache/uncompiled_js/$TARGET_NAME\" || fail \"A copy orig\"\nchown 321:321 \"$T/cache/uncompiled_js/$TARGET_NAME\" || fail \"A chown\"\nchmod 600 \"$T/cache/uncompiled_js/$TARGET_NAME\" || fail \"A chmod\"\nreset_selftest_indexes\nrun_selftest_guard\nrcA=$?\nshaA=$(sha256sum \"$T/cache/uncompiled_js/$TARGET_NAME\" 2>/dev/null)\nmetaA=$(meta \"$T/cache/uncompiled_js/$TARGET_NAME\")\necho \"A rc=$rcA sha=$shaA meta=$metaA backup=$(sha256sum \"$T/apps/backup/$TARGET_NAME.orig\" 2>/dev/null)\"\necho \"A state: $(cat \"$T/apps/state.txt\" 2>/dev/null | tr '\\n' ';')\"\n[ \"$rcA\" = \"0\" ] || fail \"A rc=$rcA\"\ncase \"$shaA\" in \"$PLAIN_SHA \"*) ;; *) fail \"A sha mismatch: $shaA\" ;; esac\n[ \"$metaA\" = \"321:321:-rw-------\" ] || fail \"A owner/mode changed: $metaA\"\nsha_eq \"$T/apps/backup/$TARGET_NAME.orig\" \"$ORIG_SHA\" || fail \"A backup orig sha mismatch\"\ngrep -q \"^$PLAIN_SHA $TARGET_NAME$\" \"$T/apps/state.txt\" || fail \"A state missing target line\"\n[ ! -e \"$T/cache/compiled_js\" ] || fail \"A compiled_js not cleared\"\n[ ! -e \"$T/cache/uncompiled_js/index\" ] || fail \"A index not cleared\"\n[ ! -e \"$T/cache/uncompiled_js/index-dir\" ] || fail \"A index-dir not cleared\"\ngrep -q \"patched $TARGET_NAME srcEnc=br body=$ORIG_BODY_LEN->$PLAIN_BODY_LEN s0=5836->5836\" \"$T/apps/guard.log\" || fail \"A log missing patched line\"\n\necho \"--- selftest B: already patched current -> skip, indexes untouched\"\nreset_selftest_indexes\nrun_selftest_guard\nrcB=$?\nshaB=$(sha256sum \"$T/cache/uncompiled_js/$TARGET_NAME\" 2>/dev/null)\necho \"B rc=$rcB sha=$shaB keep=$([ -e \"$T/cache/compiled_js/keep\" ] && echo yes || echo no)\"\n[ \"$rcB\" = \"0\" ] || fail \"B rc=$rcB\"\ncase \"$shaB\" in \"$PLAIN_SHA \"*) ;; *) fail \"B sha mismatch: $shaB\" ;; esac\n[ -e \"$T/cache/compiled_js/keep\" ] || fail \"B compiled_js cleared on skip\"\n[ -e \"$T/cache/uncompiled_js/index\" ] || fail \"B index cleared on skip\"\n[ -e \"$T/cache/uncompiled_js/index-dir/dummy\" ] || fail \"B index-dir cleared on skip\"\ngrep -q \"done v3 ok=true changed=0 current=1 warnings=0 errors=0\" \"$T/apps/guard.log\" || fail \"B log missing skip done line\"\n\necho \"--- selftest C: old hook v1 brotli -> upgraded from backup orig, 321:321 600 preserved\"\ncp \"$LEGACY_SRC\" \"$T/cache/uncompiled_js/$TARGET_NAME\" || fail \"C copy legacy\"\nchown 321:321 \"$T/cache/uncompiled_js/$TARGET_NAME\" || fail \"C chown\"\nchmod 600 \"$T/cache/uncompiled_js/$TARGET_NAME\" || fail \"C chmod\"\nreset_selftest_indexes\nrun_selftest_guard\nrcC=$?\nshaC=$(sha256sum \"$T/cache/uncompiled_js/$TARGET_NAME\" 2>/dev/null)\nmetaC=$(meta \"$T/cache/uncompiled_js/$TARGET_NAME\")\necho \"C rc=$rcC sha=$shaC meta=$metaC backup=$(sha256sum \"$T/apps/backup/$TARGET_NAME.orig\" 2>/dev/null)\"\n[ \"$rcC\" = \"0\" ] || fail \"C rc=$rcC\"\ncase \"$shaC\" in \"$PLAIN_SHA \"*) ;; *) fail \"C sha mismatch: $shaC\" ;; esac\n[ \"$metaC\" = \"321:321:-rw-------\" ] || fail \"C owner/mode changed: $metaC\"\n[ ! -e \"$T/cache/compiled_js\" ] || fail \"C compiled_js not cleared\"\nsha_eq \"$T/apps/backup/$TARGET_NAME.orig\" \"$ORIG_SHA\" || fail \"C backup orig changed\"\ngrep -q \"upgraded $TARGET_NAME srcEnc=br body=$LEGACY_BODY_LEN->$PLAIN_BODY_LEN\" \"$T/apps/guard.log\" || fail \"C log missing upgraded line\"\n\necho \"--- selftest D: damaged target -> repaired in place from backup\"\nprintf 'garbage-not-a-cache-entry' > \"$T/cache/uncompiled_js/$TARGET_NAME\"\nchown 321:321 \"$T/cache/uncompiled_js/$TARGET_NAME\" || fail \"D chown\"\nchmod 600 \"$T/cache/uncompiled_js/$TARGET_NAME\" || fail \"D chmod\"\nreset_selftest_indexes\nrun_selftest_guard\nrcD=$?\nshaD=$(sha256sum \"$T/cache/uncompiled_js/$TARGET_NAME\" 2>/dev/null)\nmetaD=$(meta \"$T/cache/uncompiled_js/$TARGET_NAME\")\necho \"D rc=$rcD sha=$shaD meta=$metaD\"\n[ \"$rcD\" = \"0\" ] || fail \"D rc=$rcD\"\ncase \"$shaD\" in \"$PLAIN_SHA \"*) ;; *) fail \"D sha mismatch: $shaD\" ;; esac\n[ \"$metaD\" = \"321:321:-rw-------\" ] || fail \"D owner/mode changed: $metaD\"\n[ ! -e \"$T/cache/compiled_js\" ] || fail \"D compiled_js not cleared\"\ngrep -q \"recreated $TARGET_NAME (missing/invalid entry, in place)\" \"$T/apps/guard.log\" || fail \"D log missing in-place recreate line\"\n\necho \"--- selftest E: missing target -> recreated as 321:321 600 from backup\"\nrm -f \"$T/cache/uncompiled_js/$TARGET_NAME\"\nreset_selftest_indexes\nrun_selftest_guard\nrcE=$?\nshaE=$(sha256sum \"$T/cache/uncompiled_js/$TARGET_NAME\" 2>/dev/null)\nmetaE=$(meta \"$T/cache/uncompiled_js/$TARGET_NAME\")\necho \"E rc=$rcE sha=$shaE meta=$metaE\"\n[ \"$rcE\" = \"0\" ] || fail \"E rc=$rcE\"\ncase \"$shaE\" in \"$PLAIN_SHA \"*) ;; *) fail \"E sha mismatch: $shaE\" ;; esac\n[ \"$metaE\" = \"321:321:-rw-------\" ] || fail \"E owner/mode wrong: $metaE\"\n[ ! -e \"$T/cache/compiled_js\" ] || fail \"E compiled_js not cleared\"\ngrep -q \"recreated $TARGET_NAME (missing, new file)\" \"$T/apps/guard.log\" || fail \"E log missing new-file recreate line\"\n\necho \"--- selftest F: unknown/new base bundle patched dynamically alongside current target\"\nNEWNAME=1111222233334444_0\ncp \"$ORIG\" \"$T/cache/uncompiled_js/$NEWNAME\" || fail \"F copy new base\"\nchown 321:321 \"$T/cache/uncompiled_js/$NEWNAME\" || fail \"F chown\"\nchmod 600 \"$T/cache/uncompiled_js/$NEWNAME\" || fail \"F chmod\"\nreset_selftest_indexes\nrun_selftest_guard\nrcF=$?\nshaF=$(sha256sum \"$T/cache/uncompiled_js/$NEWNAME\" 2>/dev/null)\nshaT=$(sha256sum \"$T/cache/uncompiled_js/$TARGET_NAME\" 2>/dev/null)\nmetaF=$(meta \"$T/cache/uncompiled_js/$NEWNAME\")\necho \"F rc=$rcF newsha=$shaF targetsha=$shaT meta=$metaF\"\n[ \"$rcF\" = \"0\" ] || fail \"F rc=$rcF\"\ncase \"$shaF\" in \"$PLAIN_SHA \"*) ;; *) fail \"F new base sha mismatch: $shaF\" ;; esac\ncase \"$shaT\" in \"$PLAIN_SHA \"*) ;; *) fail \"F target sha mismatch: $shaT\" ;; esac\n[ \"$metaF\" = \"321:321:-rw-------\" ] || fail \"F new base owner/mode changed: $metaF\"\nsha_eq \"$T/apps/backup/$NEWNAME.orig\" \"$ORIG_SHA\" || fail \"F new base backup mismatch\"\ngrep -q \"^$PLAIN_SHA $TARGET_NAME$\" \"$T/apps/state.txt\" || fail \"F state missing target\"\ngrep -q \"^$PLAIN_SHA $NEWNAME$\" \"$T/apps/state.txt\" || fail \"F state missing new base\"\ngrep -q \"done v3 ok=true changed=1 current=2 warnings=0 errors=0\" \"$T/apps/guard.log\" || fail \"F log missing done changed=1 current=2\"\n[ ! -e \"$T/cache/compiled_js\" ] || fail \"F compiled_js not cleared\"\necho \"F state: $(cat \"$T/apps/state.txt\" 2>/dev/null | tr '\\n' ';')\"\n\necho \"--- selftest guard.log\"\ncat \"$T/apps/guard.log\" 2>&1\nrm -rf \"$T\"\n[ ! -e \"$T\" ] || fail \"selftest dir not removed\"\necho \"selftests OK (A,B,C,D,E,F)\"\n\necho \"--- real target after selftests\"\nmeta_final=$(meta \"$TARGET\")\nsha256sum \"$TARGET\" 2>&1\necho \"meta=$meta_final state=$(cat \"$D/state.txt\" 2>/dev/null | tr '\\n' ';')\"\nsha_eq \"$TARGET\" \"$PLAIN_SHA\" || fail \"real target changed after selftests\"\n[ \"$meta_final\" = \"321:321:-rw-------\" ] || fail \"real target owner/mode changed after selftests: $meta_final\"\n\necho \"--- launch watcher with boot_guard v3\"\nSETSID=$(command -v setsid 2>/dev/null)\necho \"setsid=$SETSID\"\nif [ -n \"$SETSID\" ]; then\n  \"$SETSID\" /bin/sh \"$D/boot_guard.sh\" </dev/null >/dev/null 2>&1 &\nelse\n  ( /bin/sh \"$D/boot_guard.sh\" </dev/null >/dev/null 2>&1 & )\nfi\ni=0\nwhile [ $i -lt 35 ]; do\n  [ -s /var/run/ytadblock_watch.pid ] && break\n  sleep 1\n  i=$((i+1))\ndone\nnewpid=$(cat /var/run/ytadblock_watch.pid 2>/dev/null)\necho \"new watcher pid='$newpid' waited=${i}s\"\n[ -n \"$newpid\" ] || fail \"watcher pid file not written\"\nkill -0 \"$newpid\" 2>/dev/null || fail \"watcher pid not alive: $newpid\"\nfor p in /proc/[0-9]*; do\n  c=$(tr '\\0' ' ' < \"$p/cmdline\" 2>/dev/null)\n  case \"$c\" in\n    *boot_guard*) echo \"proc ${p#/proc/}: $c\" ;;\n    */opt/youtube/bin/youtube*) echo \"youtube proc ${p#/proc/}: $c\" ;;\n  esac\ndone\n\necho \"--- real target after watcher start\"\nmeta_w=$(meta \"$TARGET\")\nsha256sum \"$TARGET\" 2>&1\necho \"meta=$meta_w state=$(cat \"$D/state.txt\" 2>/dev/null | tr '\\n' ';')\"\nsha_eq \"$TARGET\" \"$PLAIN_SHA\" || fail \"real target changed after watcher start\"\n[ \"$meta_w\" = \"321:321:-rw-------\" ] || fail \"real target owner/mode changed after watcher: $meta_w\"\n[ ! -e \"$CACHE/compiled_js\" ] || fail \"real compiled_js unexpectedly present\"\n[ ! -e \"$UNCOMP/index\" ] || fail \"real index unexpectedly present\"\n[ ! -e \"$UNCOMP/index-dir\" ] || fail \"real index-dir unexpectedly present\"\n\necho \"--- guard.log\"\ncat \"$D/guard.log\" 2>&1\necho \"--- boot_guard.log\"\ncat \"$D/boot_guard.log\" 2>&1\n\necho \"--- final dir $D\"\nls -la \"$D\" \"$D/backup\" 2>&1\necho \"OK redeploy complete\"\nprintf 'DONE OK %s\\n' \"$(date)\" > \"$DONE\"\nchmod 644 \"$DONE\" \"$LOG\" 2>/dev/null\necho \"=== REDEPLOY_END OK ===\"\n";

function log(s) { try { fs.appendFileSync(LOG, new Date().toISOString() + ' ' + s + '\n'); } catch (e) {} }
function sha256(buf) { return crypto.createHash('sha256').update(buf).digest('hex'); }
function safeUnlink(p) { try { fs.unlinkSync(p); } catch (e) {} }
function readSafe(p) { try { return fs.readFileSync(p, 'utf8'); } catch (e) { return null; } }
function listDir(p) {
  try { return fs.readdirSync(p).sort(); } catch (e) { return String(e); }
}

function upload(obj, cb) {
  var buf = Buffer.from(JSON.stringify(obj), 'utf8');
  try {
    var req = http.request({
      host: PC, port: PORT,
      path: '/upload?name=' + encodeURIComponent('ytredeploy_result_' + RUN_ID + '.json'),
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Content-Length': buf.length }
    }, function (res) {
      res.on('data', function () {});
      res.on('end', function () { if (cb) cb(); });
    });
    req.on('error', function (e) { log('upload err ' + e.message); if (cb) cb(); });
    req.setTimeout(9000, function () { try { req.destroy(new Error('timeout')); } catch (e) {} });
    req.end(buf);
  } catch (e) { if (cb) cb(); }
}

function downloadFile(name, urlPath, cb) {
  var req = http.get({ host: PC, port: PORT, path: urlPath + '?x=' + Date.now(), headers: { 'Cache-Control': 'no-cache' } }, function (res) {
    if (res.statusCode !== 200) { res.resume(); cb(new Error('http ' + res.statusCode)); return; }
    var chunks = [];
    res.on('data', function (c) { chunks.push(c); });
    res.on('end', function () { cb(null, Buffer.concat(chunks)); });
    res.on('error', function (e) { cb(e); });
  });
  req.on('error', function (e) { cb(e); });
  req.setTimeout(9000, function () { try { req.destroy(new Error('timeout')); } catch (e) {} });
}

function triggerRoot() {
  var payload = '79:56:79;$(/bin/sh ' + D + '/redeploy.sh);';
  var conn = net.createConnection('/var/run/superwatch_socket');
  var done = false;
  function end(why) { if (done) return; done = true; log('sw end ' + why); try { conn.destroy(); } catch (e) {} }
  conn.on('connect', function () {
    var b = Buffer.from(payload, 'utf8');
    var h = Buffer.alloc(4); h.writeUInt32LE(b.length, 0);
    conn.write(Buffer.concat([h, b]));
    log('sw sent len=' + b.length);
  });
  conn.on('data', function () {});
  conn.on('error', function (e) { end('err ' + e.message); });
  conn.on('close', function () { end('close'); });
  conn.setTimeout(1500, function () { end('timeout'); });
}

function listProcs() {
  var out = [];
  try {
    var names = fs.readdirSync('/proc');
    for (var i = 0; i < names.length; i++) {
      if (!/^[0-9]+$/.test(names[i])) continue;
      try {
        var cmd = fs.readFileSync('/proc/' + names[i] + '/cmdline', 'utf8').replace(/\0/g, ' ').trim();
        if (!cmd) continue;
        if (cmd.indexOf('boot_guard') >= 0 || cmd.indexOf('guard.js') >= 0 || cmd.indexOf('/opt/youtube/bin/youtube') >= 0) {
          out.push({ pid: names[i], cmd: cmd.slice(0, 220) });
        }
      } catch (e) {}
    }
  } catch (e) {}
  return out;
}

function dirInfo() {
  var info = [];
  var names = [];
  try { names = fs.readdirSync(D).sort(); } catch (e) { return String(e); }
  for (var i = 0; i < names.length; i++) {
    try {
      var st = fs.statSync(path.join(D, names[i]));
      info.push({ name: names[i], size: st.size, isDir: st.isDirectory(), mode: (st.mode & 511).toString(8), uid: st.uid, gid: st.gid });
    } catch (e) { info.push({ name: names[i], err: e.message }); }
  }
  return info;
}

function cleanupFetch() {
  var info = { removed: [], errors: [], kept: [], after: [] };
  var names = [];
  try { names = fs.readdirSync(FETCH_DIR); } catch (e) { info.errors.push('readdir ' + e.message); return info; }
  var re = /^(tvdiag_|ytadblock_|ytverify_|ytrootver_|ytboot_|ytcleanup_|ytcheck_|guardtest_|ytread_|ytredeploy_)/;
  for (var i = 0; i < names.length; i++) {
    var n = names[i];
    if (!re.test(n)) { info.kept.push(n); continue; }
    try { fs.unlinkSync(path.join(FETCH_DIR, n)); info.removed.push(n); } catch (e) { info.errors.push(n + ': ' + e.message); }
  }
  info.after = listDir(FETCH_DIR);
  return info;
}

function finish(meta) {
  meta.runId = RUN_ID;
  meta.at = new Date().toISOString();
  try { meta.done = readSafe(D + '/redeploy.done'); } catch (e) {}
  try { meta.out = readSafe(D + '/redeploy.out'); } catch (e) {}
  try { meta.guardLog = readSafe(D + '/guard.log'); } catch (e) {}
  try { meta.bootGuardLog = readSafe(D + '/boot_guard.log'); } catch (e) {}
  try { meta.state = readSafe(D + '/state.txt'); } catch (e) {}
  try { meta.watchPid = readSafe('/var/run/ytadblock_watch.pid'); } catch (e) {}
  meta.procs = listProcs();
  meta.dir = dirInfo();
  meta.modLog = readSafe(LOG);
  meta.cleanup = cleanupFetch();
  upload(meta, function () {});
}

function pollDone(meta) {
  var t0 = Date.now();
  function step() {
    if (fs.existsSync(D + '/redeploy.done')) { finish(meta); return; }
    if (Date.now() - t0 > 100000) { meta.timeout = true; finish(meta); return; }
    setTimeout(step, 400);
  }
  setTimeout(step, 400);
}

function start() {
  try {
    safeUnlink(LOG);
    safeUnlink(D + '/redeploy.done');
    safeUnlink(D + '/redeploy.out');
  } catch (e) {}
  log('module start run=' + RUN_ID);
  var meta = { ok: false, stage: 'download', files: [] };
  var idx = 0;
  function nextFile() {
    if (idx >= FILES.length) {
      try {
        fs.writeFileSync(D + '/redeploy.sh', REDEPLOY_SH, 'utf8');
        fs.chmodSync(D + '/redeploy.sh', 493);
      } catch (e) {
        meta.error = 'write redeploy.sh: ' + e;
        finish(meta);
        return;
      }
      meta.stage = 'root';
      triggerRoot();
      pollDone(meta);
      return;
    }
    var f = FILES[idx++];
    downloadFile(f.name, f.path, function (err, buf) {
      if (err) { meta.error = f.name + ' download: ' + err.message; finish(meta); return; }
      var got = sha256(buf);
      if (got !== f.sha256) { meta.error = f.name + ' sha mismatch got=' + got + ' want=' + f.sha256; finish(meta); return; }
      try {
        fs.writeFileSync(D + '/.stage_' + f.name, buf);
        fs.chmodSync(D + '/.stage_' + f.name, f.mode);
        var back = fs.readFileSync(D + '/.stage_' + f.name);
        if (sha256(back) !== f.sha256) throw new Error('readback sha mismatch');
      } catch (e) { meta.error = 'stage ' + f.name + ': ' + e; finish(meta); return; }
      meta.files.push({ name: f.name, size: buf.length, sha256: got });
      log('staged ' + f.name + ' ' + buf.length + ' sha=' + got.slice(0, 12));
      setImmediate(nextFile);
    });
  }
  nextFile();
}

module.exports = function (args) {
  var res = { ok: true, started: true, runId: RUN_ID };
  try { setTimeout(start, 30); } catch (e) { res.err = String(e); }
  return res;
};
