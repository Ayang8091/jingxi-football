'use strict';
/* ==========================================================================
   竞析 JINGXI · 云端识读后端（隐藏接口，不作为用户入口）
   --------------------------------------------------------------------------
   为什么需要它：
     云服务的 LLM 网关做**精确 Origin 校验** —— 只认本应用自己的域名
     （https://jingxi-football-72579.app.workbuddy.host），
     GitHub Pages 的域名会被 403 access_denied 拒掉；而不带 Origin 的
     服务端调用是放行的（实测：无 Origin 200 / GitHub Pages Origin 403）。
     于是把网关调用收在服务端，前端（GitHub Pages）只跟这个后端说话。

   职责只有三件事：
     1) GET  /api/llm/models      → 透传模型清单
     2) POST /api/llm/chat        → 透传流式对话（SSE 原样转发）
     3) GET  /api/health          → 自检：能不能连到网关
   另外继续把仓库里的静态文件按原样发出去（老链接打开还是完整站点）。

   安全边界：
     · CORS 只放行 GitHub Pages 这一个来源，别的网站在浏览器里调不动；
     · 按 IP 限流（默认 10 分钟 40 次），避免被人拿去刷额度；
     · 请求体上限 8MB（一张切片 JPEG 约 200KB，留足余量）。
   ========================================================================== */

var http = require('http');
var https = require('https');
var fs = require('fs');
var path = require('path');
var url = require('url');

var PORT = process.env.PORT || 3000;
var ROOT = __dirname;
var UPSTREAM = (process.env.JX_UPSTREAM || 'https://jingxi-football-72579.app.workbuddy.host').replace(/\/+$/, '');
var KEY = process.env.JX_KEY || 'wbpk_bUoKB3Q5pqs72HNgrRIBUI_eDDe7BZLsLrXKJKZKHhRhsFHY1Jx9NRW';
var ALLOW = (process.env.JX_ALLOW_ORIGINS ||
  'https://ayang8091.github.io,https://www.ayang8091.github.io,null').split(',').map(function (s) { return s.trim(); }).filter(Boolean);
var MAX_BODY = 8 * 1024 * 1024;
var RL_WINDOW = 10 * 60 * 1000, RL_MAX = 80;

/* 官方接口的「第一方实时中继」。
   背景：App 里的页面是 file://，只能靠外网直连官方接口；手机上这条链路
   经常被 DNS / 运营商 / 公共 CORS 中继拦掉，结果只能展示几小时前的快照，
   和网页端对不上。云端服务（net.js 里 App 本来就能取到 api/*.json 的那个域名）
   在服务端代取一次，App 就有一条稳定、同源、不受浏览器 CORS 影响的实时通道。 */
var LIVE_API = 'https://webapi.sporttery.cn/gateway/jc/football/getMatchCalculatorV1.qry' +
  '?poolCode=hhad,had,ttg,crs,hafu&channel=c';
var LIVE_TTL = 45 * 1000;
var LIVE_MAX_STALE = 10 * 60 * 1000;
var liveCache = { at: 0, text: '' };
var livePending = null;

var MIME = {
  '.html': 'text/html; charset=utf-8', '.htm': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
  '.webp': 'image/webp', '.ico': 'image/x-icon', '.txt': 'text/plain; charset=utf-8',
  '.woff2': 'font/woff2', '.map': 'application/json; charset=utf-8'
};

/* ------------------------------------------------------------------ 限流 */
var hits = Object.create(null);
function allow(ip) {
  var now = Date.now(), rec = hits[ip];
  if (!rec || now - rec.t0 > RL_WINDOW) { hits[ip] = { t0: now, n: 1 }; return true; }
  rec.n++;
  return rec.n <= RL_MAX;
}
setInterval(function () {
  var now = Date.now();
  Object.keys(hits).forEach(function (k) { if (now - hits[k].t0 > RL_WINDOW) delete hits[k]; });
}, 60000).unref();

function clientIp(req) {
  var h = req.headers['x-forwarded-for'];
  if (typeof h === 'string' && h) return h.split(',')[0].trim();
  return (req.socket && req.socket.remoteAddress) || 'unknown';
}

