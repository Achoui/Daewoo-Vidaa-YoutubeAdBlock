'use strict';
/*
 * ytadblock guard v3 for Cobalt's SimpleCache (native YouTube TV app, appId 3).
 *
 * Runs as root at boot (via /OAD/start-kilby.sh hook) and from a light idle
 * watcher when YouTube is not running. The TV's phoenix Node 20 crashes with
 * SIGBUS in brotli compression, so the guard only decompresses (brotli/gzip/
 * deflate) and never compresses. Every cached Kabuki m=base bundle is rewritten
 * to a plain (uncompressed) response body with the current hook prepended:
 *   - content-encoding header removed, content-length updated
 *   - raw HTTP header block kept at the same size with an inert filler header
 *     (stream0 resized only when a filler cannot express the difference)
 *   - CRC32 and EOF records rebuilt, key/SHA-256(key)/flags preserved
 *   - file rewritten in place (owner/mode preserved); missing target recreated
 *     as 321:321 0600 from backup/<name>.orig
 * Entries already carrying the current hook prefix are left untouched. Entries
 * carrying an older hook are rebuilt from backup/<name>.orig. state.txt records
 * "<sha256> <name>" for every active base entry so the watcher can detect
 * reverted, missing or re-fetched bundles. Indexes are cleared only when
 * something changed.
 *
 * Only touches the cache when no /opt/youtube/bin/youtube process is running.
 * Test overrides: YTADBLOCK_DIR, YTADBLOCK_CACHE, YTADBLOCK_FORCE=1,
 * YTADBLOCK_NO_LOCK=1, YTADBLOCK_NO_CHOWN=1.
 */
var fs = require('fs');
var path = require('path');
var zlib = require('zlib');
var crypto = require('crypto');

var GUARD_VERSION = 3;
var D = process.env.YTADBLOCK_DIR || '/APPS/.ytadblock';
var CACHE = process.env.YTADBLOCK_CACHE || '/var/local/youtube/.cache/cobalt';
var UNCOMP = path.join(CACHE, 'uncompiled_js');
var HOOK_PATH = path.join(D, 'hook.js');
var BACKUP_DIR = path.join(D, 'backup');
var LOG_FILE = path.join(D, 'guard.log');
var STATE_FILE = path.join(D, 'state.txt');
var TARGET_NAME = '07a4c24d3c7bbe00_0';
var TARGET_UID = 321;
var TARGET_GID = 321;
var LOCK_FILE = '/var/run/ytadblock_guard.lock';

var MAGIC_INITIAL = 0xfcfb6d1ba7725c30n;
var MAGIC_FINAL = 0xf4fa6f45970d41d8n;
var FLAG_HAS_CRC32 = 1;
var MARKER = '__ytadblockInstalled';
var MAX_LOG = 400 * 1024;

var HTTP_PREFIX = Buffer.from('HTTP/1.1 ', 'latin1');
var ZERO = Buffer.from([0]);
var LF = Buffer.from('\n', 'latin1');

