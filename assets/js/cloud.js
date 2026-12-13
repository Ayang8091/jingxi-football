/* ==========================================================================
   竞析 JINGXI · 云视觉识读（截图预测清单的唯一识别通道）
   --------------------------------------------------------------------------
   为什么在云上做：这张截图的关键格是「彩色胶囊 + 白/橙细字」（胜/平、2球/3球、
   1:1/2:1），实测本地 Vision OCR 与浏览器端 Tesseract（含灰度/反色/二值化三档
   预处理）全部读成乱码，只有视觉大模型能稳定读出中文 + 数字。

   调用方式：WorkBuddy 云服务免密钥 LLM（OpenAI 兼容，只有流式）。
   安全边界：publishableKey 只标识应用、不含权限；服务端校验精确 Origin，
   所以本模块只在已发布的应用域名下工作（本地 file:// 或 GitHub Pages 上
   会明确报「未授权来源」，不会静默失败）。

   对外接口：
     JX.cloud.ready()                     → Promise，SDK 与模型清单就绪
     JX.cloud.recognize(file, onStep)      → Promise<{date, rows:[…], slices}>
   ========================================================================== */
(function (global) {
  'use strict';

  var JX = global.JX = global.JX || {};

  /* publicConfig：应用级公开配置，可随前端发布（服务端按 Origin 鉴权） */
  var CFG = {
    endpoint: 'https://jingxi-football-72579.app.workbuddy.host',
    publishableKey: 'wbpk_bUoKB3Q5pqs72HNgrRIBUI_eDDe7BZLsLrXKJKZKHhRhsFHY1Jx9NRW',
    oauthRelayBaseUrl: 'https://www.workbuddy.cn/v2/as/genie-baas/oauth'
  };

  var SDK_URL = 'https://cdn.jsdelivr.net/npm/@tencent-ai/workbuddy-cloud-sdk@dev/lib/index.global.js';

  /* 唯一入口 = GitHub Pages；云端域名只做**隐藏的识读接口**。
     原因：云 LLM 网关做精确 Origin 校验，只认应用自己的域名，
     GitHub Pages 的 Origin 会被 403 拒掉；而服务端（无 Origin）调用放行。
     所以非应用域名下统一走后端 /api/llm/*，页面地址对外只有一个。 */
  var APP_HOST = 'jingxi-football-72579.app.workbuddy.host';
  var PROXY = (function () {
    var o = (global.JX_CLOUD_PROXY || '').replace(/\/+$/, '');
    if (o) return o;
    /* 本机调试：直接连本机的 node server.js（同源），不用绕到线上 */
    var h = (global.location && global.location.hostname) || '';
    if (h === '127.0.0.1' || h === 'localhost' || h === '0.0.0.0') return global.location.origin;
    return 'https://' + APP_HOST;
  })();
  var OFF_APP = !(global.location && global.location.hostname === APP_HOST);

  /* 后端在「分享链接」门禁之后：任何请求都要带 sharecode（cookie 会被 Safari
     当第三方 cookie 拦掉，所以统一走 query 参数，实测无 cookie 也放行） */
  var SHARE = (function () {
    try {
      var m = /[?&]sharecode=([A-Za-z0-9]+)/.exec((global.location && global.location.search) || '');
      if (m) return m[1];
    } catch (e) { }
    return '24VCH5LUFC';
  })();

  function apiUrl(p) {
    return PROXY + p + (p.indexOf('?') < 0 ? '?' : '&') + 'sharecode=' + encodeURIComponent(SHARE);
  }

  var client = null, readyP = null;
  var models = null;

  var SYS = [
    '你是竞彩足球预测截图的录入员。只做抄录，不做推断。',
    '截图里每场比赛固定结构：编号（如 周日001）、联赛、日期时间、主队 VS 客队，',
    '下面一行是最多三个预测胶囊：胜/平/负（可能带「让」字）、总进球（如 2球）、比分（如 1:1）。',
    '严格按用户给的 JSON 结构输出，不要输出任何解释文字。'
  ].join('');

  function loadSDK() {
    if (global.WorkBuddyCloud) return Promise.resolve(global.WorkBuddyCloud);
    return new Promise(function (resolve, reject) {
      var s = document.createElement('script');
      s.src = SDK_URL;
      s.async = true;
      s.onload = function () {
        if (global.WorkBuddyCloud) resolve(global.WorkBuddyCloud);
        else reject(new Error('云 SDK 已加载但未暴露 WorkBuddyCloud'));
      };
      s.onerror = function () { reject(new Error('云 SDK 加载失败（检查网络或 CDN 可达性）')); };
      document.head.appendChild(s);
    });
  }

  function ready() {
    if (readyP) return readyP;
    if (OFF_APP) {
      /* GitHub Pages：只跟自家后端说话，不碰 SDK、不碰网关域的 Origin 校验 */
      readyP = fetchJSON(apiUrl('/api/llm/models')).then(function (list) {
        models = list || [];
        if (!models.length) throw mk('model_empty', '后端没有返回可用模型');
        return models;
      });
      return readyP;
    }
    readyP = loadSDK().then(function (WB) {
      client = WB.createWorkBuddyCloud({
        endpoint: CFG.endpoint,
        oauthRelayBaseUrl: CFG.oauthRelayBaseUrl,
        publishableKey: CFG.publishableKey
      });
      return client.llm.models.list();
    }).then(function (list) {
      models = list || [];
      return models;
    });
    return readyP;
  }

  function mk(code, msg) {
    var e = new Error(msg || code);
    e.code = code;
    return e;
  }

  function codeOf(status, text) {
    var code = '';
    try {
      var j = JSON.parse(text);
      code = (j && j.error && j.error.code) || (j && typeof j.error === 'string' && j.error) || j.code || '';
    } catch (e) { }
    if (code) return String(code);
    if (status === 429) return 'rate_limited';
    if (status === 403) return 'origin_denied';
    if (status === 413) return 'body_too_large';
    if (status === 400 || status === 422) return 'request_invalid';
    return 'proxy_' + (status || 'error');
  }

  function fetchJSON(url) {
    return fetch(url, { cache: 'no-store' }).then(function (r) {
      if (!r.ok) {
        return r.text().then(function (t) { throw mk(codeOf(r.status, t), '接口返回 ' + r.status); });
      }
      return r.json();
    }).then(function (j) {
      if (Array.isArray(j)) return j;
      if (j && Array.isArray(j.data)) return j.data;
      if (j && j.error) throw mk(codeOf(200, JSON.stringify(j)), j.error.message || '接口报错');
      return [];
    });
  }

  /* 流式对话：应用域名走 SDK；其他域名走后端，SSE 自己拆 */
  async function complete(body) {
    if (!OFF_APP) return collect(client.llm.chat.completions.create(body));
    var r = await fetch(apiUrl('/api/llm/chat'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    });
    if (!r.ok) {
      var t = '';
      try { t = await r.text(); } catch (e) { }
      throw mk(codeOf(r.status, t), '识读接口返回 ' + r.status);
    }
    var text = '';
    /* 有可读流就边收边拆；老浏览器退化为一次性读全文 */
    if (r.body && typeof r.body.getReader === 'function') {
      var rd = r.body.getReader(), dec = new TextDecoder(), buf = '';
      while (true) {
        var step = await rd.read();
        if (step.done) break;
        buf += dec.decode(step.value, { stream: true });
        var cut = buf.lastIndexOf('\n');
        if (cut < 0) continue;
        text += eatSSE(buf.slice(0, cut));
        buf = buf.slice(cut + 1);
      }
      text += eatSSE(buf);
      return text;
    }
    text = await r.text();
    var full = eatSSE(text);
    if (full) return full;
    /* 后端直接回了整包 JSON（非流式降级） */
    var j = null;
    try { j = JSON.parse(text); } catch (e) { }
    if (j) {
      var c = j.choices && j.choices[0];
      if (c && c.message && c.message.content) return c.message.content;
      if (c && c.delta && c.delta.content) return c.delta.content;
    }
    return '';
  }

  function eatSSE(chunk) {
    var out = '';
    String(chunk || '').split(/\r?\n/).forEach(function (line) {
      line = line.trim();
      if (line.indexOf('data:') !== 0) return;
      var d = line.slice(5).trim();
      if (!d || d === '[DONE]') return;
      try {
        var j = JSON.parse(d);
        var c = j.choices && j.choices[0] && j.choices[0].delta && j.choices[0].delta.content;
        if (c) out += c;
      } catch (e) { }
    });
    return out;
  }

  /* 选模型：优先声明支持图片的；没有就交回 auto 让网关自己路由 */
  function pickModel(prefer, tried) {
    tried = tried || [];
    var cands = (models || []).filter(function (m) {
      return m && m.disabled !== true && tried.indexOf(m.id) < 0;
    });
    if (prefer) {
      var hit = cands.filter(function (m) { return m.id === prefer; })[0];
      if (hit) return hit;
    }
    var vis = cands.filter(function (m) { return m.supportsImages === true; })[0];
    if (vis) return vis;
    return cands.filter(function (m) { return m.id === 'auto'; })[0] || cands[0] || null;
  }

  /* 图片 → dataURL（长图切片：竖着一整张 5000px 会被模型压缩到看不清小字）
     ⚠ 画布面积有硬上限：iOS Safari 单画布约 4096² ≈ 1670 万像素，超了 drawImage
     会画出空白（桌面 Chrome 上限更高，所以桌面能过、手机报错）。这里按
     「最大边 + 总像素」双重钳制，宁可小一点也不能出空白图。 */
  var SLICE_H = 1100, OVERLAP = 80;
  var MAX_W = 1100, MAX_H = 1600, MAX_PX = 3.6e6;   // 单块画布上限（约 360 万像素）

  function fileToImage(file) {
    return new Promise(function (resolve, reject) {
      var url = URL.createObjectURL(file);
      var img = new Image();
      img.onload = function () { URL.revokeObjectURL(url); resolve(img); };
      img.onerror = function () { URL.revokeObjectURL(url); reject(new Error('图片解码失败')); };
      img.src = url;
    });
  }

  function scaleFor(w, h) {
    var s = Math.min(2, MAX_W / w, MAX_H / h);
    var px = w * h * s * s;
    if (px > MAX_PX) s = Math.sqrt(MAX_PX / (w * h));
    return Math.max(0.15, s);
  }

  function drawSlice(img, y0, h, quality) {
    var s = scaleFor(img.width, h);
    var cw = Math.max(32, Math.round(img.width * s));
    var ch = Math.max(32, Math.round(h * s));
    var cv = document.createElement('canvas');
    cv.width = cw; cv.height = ch;
    var ctx = cv.getContext('2d');
    if (!ctx) return null;
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.fillStyle = '#fff';            // 透明底压成白底，避免模型把透明当空白
    ctx.fillRect(0, 0, cw, ch);
    try { ctx.drawImage(img, 0, y0, img.width, h, 0, 0, cw, ch); } catch (e) { return null; }
    var url = '';
    try { url = cv.toDataURL('image/jpeg', quality); } catch (e) { return null; }
    /* iOS 超限时会静默返回空 dataURL —— 必须显式判掉，不能拿空图去请求模型 */
    if (!url || url.length < 2000) return null;
    cv.width = cv.height = 0;          // 尽早释放画布内存（手机内存紧张）
    return url;
  }

  /* 切一块进队列；这块画不出来就把高度对半拆，**两半都要**（否则下半截会整段丢失） */
  function pushSlice(img, y0, h, out) {
    var url = drawSlice(img, y0, h, 0.9) || drawSlice(img, y0, h, 0.7);
    if (url) { out.push({ y: y0, dataURL: url }); return; }
    if (h <= 80) throw new Error('本机画布放不下这张图（图片过大），请先裁剪或压缩后再上传');
    var half = Math.round(h / 2);
    pushSlice(img, y0, half, out);
    pushSlice(img, y0 + half, h - half, out);
  }

  function slicesOf(img) {
    var out = [], y = 0, H = img.height;
    if (H <= SLICE_H) { pushSlice(img, 0, H, out); return out; }
    while (y < H) {
      var h = Math.min(SLICE_H, H - y);
      pushSlice(img, y, h, out);
      if (y + h >= H) break;
      y += SLICE_H - OVERLAP;
    }
    return out;
  }

  var USER_TMPL = [
    '这是竞彩足球预测截图（第 {i}/{n} 段，纵向切分，段间有重叠）。',
    '把这一段里能看清的每场比赛抄下来，只输出 JSON：',
    '{"date":"YYYY-MM-DD","rows":[{"no":"001","league":"日职","time":"13:00","home":"广岛三箭","away":"鹿岛鹿角","picks":{"胜平负":["主胜","平局"],"总进球":["2球","3球"],"比分":["1:1","2:1"]}}]}',
    '规则：',
    '1) no 只保留三位数字（周日001 → "001"）；date 取图里的比赛日期，看不清就空字符串。',
    '2) 一个胶囊里有几个值就写几个，用数组，不要替用户挑「最可能」的那一个。',
    '3) 带「让」字的归「让球胜平负」，值写 让胜/让平/让负；不带的归「胜平负」，值写 主胜/平局/客胜。',
    '4) 总进球写成 "2球"；比分写成 "1:1"。',
    '5) 截图里没有的玩法不要编，直接不出现这个键。',
    '6) 看不清的字符就留空，绝不猜测、不用拼音代替。',
    '7) 只要这一段里完整出现的比赛；被切断在边缘的半场不要输出。'
  ].join('\n');

  function collect(stream) {
    var text = '';
    return (async function () {
      for await (var chunk of stream) {
        var d = chunk && chunk.choices && chunk.choices[0] && chunk.choices[0].delta;
        if (d && d.content) text += d.content;
      }
      return text;
    })();
  }

  function parseJSON(text) {
    if (!text) return null;
    var t = String(text).trim();
    t = t.replace(/^```(?:json)?/i, '').replace(/```$/, '').trim();
    var i = t.indexOf('{'), j = t.lastIndexOf('}');
    if (i < 0 || j <= i) return null;
    try { return JSON.parse(t.slice(i, j + 1)); } catch (e) { return null; }
  }

  async function callSlice(dataURL, idx, total, tried, noRF) {
    tried = tried || [];
    var model = pickModel(null, tried);
    if (!model) throw new Error('模型清单为空，无法识读');
    var body = {
      model: model.id,
      messages: [
        { role: 'system', content: SYS },
        {
          role: 'user', content: [
            { type: 'text', text: USER_TMPL.replace('{i}', idx + 1).replace('{n}', total) },
            { type: 'image_url', image_url: { url: dataURL } }
          ]
        }
      ],
      stream: true,
      temperature: 0.1
    };
    /* 部分网关对视觉请求不接受 response_format：先带，被拒再摘掉重试 */
    if (!noRF) body.response_format = { type: 'json_object' };
    try {
      var text = await complete(body);
      var doc = parseJSON(text);
      if (!doc) throw new Error('模型返回不是合法 JSON');
      return doc;
    } catch (e) {
      var code = (e && e.code) || (e && e.error && e.error.code) || '';
      /* 1) 参数被拒 → 摘掉 response_format 同模型重试 */
      if (!noRF && /request_|invalid/i.test(code)) {
        return callSlice(dataURL, idx, total, tried, true);
      }
      /* 2) 模型不吃图 / 未开放 → 换下一个候选模型（最多换 2 个） */
      if (tried.length < 2 && /model_not|model_|request_|invalid/i.test(code || e.message || '')) {
        return callSlice(dataURL, idx, total, tried.concat([model.id]), noRF);
      }
      throw e;
    }
  }

  /* 主入口：file → {date, rows} */
  async function recognize(file, onStep) {
    var step = onStep || function () { };
    step('正在准备识读引擎…');
    await ready();
    step('正在切分截图…');
    var img = await fileToImage(file);
    var parts = slicesOf(img);
    var all = [], date = '';
    for (var i = 0; i < parts.length; i++) {
      step('识读第 ' + (i + 1) + ' / ' + parts.length + ' 段…');
      var doc = await callSlice(parts[i].dataURL, i, parts.length);
      if (doc && doc.date && !date) date = String(doc.date).trim();
      (doc && doc.rows ? doc.rows : []).forEach(function (r) { all.push(r); });
    }
    /* 按编号去重（切片重叠会读到同一场），后面的覆盖前面的 */
    var by = {};
    all.forEach(function (r) {
      var no = String(r.no == null ? '' : r.no).replace(/\D/g, '');
      if (!no) return;
      no = ('00' + no).slice(-3);
      r.no = no;
      by[no] = r;
    });
    var rows = Object.keys(by).sort().map(function (k) { return by[k]; });
    return { date: date, rows: rows, slices: parts.length };
  }

  /* 错误文案：把云服务的 code 翻成人话（不暴露后端细节） */
  function explain(e) {
    var code = (e && e.error && e.error.code) || (e && e.code) || '';
    var tag = code ? '[' + code + '] ' : '';
    if (code === 'rate_limited') return tag + '识读接口调用太频繁（同一网络 10 分钟 40 次上限），等几分钟再试。';
    if (code === 'proxy_upstream_error' || /^proxy_5/.test(code)) return tag + '识读后端连不上模型网关，稍后再试（通常是临时网络问题）。';
    if (code === 'proxy_upstream_timeout' || code === 'upstream_timeout') return tag + '识读后端等模型超时，稍后再试；长图建议先裁剪成两半再传。';
    if (code === 'body_too_large') return tag + '这张图太大了（单张上限 8MB），先压缩或裁剪再传。';
    if (code === 'origin_denied') return tag + '当前域名不在识读接口的白名单里：只能用竞析的正式站点打开（GitHub Pages 或应用域名）。';
    if (code === 'model_empty') return tag + '识读后端没有返回可用模型，检查云端模型是否被关闭。';
    if (/auth_/.test(code) || /origin/i.test(String(e && e.message))) {
      return tag + '当前域名不在云服务允许的来源里：识读只能在已发布的应用域名下使用（本地文件或 GitHub Pages 会被拒绝）。';
    }
    if (code === 'capability_disabled') return tag + '应用的大模型能力未开启，需要在云服务里启用后再试。';
    if (code === 'login_required') return tag + '该应用要求登录后才能调用模型。';
    if (code === 'model_not_granted') return tag + '当前模型未对本应用开放，请换一个模型。';
    if (/^quota_/.test(code)) return tag + '调用额度不足或触发限流，稍后再试。';
    if (/^gateway_|^model_/.test(code)) return tag + '模型服务暂时不可用，稍后再试（已有内容不会丢）。';
    return (e && e.message) ? e.message : '识读失败，请重试';
  }

  JX.cloud = {
    ready: ready,
    models: function () { return models || []; },
    recognize: recognize,
    explain: explain,
    config: CFG,
    proxy: PROXY,
    viaProxy: function () { return OFF_APP; },
    /* 测试/调试用：直接打通一次对话（不经过图片解码），用来验 SSE 链路 */
    _complete: function (body) { return complete(body); }
  };
})(window);
