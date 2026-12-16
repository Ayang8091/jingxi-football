/* ==========================================================================
   竞析 JINGXI · 取数层（net.js）
   --------------------------------------------------------------------------
   边界（用户口径）：
     · 界面（页面 / 按钮 / 图标 / 样式 / 脚本）全在 App 里，不依赖任何域名；
     · 只有 api/*.json 这些「数据」才走网络。
   因此这一层的职责就是：**把「取数据」做成不会失败的事**。

   取数顺序（第一个成功即锁定，并记住 7 天不用再试错）：
     1) App 内置页（file://）→ 先问云端后端，它镜像的是同一个 GitHub 仓库，
        国内移动网络可达；再问 GitHub Pages 原件；
     2) 网页版（同源）→ 先问同源，再云端，再 GitHub；
     3) 全都失败 → 用上一次成功缓存的 JSON；再没有 → 用 App 内置快照。
   这样「不管 WiFi / 流量 / 同一网络」都能独立运行，最差也是上次的数据。
   ========================================================================== */
(function (g) {
  'use strict';
  if (g.JX_NET) return;

  var SHARE = '24VCH5LUFC';
  var CLOUD = 'https://jingxi-football-72579.app.workbuddy.host/';
  var GH = 'https://ayang8091.github.io/jingxi-football/';
  var TIMEOUT = 6000;
  /* 官方实时中继在服务端要向体彩网取数，偶发 10~20 秒；别用 6 秒把它掐掉。
     服务端有 45 秒缓存 + 后台续杯，正常情况仍是毫秒级返回。 */
  var TIMEOUT_LIVE = 25000;
  var KEY_SRC = 'jx.net.src.v2';
  var KEY_CACHE = 'jx.net.cache.v2';
  var CACHE_MAX = 60;

  var isFile = /^file:/i.test((g.location && g.location.protocol) || '');
  var origFetch = g.fetch ? g.fetch.bind(g) : null;
  var BASES = isFile ? [CLOUD, GH, ''] : ['', CLOUD, GH];
  var src = 'live';

  function label(b) { return b === '' ? 'bundled' : (b === CLOUD ? 'cloud' : (b === GH ? 'github' : b)); }

  function readCache() {
    try { return JSON.parse(g.localStorage.getItem(KEY_CACHE) || '{}') || {}; } catch (e) { return {}; }
  }
  function writeCache(o) {
    try {
      var keys = Object.keys(o);
      if (keys.length > CACHE_MAX) {
        keys.sort(function (a, b) { return (o[a].t || 0) - (o[b].t || 0); });
        keys.slice(0, keys.length - CACHE_MAX).forEach(function (k) { delete o[k]; });
      }
      g.localStorage.setItem(KEY_CACHE, JSON.stringify(o));
    } catch (e) { }
  }
  function remembered() { try { return g.localStorage.getItem(KEY_SRC); } catch (e) { return null; } }
  function remember(b) { try { g.localStorage.setItem(KEY_SRC, b); } catch (e) { } }

  function withShare(u) {
    if (u.indexOf(CLOUD) !== 0) return u;
    return u + (u.indexOf('?') < 0 ? '?' : '&') + 'sharecode=' + SHARE;
  }

  function timedFetch(u, ms) {
    return new Promise(function (resolve, reject) {
      var done = false;
      var t = setTimeout(function () {
        if (done) return;
        done = true;
        reject(new Error('timeout'));
      }, ms);
      origFetch(u, { cache: 'no-store', credentials: 'omit' }).then(function (r) {
        /* 兼容只实现 json() 的极简 Response（测试桩、老浏览器） */
        var read = (typeof r.text === 'function')
          ? r.text()
          : (typeof r.json === 'function'
            ? r.json().then(function (j) { return JSON.stringify(j); })
            : Promise.reject(new Error('bad response')));
        return read.then(function (txt) {
          if (done) return;
          done = true; clearTimeout(t);
          if (!r.ok) return reject(new Error('http ' + (r.status || 0)));
          resolve(txt);
        });
      }).catch(function (e) {
        if (done) return;
        done = true; clearTimeout(t);
        reject(e);
      });
    });
  }

  /* ---------------------------------------------------------------- 来源角标 */
  function banner() {
    var d = g.document;
    if (!d || !d.body) return;
    var el = d.getElementById('jx-net-banner');
    if (src === 'live') {
      if (el) el.parentNode.removeChild(el);
      return;
    }
    var cache = readCache();
    var t = '';
    var keys = Object.keys(cache).filter(function (k) { return k.indexOf('snapshot') > -1; });
    if (keys.length && cache[keys[0]] && cache[keys[0]].t) {
      var dt = new Date(cache[keys[0]].t);
      var p = function (n) { return (n < 10 ? '0' : '') + n; };
      t = '上次同步 ' + p(dt.getMonth() + 1) + '-' + p(dt.getDate()) + ' ' + p(dt.getHours()) + ':' + p(dt.getMinutes());
    } else {
      t = '随 App 内置，可能不是最新';
    }
    if (!el) {
      el = d.createElement('div');
      el.id = 'jx-net-banner';
      el.style.cssText = 'position:fixed;left:50%;transform:translateX(-50%);bottom:14px;z-index:99999;' +
        'max-width:86vw;padding:6px 12px;border-radius:999px;font:12px/1.4 -apple-system,"PingFang SC",sans-serif;' +
        'background:rgba(240,189,106,.92);color:#1a2230;box-shadow:0 4px 14px rgba(0,0,0,.35);pointer-events:none;text-align:center';
      (d.body || d.documentElement).appendChild(el);
    }
    el.textContent = (src === 'cache' ? '离线数据 · ' : '内置快照 · ') + t;
  }

  function setSrc(s) {
    if (src === s) return;
    src = s;
    try { g.document.documentElement.setAttribute('data-net', s); } catch (e) { }
    banner();
  }

  /* ------------------------------------------------------------------ 取数 */
  function order() {
    var win = remembered();
    var list = BASES.slice();
    if (win !== null && win !== undefined && (win === '' || list.indexOf(win) > -1)) {
      return [win].concat(list.filter(function (b) { return b !== win; }));
    }
    return list;
  }

  function getJSON(path, query) {
    var tries = order();
    var i = 0;
    var lastErr = null;

    function next() {
      if (i >= tries.length) {
        var c = readCache()[path];
        if (c && c.body) {
          setSrc('cache');
          try { return Promise.resolve(JSON.parse(c.body)); } catch (e) { }
        }
        setSrc('bundled');
        return Promise.reject(lastErr || new Error('数据取不到'));
      }
      var base = tries[i++];
      var u = withShare(base + String(path).replace(/^\.?\//, '') + (query || ''));
      var ms = /\/api\/live\.json(?:[?#]|$)/.test(String(path)) ? TIMEOUT_LIVE : TIMEOUT;
      return timedFetch(u, ms).then(function (txt) {
        var j = JSON.parse(txt);
        remember(base);
        var c = readCache();
        c[path] = { t: Date.now(), body: txt };
        writeCache(c);
        setSrc('live');
        return j;
      }).catch(function (e) {
        lastErr = e;
        return next();
      });
    }
    return next();
  }

  function isDataUrl(u) {
    if (!u || /\/api\/llm\//.test(u)) return false;
    var p = String(u).replace(/^https?:\/\/[^/]+/i, '');
    return /^\/?api\/[^?]*\.json/.test(p) || /^\/?api\/inbox\//.test(p);
  }

  function split(u) {
    var s = String(u).replace(/^https?:\/\/[^/]+/i, '');
    var q = s.indexOf('?');
    if (q < 0) q = s.indexOf('#');
    return q < 0 ? { path: s.replace(/^\//, ''), query: '' } : { path: s.slice(0, q).replace(/^\//, ''), query: s.slice(q) };
  }

  /* 把 fetch 接管在数据这一层：页面里的代码一行都不用改 */
  if (origFetch) {
    g.fetch = function (input, init) {
      var url = typeof input === 'string' ? input : (input && input.url) || '';
      var method = (init && init.method) || 'GET';
      if (method.toUpperCase() !== 'GET' || !isDataUrl(url)) return origFetch(input, init);
      var s = split(url);
      return getJSON(s.path, s.query).then(function (j) {
        var body = JSON.stringify(j);
        return {
          ok: true, status: 200, url: url,
          json: function () { return Promise.resolve(j); },
          text: function () { return Promise.resolve(body); }
        };
      });
    };
  }

  g.JX_NET = {
    getJSON: getJSON,
    source: function () { return src; },
    bases: function () { return BASES.slice(); },
    reset: function () { try { g.localStorage.removeItem(KEY_SRC); } catch (e) { } },
    banner: banner
  };

  if (g.document && g.document.readyState === 'loading') {
    g.document.addEventListener('DOMContentLoaded', banner);
  } else if (g.document) {
    setTimeout(banner, 0);
  }
})(window);