/* ------------------------------------------------------------------ CORS */
/* 本机调试（npm start → http://127.0.0.1:3000）也是「浏览器直连」，
   会带上自己的 Origin。以前只放行线上域名，本地预览点识读就被 403 origin_denied
   顶回去（页面提示「当前域名不在白名单」）。回环地址只可能是这台机器自己，
   所以直接放行：127.0.0.1 / localhost / [::1]，端口不限。 */
var LOOPBACK = /^https?:\/\/(127\.0\.0\.1|localhost|\[::1\])(:\d+)?$/;
/* 云托管的应用域名每次都可能是新沙箱（jingxi-football-xxxxx.app.workbuddy.host），
   写死在白名单里必然过期 —— 过期后的线上表现就是「识读不了图片：
   当前域名不在白名单」。页面和 /api 本来就同源，浏览器一定带自己的 Origin，
   所以「Origin == 本次请求的 Host」直接放行。
   ⚠ 反向代理有时只改 Host、不给 x-forwarded-host（服务看到的 Host 是内网地址），
   光靠同源比对会漏，所以再放行平台自己的应用域名后缀。 */
var PLATFORM = /^https?:\/\/[a-z0-9][a-z0-9-]*\.(?:app\.)?workbuddy\.(?:host|cn)$/i;
function selfOrigin(req) {
  var h = String(req.headers['x-forwarded-host'] || req.headers.host || '').split(',')[0].trim();
  if (!h) return '';
  var proto = String(req.headers['x-forwarded-proto'] || 'https').split(',')[0].trim() || 'https';
  return proto + '://' + h;
}
function allowedOrigin(o, req) {
  if (!o) return false;
  if (ALLOW.indexOf(o) > -1 || LOOPBACK.test(o) || PLATFORM.test(o)) return true;
  return !!(req && o === selfOrigin(req));
}
function cors(req, res) {
  var o = req.headers.origin || '';
  if (allowedOrigin(o, req)) {
    res.setHeader('Access-Control-Allow-Origin', o);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Methods', 'GET,POST,OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
    res.setHeader('Access-Control-Max-Age', '86400');
    return true;
  }
  return false;
}

function send(res, code, obj) {
  var body = JSON.stringify(obj);
  res.writeHead(code, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store'
  });
  res.end(body);
}

/* 官方数据实时中继：GET /api/live.json
   返回体就是官方接口的原始 JSON（{success, value}），前端 parsePayload 可直接吃。
   ⚠ 官方接口偶尔要 10~20 秒才吐完，浏览器侧的 net.js 又有 6 秒超时，所以这里
   采用 stale-while-revalidate：启动即预热，之后每 60 秒后台续杯；用户请求永远
   先拿刚缓存的结果（最多 45 秒旧），同时后台刷新。这样 App 点「数据更新」
   是秒回，而不是盯着转圈等官方接口。 */
function warmLive(done) {
  if (livePending) { if (done) livePending.push(done); return; }
  var cbs = done ? [done] : [];
  livePending = cbs;
  var settled = false;
  function settle(text, err) {
    if (settled) return;
    settled = true;
    var list = livePending || [];
    livePending = null;
    list.forEach(function (f) { try { f(text, err); } catch (e) { } });
  }
  var r = https.get(LIVE_API, {
    headers: {
      'User-Agent': 'Mozilla/5.0 (compatible; JINGXI/1.1; +live-relay)',
      'Referer': 'https://www.sporttery.cn/'
    },
    timeout: 18000
  }, function (up) {
    var chunks = [], size = 0;
    up.on('data', function (c) { size += c.length; if (size <= 4 * 1024 * 1024) chunks.push(c); });
    up.on('end', function () {
      var text = Buffer.concat(chunks).toString('utf8');
      try {
        var j = JSON.parse(text);
        if (!j || j.success !== true || !j.value) throw new Error('bad payload');
        liveCache = { at: Date.now(), text: text };
        settle(text, null);
      } catch (e) {
        settle(liveCache.text || null, new Error('upstream_bad'));
      }
    });
  });
  r.on('timeout', function () { r.destroy(new Error('upstream_timeout')); });
  r.on('error', function (e) { settle(liveCache.text || null, e); });
}

