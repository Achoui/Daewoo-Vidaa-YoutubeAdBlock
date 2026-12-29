// Tiny LAN probe server for TV Browser bridge probes. Runs under node.exe so the
// existing inbound firewall rule (vidaa-node-tcp80-443) permits TV access.
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const url = require('url');

const ROOT = __dirname;
const REPORTS = path.join(ROOT, 'reports.jsonl');
const PORT = 8799;
let currentProbe = null;
let restoredProbe = false;
let probeSafetyTimer = null;

function log(s) { console.log(new Date().toTimeString().slice(0, 8) + ' ' + s); }

function doRestoreOnce(reason) {
  if (restoredProbe) return;
  restoredProbe = true;
  if (probeSafetyTimer) { clearTimeout(probeSafetyTimer); probeSafetyTimer = null; }
  log('AUTO-RESTORE trigger: ' + reason);
  setTimeout(restoreYouTube, 150);
}

function restoreYouTube() {
  try {
    const body = JSON.stringify({});
    const req2 = http.request({
      host: '192.168.1.132', port: 8000, path: '/api/youtube', method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body) }
    }, function (r2) {
      let t = '';
      r2.on('data', function (c) { t += c; });
      r2.on('end', function () { log('AUTO-RESTORE youtube -> ' + r2.statusCode + ' ' + t.slice(0, 200)); });
    });
    req2.on('error', function (e) { log('AUTO-RESTORE err ' + e.message); });
    req2.setTimeout(5000, function () { req2.destroy(); });
    req2.write(body);
    req2.end();
  } catch (e) { log('AUTO-RESTORE exc ' + e.message); }
}

const server = http.createServer(function (req, res) {
  const u = url.parse(req.url);
  const chunks = [];
  req.on('data', function (c) { chunks.push(c); if (Buffer.concat(chunks).length > 8 * 1024 * 1024) req.destroy(); });
  req.on('end', function () {
    const raw = Buffer.concat(chunks);
    if (req.method === 'POST' && (u.pathname === '/report' || u.pathname === '/log' || u.pathname === '/result')) {
      const rec = { t: Date.now() / 1000, ip: (req.socket.remoteAddress || '').replace(/^::ffff:/, ''), path: req.url, bytes: raw.length, body: raw.toString('utf8') };
      try { fs.appendFileSync(REPORTS, JSON.stringify(rec) + '\n'); } catch (e) {}
      log('REPORT ' + rec.ip + ' ' + raw.length + ' bytes');
      let parsed = null;
      try { parsed = JSON.parse(raw.toString('utf8')); } catch (e) {}
      if (parsed && typeof parsed.probe === 'string' && parsed.probe.indexOf('probe') === 0) {
        if (parsed.probe !== currentProbe) {
          currentProbe = parsed.probe;
          restoredProbe = false;
          if (probeSafetyTimer) { clearTimeout(probeSafetyTimer); probeSafetyTimer = null; }
          const timeoutMs = parsed.probe.indexOf('probe39-') === 0 ? 95000
            : parsed.probe.indexOf('probe3') === 0 ? 22000 : 12000;
          probeSafetyTimer = setTimeout(function () {
            log('PROBE safety timeout - restoring YouTube');
            doRestoreOnce('safety-timeout');
          }, timeoutMs);
        }
        log('PROBE ' + parsed.probe + ' finished=' + parsed.finished + ' tag=' + parsed.finishTag);
        if (parsed.finished === true) doRestoreOnce('page-finished:' + parsed.finishTag);
      }
      res.writeHead(200, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
      res.end('{"ok":true}');
      return;
    }
    if (req.method === 'POST' && u.pathname === '/upload') {
      const name = String((url.parse(req.url, true).query || {}).name || '').replace(/[^A-Za-z0-9._-]/g, '_');
      if (!name) { res.writeHead(400); res.end('bad name'); return; }
      const updir = path.join(ROOT, 'up');
      try { fs.mkdirSync(updir, { recursive: true }); } catch (e) {}
      const dest = path.join(updir, name);
      const tmp = dest + '.part';
      try { fs.writeFileSync(tmp, raw); fs.renameSync(tmp, dest); } catch (e) { res.writeHead(500); res.end(String(e)); return; }
      log('UPLOAD ' + name + ' ' + raw.length + ' bytes from ' + (req.socket.remoteAddress || ''));
      res.writeHead(200, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
      res.end('{"ok":true,"bytes":' + raw.length + '}');
      return;
    }
    if (req.method === 'GET' && u.pathname === '/ping') {
      res.writeHead(200, { 'Content-Type': 'text/plain', 'Access-Control-Allow-Origin': '*' });
      res.end('pong');
      return;
    }
    let rel = decodeURIComponent(u.pathname || '/');
    if (rel === '/') rel = '/index.html';
    const fp = path.resolve(ROOT, '.' + rel);
    if (fp.indexOf(ROOT + path.sep) !== 0 || !fs.existsSync(fp) || !fs.statSync(fp).isFile()) {
      res.writeHead(404, { 'Content-Type': 'text/plain' });
      res.end('not found');
      return;
    }
    const ext = path.extname(fp).toLowerCase();
    const ct = ext === '.html' ? 'text/html; charset=utf-8' : ext === '.js' ? 'application/javascript; charset=utf-8' : ext === '.json' ? 'application/json; charset=utf-8' : 'text/plain; charset=utf-8';
    res.writeHead(200, { 'Content-Type': ct, 'Cache-Control': 'no-store, no-cache, must-revalidate, max-age=0', 'Access-Control-Allow-Origin': '*' });
    fs.createReadStream(fp).pipe(res);
  });
});
server.listen(PORT, '0.0.0.0', function () { log('listening 0.0.0.0:' + PORT + ' root=' + ROOT); });
