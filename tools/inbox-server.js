#!/usr/bin/env node
'use strict';
/*
 * 截图数据池 · 本地 API 服务器
 * ---------------------------------------------------------------------------
 * 静态站无法接收上传/跑 OCR，故本地用这个轻量服务器驱动全流程：
 *   GET  /                       → 重定向 index.html
 *   GET  /api/inbox              → 数据池总账 + 统计
 *   POST /api/inbox/upload       → 接收 {name, data(base64), site} 写入 uploads/
 *   POST /api/inbox/ocr          → 触发 tools/inbox-ocr.js 识别所有待处理图片
 *   POST /api/inbox/review       → 保存人工复核结果 {id, fields...} 并归档
 *   POST /api/inbox/link         → 保存批量复核 → linked.json + 只追加快照池
 *   GET  /api/inbox/manifest.json|linked.json|review.json → 直出数据文件（前端/静态同源）
 *   POST /api/inbox/review-run   → 次日复盘：按官方开奖判定 linked.json 三列预测
 *   GET  /api/inbox/image/:file  → 读取上传的图片（缩略图/复核对照）
 * 静态文件由同服务器托管（根目录 = 项目根），前端 fetch /api/... 同源。
 *
 * 线上（GitHub Pages / workbuddy.host）无此服务器：inbox.html 自动降级为
 * 只读模式，展示 api/inbox/manifest.json + stats.json 的归档结果。
 *
 * 用法：node tools/inbox-server.js [port]   （默认 8100）
 */
var http = require('http');
var fs = require('fs');
var path = require('path');
var cp = require('child_process');

var ROOT = path.join(__dirname, '..');
var PORT = parseInt(process.argv[2] || '8100', 10);
var INBOX = path.join(ROOT, 'api', 'inbox');
var UPLOADS = path.join(INBOX, 'uploads');
var RECOG = path.join(INBOX, 'recognized');
var ARCHIVE = path.join(INBOX, 'archive');
var MANIFEST = path.join(INBOX, 'manifest.json');
var STATS = path.join(INBOX, 'stats.json');
var SNAPSHOT = path.join(ROOT, 'api', 'snapshot.json');
var LINKED = path.join(INBOX, 'linked.json');
var REVIEW = path.join(INBOX, 'review.json');
var SNAPSHOTS = path.join(INBOX, 'snapshots');

