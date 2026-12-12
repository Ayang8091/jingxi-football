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
  var state = { manifest: { items: [] }, stats: {}, linked: null, review: null, official: [] };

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
      .then(function (s) {
        state.stats = s || {};
        return fetch('api/inbox/snapshot.json?t=' + Date.now(), { cache: 'no-store' }).then(function (r) {
          return r.ok ? r.json() : fetch('api/snapshot.json?t=' + Date.now(), { cache: 'no-store' })
            .then(function (r2) { return r2.ok ? r2.json() : {}; });
        });
      })
      .then(function (j) {
        state.official = (((j.payload || {}).value || {}).matchInfoList) || [];
        return fetch('api/inbox/linked.json?t=' + Date.now(), { cache: 'no-store' });
      })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (j) { state.linked = j; return fetch('api/inbox/review.json?t=' + Date.now(), { cache: 'no-store' }); })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (j) { state.review = j; render(); renderLinkTable(); renderReview(); })
      .catch(function () { state.stats = state.stats || {}; render(); renderLinkTable(); renderReview(); });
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
          $('ib-link-save').disabled = true; $('ib-review-run').disabled = true;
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
      status('识别完成：请在下方按官方赛程点选三列预测并保存联动', 'ok');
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
  /* ---------------------------- 批量联动表 ------------------------------ */
  function fillDates() {
    var sel = $('ib-date'); if (!sel) return;
    var dates = [];
    state.official.forEach(function (b) { if (b.businessDate && dates.indexOf(b.businessDate) < 0) dates.push(b.businessDate); });
    dates.sort();
    var keep = sel.value || (state.linked && state.linked.businessDate) || dates[dates.length - 1] || '';
    sel.innerHTML = dates.map(function (d) {
      return '<option value="' + esc(d) + '"' + (d === keep ? ' selected' : '') + '>' + esc(d) + '</option>';
    }).join('');
  }
  function renderLinkTable() {
    fillDates();
    var box = $('ib-link-table'); if (!box) return;
    var d = $('ib-date').value;
    var batch = state.official.filter(function (b) { return b.businessDate === d; })[0];
    var matches = (batch && batch.subMatchList) || [];
    if (!matches.length) { box.innerHTML = '<div class="ib-empty">暂无官方赛程快照，无法生成联动表。</div>'; return; }
    var linkedMap = {}, reviewMap = {};
    ((state.linked && state.linked.items) || []).forEach(function (x) { linkedMap[x.matchNumStr] = x; });
    ((state.review && state.review.matches) || []).forEach(function (x) { reviewMap[x.matchNumStr] = x; });
    function opts(vals, cur) {
      return vals.map(function (v) {
        return '<option value="' + esc(v) + '"' + (v === cur ? ' selected' : '') + '>' + (v || '—') + '</option>';
      }).join('');
    }
    var hads = ['', '胜', '平', '负'], ttgs = [''], hfs = ['', '胜胜', '胜平', '胜负', '平胜', '平平', '平负', '负胜', '负平', '负负'];
    for (var i = 0; i <= 7; i++) ttgs.push(i + '球');
    var rows = matches.map(function (m) {
      var k = m.matchNumStr || '', lk = linkedMap[k] || {}, rv = reviewMap[k] || {};
      var hit = rv.hit || {};
      function mark(key) {
        var h = hit[key], r = rv.real && rv.real[key];
        return '<span class="lk-hit ' + (h === true ? 'y' : h === false ? 'n' : 'p') + '">' +
          (h === true ? '✓' : h === false ? '✗' : (r ? '·' : '—')) + '</span';
      }
      return '<tr><td><b>' + esc(k) + '</b></td><td>' + esc(m.leagueAbbName || '') + '</td><td>' +
        esc(m.homeTeamAbbName || '') + ' vs ' + esc(m.awayTeamAbbName || '') + '</td>' +
        '<td><select id="ib-had-' + esc(k) + '">' + opts(hads, lk.had || '') + '</select></td>' +
        '<td><select id="ib-ttg-' + esc(k) + '">' + opts(ttgs, lk.ttg || '') + '</select></td>' +
        '<td><select id="ib-hafu-' + esc(k) + '">' + opts(hfs, lk.hafu || '') + '</select></td>' +
        '<td>' + mark('had') + ' ' + mark('ttg') + ' ' + mark('hafu') + '</td></tr>';
    }).join('');
    box.innerHTML = '<table class="lk-tbl"><thead><tr><th>编号</th><th>赛事</th><th>对阵</th><th>胜平负</th><th>总进球</th><th>半全场</th><th>复盘</th></tr></thead><tbody>' +
      rows + '</tbody></table>' + (state.linked
        ? '<div class="tiny muted" style="margin-top:8px">已联动：' + esc(state.linked.sourceSite || '') + ' · ' +
          esc(String(state.linked.generatedAt || '').slice(0, 16).replace('T', ' ')) + ' · ' + state.linked.matchCount + ' 场</div>'
        : '');
    var hint = $('ib-ocr-hint');
    var last = state.manifest.items && state.manifest.items[state.manifest.items.length - 1];
    if (hint && last && last.ocr && last.ocr.rawText) {
      hint.style.display = ''; hint.textContent = 'OCR 原文（仅供参考）：' + last.ocr.rawText.slice(0, 400);
    }
    var btn = $('ib-link-save'); if (btn) btn.disabled = !serverMode;
  }
  function saveLink() {
    if (!serverMode) { status('静态模式无法保存联动', 'err'); return; }
    var d = $('ib-date').value;
    var batch = state.official.filter(function (b) { return b.businessDate === d; })[0];
    var items = ((batch && batch.subMatchList) || []).map(function (m) {
      var k = m.matchNumStr || '';
      var g = function (p) { var el = $('ib-' + p + '-' + k); return el ? el.value : ''; };
      return { matchNumStr: k, had: g('had'), ttg: g('ttg'), hafu: g('hafu') };
    }).filter(function (x) { return x.had || x.ttg || x.hafu; });
    if (!items.length) { status('请至少点选一场预测', 'err'); return; }
    var last = state.manifest.items && state.manifest.items[state.manifest.items.length - 1];
    status('正在写入联动与快照池…');
    fetch('api/inbox/link', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ businessDate: d, sourceSite: $('ib-site').value,
        imageFile: last ? last.file : '', ocrText: last && last.ocr ? last.ocr.rawText : '', items: items })
    }).then(function (r) { return r.json(); }).then(function (j) {
      if (!j.ok) { status('联动失败：' + (j.error || ''), 'err'); return; }
      status('联动完成：' + ((j.linked && j.linked.matchCount) || items.length) + ' 场已写入并联动', 'ok');
      return load();
    }).catch(function (e) { status('出错：' + e.message, 'err'); });
  }
  function runReview() {
    if (!serverMode) { status('静态模式无法运行复盘', 'err'); return; }
    status('正在按官方开奖复盘…');
    fetch('api/inbox/review-run', { method: 'POST' })
      .then(function (r) { return r.json(); }).then(function (j) {
        if (!j.ok) { status('复盘失败：' + (j.error || ''), 'err'); return; }
        status('复盘完成', 'ok'); return load();
      }).catch(function (e) { status('出错：' + e.message, 'err'); });
  }
  function renderReview() {
    var box = $('ib-review-sum'); if (!box) return;
    var r = state.review;
    if (!r || !r.summary) { box.innerHTML = ''; return; }
    var s = r.summary;
    box.innerHTML = '<div class="lk-sum"><span>复盘日期 <b>' + esc(r.businessDate || '') + '</b></span>' +
      '<span>判定 <b>' + s.judged + '</b> 项</span><span>命中 <b>' + s.hit + '</b> 项</span>' +
      '<span>命中率 <b>' + (s.rate == null ? '—' : (s.rate * 100).toFixed(1) + '%') + '</b></span></div>';
  }

  function render() { renderList(); renderStats(); }

  /* ---------------------------- 初始化 ---------------------------------- */
  document.addEventListener('DOMContentLoaded', function () {
    $('ib-upload').onclick = function () { upload($('ib-files').files); };
    $('ib-refresh').onclick = function () { load(); };
    $('ib-link-save').onclick = saveLink;
    $('ib-review-run').onclick = runReview;
    $('ib-date').onchange = renderLinkTable;
    probeMode().then(function () {
      if (!serverMode) { $('ib-link-save').disabled = true; $('ib-review-run').disabled = true; }
      return load();
    });
  });
})();
