/* ==========================================================================
   竞析 JINGXI · 截图投喂数据池（独立工作台）
   --------------------------------------------------------------------------
   本地模式（node tools/inbox-server.js）：上传→落盘→OCR→复核→归档→分析 全自动
   静态托管模式：无后端，降级为只读展示 api/inbox/manifest.json + stats.json
   与官方实时数据、昨日复盘（accuracy/sim-review/snapshot）完全隔离。
   ========================================================================== */
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  var serverMode = false;
  var state = { manifest: { items: [] }, stats: {} };

  function status(msg, cls) {
    var el = $('ib-status'); if (!el) return;
    el.textContent = msg || '';
    el.style.color = cls === 'err' ? 'var(--win)' : (cls === 'ok' ? 'var(--lose)' : 'var(--ink-3)');
  }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) { return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]; }); }
  function tag(st) {
    var m = { confirmed: ['t-ok', '已确认'], review: ['t-review', '待复核'], failed: ['t-fail', '识别失败'], recognized: ['t-recog', '待确认'] };
    var t = m[st] || ['t-recog', st || '新'];
    return '<span class="tag ' + t[0] + '">' + t[1] + '</span>';
  }
  function statusText(it) {
    if (it.status === 'confirmed') return '已归档';
    if (it.status === 'failed') return '失败';
    return it.needsReview ? '需复核' : '待确认';
  }

  /* ---------------------------- 数据加载 -------------------------------- */
  function load() {
    return fetch('api/inbox/manifest.json?t=' + Date.now(), { cache: 'no-store' })
      .then(function (r) { if (!r.ok) throw new Error('no manifest'); return r.json(); })
      .then(function (mf) { state.manifest = mf; return null; })
      .catch(function () { state.manifest = { items: [] }; return null; })
      .then(function () { return fetch('api/inbox/stats.json?t=' + Date.now(), { cache: 'no-store' }); })
      .then(function (r) { return r.ok ? r.json() : {}; })
      .then(function (s) { state.stats = s || {}; render(); })
      .catch(function () { state.stats = {}; render(); });
  }

  function probeMode() {
    return fetch('api/inbox', { cache: 'no-store' })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (j) {
        serverMode = !!(j && j.serverMode);
        $('ib-mode').textContent = serverMode ? '● 本地服务器模式（全自动）' : '○ 静态托管模式（只读归档）';
        if (!serverMode) {
          $('ib-upload-note').innerHTML = '<b>当前为静态托管模式</b>：无后端，上传与 OCR 不可用。' +
            '本地全功能运行：<code>node tools/inbox-server.js</code> 然后访问 <code>http://127.0.0.1:8100/inbox.html</code>。' +
            '此处仅展示已归档的识别与统计结果。';
          $('ib-upload').disabled = true; $('ib-files').disabled = true; $('ib-site').disabled = true;
        }
      })
      .catch(function () {
        serverMode = false;
        $('ib-mode').textContent = '○ 静态托管模式（只读归档）';
        $('ib-upload').disabled = true; $('ib-files').disabled = true; $('ib-site').disabled = true;
      });
  }

  /* ---------------------------- 上传 ------------------------------------ */
  function fileToBase64(file) {
    return new Promise(function (resolve, reject) {
      var fr = new FileReader();
      fr.onload = function () { resolve(fr.result); };
      fr.onerror = reject;
      fr.readAsDataURL(file);
    });
  }
  function upload(files) {
    if (!serverMode) { status('静态模式不支持上传', 'err'); return; }
    if (!files || !files.length) { status('请先选择图片', 'err'); return; }
    var site = $('ib-site').value;
    status('正在上传 ' + files.length + ' 张…');
    var chain = Promise.resolve();
    Array.prototype.forEach.call(files, function (f) {
      chain = chain.then(function () {
        return fileToBase64(f).then(function (data) {
          return fetch('api/inbox/upload', { method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ name: f.name, data: data, site: site }) });
        }).then(function (r) { return r.json(); });
      });
    });
    chain.then(function () {
      status('上传完成，正在 OCR 识别…');
      return fetch('api/inbox/ocr', { method: 'POST' });
    }).then(function (r) { return r.json(); }).then(function (j) {
      if (!j.ok) { status('OCR 失败：' + (j.error || ''), 'err'); return load(); }
      status('识别完成，请复核下方标记项', 'ok');
      return load();
    }).catch(function (e) { status('出错：' + e.message, 'err'); });
  }

  /* ---------------------------- 复核 ------------------------------------ */
  function openReview(id) {
    var box = $('ib-review-' + id);
    if (box) box.classList.toggle('on');
  }
  function saveReview(id) {
    var getv = function (k) { var el = $('ib-' + k + '-' + id); return el ? el.value : undefined; };
    var payload = {
      id: id, number: getv('number'), home: getv('home'), away: getv('away'),
      league: getv('league'), prediction: getv('prediction'), score: getv('score'),
      sourceSite: getv('site'), sp: (getv('sp') || '').split(/[,，\s]+/).filter(Boolean)
    };
    if (!serverMode) { status('静态模式无法保存复核', 'err'); return; }
    status('保存复核…');
    fetch('api/inbox/review', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) })
      .then(function (r) { return r.json(); }).then(function (j) {
        if (j.ok) { status('已复核并归档，统计已更新', 'ok'); load(); }
        else status('保存失败：' + (j.error || ''), 'err');
      }).catch(function (e) { status('出错：' + e.message, 'err'); });
  }
  function delItem(id) {
    if (!serverMode) { status('静态模式无法删除', 'err'); return; }
    if (!confirm('删除该条识别记录？')) return;
    fetch('api/inbox/delete', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: id }) })
      .then(function () { load(); }).catch(function () {});
  }

  /* ---------------------------- 渲染 ------------------------------------ */
  function renderList() {
    var items = state.manifest.items || [];
    var box = $('ib-list');
    if (!items.length) { box.innerHTML = '<div class="ib-empty">数据池暂无记录。上传截图开始投喂。</div>'; return; }
    box.innerHTML = items.map(function (it) {
      var img = it.file
        ? '<img class="ib-thumb" src="api/inbox/image/' + encodeURIComponent(it.file) + '" alt="">'
        : '<div class="ib-thumb"></div>';
      var why = it.needsReview
        ? '<div class="ib-msg" style="font-size:11px;color:var(--warn)">' + esc(it.reviewReason || '') + '</div>' : '';
      var fields =
        '<div class="ib-fields">' +
          '<span><b>编号</b> ' + esc(it.number || '—') + '</span>' +
          '<span><b>网站</b> ' + esc(it.sourceSite || '—') + '</span>' +
          '<span><b>对阵</b> ' + esc(it.home || '?') + ' vs ' + esc(it.away || '?') + '</span>' +
          '<span><b>联赛</b> ' + esc(it.league || '—') + '</span>' +
          '<span><b>预测</b> ' + esc(it.prediction || '—') + '</span>' +
          '<span><b>赛果</b> ' + esc(it.score || '—') + '</span>' +
        '</div>';
      var conf = it.ocr && it.ocr.uncertainRatio != null
        ? '<div class="sub">OCR不确定 ' + (it.ocr.uncertainRatio * 100).toFixed(0) + '%</div>' : '';
      var review = it.status === 'confirmed' ? '' :
        '<div class="ib-review" id="ib-review-' + it.id + '">' +
          (it.needsReview ? '<div class="ib-why">复核原因：' + esc(it.reviewReason || '') + '</div>' : '') +
          '<div class="row">' +
            field('number', it.number, it.id, '编号') + field('site', it.sourceSite, it.id, '网站') +
            field('home', it.home, it.id, '主队') + field('away', it.away, it.id, '客队') +
            field('league', it.league, it.id, '联赛') + field('prediction', it.prediction, it.id, '预测') +
            field('score', it.score, it.id, '赛果') + field('sp', (it.sp || []).join(' '), it.id, 'SP(空格分隔)') +
          '</div>' +
          '<button class="ib-btn warn" data-save="' + it.id + '">保存并归档</button>' +
        '</div>';
      return '<div class="ib-item"><div class="top">' + img +
        '<div class="meta"><div class="fn" title="' + esc(it.file) + '">' + esc(it.file) + '</div>' +
        '<div class="sub">' + statusText(it) + ' · ' + esc((it.addedAt || '').slice(0, 16).replace('T', ' ')) + '</div>' + conf + '</div>' +
        tag(it.status) + '</div>' + why + fields +
        '<div class="ib-actions">' +
          (it.status === 'confirmed' ? '' : '<button class="ib-btn ghost" data-review="' + it.id + '">人工复核</button>') +
          (serverMode ? '<button class="ib-btn ghost" data-del="' + it.id + '">删除</button>' : '') +
        '</div>' + review + '</div>';
    }).join('');

    box.querySelectorAll('[data-review]').forEach(function (b) { b.onclick = function () { openReview(b.getAttribute('data-review')); }; });
    box.querySelectorAll('[data-save]').forEach(function (b) { b.onclick = function () { saveReview(b.getAttribute('data-save')); }; });
    box.querySelectorAll('[data-del]').forEach(function (b) { b.onclick = function () { delItem(b.getAttribute('data-del')); }; });
  }
  function field(k, v, id, label) {
    return '<label>' + label + '<input id="ib-' + k + '-' + id + '" value="' + esc(v || '') + '"></label>';
  }
  function renderStats() {
    var s = state.stats || {};
    var items = state.manifest.items || [];
    var kpis = [
      ['总投喂', items.length], ['已归档', s.confirmed || 0],
      ['待复核', s.pendingReview != null ? s.pendingReview : items.filter(function (x) { return x.needsReview; }).length],
      ['识别失败', s.failed || 0],
      ['预测命中率', s.accuracy && s.accuracy.rate != null ? (s.accuracy.rate * 100).toFixed(1) + '%' : '—']
    ];
    $('ib-kpis').innerHTML = kpis.map(function (k) { return '<div class="ib-kpi"><b>' + k[1] + '</b><span>' + k[0] + '</span></div>'; }).join('');
    var dist = s.bySite || {};
    var keys = Object.keys(dist);
    var total = keys.reduce(function (a, k) { return a + dist[k]; }, 0) || 1;
    $('ib-dist').innerHTML = '<b style="font-size:13px;color:var(--brand-ink)">来源网站分布</b>' +
      (keys.length ? keys.map(function (k) {
        return '<div style="margin-top:8px;font-size:12px">' + esc(k) + ' · ' + dist[k] + ' 张' +
          '<div class="bar"><i style="width:' + (dist[k] / total * 100).toFixed(0) + '%"></i></div></div>';
      }).join('') : '<div class="ib-empty">暂无归档数据</div>');
  }
  function render() { renderList(); renderStats(); }

  /* ---------------------------- 初始化 ---------------------------------- */
  document.addEventListener('DOMContentLoaded', function () {
    $('ib-upload').onclick = function () { upload($('ib-files').files); };
    $('ib-refresh').onclick = function () { load(); };
    probeMode().then(load);
  });
})();
