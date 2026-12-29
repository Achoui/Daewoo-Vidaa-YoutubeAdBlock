#!/bin/sh
# Root cache check triggered after guard v3 (plain-body hook) deployment.
D=/APPS/.ytadblock
OUT=$D/cachecheck.out
CACHE=/var/local/youtube/.cache/cobalt
UNCOMP=$CACHE/uncompiled_js
TARGET=$UNCOMP/07a4c24d3c7bbe00_0
NODE=""
for p in \
  /opt/pkgs/tv.vidaa.app.phoenix/CHA/bin/phoenix \
  /mnt/tvroot/opt/pkgs/tv.vidaa.app.phoenix/CHA/bin/phoenix \
  /APPS/pkgs/tv.vidaa.app.phoenix/CHA/bin/phoenix
do
  if [ -x "$p" ]; then NODE="$p"; break; fi
done
export PATH=/bin:/sbin:/usr/bin:/usr/sbin:/usr/local/bin:/usr/local/sbin:$PATH
umask 022
exec >"$OUT" 2>&1

pid_start() {
  awk '{print $22}' "/proc/$1/stat" 2>/dev/null
}

snap() {
  echo "===== SNAP $1 $(date) uid=$(id -u) node=$NODE ====="
  echo "uptime: $(cat /proc/uptime 2>&1)"
  echo "pid1: $(tr '\0' ' ' < /proc/1/cmdline 2>/dev/null) start=$(pid_start 1)"
  echo "--- procs"
  for p in /proc/[0-9]*; do
    pid=${p#/proc/}
    c=$(tr '\0' ' ' < "$p/cmdline" 2>/dev/null)
    case "$c" in
      *youtube*|*boot_guard*|*guard.js*) echo "$pid start=$(pid_start $pid): $c" ;;
    esac
  done
  echo "--- target"
  ls -la "$TARGET" 2>&1
  sha256sum "$TARGET" 2>&1
  echo "--- youtube dirs"
  ls -la /var/local/youtube 2>&1
  ls -la /var/local/youtube/.cache 2>&1
  echo "--- youtube starboard storage"
  ls -la /var/local/youtube/.starboard.* 2>&1
  echo "--- cache dirs"
  ls -la "$CACHE" 2>&1 | head -n 30
  echo "compiled_js count: $(ls -1 "$CACHE/compiled_js" 2>/dev/null | wc -l)"
  echo "uncompiled_js count: $(ls -1 "$UNCOMP" 2>/dev/null | wc -l)"
  echo "--- base entries (root node parse)"
  if [ -n "$NODE" ]; then
    "$NODE" -e '
var fs=require("fs"),crypto=require("crypto"),g=require("/APPS/.ytadblock/guard.js");
var U="/var/local/youtube/.cache/cobalt/uncompiled_js";
var names=fs.readdirSync(U).sort();
for (var i=0;i<names.length;i++){
  var n=names[i]; if(n==="index"||n==="index-dir") continue;
  var p=U+"/"+n; var st=null; try{st=fs.statSync(p);}catch(e){continue;}
  if(!st.isFile()) continue;
  try{
    var fd=fs.openSync(p,"r"); var h=Buffer.alloc(24); fs.readSync(fd,h,0,24,0);
    var key="";
    if(h.readUInt32LE(8)===5){var kl=h.readUInt32LE(12); if(kl>0&&kl<4096){var kb=Buffer.alloc(kl); if(fs.readSync(fd,kb,0,kl,24)===kl) key=kb.toString("utf8");}}
    fs.closeSync(fd);
    if(g.isBaseKey(key)){
      var raw=fs.readFileSync(p);
      var e=g.parseEntry(raw);
      var enc=g.encodingOf(e)||"identity";
      var cl=g.contentLengthOf(e);
      var hasHook=e.body.indexOf("__ytadblockInstalled")>=0;
      console.log("BASE "+n+" size="+raw.length+" sha="+crypto.createHash("sha256").update(raw).digest("hex")+" enc="+enc+" cl="+cl+" body="+e.body.length+" hook="+hasHook+" mode="+(st.mode&511).toString(8)+" uid="+st.uid+" gid="+st.gid+" key="+key.slice(0,110));
    }
  }catch(e){ console.log("BASEERR "+n+" "+e.message); }
}
' 2>&1
  else
    echo "no node"
  fi
  echo "--- grep hook marker in uncompiled_js"
  grep -l "__ytadblockInstalled" "$UNCOMP"/* 2>/dev/null | head -n 20
  echo "--- grep hook marker in compiled_js"
  grep -l "__ytadblockInstalled" "$CACHE/compiled_js"/* 2>/dev/null | head -n 20
  echo "--- state.txt"
  cat "$D/state.txt" 2>&1
  echo "--- guard.log"
  cat "$D/guard.log" 2>&1
  echo "--- boot_guard.log"
  cat "$D/boot_guard.log" 2>&1
  echo "--- boot hook files"
  ls -la /OAD/start-kilby.sh /usr/local/scripts/start-kilby.sh "$D/start-kilby-wrapper.sh" 2>&1
  echo "--- wrapper"
  cat "$D/start-kilby-wrapper.sh" 2>&1
  echo "--- /OAD/start-kilby.sh"
  cat /OAD/start-kilby.sh 2>&1 | head -n 30
  echo "===== END SNAP $1 ====="
}

snap T0_before_relaunch
if [ -n "$NODE" ] && [ -f "$D/cachecheck_upload.js" ]; then
  "$NODE" "$D/cachecheck_upload.js" t0 >/dev/null 2>&1
fi

# Wait for YouTube to be relaunched by server.js auto-restore (probe finished).
i=0
seen=0
while [ $i -lt 45 ]; do
  for p in /proc/[0-9]*; do
    c=$(tr '\0' ' ' < "$p/cmdline" 2>/dev/null)
    case "$c" in
      */opt/youtube/bin/youtube*) seen=1; break ;;
    esac
  done
  [ "$seen" = "1" ] && break
  sleep 1
  i=$((i+1))
done
echo "youtube seen=$seen after ${i}s wait" >> "$OUT"
if [ "$seen" = "1" ]; then
  sleep 22
  snap T1_after_youtube_run
fi

cp "$TARGET" "$D/cachecheck_target.bin" 2>&1
chmod 644 "$D/cachecheck_target.bin" 2>&1
for f in /var/local/youtube/.starboard.*.storage; do
  [ -f "$f" ] || continue
  sz=$(ls -ln "$f" | awk '{print $5}')
  if [ "$sz" -gt 0 ] 2>/dev/null; then cp "$f" "$D/cachecheck_storage.bin" 2>&1; fi
done
chmod 644 "$D/cachecheck_storage.bin" 2>/dev/null
ls -la "$D/cachecheck_storage.bin" 2>&1
echo "cachecheck done $(date)" >> "$OUT"
chmod 644 "$OUT" 2>/dev/null
echo done > "$D/cachecheck.done"
chmod 644 "$D/cachecheck.done" 2>/dev/null
if [ -n "$NODE" ] && [ -f "$D/cachecheck_upload.js" ]; then
  "$NODE" "$D/cachecheck_upload.js" final >/dev/null 2>&1
fi