var crcTable = (function () {
  var t = new Uint32Array(256);
  for (var n = 0; n < 256; n++) {
    var c = n;
    for (var k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(buf) {
  var c = 0xffffffff;
  for (var i = 0; i < buf.length; i++) c = crcTable[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function errMsg(e) {
  return String(e && e.message ? e.message : e);
}

function log(msg) {
  var line = new Date().toISOString() + ' ' + msg + '\n';
  try {
    try {
      var st = fs.statSync(LOG_FILE);
      if (st.size > MAX_LOG) fs.writeFileSync(LOG_FILE, '');
    } catch (e) {}
    fs.appendFileSync(LOG_FILE, line);
  } catch (e) {}
}

function sha256(buf) {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

function startsWithBuf(buf, prefix) {
  return buf.length >= prefix.length && buf.subarray(0, prefix.length).equals(prefix);
}

// ---------------------------------------------------------------------------
// SimpleCache entry parser / builder
// ---------------------------------------------------------------------------

function parseEntry(data) {
  if (data.length < 24 + 48 + 32) throw new Error('entry too small');
  if (data.readBigUInt64LE(0) !== MAGIC_INITIAL) throw new Error('bad initial magic');
  if (data.readUInt32LE(8) !== 5) throw new Error('unsupported version ' + data.readUInt32LE(8));
  var keyLen = data.readUInt32LE(12);
  var keyHash = data.readUInt32LE(16);
  if (data.readUInt32LE(20) !== 0) throw new Error('nonzero header padding');
  if (24 + keyLen + 72 > data.length) throw new Error('key length out of range');
  var eof0Off = data.length - 24;
  if (data.readBigUInt64LE(eof0Off) !== MAGIC_FINAL) throw new Error('bad eof0 magic');
  var flags0 = data.readUInt32LE(eof0Off + 8);
  var crc0 = data.readUInt32LE(eof0Off + 12);
  var s0size = data.readUInt32LE(eof0Off + 16);
  if (data.readUInt32LE(eof0Off + 20) !== 0) throw new Error('nonzero eof0 padding');
  if (s0size <= 0 || eof0Off - 32 - s0size < 24 + keyLen + 24) throw new Error('invalid s0 size');
  var shaOff = eof0Off - 32;
  var s0Off = shaOff - s0size;
  var eof1Off = s0Off - 24;
  var key = data.subarray(24, 24 + keyLen);
  var body = data.subarray(24 + keyLen, eof1Off);
  if (data.readBigUInt64LE(eof1Off) !== MAGIC_FINAL) throw new Error('bad eof1 magic');
  var flags1 = data.readUInt32LE(eof1Off + 8);
  var crc1 = data.readUInt32LE(eof1Off + 12);
  var eof1Size = data.readUInt32LE(eof1Off + 16);
  if (data.readUInt32LE(eof1Off + 20) !== 0) throw new Error('nonzero eof1 padding');
  var s0 = data.subarray(s0Off, shaOff);
  var sha = data.subarray(shaOff, eof0Off);
  if (crypto.createHash('sha256').update(key).digest().compare(sha) !== 0) throw new Error('SHA-256(key) mismatch');
  if ((flags0 & FLAG_HAS_CRC32) && crc32(s0) !== crc0) throw new Error('stream0 CRC32 mismatch');
  if ((flags1 & FLAG_HAS_CRC32) && crc32(body) !== crc1) throw new Error('stream1 CRC32 mismatch');
  if (eof1Size !== body.length) throw new Error('eof1 stream_size mismatch');
  return {
    key: key, keyText: key.toString('utf8'), body: body, s0: s0, sha: sha,
    keyHash: keyHash, flags0: flags0, flags1: flags1, eof1Size: eof1Size
  };
}

function locateRawHeader(s0) {
  var pos = 0;
  while (true) {
    var idx = s0.indexOf(HTTP_PREFIX, pos);
    if (idx < 0) break;
    if (idx >= 4) {
      var rlen = s0.readUInt32LE(idx - 4);
      if (rlen > 0 && rlen <= s0.length - idx &&
          s0[idx + rlen - 2] === 0 && s0[idx + rlen - 1] === 0) {
        return { rawlenOff: idx - 4, hdrOff: idx, rawlen: rlen };
      }
    }
    pos = idx + 1;
  }
  throw new Error('raw HTTP header block not found in stream0');
}

function splitHeaderLines(hdr) {
  if (hdr.length < 2 || hdr[hdr.length - 1] !== 0 || hdr[hdr.length - 2] !== 0) {
    throw new Error('raw header block does not end with double NUL');
  }
  var end = hdr.length - 2;
  var lines = [];
  var start = 0;
  for (var i = 0; i < end; i++) {
    if (hdr[i] === 0) {
      lines.push(hdr.subarray(start, i));
      start = i + 1;
    }
  }
  lines.push(hdr.subarray(start, end));
  return lines;
}

function joinHeaderLines(lines) {
  var parts = [];
  for (var i = 0; i < lines.length; i++) {
    if (i > 0) parts.push(ZERO);
    parts.push(lines[i]);
  }
  parts.push(ZERO);
  parts.push(ZERO);
  return Buffer.concat(parts);
}

function headerValue(lines, name) {
  var prefix = name.toLowerCase() + ':';
  var found = { idx: -1, value: '' };
  for (var i = 0; i < lines.length; i++) {
    var s = lines[i].toString('latin1');
    if (s.length >= prefix.length && s.slice(0, prefix.length).toLowerCase() === prefix) {
      if (found.idx >= 0) throw new Error('duplicate header ' + name);
      found = { idx: i, value: s.slice(prefix.length) };
    }
  }
  return found;
}

function headerLinesOfEntry(entry) {
  var loc = locateRawHeader(entry.s0);
  return splitHeaderLines(entry.s0.subarray(loc.hdrOff, loc.hdrOff + loc.rawlen));
}

function encodingOf(entry) {
  var hv = headerValue(headerLinesOfEntry(entry), 'content-encoding');
  return hv.idx >= 0 ? hv.value.trim().toLowerCase() : '';
}

function contentLengthOf(entry) {
  var hv = headerValue(headerLinesOfEntry(entry), 'content-length');
  if (hv.idx < 0) return -1;
  var s = hv.value.trim();
  if (!/^[0-9]+$/.test(s)) return -1;
  return parseInt(s, 10);
}

function makeFillerLine(totalWithNul) {
  if (totalWithNul >= 7) return Buffer.from('x-yta:' + '0'.repeat(totalWithNul - 7), 'latin1');
  if (totalWithNul >= 3) return Buffer.from('x:' + '0'.repeat(totalWithNul - 3), 'latin1');
  throw new Error('cannot build filler header line of ' + totalWithNul + ' bytes');
}

function rewriteHeadersForPlainBody(s0, oldBodyLen, newBodyLen) {
  if (s0.length < 8) throw new Error('stream0 too small');
  var pickleSize = s0.readUInt32LE(0);
  if (pickleSize !== s0.length - 4) throw new Error('stream0 pickle prefix does not match size');
  var loc = locateRawHeader(s0);
  var rawlenOff = loc.rawlenOff, hdrOff = loc.hdrOff, rawlen = loc.rawlen;
  var hdr = s0.subarray(hdrOff, hdrOff + rawlen);
  var lines = splitHeaderLines(hdr);

  var cl = headerValue(lines, 'content-length');
  if (cl.idx < 0) throw new Error('content-length header missing');
  var clStr = cl.value.trim();
  if (!/^[0-9]+$/.test(clStr)) throw new Error('non-numeric content-length header');
  if (parseInt(clStr, 10) !== oldBodyLen) {
    throw new Error('content-length header ' + parseInt(clStr, 10) + ' != body length ' + oldBodyLen);
  }
  var enc = headerValue(lines, 'content-encoding');

  var oldClStr = String(oldBodyLen);
  var newClStr = String(newBodyLen);
  var delta = newClStr.length - oldClStr.length;

  var newLines = lines.slice();
  newLines[cl.idx] = Buffer.from('content-length:' + newClStr, 'latin1');
  var removedWithNul = 0;
  var removedAt = -1;
  if (enc.idx >= 0) {
    removedAt = enc.idx;
    removedWithNul = lines[enc.idx].length + 1;
    newLines.splice(enc.idx, 1);
  }
  var freed = removedWithNul - delta;
  var newHdr;
  var newS0;
  if (freed === 0) {
    newHdr = joinHeaderLines(newLines);
    if (newHdr.length !== rawlen) throw new Error('header join length mismatch');
    newS0 = Buffer.concat([s0.subarray(0, hdrOff), newHdr, s0.subarray(hdrOff + rawlen)]);
  } else if (freed >= 3) {
    var filler = makeFillerLine(freed);
    var insertAt = removedAt >= 0 ? removedAt : newLines.length;
    newLines.splice(insertAt, 0, filler);
    newHdr = joinHeaderLines(newLines);
    if (newHdr.length !== rawlen) {
      throw new Error('header filler length mismatch: ' + newHdr.length + ' != ' + rawlen);
    }
    newS0 = Buffer.concat([s0.subarray(0, hdrOff), newHdr, s0.subarray(hdrOff + rawlen)]);
  } else {
    // Header grew (delta > 0) or freed is 1..2 (not expressible as an inert
    // header line): resize stream0 and update rawlen + pickle size.
    newHdr = joinHeaderLines(newLines);
    var before = s0.subarray(0, rawlenOff);
    var after = s0.subarray(hdrOff + rawlen);
    var rawlenBuf = Buffer.alloc(4);
    rawlenBuf.writeUInt32LE(newHdr.length, 0);
    newS0 = Buffer.concat([before, rawlenBuf, newHdr, after]);
    newS0.writeUInt32LE(newS0.length - 4, 0);
  }

  var expectedDelta = 0;
  if (freed < 0 || (freed > 0 && freed < 3)) expectedDelta = -freed;
  if (newS0.length !== s0.length + expectedDelta) {
    throw new Error('unexpected stream0 size change');
  }
  if (newS0.readUInt32LE(rawlenOff) !== newHdr.length) throw new Error('rewritten raw header length mismatch');
  if (!newS0.subarray(hdrOff, hdrOff + newHdr.length).equals(newHdr)) throw new Error('rewritten raw header mismatch');
  var checkLines = splitHeaderLines(newHdr);
  if (headerValue(checkLines, 'content-encoding').idx >= 0) throw new Error('content-encoding still present after rewrite');
  var cl2 = headerValue(checkLines, 'content-length');
  if (cl2.idx < 0 || parseInt(cl2.value.trim(), 10) !== newBodyLen) throw new Error('content-length mismatch after rewrite');
  if (newS0.readUInt32LE(0) !== newS0.length - 4) throw new Error('pickle size mismatch after rewrite');
  return newS0;
}

function makeEof(flags, crc, size) {
  var b = Buffer.alloc(24);
  b.writeBigUInt64LE(MAGIC_FINAL, 0);
  b.writeUInt32LE(flags >>> 0, 8);
  b.writeUInt32LE(crc >>> 0, 12);
  b.writeUInt32LE(size >>> 0, 16);
  b.writeUInt32LE(0, 20);
  return b;
}

function patchEntryBodyPlain(rawData, entry, newBody) {
  var newS0 = rewriteHeadersForPlainBody(entry.s0, entry.body.length, newBody.length);
  var crc0 = crc32(newS0);
  var crc1 = crc32(newBody);
  var parts = [
    rawData.subarray(0, 24 + entry.key.length),
    newBody,
    makeEof(entry.flags1, crc1, newBody.length),
    newS0,
    entry.sha,
    makeEof(entry.flags0, crc0, newS0.length)
  ];
  var buf = Buffer.concat(parts);
  var check = parseEntry(buf);
  if (!check.body.equals(newBody)) throw new Error('plain patch body self-check failed');
  if (!check.s0.equals(newS0)) throw new Error('plain patch s0 self-check failed');
  if (check.keyText !== entry.keyText) throw new Error('plain patch key mismatch');
  if (encodingOf(check) !== '') throw new Error('plain patch left content-encoding header');
  if (contentLengthOf(check) !== newBody.length) throw new Error('plain patch content-length self-check failed');
  return {
    raw: buf, entry: check,
    s0Before: entry.s0.length, s0After: check.s0.length,
    bodyBefore: entry.body.length, bodyAfter: check.body.length
  };
}

function decodeEntryBody(entry) {
  var enc = encodingOf(entry);
  if (enc === '' || enc === 'identity') return entry.body;
  if (enc === 'br') return zlib.brotliDecompressSync(entry.body);
  if (enc === 'gzip' || enc === 'x-gzip') return zlib.gunzipSync(entry.body);
  if (enc === 'deflate') {
    try {
      return zlib.inflateSync(entry.body);
    } catch (e) {
      return zlib.inflateRawSync(entry.body);
    }
  }
  throw new Error('unsupported content-encoding ' + enc);
}

// ---------------------------------------------------------------------------
// Filesystem, backup, lock
// ---------------------------------------------------------------------------

function writeInPlace(file, data) {
  var fd = fs.openSync(file, 'r+');
  try {
    fs.ftruncateSync(fd, 0);
    var off = 0;
    while (off < data.length) {
      var n = fs.writeSync(fd, data, off, data.length - off, off);
      if (n <= 0) throw new Error('short write');
      off += n;
    }
    fs.fsyncSync(fd);
  } finally {
    try { fs.closeSync(fd); } catch (e) {}
  }
}

function writeNewTarget(file, data) {
  var fd = fs.openSync(file, 'wx', 0o600);
  try {
    var off = 0;
    while (off < data.length) {
      var n = fs.writeSync(fd, data, off, data.length - off, off);
      if (n <= 0) throw new Error('short write');
      off += n;
    }
    fs.fsyncSync(fd);
  } finally {
    try { fs.closeSync(fd); } catch (e) {}
  }
  if (process.env.YTADBLOCK_NO_CHOWN !== '1') {
    try {
      fs.chownSync(file, TARGET_UID, TARGET_GID);
    } catch (e) {
      log('WARN chown restored target failed: ' + e.message);
    }
  }
  try { fs.chmodSync(file, 0o600); } catch (e) {}
}

function writeInPlaceRollback(file, oldRaw, newRaw) {
  try {
    writeInPlace(file, newRaw);
  } catch (e) {
    try { writeInPlace(file, oldRaw); } catch (e2) {}
    throw e;
  }
}

function backupPath(name) {
  return path.join(BACKUP_DIR, name + '.orig');
}

function readBackup(name) {
  var bp = backupPath(name);
  var raw;
  try {
    raw = fs.readFileSync(bp);
  } catch (e) {
    return { err: 'backup missing (' + bp + '): ' + e.message };
  }
  var entry;
  try {
    entry = parseEntry(raw);
  } catch (e) {
    return { err: 'backup invalid (' + bp + '): ' + e.message };
  }
  var decoded;
  try {
    decoded = decodeEntryBody(entry);
  } catch (e) {
    return { err: 'backup decode failed (' + bp + '): ' + e.message };
  }
  return { raw: raw, entry: entry, decoded: decoded, path: bp };
}

function saveBackup(name, raw, decoded) {
  var bp = backupPath(name);
  try {
    fs.mkdirSync(BACKUP_DIR, { recursive: true });
  } catch (e) {
    log('WARN backup mkdir failed ' + name + ' ' + e.message);
    return bp;
  }
  var keep = false;
  if (fs.existsSync(bp)) {
    var old = readBackup(name);
    if (!old.err && old.decoded.equals(decoded)) keep = true;
  }
  if (!keep) {
    try {
      fs.writeFileSync(bp, raw);
      try { fs.chmodSync(bp, 0o600); } catch (e) {}
    } catch (e) {
      log('WARN backup write failed ' + name + ' ' + e.message);
    }
  }
  return bp;
}

function isBaseKey(key) {
  return key.indexOf('/https://www.youtube.com/s/_/kabuki/_/js/') > 0 &&
    key.indexOf('/k=kabuki.base') > 0 &&
    /\/m=base(?:$|[&,])/.test(key);
}

function youtubeRunning() {
  if (process.env.YTADBLOCK_FORCE === '1') return false;
  try {
    var pids = fs.readdirSync('/proc');
    for (var i = 0; i < pids.length; i++) {
      if (!/^[0-9]+$/.test(pids[i])) continue;
      try {
        var cmd = fs.readFileSync('/proc/' + pids[i] + '/cmdline', 'utf8').replace(/\0/g, ' ');
        if (cmd.indexOf('/opt/youtube/bin/youtube') >= 0) return pids[i];
      } catch (e) {}
    }
  } catch (e) {}
  return false;
}

function getLock() {
  if (process.env.YTADBLOCK_NO_LOCK === '1') return true;
  try {
    var fd = fs.openSync(LOCK_FILE, 'wx');
    fs.writeSync(fd, String(process.pid) + '\n' + Date.now() + '\n');
    fs.closeSync(fd);
    return true;
  } catch (e) {
    try {
      var txt = fs.readFileSync(LOCK_FILE, 'utf8').split('\n');
      var pid = parseInt(txt[0], 10);
      var alive = false;
      if (pid > 0) { try { process.kill(pid, 0); alive = true; } catch (ee) {} }
      if (!alive) {
        fs.unlinkSync(LOCK_FILE);
        return getLock();
      }
    } catch (ee2) {}
    return false;
  }
}

function releaseLock() {
  if (process.env.YTADBLOCK_NO_LOCK === '1') return;
  try { fs.unlinkSync(LOCK_FILE); } catch (e) {}
}

function readEntryKey(file) {
  try {
    var fd = fs.openSync(file, 'r');
    var h = Buffer.alloc(24);
    try {
      var n = fs.readSync(fd, h, 0, 24, 0);
      if (n !== 24) return null;
      if (h.readBigUInt64LE(0) !== MAGIC_INITIAL) return null;
      if (h.readUInt32LE(8) !== 5) return null;
      var keyLen = h.readUInt32LE(12);
      if (keyLen <= 0 || keyLen > 4096) return null;
      var kb = Buffer.alloc(keyLen);
      var n2 = fs.readSync(fd, kb, 0, keyLen, 24);
      if (n2 !== keyLen) return null;
      return kb.toString('utf8');
    } finally {
      try { fs.closeSync(fd); } catch (e) {}
    }
  } catch (e) {
    return null;
  }
}

function clearIndexes(why) {
  var removed = [];
  function rm(p) {
    try {
      fs.rmSync(p, { recursive: true, force: true });
      removed.push(path.basename(p));
    } catch (e) { log('ERROR rm ' + p + ' failed ' + e.message); }
  }
  rm(path.join(CACHE, 'compiled_js'));
  rm(path.join(UNCOMP, 'index'));
  rm(path.join(UNCOMP, 'index-dir'));
  log('cache cleared (' + why + '): ' + removed.join(','));
}

function writeStateFile(result) {
  var names = Object.keys(result.state).sort();
  var lines = [];
  for (var i = 0; i < names.length; i++) lines.push(result.state[names[i]] + ' ' + names[i]);
  var text = lines.join('\n') + (lines.length ? '\n' : '');
  try {
    var old = '';
    try { old = fs.readFileSync(STATE_FILE, 'utf8'); } catch (e) {}
    if (old !== text) {
      var tmp = STATE_FILE + '.tmp';
      fs.writeFileSync(tmp, text);
      try { fs.chmodSync(tmp, 0o644); } catch (e) {}
      fs.renameSync(tmp, STATE_FILE);
    }
  } catch (e) {
    result.warnings.push('state.txt write failed: ' + e.message);
    log('WARN state.txt write failed ' + e.message);
  }
  return names;
}

// ---------------------------------------------------------------------------
// Core patching
// ---------------------------------------------------------------------------

function processBaseEntry(name, file, keyText, raw, result, ctx) {
  var entry = parseEntry(raw);
  if (entry.keyText !== keyText) throw new Error('key mismatch between header read and parsed entry');
  var decoded = decodeEntryBody(entry);
  var enc = encodingOf(entry);
  var beforeSha = sha256(raw);

  if (startsWithBuf(decoded, ctx.hookPrefix)) {
    if (contentLengthOf(entry) !== entry.body.length) throw new Error('content-length mismatch');
    result.state[name] = beforeSha;
    result.skipped.push(name + ' (current)');
    return;
  }

  var srcEntry = entry;
  var srcEnc = enc || 'identity';
  var srcLabel = '';
  var nextJs;
  var patched;
  var how;

  if (decoded.indexOf(ctx.marker) >= 0) {
    var bk = readBackup(name);
    if (bk.err) throw new Error('old hook present but ' + bk.err);
    if (bk.entry.keyText !== keyText) throw new Error('old hook present and backup key mismatch');
    if (bk.decoded.indexOf(ctx.marker) >= 0) throw new Error('backup contains hook marker; refusing');
    nextJs = Buffer.concat([ctx.hookPrefix, bk.decoded]);
    patched = patchEntryBodyPlain(bk.raw, bk.entry, nextJs);
    srcLabel = ' from=' + bk.path;
    how = 'upgraded';
  } else {
    saveBackup(name, raw, decoded);
    nextJs = Buffer.concat([ctx.hookPrefix, decoded]);
    patched = patchEntryBodyPlain(raw, entry, nextJs);
    how = 'patched';
  }

  writeInPlaceRollback(file, raw, patched.raw);

  var after = fs.readFileSync(file);
  var afterEntry = parseEntry(after);
  if (!afterEntry.body.equals(nextJs)) throw new Error('post-write body mismatch');
  if (encodingOf(afterEntry) !== '') throw new Error('post-write content-encoding still present');
  if (afterEntry.keyText !== keyText) throw new Error('post-write key mismatch');
  if (contentLengthOf(afterEntry) !== afterEntry.body.length) throw new Error('post-write content-length mismatch');
  var afterSha = sha256(after);
  result.state[name] = afterSha;
  result.changed.push(name + ' (' + how + ')');
  log(how + ' ' + name + ' srcEnc=' + srcEnc + ' body=' + srcEntry.body.length + '->' + afterEntry.body.length +
    ' s0=' + patched.s0Before + '->' + patched.s0After + ' sha=' + afterSha.slice(0, 16) + srcLabel);
}

function repairTargetFromBackup(result, ctx) {
  var targetPath = path.join(UNCOMP, TARGET_NAME);
  var existed = fs.existsSync(targetPath);
  var reason = existed ? 'missing/invalid entry' : 'missing';
  var bk = readBackup(TARGET_NAME);
  if (bk.err) {
    var msg = 'target ' + TARGET_NAME + ' ' + reason + ' and ' + bk.err;
    result.warnings.push(msg);
    log('WARN ' + msg);
    return false;
  }
  if (!isBaseKey(bk.entry.keyText)) {
    var msg2 = 'target backup key is not a kabuki base key';
    result.warnings.push(msg2);
    log('WARN ' + msg2);
    return false;
  }
  if (bk.decoded.indexOf(ctx.marker) >= 0) {
    var msg3 = 'target backup contains hook marker; refusing';
    result.errors.push(msg3);
    log('ERROR ' + msg3);
    return false;
  }
  var nextJs = Buffer.concat([ctx.hookPrefix, bk.decoded]);
  var patched = patchEntryBodyPlain(bk.raw, bk.entry, nextJs);
  var oldRaw = null;
  if (existed) {
    try { oldRaw = fs.readFileSync(targetPath); } catch (e) {}
    if (oldRaw) writeInPlaceRollback(targetPath, oldRaw, patched.raw);
    else {
      try { fs.unlinkSync(targetPath); } catch (e) {}
      writeNewTarget(targetPath, patched.raw);
    }
  } else {
    writeNewTarget(targetPath, patched.raw);
  }
  var after = fs.readFileSync(targetPath);
  var afterEntry = parseEntry(after);
  if (!afterEntry.body.equals(nextJs)) throw new Error('recreated target body mismatch');
  if (encodingOf(afterEntry) !== '') throw new Error('recreated target still encoded');
  if (afterEntry.keyText !== bk.entry.keyText) throw new Error('recreated target key mismatch');
  var afterSha = sha256(after);
  result.state[TARGET_NAME] = afterSha;
  result.changed.push(TARGET_NAME + ' (recreated)');
  var info = '';
  try {
    var st = fs.statSync(targetPath);
    info = ' size=' + st.size + ' mode=' + (st.mode & 511).toString(8) + ' uid=' + st.uid + ' gid=' + st.gid;
  } catch (e) {}
  log('recreated ' + TARGET_NAME + ' (' + reason + ', ' + (existed ? 'in place' : 'new file') + ')' +
    ' body=' + bk.entry.body.length + '->' + afterEntry.body.length + ' s0=' + patched.s0Before + '->' + patched.s0After +
    ' sha=' + afterSha.slice(0, 16) + info + ' from=' + bk.path);
  return true;
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------

function main() {
  var result = {
    at: new Date().toISOString(), pid: process.pid, version: GUARD_VERSION,
    changed: [], skipped: [], current: [], warnings: [], errors: [], state: {}, ok: false
  };
  if (!getLock()) {
    log('another guard instance holds lock; skip');
    return 0;
  }
  try {
    var runPid = youtubeRunning();
    if (runPid) {
      log('skip: youtube running pid=' + runPid);
      return 0;
    }
    if (!fs.existsSync(UNCOMP)) throw new Error('uncompiled_js dir missing: ' + UNCOMP);

    var marker = Buffer.from(MARKER, 'ascii');
    var hookBytes;
    try {
      hookBytes = fs.readFileSync(HOOK_PATH);
    } catch (e) {
      throw new Error('hook.js missing: ' + e.message);
    }
    if (hookBytes.length === 0 || hookBytes.indexOf(marker) < 0) {
      throw new Error('hook.js missing adblock marker');
    }
    var hook = hookBytes;
    if (hook[hook.length - 1] !== 0x0a) hook = Buffer.concat([hook, LF]);
    var hookPrefix = Buffer.concat([hook, LF]);
    var ctx = { hookPrefix: hookPrefix, marker: marker, targetHandled: false };

    var names = fs.readdirSync(UNCOMP).sort();
    for (var i = 0; i < names.length; i++) {
      var name = names[i];
      if (name === 'index' || name === 'index-dir') continue;
      var file = path.join(UNCOMP, name);
      try {
        if (!fs.statSync(file).isFile()) continue;
      } catch (e) { continue; }
      var key = readEntryKey(file);
      if (!key || !isBaseKey(key)) continue;
      try {
        var raw = fs.readFileSync(file);
        processBaseEntry(name, file, key, raw, result, ctx);
        if (name === TARGET_NAME) ctx.targetHandled = true;
      } catch (err) {
        var em = errMsg(err);
        result.errors.push(name + ': ' + em);
        log('ERROR ' + name + ' ' + em);
      }
    }

    if (!ctx.targetHandled) {
      try {
        repairTargetFromBackup(result, ctx);
      } catch (err2) {
        var em2 = errMsg(err2);
        result.errors.push('target repair: ' + em2);
        log('ERROR target repair ' + em2);
      }
    }

    var currentNames = writeStateFile(result);
    result.current = currentNames;
    if (result.changed.length > 0) clearIndexes('changed ' + result.changed.length);
    result.ok = result.errors.length === 0;
    log('done v' + GUARD_VERSION + ' ok=' + result.ok + ' changed=' + result.changed.length +
      ' current=' + result.current.length + ' warnings=' + result.warnings.length +
      ' errors=' + result.errors.length);
    return result.ok ? 0 : 1;
  } catch (err) {
    var em3 = errMsg(err);
    result.errors.push(em3);
    log('FATAL v' + GUARD_VERSION + ' ' + em3);
    return 1;
  } finally {
    releaseLock();
  }
}

if (require.main === module) {
  process.exit(main());
}
module.exports = {
  parseEntry: parseEntry,
  isBaseKey: isBaseKey,
  rewriteHeadersForPlainBody: rewriteHeadersForPlainBody,
  patchEntryBodyPlain: patchEntryBodyPlain,
  decodeEntryBody: decodeEntryBody,
  encodingOf: encodingOf,
  contentLengthOf: contentLengthOf,
  version: GUARD_VERSION
};