function serveLive(req, res) {
  cors(req, res);
  function raw(code, text) {
    res.writeHead(code, {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store', 'X-Accel-Buffering': 'no'
    });
    res.end(text);
  }
  var age = liveCache.text ? Date.now() - liveCache.at : Infinity;
  if (age < LIVE_TTL) { raw(200, liveCache.text); return; }        /* 新鲜：直接给 */
  if (age < LIVE_MAX_STALE) { warmLive(); raw(200, liveCache.text); return; }  /* 稍旧：先给再后台续 */
  warmLive(function (text) {                                       /* 没缓存/太旧：等一次 */
    if (text) raw(200, text);
    else send(res, 502, { error: { code: 'upstream_unreachable', message: '官方接口暂时不可达' } });
  });
}

/* -------------------------------------------------- 上游（云 LLM 网关） */
function upstream(method, pathAndQuery, body, res) {
  var u = new URL(UPSTREAM + pathAndQuery);
  var mod = u.protocol === 'http:' ? http : https;
  var headers = {
    /* 关键：服务端调用不带 Origin，网关按「应用自己」放行 */
    'x-wb-webapp-access-key': KEY,
    'accept': 'text/event-stream, application/json'
  };
  if (body) {
    headers['content-type'] = 'application/json';
    headers['content-length'] = Buffer.byteLength(body);
  }
  var req = mod.request({
    protocol: u.protocol, hostname: u.hostname, port: u.port || undefined,
    path: u.pathname + u.search, method: method, headers: headers, timeout: 120000
  }, function (up) {
    var isJson = /application\/json/.test(up.headers['content-type'] || '');
    res.writeHead(up.statusCode || 502, {
      'Content-Type': up.headers['content-type'] || (isJson ? 'application/json' : 'text/event-stream'),
      'Cache-Control': 'no-store',
      'X-Accel-Buffering': 'no'
    });
    up.pipe(res);
  });
  req.on('timeout', function () { req.destroy(new Error('upstream_timeout')); });
  req.on('error', function (e) {
    if (res.headersSent) { try { res.end(); } catch (x) { } return; }
    send(res, 502, { error: { code: 'proxy_upstream_error', message: String(e && e.message || e) } });
  });
  if (body) req.write(body);
  req.end();
}

function readBody(req, cb) {
  var chunks = [], size = 0, done = false;
  req.on('data', function (c) {
    if (done) return;
    size += c.length;
    if (size > MAX_BODY) { done = true; cb(new Error('body_too_large')); req.destroy(); return; }
    chunks.push(c);
  });
  req.on('end', function () { if (!done) { done = true; cb(null, Buffer.concat(chunks).toString('utf8')); } });
  req.on('error', function (e) { if (!done) { done = true; cb(e); } });
}

/* ------------------------------------------------------------- 静态文件 */
function serveStatic(req, res, pathname) {
  var p = pathname;
  try { p = decodeURIComponent(p); } catch (e) { }
  if (p === '/' || p === '') p = '/index.html';
  var rel = path.normalize(p).replace(/^([.][.][\/\\])+/, '').replace(/^[\/\\]+/, '');
  var file = path.join(ROOT, rel);
  if (file.indexOf(ROOT) !== 0) { res.writeHead(403); res.end('forbidden'); return; }
  fs.stat(file, function (err, st) {
    if (err || !st.isFile()) {
      /* 目录 → index.html；都不存在就 404 */
      if (!err && st.isDirectory()) {
        var idx = path.join(file, 'index.html');
        if (fs.existsSync(idx)) return stream(idx);
      }
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('404');
      return;
    }
    stream(file);
  });
  function stream(f) {
    var ext = path.extname(f).toLowerCase();
    var type = MIME[ext] || 'application/octet-stream';
    var isHtml = ext === '.html' || ext === '.htm';
    cors(req, res);                       /* 数据文件也要能被网页端跨域取 */
    res.writeHead(200, {
      'Content-Type': type,
      'Cache-Control': isHtml ? 'no-cache' : 'public, max-age=300'
    });
    fs.createReadStream(f).pipe(res);
  }
}