function ensureDirs() {
  ['uploads', 'recognized', 'archive', 'review', 'snapshots'].forEach(function (d) {
    var p = path.join(INBOX, d);
    if (!fs.existsSync(p)) fs.mkdirSync(p);
  });
}
function readJSON(f, def) { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch (e) { return def; } }
function writeJSON(f, obj) { fs.writeFileSync(f, JSON.stringify(obj, null, 2), 'utf8'); }
function send(res, code, body, type) {
  res.writeHead(code, { 'Content-Type': type || 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(typeof body === 'string' ? body : JSON.stringify(body));
}
function readBody(req) {
  return new Promise(function (resolve, reject) {
    var chunks = [], n = 0;
    req.on('data', function (c) { chunks.push(c); n += c.length; if (n > 30 * 1024 * 1024) { reject(new Error('请求过大')); req.destroy(); } });
    req.on('end', function () { try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8'))); } catch (e) { reject(e); } });
    req.on('error', reject);
  });
}

var MIME = { '.html': 'text/html; charset=utf-8', '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.svg': 'image/svg+xml', '.ico': 'image/x-icon' };

/* 仅放行站点公开资源；.git / .workbuddy / tools / api/cache / 数据池内部文件一律不可直取 */
function staticFile(req, res, urlPath) {
  var rel = decodeURIComponent(urlPath.split('?')[0]);
  if (rel === '/' || rel === '') rel = '/index.html';
  var norm = path.normalize(rel).replace(/^[\/\\]+/, '');
  var parts = norm.split(/[\/\\]/);
  var first = parts[0] || '';
  var noServe = first.charAt(0) === '.' || first === 'tools' || first === 'docs' ||
    (first === 'api' && (parts[1] === 'cache' ||
      (parts[1] === 'inbox' && ['uploads', 'recognized', 'archive', 'review', 'snapshots', 'manifest.json'].indexOf(parts[2]) > -1)));
  if (noServe || parts.indexOf('..') > -1) return send(res, 403, { error: 'forbidden' });
  var file = path.join(ROOT, norm);
  if (file.indexOf(ROOT + path.sep) !== 0) return send(res, 403, { error: 'forbidden' });
  if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) return send(res, 404, { error: 'not found' });
  var ext = path.extname(file).toLowerCase();
  res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream' });
  fs.createReadStream(file).pipe(res);
}

/* ------------------------------- API ------------------------------------ */
async function handleApi(req, res, urlPath) {
  var parts = urlPath.split('?')[0].split('/').filter(Boolean);
  // /api/inbox/...
  if (parts[0] !== 'api' || parts[1] !== 'inbox') return send(res, 404, { error: 'unknown api' });
  var action = parts[2] || '';

  if (action === '' && req.method === 'GET') {
    return send(res, 200, {
      manifest: readJSON(MANIFEST, { version: 1, items: [] }),
      stats: readJSON(STATS, { total: 0 }),
      serverMode: true
    });
  }

  /* 前端与静态托管共用这些 URL；本地模式下必须直出，不能落到 404 */
  var JSON_FILES = { 'stats.json': STATS, 'manifest.json': MANIFEST, 'linked.json': LINKED,
    'review.json': REVIEW, 'snapshot.json': SNAPSHOT };
  if (JSON_FILES[action] && req.method === 'GET') {
    var jf = JSON_FILES[action];
    if (!fs.existsSync(jf)) return send(res, 200, action === 'stats.json' ? { total: 0 } : (action === 'manifest.json' ? { version: 1, items: [] } : {}));
    res.writeHead(200, { 'Content-Type': MIME['.json'] });
    fs.createReadStream(jf).pipe(res);
    return;
  }

  /* 批量复核保存：写 linked.json + 只追加快照池，再重算统计 */
  if (action === 'link' && req.method === 'POST') {
    var lb;
    try { lb = await readBody(req); } catch (e) { return send(res, 400, { error: 'bad json' }); }
    try {
      fs.writeFileSync(path.join(require('os').tmpdir(), 'jx-inbox-link-input.json'), JSON.stringify(lb), 'utf8');
      var lout = cp.execFileSync('node', [path.join(__dirname, 'inbox-link.js')],
        { encoding: 'utf8', timeout: 60000, maxBuffer: 8 * 1024 * 1024 });
      return send(res, 200, { ok: true, output: lout, linked: readJSON(LINKED, {}) });
    } catch (e) { return send(res, 500, { ok: false, error: (e.stderr || e.message || '').slice(0, 800) }); }
  }

  /* 次日复盘：按官方开奖判定 linked.json 三列预测，写 review.json（不碰官方复盘文件） */
  if (action === 'review-run' && req.method === 'POST') {
    try {
      var rout = cp.execFileSync('node', [path.join(__dirname, 'inbox-review.js')],
        { encoding: 'utf8', timeout: 180000, maxBuffer: 8 * 1024 * 1024 });
      return send(res, 200, { ok: true, output: rout, review: readJSON(REVIEW, {}) });
    } catch (e) { return send(res, 500, { ok: false, error: (e.stderr || e.message || '').slice(0, 800) }); }
  }

  if (action === 'upload' && req.method === 'POST') {
    var body;
    try { body = await readBody(req); } catch (e) { return send(res, 400, { error: 'bad json' }); }
    if (!body.data || !body.name) return send(res, 400, { error: '缺少 name/data' });
    /* data: base64（可带 data:image/...;base64, 前缀） */
    var b64 = String(body.data).replace(/^data:[^,]+,/, '');
    var buf;
    try { buf = Buffer.from(b64, 'base64'); } catch (e) { return send(res, 400, { error: '图片数据非法' }); }
    var safe = path.basename(body.name).replace(/[^a-zA-Z0-9_\u4e00-\u9fa5.-]/g, '_');
    var site = String(body.site || '未知网站').replace(/[^a-zA-Z0-9_\u4e00-\u9fa5]/g, '_');
    var fname = site + '_' + Date.now().toString(36) + '_' + safe;
    var fpath = path.join(UPLOADS, fname);
    fs.writeFileSync(fpath, buf);
    return send(res, 200, { ok: true, file: fname, size: buf.length });
  }

  if (action === 'ocr' && req.method === 'POST') {
    try {
      var out = cp.execFileSync('node', [path.join(__dirname, 'inbox-ocr.js')],
        { encoding: 'utf8', timeout: 120000, maxBuffer: 8 * 1024 * 1024 });
      return send(res, 200, { ok: true, output: out, manifest: readJSON(MANIFEST, { items: [] }) });
    } catch (e) { return send(res, 500, { ok: false, error: (e.stderr || e.message || '').slice(0, 500) }); }
  }

  if (action === 'review' && req.method === 'POST') {
    var rb;
    try { rb = await readBody(req); } catch (e) { return send(res, 400, { error: 'bad json' }); }
    if (!rb.id) return send(res, 400, { error: '缺少 id' });
    var mf = readJSON(MANIFEST, { version: 1, items: [] });
    var item = mf.items.find(function (x) { return x.id === rb.id; });
    if (!item) return send(res, 404, { error: '未找到记录' });
    /* 人工复核覆盖字段 */
    ['number', 'home', 'away', 'league', 'prediction', 'score', 'sp', 'sourceSite'].forEach(function (k) {
      if (rb[k] !== undefined) item[k] = rb[k];
    });
    item.reviewed = true;
    item.reviewedAt = new Date().toISOString();
    item.needsReview = false;
    item.status = 'confirmed';
    item.reviewReason = '';
    /* 写回识别文件 + 归档快照 */
    var rf = path.join(RECOG, item.id + '.json');
    if (fs.existsSync(rf)) writeJSON(rf, item);
    writeJSON(path.join(ARCHIVE, item.id + '.json'), {
      id: item.id, archivedAt: item.reviewedAt, sourceSite: item.sourceSite,
      number: item.number, home: item.home, away: item.away, league: item.league,
      prediction: item.prediction, score: item.score, sp: item.sp,
      ocrEngine: item.ocr && item.ocr.engine, ocrLines: item.ocr && item.ocr.lineCount
    });
    writeJSON(MANIFEST, mf);
    /* 重算统计 */
    try {
      cp.execFileSync('node', [path.join(__dirname, 'inbox-analyze.js')], { encoding: 'utf8', timeout: 60000 });
    } catch (e) { /* 统计失败不影响复核保存 */ }
    return send(res, 200, { ok: true, item: item });
  }

  if (action === 'image' && req.method === 'GET') {
    var fn = path.basename(parts[3] || '');
    var fp = path.join(UPLOADS, fn);
    if (!fs.existsSync(fp)) return send(res, 404, { error: 'not found' });
    var ext = path.extname(fp).toLowerCase();
    res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream' });
    fs.createReadStream(fp).pipe(res);
    return;
  }

  if (action === 'delete' && req.method === 'POST') {
    var db;
    try { db = await readBody(req); } catch (e) { return send(res, 400, { error: 'bad json' }); }
    var dmf = readJSON(MANIFEST, { version: 1, items: [] });
    var ditem = dmf.items.find(function (x) { return x.id === db.id; });
    if (ditem) {
      /* 删除上传图片 */
      if (ditem.file) { var dp = path.join(UPLOADS, path.basename(ditem.file)); try { fs.unlinkSync(dp); } catch (e) { } }
      /* 删除识别/归档文件 */
      [RECOG, ARCHIVE].forEach(function (dir) { var f = path.join(dir, ditem.id + '.json'); try { fs.unlinkSync(f); } catch (e) { } });
      dmf.items = dmf.items.filter(function (x) { return x.id !== db.id; });
      writeJSON(MANIFEST, dmf);
      try { cp.execFileSync('node', [path.join(__dirname, 'inbox-analyze.js')], { encoding: 'utf8' }); } catch (e) { }
    }
    return send(res, 200, { ok: true });
  }

  if (action === 'analyze' && req.method === 'POST') {
    try {
      cp.execFileSync('node', [path.join(__dirname, 'inbox-analyze.js')], { encoding: 'utf8', timeout: 60000 });
      return send(res, 200, { ok: true, stats: readJSON(STATS, {}) });
    } catch (e) { return send(res, 500, { ok: false, error: e.message }); }
  }

  return send(res, 404, { error: 'unknown action: ' + action });
}

ensureDirs();
http.createServer(function (req, res) {
  var u = new URL(req.url, 'http://localhost');
  if (u.pathname.indexOf('/api/') === 0) {
    handleApi(req, res, u.pathname).catch(function (e) { send(res, 500, { error: e.message }); });
  } else {
    staticFile(req, res, u.pathname);
  }
}).listen(PORT, '127.0.0.1', function () {
  console.log('截图数据池服务器: http://127.0.0.1:' + PORT + '/inbox.html');
  console.log('数据池目录: ' + INBOX);
});