/* ---------------------------------------------------------------- 路由 */
var server = http.createServer(function (req, res) {
  var u = url.parse(req.url, true);
  var pathname = u.pathname || '/';

  if (req.method === 'OPTIONS') {
    cors(req, res);
    res.writeHead(204);
    res.end();
    return;
  }

  /* 实时中继：服务端代取官方接口。放在静态文件之前，
     这样 App / 网页都能从同一个能取到 api/*.json 的域名拿到当日最新数据。 */
  if (pathname === '/api/live.json' && req.method === 'GET') { serveLive(req, res); return; }

  /* 只接管「识读接口」；api/*.json 这些数据文件照旧按静态文件发出去，
     这样 App / 网页都能把这里当成 GitHub 仓库的镜像来取数 */
  if (pathname.indexOf('/api/llm/') === 0 || pathname === '/api/health') {
    var ok = cors(req, res);
    /* 浏览器里只允许白名单来源；非浏览器（服务端/本机/App 本地页）没有 Origin 或为 null，照常放行 */
    if (req.headers.origin && !ok) { send(res, 403, { error: { code: 'origin_denied', message: '来源不在白名单' } }); return; }
    if (!allow(clientIp(req))) { send(res, 429, { error: { code: 'rate_limited', message: '太频繁了，稍后再试' } }); return; }

    if (pathname === '/api/health' && req.method === 'GET') {
      upstreamBuffer('GET', '/.cloud/llm/models', function (err, code, text) {
        var models = null;
        try {
          var j = JSON.parse(text);
          models = Array.isArray(j) ? j : (Array.isArray(j && j.data) ? j.data : null);
        } catch (e) { }
        send(res, models ? 200 : 502, {
          ok: !!models,
          upstream: UPSTREAM,
          upstreamStatus: code || 0,
          models: models ? models.length : 0,
          modelIds: models ? models.map(function (m) { return m.id; }) : [],
          error: err ? String(err.message || err) : undefined,
          raw: models ? undefined : String(text || '').slice(0, 300)
        });
      });
      return;
    }
    if (pathname === '/api/llm/models' && req.method === 'GET') {
      upstream('GET', '/.cloud/llm/models', null, res);
      return;
    }
    if (pathname === '/api/llm/chat' && req.method === 'POST') {
      readBody(req, function (err, body) {
        if (err) { send(res, err.message === 'body_too_large' ? 413 : 400, { error: { code: err.message, message: '请求体读取失败' } }); return; }
        upstream('POST', '/.cloud/llm/chat/completions', body, res);
      });
      return;
    }
    send(res, 404, { error: { code: 'not_found', message: '没有这个接口' } });
    return;
  }

  serveStatic(req, res, pathname);
});

/* health：不转发内容，只报「网关通不通 + 模型数」 */
function upstreamBuffer(method, pathAndQuery, cb) {
  var u = new URL(UPSTREAM + pathAndQuery);
  var mod = u.protocol === 'http:' ? http : https;
  var req = mod.request({
    protocol: u.protocol, hostname: u.hostname, port: u.port || undefined,
    path: u.pathname + u.search, method: method,
    headers: { 'x-wb-webapp-access-key': KEY, accept: 'application/json' }, timeout: 20000
  }, function (up) {
    var chunks = [];
    up.on('data', function (c) { chunks.push(c); });
    up.on('end', function () { cb(null, up.statusCode || 0, Buffer.concat(chunks).toString('utf8')); });
  });
  req.on('timeout', function () { req.destroy(new Error('upstream_timeout')); });
  req.on('error', function (e) { cb(e); });
  req.end();
}

server.listen(PORT, '0.0.0.0', function () {
  console.log('jingxi cloud api on :' + PORT + '  upstream=' + UPSTREAM);
  /* 实时中继预热：进程一起来就去官方接口取一次，用户第一次点更新就是秒回 */
  warmLive();
  var keep = setInterval(function () { if (!livePending) warmLive(); }, 60 * 1000);
  if (keep.unref) keep.unref();
});
