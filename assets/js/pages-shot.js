/* ==========================================================================
   竞析 JINGXI · 截图预测清单（页面）
   --------------------------------------------------------------------------
   一条独立的截图识别线：
     投喂截图 → 逐场识读（日期 / 编号 / 场子 / 主客队 / 预测结果）
     → 映射到官方「赛事预测清单」骨架 → 人工核准（可手改）
     → 按「确认」才正式联动串关模拟。

   三条硬规则（用户口径）：
     1. 截图里有的玩法照搬：一格两个结果就留两个，不压缩成「概率最高一条」；
     2. 截图没给的玩法留空，不补、不猜；
     3. 赔率一律取官方 SP，截图没有赔率。
   ========================================================================== */
(function (global) {
  'use strict';

  var JX = global.JX, U = JX.U;
  var S = JX.shot;
  var D = global.JX_DATA;

  var PLAYS = S.PLAYS;
  var PLAY_OFFICIAL = { '胜平负': 'hasHad', '让球胜平负': 'hasHhad', '总进球': 'hasTtg', '半全场': 'hasHafu', '比分': 'hasCrs' };

  var state = { date: '', doc: null, dates: [], loaded: false, dirty: 0, recognizing: false, msg: '', msgCls: '', showUnmatched: false };

  function bjDate(d) {
    d = d || new Date();
    var bj = new Date(d.getTime() + 8 * 3600 * 1000);
    var p = function (n) { return (n < 10 ? '0' : '') + n; };
    return bj.getUTCFullYear() + '-' + p(bj.getUTCMonth() + 1) + '-' + p(bj.getUTCDate());
  }

  /* 官方场次索引（只读官方数据，用于显示 SP 与玩法可用性） */
  function matchOf(row) {
    var ms = (D && D.matches) || [];
    for (var i = 0; i < ms.length; i++) {
      var m = ms[i];
      if (row.matchId && String(m.matchId) === String(row.matchId)) return m;
    }
    for (var j = 0; j < ms.length; j++) {
      if (String(ms[j].no || '') === String(row.matchNum || row.no)) return ms[j];
    }
    return null;
  }

  /* 这一场是否已开赛：优先用官方赛程判定；没对上官方的行按它自己的时间算 */
  function rowStarted(r) {
    if (!r) return false;
    var m = matchOf(r);
    if (m) return !!(S.started && S.started(m));
    return !!(S.started && S.started({ businessDate: (state.doc && state.doc.date) || state.date, time: r.time }));
  }

  /* 表格里真正显示的行：已开赛的一律不显示；没匹对官方的默认收起 */
  function shownRows() {
    var d = state.doc;
    if (!d || !d.rows) return [];
    return d.rows.filter(function (r) {
      if (rowStarted(r)) return false;
      if (r.matched === false && !state.showUnmatched) return false;
      return true;
    });
  }

  /* 被隐掉的行数（页面顶部要如实交代，不能悄悄少几场） */
  function hiddenStats() {
    var out = { started: 0, unmatched: 0 };
    ((state.doc && state.doc.rows) || []).forEach(function (r) {
      if (rowStarted(r)) { out.started++; return; }
      if (r.matched === false) out.unmatched++;
    });
    return out;
  }

  function loadAll() {
    S.index().then(function (idx) {
      state.dates = idx.dates || [];
      var want = state.date || bjDate();
      /* 关键口径：**没识读过就是空的**。只有本机真正识读/编辑过的那一天才带预测值，
         否则直接给「官方场次骨架 + 空预测列」，避免把历史清单当成刚上传这张图的结果。 */
      if (!S.hasLocal(want)) {
        state.date = want;
        state.doc = skeletonDoc(want);
        state.loaded = true;
        state.dirty = 0;
        render();
        return Promise.resolve();
      }
      return S.load(want).then(function (doc) {
        state.date = want;
        state.doc = doc || skeletonDoc(want);
        state.loaded = true;
        state.dirty = 0;
        render();
      });
    }).catch(function (e) {
      state.loaded = true;
      state.msg = '清单加载失败：' + (e && e.message ? e.message : e);
      state.msgCls = 'err';
      render();
    });
  }

  /* 官方骨架：编号/时间/联赛/主客队来自官方赛程，预测列一律留空 */
  function officialRowsFor(date) {
    var ms = (D && D.matches) || [];
    var dayKey = (date === bjDate()) ? 'today' : null;
    return ms.filter(function (m) {
      /* 已开赛的一律不进骨架：早场开打后补传的图，只留没开打的 */
      if (S.started && S.started(m)) return false;
      if (m.businessDate === date) return true;
      if (dayKey && m.day === dayKey) return true;
      return false;
    }).map(function (m) {
      function has(play, raw) {
        if (!raw) return false;
        if (play === '胜平负') return !!(raw.had && raw.had.h);
        if (play === '让球胜平负') return !!(raw.hhad && raw.hhad.h);
        if (play === '总进球') return !!(raw.ttg && raw.ttg.s0);
        if (play === '比分') return !!(raw.crs && Object.keys(raw.crs).length);
        if (play === '半全场') return !!(raw.hafu && Object.keys(raw.hafu).length);
        return true;
      }
      var raw = m._raw || null;
      return {
        no: String(m.no || '').replace(/\D/g, '').slice(-3),
        matchNum: m.no || '',
        matchId: m.matchId,
        league: m.league || '',
        time: m.kickoff || '',
        home: (m.home && (m.home.short || m.home.name)) || '',
        away: (m.away && (m.away.short || m.away.name)) || '',
        picks: {},
        matched: true,
        nameMatched: true,
        official: raw ? {
          hasHad: has('胜平负', raw), hasHhad: has('让球胜平负', raw), hasTtg: has('总进球', raw),
          hasCrs: has('比分', raw), hasHafu: has('半全场', raw)
        } : null,
        edited: false, note: ''
      };
    });
  }

  function skeletonDoc(date) {
    var rows = officialRowsFor(date);
    return {
      date: date, status: 'empty', source: 'official-skeleton',
      createdAt: null, confirmedAt: null,
      rowCount: rows.length, matchedCount: rows.length,
      plays: PLAYS, rows: rows
    };
  }

  function switchDate(date) {
    if (!date || date === state.date) return;
    if (state.dirty && !global.confirm('当前有 ' + state.dirty + ' 处修改尚未保存，切换日期会丢弃这些修改，继续？')) return;
    state.date = date; state.doc = null; state.loaded = false; state.dirty = 0;
    render();
    if (!S.hasLocal(date)) {
      state.doc = skeletonDoc(date); state.loaded = true; render();
      return;
    }
    S.load(date).then(function (doc) {
      state.doc = doc || skeletonDoc(date); state.loaded = true; render();
    });
  }

  function render() {
    var host = U.byId('shot-body');
    if (!host) return;
    if (!state.loaded) {
      host.innerHTML = head() + '<div class="card"><div class="card-b center muted">正在读取截图清单…</div></div>';
      return;
    }
    host.innerHTML = head() + strip() + msgBox() +
      (state.doc ? (uploadCard() + tableCard() + linkCard()) : emptyCard());
    bind(host);
  }

  /* ------------------------------------------------------------------ 页头 */
  function head() {
    /*  skeletons 用当天日期（state.date），但日期下拉以前只来自 shots.json 的历史日期，
       于是「今天」不在选项里，浏览器默认选中第一个（上次识读的那天），
       出现「下拉 12-13，表格却是 12-16」的错位。把当前日期补进列表即可。 */
    var dates = state.dates.slice();
    if (state.date && dates.indexOf(state.date) < 0) dates.unshift(state.date);
    var opts = dates.map(function (d) {
      return '<option value="' + U.esc(d) + '"' + (d === state.date ? ' selected' : '') + '>' + U.esc(d) + '</option>';
    }).join('');
    return '<div class="pagehead"><div class="wrap">' +
      '<div class="crumb"><a href="index.html">今日预测</a> / 截图预测清单</div>' +
      '<h1>截图预测清单</h1>' +
      '<div class="sub">把<b>一张截图</b>丢进来，像识别身份证一样自动读出<b>日期 · 场次编号 · 场子名称 · 主客队 · 预测结果</b>，' +
      '再按官方「赛事预测清单」的骨架逐场对位。截图只提供预测结果，<b>编号 / 主客队 / 赔率一律取官方</b>；' +
      '识读完成后必须<b>人工核准</b>，按「确认并联动」之后串关模拟才会用它重新搭配。</div>' +
      '</div></div>' +
      '<div class="wrap" style="padding-top:14px;display:flex;gap:10px;align-items:center;flex-wrap:wrap">' +
      '<span class="tiny muted">清单日期</span>' +
      '<select class="shot-sel" id="shot-date">' + (opts || '<option value="">（暂无清单）</option>') + '</select>' +
      batchSel() +
      '<button class="btn-ghost" data-shot-reload>刷新清单</button>' +
      '<span class="tiny muted">数据文件 <code>' +
        (state.date && !S.hasLocal(state.date)
          ? '官方赛程骨架（尚无 shot-' + U.esc(state.date) + '.json）'
          : 'api/inbox/shot-' + U.esc(state.date || 'YYYY-MM-DD') + '.json') +
        '</code></span>' +
      '</div>';
  }

  /* ------------------------------------------------- 状态条（与实时数据条同配色） */
  function strip() {
    var d = state.doc;
    if (!d) {
      return '<div class="wrap"><div class="shot-strip"><div class="sb-in">' +
        '<span class="sb-dot" style="background:#f0bd6a;box-shadow:0 0 0 3px rgba(240,189,106,.22)"></span>' +
        '<span class="sb-txt">截图识读 · 暂无清单</span>' +
        '<span class="sb-meta">还没有任何一天的截图清单</span>' +
        '<span class="sb-right"><span class="shot-badge">未联动</span></span>' +
        '</div></div></div>';
    }
    var ok = d.status === 'confirmed';
    var empty = d.status === 'empty';
    var hs = hiddenStats();
    var shown = shownRows().length;
    var miss = shownRows().filter(function (r) { return r.matched === false; }).length;
    var badge = ok ? '已确认 · 串关可用' : (empty ? '未识读 · 预测列为空' : '草稿 · 未联动');
    return '<div class="wrap"><div class="shot-strip">' +
      '<div class="sb-in">' +
        '<span class="sb-dot"' + (ok ? '' : ' style="background:#f0bd6a;box-shadow:0 0 0 3px rgba(240,189,106,.22)"') + '></span>' +
        '<span class="sb-txt">截图识读 · ' + U.esc(d.date) + '</span>' +
        '<span class="sb-meta">' +
          (empty
            ? '官方赛程骨架 ' + d.rows.length + ' 场 · 预测列留空，等识读'
            : '显示 ' + shown + ' 场 · 匹配 ' + d.matchedCount + '/' + d.rows.length +
              (miss ? ' · 未匹配 ' + miss : '') +
              (hs.started ? ' · 已隐藏 ' + hs.started + ' 场已开赛' : '') +
              (hs.unmatched && !state.showUnmatched ? ' · 已隐藏 ' + hs.unmatched + ' 场未匹对' : '') +
              ' · 玩法 ' + d.plays.filter(function (p) { return usedPlays()[p]; }).length + ' 种') +
        '</span>' +
        '<span class="sb-right">' +
          '<span class="shot-badge' + (ok ? ' ok' : '') + '">' + badge + '</span>' +
        '</span>' +
      '</div></div></div>';
  }

  function usedPlays() {
    var used = {};
    (state.doc ? state.doc.rows : []).forEach(function (r) {
      Object.keys(r.picks || {}).forEach(function (p) { if ((r.picks[p] || []).length) used[p] = 1; });
    });
    return used;
  }

  function msgBox() {
    return '<div class="wrap"><div class="shot-alert ' + (state.msgCls || '') + '" id="shot-alert"' +
      (state.msg ? '' : ' style="display:none"') + '>' + (state.msg || '') + '</div></div>';
  }

  function emptyCard() {
    return '<div class="wrap"><div class="card"><div class="card-h"><h3>① 投喂截图</h3></div>' +
      '<div class="card-b">' + dropZone() +
      '<div class="shot-note mt16 mb0">还没有任何清单。直接把当天的整张截图选（拖）进来即可：' +
      '云视觉模型会逐段读出<b>中文队名 + 数字编号 + 预测胶囊</b>，按官方赛程对位后落在下面的核准表里，' +
      '你核对无误按「确认并联动」，串关模拟就能用它重新搭配。</div>' +
      '</div></div></div>';
  }

  function dropZone() {
    return '<div class="shot-drop" id="shot-drop">' +
      '<input type="file" id="shot-file" accept="image/*" hidden>' +
      '<div class="shot-drop-in">' +
        '<button class="btn-brand" data-shot-pick type="button">选择截图</button>' +
        '<span class="tiny muted">或把图片拖到这里 · 支持 jpg / png</span>' +
      '</div>' +
      '<label class="tiny muted" style="display:flex;align-items:center;gap:6px;margin-top:10px;cursor:pointer">' +
        '<input type="checkbox" id="shot-verify" checked> 识读完自动校准：同一模型换采样再读一遍，逐格比对（两遍不一致的格子标浅红、值不覆盖，留给你拍板）' +
      '</label>' +
      '<div id="shot-prev-wrap" class="shot-prev-wrap" hidden><img id="shot-prev" alt="截图预览"></div>' +
      '<div id="shot-up-msg" class="shot-up-msg"></div>' +
      '</div>';
  }

  /* ------------------------------------------------------------------ ① 投喂 */
  function uploadCard() {
    return '<div class="wrap"><div class="card"><div class="card-h"><h3>① 投喂截图</h3>' +
      '<span class="hint">一张图 = 一天的全部场次</span></div><div class="card-b">' +
      dropZone() +
      '<div class="shot-note mt16">识读口径：截图里有的玩法<b>照搬</b>（一格两个结果就留两个，不压缩成「概率最高一条」）；' +
      '截图没给的玩法<b>留空不补</b>；值里带「让」字归<b>让球胜平负</b>，不带归标准胜平负；' +
      '截图没有赔率，<b>赔率一律取官方 SP</b>。识读走云视觉模型（本地 OCR 读不出彩色胶囊里的小字），' +
      '结果先落为草稿，下面是核准表格。长图约 2~3 分钟先出全部场次；勾了自动校准会再跑第二遍逐格比对，' +
      '<b>不一致只标红、不改值</b>，由你拍板。</div>' +
      '</div></div></div>';
  }

  /* 同一日期可能并存多个识读批次：这里选择「当前查看/联动」的那一份 */
  function batchSel() {
    if (!state.doc || !state.doc.batchId) return '';
    var list = S.batches(state.doc.date);
    if (list.length < 2) return '<span class="tiny muted">批次 1/1</span>';
    var opt = list.map(function (b, i) {
      var d = String(b.createdAt || '').slice(5, 16).replace('T', ' ');
      var tag = b.status === 'confirmed' ? ' 已确认' : '';
      return '<option value="' + U.esc(b.id) + '"' + (b.id === state.doc.batchId ? ' selected' : '') + '>' +
        '批次 ' + (list.length - i) + ' · ' + U.esc(d) + tag + '</option>';
    }).join('');
    return '<select class="shot-sel" id="shot-batch" title="每次识读都是一份独立批次，互不覆盖">' + opt + '</select>' +
      '<button class="btn-ghost" data-shot-dropbatch title="只删这一份批次">删掉这批</button>';
  }

  function calTotals() {
    var t = { rows: 0, sold: 0, ok: 0, miss: 0, bad: 0, unsold: 0, diff: 0, missPlays: {}, badPlays: {} };
    shownRows().forEach(function (r) {
      t.rows++;
      var c = calOf(r);
      t.sold += c.total; t.ok += c.ok;
      t.miss += c.missing.length; t.bad += c.invalid.length; t.unsold += c.unsold.length;
      t.diff += Object.keys(r.verify || {}).filter(function (k) { return k !== '__all'; })
        .filter(function (k) { return !(r.reviewed && r.reviewed[k]); }).length;
      c.missing.forEach(function (p) { t.missPlays[p] = (t.missPlays[p] || 0) + 1; });
      c.invalid.forEach(function (p) { t.badPlays[p] = (t.badPlays[p] || 0) + 1; });
    });
    return t;
  }

  function calStrip() {
    if (!state.doc || state.doc.status === 'empty') return '';
    if (!calStripInner()) return '';
    return '<div class="shot-acts" id="shot-cal" style="border-top:1px dashed var(--line)">' + calStripInner() + '</div>';
  }

  /* 只算里面的内容：改格子时要就地刷新（不整页重绘，光标不跳） */
  function calStripInner() {
    var t = calTotals();
    if (!t.sold) return '';
    var top = Object.keys(t.missPlays).sort(function (a, b) { return t.missPlays[b] - t.missPlays[a]; })
      .map(function (p) { return p + ' ' + t.missPlays[p]; }).slice(0, 3).join('、');
    var badTop = Object.keys(t.badPlays).map(function (p) { return p + ' ' + t.badPlays[p]; }).slice(0, 3).join('、');
    var clean = !t.miss && !t.bad && !t.unsold && !t.diff;
    return '<span class="tiny' + (clean ? ' muted' : '') + '">' +
      (clean ? '✓ 自动校准通过：' : '⚑ 自动校准：') +
      t.ok + '/' + t.sold + ' 格合规' +
      (t.diff ? ' · 两遍识读不一致 ' + t.diff + ' 格' : '') +
      (t.miss ? ' · 空 ' + t.miss + ' 格' + (top ? '（' + U.esc(top) + '）' : '') : '') +
      (t.bad ? ' · 错值 ' + t.bad + ' 格' + (badTop ? '（' + U.esc(badTop) + '）' : '') : '') +
      (t.unsold ? ' · 官方未开售却填了 ' + t.unsold + ' 格' : '') +
      '</span><span class="spacer"></span>' +
      '<button class="btn-ghost" data-shot-calib' + ((t.bad || t.unsold) ? '' : ' disabled') +
      ' title="按官方口径：清掉官方没开卖的玩法、删掉不合法的值；空的格子无法凭空补，会列出来让人工核">按官方口径修正</button>';
  }

  /* ------------------------------------------------------------ ② 核准表格 */
  /* 被隐藏的场次要如实交代：几场已开赛、几场没匹对，且都能一键展开看看 */
  function hiddenBar(hs) {
    if (!hs || (!hs.started && !hs.unmatched)) return '';
    var bits = [];
    if (hs.started) bits.push('<b>' + hs.started + '</b> 场已开赛（不参与联动）');
    if (hs.unmatched) bits.push('<b>' + hs.unmatched + '</b> 场没匹对官方（编号/主客队不一致，不参与联动）');
    return '<div class="shot-acts" style="border-top:1px dashed var(--line);background:var(--panel-2)">' +
      '<span class="tiny muted">已隐藏：' + bits.join(' · ') + '</span><span class="spacer"></span>' +
      (hs.unmatched
        ? '<button class="btn-ghost" data-shot-showun>' + (state.showUnmatched ? '收起未匹对的 ' + hs.unmatched + ' 场' : '显示未匹对的 ' + hs.unmatched + ' 场') + '</button>'
        : '') +
      '</div>';
  }

  function tableCard() {
    var d = state.doc;
    var ok = d.status === 'confirmed';
    var empty = d.status === 'empty';
    var list = shownRows();
    var hs = hiddenStats();
    var rows = list.map(rowHTML).join('');
    var head2 = '<tr><th>编号</th><th>时间</th><th>联赛</th><th>主队</th><th>客队</th>' +
      PLAYS.map(function (p) { return '<th>' + p + '</th>'; }).join('') +
      '<th>核对</th></tr>';
    var tableBody = list.length
      ? '<div class="card-b flush"><div class="scrollx"><table class="shot-tbl"><thead>' + head2 + '</thead><tbody id="shot-rows">' + rows + '</tbody></table></div></div>'
      : '<div class="card-b center muted">当前没有可核准的场次' +
        (hs.started || hs.unmatched ? '：已开赛 / 未匹对官方的场次已被隐藏（见上方说明）。' : '。') + '</div>';
    return '<div class="wrap mt16"><div class="card">' +
      '<div class="card-h"><h2>② 人工核准 · ' + list.length + ' 场</h2>' +
        '<span class="hint">' + (empty
          ? '尚未识读 · 预测列留空，上传截图后自动填入'
          : '直接改格子即可；多个结果用逗号分隔（如 <code>主胜,平局</code>）') + '</span></div>' +
      tableBody +
      hiddenBar(hs) +
      calStrip() +
      '<div class="shot-acts">' +
        (ok
          ? '<button class="btn-ghost" data-shot-save>保存修改</button>' +
            '<button class="btn-brand" data-shot-undo>撤销确认（退回草稿）</button>'
          : '<button class="btn-brand" data-shot-confirm' + ((unmatchedCount() || empty) ? ' disabled' : '') + '>确认并联动</button>' +
            '<button class="btn-ghost" data-shot-save' + (empty ? ' disabled' : '') + '>保存草稿</button>') +
        '<button class="btn-ghost" data-shot-export>导出 JSON</button>' +
        '<span class="spacer"></span>' +
        '<span class="tiny muted" id="shot-dirty">' + (state.dirty ? '有 ' + state.dirty + ' 处修改待保存' : (ok ? '当前状态：已确认' : (empty ? '当前状态：未识读' : '当前状态：草稿（未联动）'))) + '</span>' +
        '<button class="btn-ghost" data-shot-reset' + (empty ? ' disabled' : '') + '>清空当前值</button>' +
      '</div>' +
      (empty
        ? '<div class="shot-acts" style="border-top:1px dashed var(--line);background:var(--panel-2);color:var(--ink-2)">' +
          '下面是官方赛程骨架，<b>预测列故意留空</b>：上传当天截图、识读完成后才会填进来。' +
          '也可以手工填，填完同样能按「确认并联动」。</div>' : '') +
      (unmatchedCount() && !ok
        ? '<div class="shot-acts" style="border-top:1px dashed var(--line);background:var(--warn-soft);color:var(--warn)">' +
          '有 <b>' + unmatchedCount() + '</b> 场没和官方赛程对上（编号或主客队不一致），补齐预测结果后即可确认。' +
          '对不上的场次不会参与联动。</div>' : '') +
      '</div></div>';
  }

  function unmatchedCount() {
    return shownRows().filter(function (r) { return r.matched === false; }).length;
  }

  /* 一格的状态 = 这格到底能不能用：
       off     官方未开售、也空着（正常）
       unsold  官方未开售却填了值
       miss    官方开售但空着（缺）
       bad     值不在该玩法的合法选项里
       diff    两遍识读不一致（必须人工拍板）
       rev     人工已经复核过这一格
       ok      自动校准通过，等着人工复核 */
  function cellState(r, play) {
    var vals = (r.picks && r.picks[play]) || [];
    var key = PLAY_OFFICIAL[play];
    var sold = !r.official || r.official[key] !== false;
    if (!sold) return vals.length ? 'unsold' : 'off';
    if (!vals.length) return 'miss';
    if (vals.some(function (v) { return !S.legal(play, v); })) return 'bad';
    if (r.reviewed && r.reviewed[play]) return 'rev';
    if (r.verify && r.verify[play]) return 'diff';
    return 'ok';
  }

  function rowHTML(r) {
    var m = matchOf(r);
    var cal = calOf(r);
    var allDiff = !!(r.verify && r.verify.__all);
    var cells = PLAYS.map(function (play) {
      var key = PLAY_OFFICIAL[play];
      var has = !r.official || r.official[key] !== false;
      var vals = r.picks[play] || [];
      var val = vals.join(',');
      var st = cellState(r, play);
      var tip = spTip(m, play, vals);
      var vv = r.verify && r.verify[play];
      if (vv) tip = (tip ? tip + ' ｜ ' : '') + '两遍识读不一致：识读 ' + (vv.a || '空') + ' ／ 复核 ' + (vv.b || '空');
      var cls = 'pk' + (val ? ' on' : '') + (st === 'bad' || st === 'unsold' ? ' bad' : '') + (st === 'miss' ? ' miss' : '');
      return '<td class="ct ct-' + st + '">' +
        '<input class="' + cls + '" data-pk="' + U.esc(r.no + '|' + play) + '"' +
        ' value="' + U.esc(val) + '" placeholder="' + (has ? '—' : '官方未开') + '"' +
        (has ? '' : ' disabled') + (tip ? ' title="' + U.esc(tip) + '"' : '') + '>' +
        (st === 'bad' ? '<i class="cell-bad" title="这个值不是「' + U.esc(play) + '」的合法选项">!</i>' : '') +
        (st === 'diff' ? '<i class="cell-diff" title="两遍识读不一致，请人工确认">≠</i>' : '') +
        '</td>';
    }).join('');

    /* 核对列：不再只说「名称一致」，要报玩法覆盖与问题 */
    var bits = [];
    if (r.matched === false) bits.push('<span class="shot-chk bad">✗ 未匹配官方</span>');
    else {
      var head = cal.total ? (cal.ok + '/' + cal.total + ' 玩法') : '—';
      var bads = cal.missing.length + cal.invalid.length + cal.unsold.length;
      var cls2 = bads ? 'warn' : 'ok';
      bits.push('<span class="shot-chk ' + cls2 + '">' +
        (cls2 === 'ok' ? '✓ ' : '⚠ ') + head + '</span>');
      if (cal.missing.length) bits.push('<span class="tiny muted">缺 ' + U.esc(cal.missing.join('、')) + '</span>');
      if (cal.invalid.length) bits.push('<span class="tiny" style="color:var(--win)">错值 ' + U.esc(cal.invalid.join('、')) + '</span>');
      if (cal.unsold.length) bits.push('<span class="tiny muted">未开售 ' + U.esc(cal.unsold.join('、')) + '</span>');
      if (allDiff) bits.push('<span class="tiny" style="color:var(--win)">第一遍漏读，这是复核补的</span>');
    }
    return '<tr data-no="' + U.esc(r.no) + '" data-batch="' + U.esc(state.doc && state.doc.batchId || '') + '"' +
      (r.matched === false ? ' class="unmatched"' : '') + '>' +
      '<td class="shot-no">' + U.esc(r.matchNum || (r.matched === false ? '—' : r.no)) + '</td>' +
      '<td class="num">' + U.esc(r.time || '—') + '</td>' +
      '<td class="shot-lg">' + U.esc(r.league || '—') + '</td>' +
      '<td class="shot-team"><b>' + U.esc(r.home || '—') + '</b></td>' +
      '<td class="shot-team">' + U.esc(r.away || '—') + '</td>' +
      cells +
      '<td>' + bits.join(' ') + (r.edited ? ' <span class="tiny muted">已手改</span>' : '') + '</td>' +
      '</tr>';
  }

  function spTip(m, play, sels) {
    if (!m || !sels || !sels.length) return '';
    var parts = [];
    sels.forEach(function (s) {
      var sp = S.oddsOf(m, play, s);
      parts.push(s + (sp ? ' @' + sp.toFixed(2) : ' @无'));
    });
    return '官方 SP：' + parts.join(' · ');
  }

  /* ------------------------------------------------------------------ ③ 联动 */
  function linkCard() {
    var ok = state.doc.status === 'confirmed';
    return '<div class="wrap mt16"><div class="card"><div class="card-h"><h3>③ 与串关模拟的联动</h3>' +
      '<span class="hint">' + (ok ? '已确认 · 可在串关模拟里选作数据源' : '草稿不联动') + '</span></div>' +
      '<div class="card-b">' +
      '<div class="mini-grid">' +
        '<div><div class="mg-l">清单状态</div><div class="mg-v">' + (ok ? '已确认' : '草稿') + '</div></div>' +
        '<div><div class="mg-l">可联动场次</div><div class="mg-v">' + shownRows().filter(function (r) { return r.matched !== false; }).length + ' 场</div></div>' +
        '<div><div class="mg-l">确认时间</div><div class="mg-v" style="font-size:13px">' + (ok && state.doc.confirmedAt ? U.esc(String(state.doc.confirmedAt).slice(0, 16).replace('T', ' ')) + ' UTC' : '—') + '</div></div>' +
      '</div>' +
      '<p class="small muted mt16 mb0">' +
      (ok
        ? '串关模拟顶部「数据来源」切到<b>截图预测清单</b>，就会用这 ' + state.doc.rows.length + ' 场的截图结果重新枚举组合；赔率仍取官方 SP。' +
          '官方推荐那条线完全不受影响，随时可以切回去。'
        : '草稿状态<b>不会</b>被串关模拟使用——这是硬门禁。核准无误后点「确认并联动」，状态变为已确认才会开放数据源切换。') +
      '</p>' +
      '<div class="mt16"><a class="btn-brand" href="sim.html?src=shot" style="text-decoration:none;display:inline-block">去串关模拟（数据源：截图清单）</a></div>' +
      '</div></div></div>';
  }

  /* -------------------------------------------------------------------- 事件 */
  function bind(host) {
    var sel = U.byId('shot-date');
    if (sel) sel.addEventListener('change', function () { switchDate(this.value); });

    var reload = host.querySelector('[data-shot-reload]');
    if (reload) reload.addEventListener('click', function () {
      state.loaded = false; state.doc = null; render(); loadAll();
    });

    /* 上传 */
    var file = U.byId('shot-file');
    var pick = host.querySelector('[data-shot-pick]');
    if (pick && file) pick.addEventListener('click', function () { file.click(); });
    if (file) file.addEventListener('change', function () { onFile(this.files && this.files[0]); });
    var drop = U.byId('shot-drop');
    if (drop) {
      ['dragenter', 'dragover'].forEach(function (ev) {
        drop.addEventListener(ev, function (e) { e.preventDefault(); drop.classList.add('on'); });
      });
      ['dragleave', 'drop'].forEach(function (ev) {
        drop.addEventListener(ev, function (e) { e.preventDefault(); drop.classList.remove('on'); });
      });
      drop.addEventListener('drop', function (e) {
        var f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
        if (f) onFile(f);
      });
    }

    /* 单元格编辑（委托一次即可，重复渲染不再叠加监听） */
    if (host.addEventListener && !host.__pkBound) {
      host.__pkBound = true;
      host.addEventListener('input', onCellInput);
    }

    var bsel = U.byId('shot-batch');
    if (bsel) bsel.addEventListener('change', function () {
      var d = S.setActive(state.doc.date, this.value);
      if (d) { state.doc = d; state.dirty = 0; render(); }
    });

    var dropBatch = host.querySelector('[data-shot-dropbatch]');
    if (dropBatch) dropBatch.addEventListener('click', function () {
      if (!global.confirm('只删掉当前这一份识读批次，其它批次和别人识读的结果都不受影响，确定？')) return;
      state.doc = S.removeBatch(state.doc.date, state.doc.batchId);
      state.dirty = 0;
      flash('这一份批次已删除。', 'ok');
      render();
    });

    var calib = host.querySelector('[data-shot-calib]');
    if (calib) calib.addEventListener('click', doCalibrate);

    /* 显示 / 收起没匹对官方的场次（数据一直在，只是默认不显示） */
    var showun = host.querySelector('[data-shot-showun]');
    if (showun) showun.addEventListener('click', function () {
      state.showUnmatched = !state.showUnmatched;
      render();
    });

    var save = host.querySelector('[data-shot-save]');
    if (save) save.addEventListener('click', function () { doSave(false); });

    var confirmBtn = host.querySelector('[data-shot-confirm]');
    if (confirmBtn) confirmBtn.addEventListener('click', function () { doSave(true); });

    var undo = host.querySelector('[data-shot-undo]');
    if (undo) undo.addEventListener('click', function () {
      if (!global.confirm('撤销确认后，串关模拟将不能再用这份清单，确定退回草稿？')) return;
      state.doc = S.setStatus(state.doc.date, 'draft');
      state.dirty = 0;
      flash('已撤销确认，清单退回草稿状态（不联动串关）。', 'ok');
      render();
    });

    var reset = host.querySelector('[data-shot-reset]');
    if (reset) reset.addEventListener('click', function () {
      if (!global.confirm('将清空表格里所有预测值（官方场次骨架保留，已确认状态一并撤销），确定？')) return;
      S.reset(state.doc.date).then(function () {
        state.doc = skeletonDoc(state.doc.date || state.date);
        state.dirty = 0;
        flash('已清空当前预测值，回到「未识读」状态；重新上传截图即可重新识读。', 'ok');
        render();
      });
    });

    var exp = host.querySelector('[data-shot-export]');
    if (exp) exp.addEventListener('click', function () { doExport(); });
  }

  /* 单元格编辑：值里的「让」字决定归属（让球胜平负 / 标准胜平负） */
  function onCellInput(e) {
    var t = e.target;
    if (!t || !t.getAttribute || !t.getAttribute('data-pk') || !state.doc) return;
    var parts = t.getAttribute('data-pk').split('|');
    var no = parts[0], play = parts[1];
    var row = (state.doc.rows || []).filter(function (r) { return String(r.no) === no; })[0];
    if (!row) return;
    var sels = S.parsePicks(t.value);
    /* 落在错误列的值自动归位（带「让」→ 让球；不带 → 胜平负） */
    var stray = sels.filter(function (s) {
      var np = S.playOfValue(s);
      return np && np !== play;
    });
    if (stray.length) {
      sels = sels.filter(function (s) { return stray.indexOf(s) < 0; });
      stray.forEach(function (s) {
        var np = S.playOfValue(s);
        var arr = row.picks[np] || (row.picks[np] = []);
        if (arr.indexOf(s) < 0) arr.push(s);
        var el2 = document.querySelector('[data-pk="' + no + '|' + np + '"]');
        if (el2) { el2.value = arr.join(','); el2.classList.add('on'); }
      });
      t.value = sels.join(',');
      flash('「' + U.esc(stray.join('、')) + '」按规则归入「' +
        U.esc(S.playOfValue(stray[0])) + '」列，已自动挪过去（值里带「让」字归让球玩法）。');
    }
    if (sels.length) row.picks[play] = sels; else delete row.picks[play];
    row.edited = true;
    row.matched = true;
    /* 人工碰过这一格 = 已复核：底色转浅蓝，不再算「两遍不一致」 */
    (row.reviewed || (row.reviewed = {}))[play] = 1;
    if (row.verify) delete row.verify[play];
    t.classList.toggle('on', !!sels.length);
    /* 立刻刷新这一格的底色 + 就地刷新校准条（不整页重绘，光标不跳） */
    var td = t.parentNode;
    if (td && td.className !== undefined) {
      td.className = 'ct ct-' + cellState(row, play);
      /* 人工改过之后，「≠ / !」这些系统标记要一并撤掉，别和人的判断打架 */
      var marks = td.querySelectorAll('.cell-diff, .cell-bad');
      for (var mi = 0; mi < marks.length; mi++) marks[mi].parentNode.removeChild(marks[mi]);
    }
    t.classList.toggle('bad', cellState(row, play) === 'bad');
    var cal = U.byId('shot-cal');
    if (cal) {
      cal.innerHTML = calStripInner();
      var calBtn = cal.querySelector('[data-shot-calib]');
      if (calBtn) calBtn.addEventListener('click', doCalibrate);
    }
    state.dirty++;
    var dt = U.byId('shot-dirty');
    if (dt) dt.textContent = '有 ' + state.dirty + ' 处修改待保存';
  }

  function anyPick() {
    return shownRows().some(function (r) {
      return Object.keys(r.picks || {}).some(function (k) { return (r.picks[k] || []).length; });
    });
  }

  /* 按官方口径修正：官方没开卖的玩法清空；不合法的值删掉。
     空的格子**不能凭空补**（截图没给就是没给），只列出来让人工核。 */
  function doCalibrate() {
    var d = state.doc;
    if (!d || !d.rows) return;
    var dropped = 0;
    d.rows.forEach(function (r) {
      PLAYS.forEach(function (p) {
        var key = PLAY_OFFICIAL[p];
        var sold = !r.official || r.official[key] !== false;
        var vals = r.picks[p] || [];
        if (!vals.length) return;
        if (!sold) { delete r.picks[p]; dropped += vals.length; r.edited = true; return; }
        var keep = vals.filter(function (v) { return S.legal(p, v); });
        if (keep.length !== vals.length) {
          dropped += vals.length - keep.length;
          if (keep.length) r.picks[p] = keep; else delete r.picks[p];
          r.edited = true;
        }
      });
    });
    var t = calTotals();
    state.doc = S.saveRows(d.date, S.snapshotRows(d), d.batchId) || d;
    state.dirty = 0;
    flash('已按官方口径修正：删掉 ' + dropped + ' 个不该存在的值。' +
      (t.miss ? '仍有 ' + t.miss + ' 格是空的（截图没给，不能凭空补），请人工核。' : '玩法已齐。'), 'ok');
    render();
  }

  function doSave(confirmIt) {
    var d = state.doc;
    if (confirmIt && (d.status === 'empty' || !anyPick())) {
      flash('还没有任何预测值：先上传截图识读（或手工填几场），再按「确认并联动」。', 'err');
      render();
      return;
    }
    if (confirmIt && unmatchedCount()) {
      flash('还有 ' + unmatchedCount() + ' 场没和官方赛程对上，先把它们补齐或清空，再确认。', 'err');
      render();
      return;
    }
    var rows = S.snapshotRows(d);
    if (confirmIt) {
      var saved = S.saveRows(d.date, rows, d.batchId) || d;
      state.doc = S.setStatus(d.date, 'confirmed', saved.batchId) || saved;
      state.dirty = 0;
      flash('已确认并联动：' + rows.length + ' 场的截图结果现在可以在串关模拟里选作数据源了。', 'ok');
    } else {
      state.doc = S.saveRows(d.date, rows, d.batchId) || d;
      state.dirty = 0;
      flash('已保存为草稿（未联动）。核准完成后记得按「确认并联动」。', 'ok');
    }
    render();
  }

  function doExport() {
    var d = state.doc;
    var rows = S.snapshotRows(d);
    /* 被隐藏的行也一起导出（数据不丢），但打上 hidden 方便区分 */
    d.rows.forEach(function (r, i) {
      if (!rows[i]) return;
      if (rowStarted(r)) rows[i].hidden = 'started';
      else if (r.matched === false) rows[i].hidden = 'unmatched';
    });
    var out = {
      _note: '截图预测清单（人工核准后导出）。hidden=started 为已开赛、hidden=unmatched 为没匹对官方，两者都不参与联动。把本文件放到 api/inbox/shot-' + d.date + '.json 即可长期生效。',
      date: d.date, status: d.status, source: d.source || 'vision',
      createdAt: d.createdAt, confirmedAt: d.confirmedAt,
      rowCount: rows.length, matchedCount: d.matchedCount,
      plays: PLAYS, rows: rows
    };
    var blob = new Blob([JSON.stringify(out, null, 1)], { type: 'application/json' });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'shot-' + d.date + '.json';
    document.body.appendChild(a); a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 0);
    flash('已导出 shot-' + d.date + '.json（含当前修改与状态）。把它发给我，我提交进仓库后所有人可见。', 'ok');
  }

  /* --------------------------------------------------------------- 真识读
     上传 → 云视觉模型逐段识读 → 与官方赛程按「编号 + 主客队」对齐 → 落为草稿。
     两段式（实测口径）：
       ① 先出结果：一张长图 2~3 分钟就看到全部场次，浅黄等着你复核；
       ② 再自动校准：勾了「双读校准」才跑第二遍（同模型不同采样），
          逐格比对第一遍，**只标红不改值** —— 第二遍也可能读错。
     失败不静默：把云服务返回的 code 翻成人话显示在投喂区。 */
  function onFile(f) {
    if (!f) return;
    if (!/^image\//.test(f.type)) { flash('只支持图片文件。', 'err'); return; }
    if (state.recognizing) { flash('上一张还在识读，等它出结果再传。', 'warn'); return; }
    var box = U.byId('shot-prev-wrap'), img = U.byId('shot-prev');
    try { img.src = URL.createObjectURL(f); box.hidden = false; } catch (e) { }
    if (!JX.cloud) { flash('云识读模块未加载（cloud.js），无法识别。', 'err'); return; }

    state.recognizing = true;
    state.msg = '';
    var box2 = U.byId('shot-verify');
    var wantVerify = !(box2 && box2.checked === false);
    var step = function (text, pct) { progress(text, pct); };
    progress('正在准备识读引擎…', 0);

    return JX.cloud.recognize(f, step)
      .then(function (recog) {
        var doc = buildDocFrom(recog);
        if (!doc.rows.length) {
          state.recognizing = false;
          progress('没读到任何一场：确认这张图是竞彩预测截图，或换一张更清晰的。', 100, true);
          return;
        }
        state.dates = (state.dates.indexOf(doc.date) < 0 ? [doc.date].concat(state.dates) : state.dates);
        state.date = doc.date;
        /* 每次识读都是**新批次**：上一张图的结果原封不动留着，绝不覆盖 */
        state.doc = S.addBatch(doc.date, S.snapshotRows(doc), {
          source: 'cloud-vision',
          image: { name: (f && f.name) || '', size: (f && f.size) || 0, at: new Date().toISOString() }
        }) || doc;
        state.dirty = 0;
        var hs = hiddenStats();
        state.msg = '识读完成：' + doc.rows.length + ' 场，匹配官方 ' + doc.matchedCount + ' 场' +
          (doc.skipped ? '，已跳过 ' + doc.skipped + ' 场已开赛' : '') +
          '；底色浅黄＝待你复核' +
          (hs.unmatched ? '；另有 ' + hs.unmatched + ' 场没匹对官方，已收起（不参与联动）' : '') +
          '。这是一份独立批次（编号 ' + String(state.doc.batchId || '').slice(-4) + '），不会影响之前的识读结果。';
        state.msgCls = 'ok';
        /* 第一遍已落库：复核失败也不影响已出的结果，所以先渲染再复核 */
        if (wantVerify && JX.cloud.canRecheck && JX.cloud.canRecheck()) {
          state.msg += ' 正在自动校准：再跑一遍逐格比对，这期间表格先只读（不耽误你先看结果）。';
          render();
          return verifyPass(doc);
        }
        state.recognizing = false;
        render();
      })
      .catch(function (e) {
        state.recognizing = false;
        progress('识读失败：' + JX.cloud.explain(e), 100, true);
      });
  }

  /* 第二遍：逐段复核 → 差异只标红不改值 → 写回当前批次
     · 逐格不一致：值保留第一遍，格子标浅红，等你拍板（改一格就转浅蓝）
     · 只有复核读到的整场：补进表格（标「第一遍漏读」），不补就永远看不见 */
  function verifyPass(doc) {
    return JX.cloud.recheck(function (text) { progress(text, 0); })
      .then(function (out) {
        var diffs = (out && out.diffs) || [];
        var b = state.doc && state.doc.batchId;
        var cells = diffs.filter(function (x) { return !x.all; });
        var extras = diffs.filter(function (x) { return x.all && x.row; });
        var added = 0;

        if (b && extras.length) {
          var add = buildDocFrom({ date: state.doc.date, rows: extras.map(function (x) { return x.row; }) });
          var have = {};
          (state.doc.rows || []).forEach(function (r) { have[String(r.no)] = 1; });
          var fresh = add.rows.filter(function (r) { return !have[String(r.no)]; });
          if (fresh.length) {
            var nd0 = S.saveRows(state.doc.date,
              (state.doc.rows || []).concat(S.snapshotRows({ rows: fresh })), b);
            if (nd0) state.doc = nd0;
            added = fresh.length;
          }
        }
        if (b && diffs.length) {
          var nd = S.patchVerify(state.doc.date, b, diffs);
          if (nd) state.doc = nd;
        }

        state.recognizing = false;
        if (!cells.length && !added) {
          state.msg = '自动校准完成：' + out.slices + ' 段逐格比对，两遍完全一致（全部浅黄，等你复核）。';
          state.msgCls = 'ok';
        } else {
          state.msg = '自动校准完成：' + out.slices + ' 段里两遍不一致 ' +
            (cells.length ? cells.length + ' 格（已标浅红，值保留识读结果不覆盖，请你逐格拍板）' : '0 格') +
            (added ? '；另有 ' + added + ' 场只有复核读到，已补进表格并标「第一遍漏读」' : '') + '。';
          state.msgCls = 'warn';
        }
        render();
        progress(state.msg, 100, state.msgCls === 'warn');
        return state.msg;
      })
      .catch(function (e) {
        state.recognizing = false;
        var m = '识读结果已经出好了（可以照常复核、确认联动），只是自动校准没跑完：' + JX.cloud.explain(e);
        state.msg = m;
        state.msgCls = 'warn';
        render();
        progress(m, 100, true);
      });
  }

  function progress(text, pct, isErr) {
    var el = U.byId('shot-up-msg');
    if (!el) return;
    el.className = 'shot-up-msg on';
    el.innerHTML = '<b style="color:' + (isErr ? 'var(--win)' : 'var(--brand)') + '">' +
      U.esc(text) + '</b>' +
      (pct > 0 && pct < 100 ? '<div class="shot-bar"><i style="width:' + pct + '%"></i></div>' : '');
  }

  /* 识别结果 → 清单文档（与官方赛程双向对齐）
     口径（用户确认版）：
       · 图里没有编号 → 一律按「主队 + 客队」对位，编号由官方反查；
       · 五个玩法键都要读，一格几个值就几个值，不合并、不挑「最可能」；
       · 已开赛的场次直接丢弃（不写入、不联动）；
       · 上一张图的结果绝不能被这一张改写 —— 每次识读是**新批次**。 */
  function picksFrom(r) {
    var out = {};
    function put(play, raw) {
      String(raw == null ? '' : raw).split(/[\/,，、;；|\s]+/).forEach(function (v) {
        var val = normSel(play, v);
        if (!val) return;
        var target = S.playOfValue(val) || play;
        if (PLAYS.indexOf(target) < 0) target = play;
        var arr = out[target] || (out[target] = []);
        if (arr.indexOf(val) < 0) arr.push(val);
      });
    }
    if (r.plays && typeof r.plays === 'object') {
      Object.keys(r.plays).forEach(function (p) { put(p, r.plays[p]); });
    } else if (r.picks && typeof r.picks === 'object') {
      Object.keys(r.picks).forEach(function (p) {
        var v = r.picks[p];
        put(p, Array.isArray(v) ? v.join('/') : v);
      });
    }
    return out;
  }

  function buildDocFrom(recog) {
    var ms = (D && D.matches) || [];
    function digits(v) { return String(v == null ? '' : v).replace(/\D/g, ''); }
    function sameName(official, given) {
      if (!official || !given) return false;
      var a = String(official), b = String(given);
      return a === b || a.indexOf(b) > -1 || b.indexOf(a) > -1;
    }
    function findOff(r) {
      if (r.home && r.away) {
        for (var j = 0; j < ms.length; j++) {
          var m = ms[j];
          if (sameName(m.home && (m.home.short || m.home.name), r.home) &&
            sameName(m.away && (m.away.short || m.away.name), r.away)) return m;
        }
      }
      if (r.no) {
        var no = ('00' + digits(r.no)).slice(-3);
        for (var i = 0; i < ms.length; i++) {
          if (digits(ms[i].no).slice(-3) === no) return ms[i];
        }
      }
      return null;
    }

    var rows = [], skipped = 0, un = 0;
    (recog.rows || []).forEach(function (r) {
      var off = findOff(r);
      if (off && S.started && S.started(off)) { skipped++; return; }
      /* 没对上官方的场次没有编号：给一个 u1/u2… 的内部键，
         否则每行都叫 "00"，台面上的格子会撞 data-pk，改 A 行其实改的是 B 行 */
      var key = off ? String(digits(off.no)).slice(-3) : ('u' + (++un));
      rows.push({
        no: key,
        matchNum: off ? off.no : '',
        matchId: off ? off.matchId : null,
        league: (off && off.league) || r.league || '',
        time: (off && off.kickoff) || r.time || '',
        home: (off && (off.home.short || off.home.name)) || r.home || '',
        away: (off && (off.away.short || off.away.name)) || r.away || '',
        picks: picksFrom(r),
        /* 双读校准的差异跟着行走，否则一落批次就丢了 */
        verify: r.verify || null,
        reviewed: null,
        matched: !!off,
        nameMatched: !!off && !!r.home,
        official: off ? {
          hasHad: !!(off._raw && off._raw.had && off._raw.had.h),
          hasHhad: !!(off._raw && off._raw.hhad && off._raw.hhad.h),
          hasTtg: !!(off._raw && off._raw.ttg && off._raw.ttg.s0),
          hasCrs: !!(off._raw && off._raw.crs && Object.keys(off._raw.crs).length),
          hasHafu: !!(off._raw && off._raw.hafu && Object.keys(off._raw.hafu).length)
        } : null,
        edited: false,
        note: off ? '' : '官方赛程里找不到这场比赛'
      });
    });

    var date = /^\d{4}-\d{2}-\d{2}$/.test(recog.date || '') ? recog.date
      : ((rows[0] && (ms.filter(function (m) {
        return String(digits(m.no)).slice(-3) === rows[0].no;
      })[0] || {}).businessDate) || bjDate());

    return {
      date: date, status: 'draft', source: 'cloud-vision',
      createdAt: new Date().toISOString(), confirmedAt: null,
      rowCount: rows.length,
      matchedCount: rows.filter(function (r) { return r.matched !== false; }).length,
      skipped: skipped,
      plays: PLAYS, rows: rows
    };
  }

  /* 值规范化：去走势标记 → 统一分隔 → 按「让」字归位 → 收成官方口径的写法 */
  function normSel(play, raw) {
    var s = String(raw == null ? '' : raw).trim()
      .replace(/[↑↓→←▲▼★☆·•＊*]/g, '')
      .replace(/\s+/g, '')
      .replace(/[，、／|]+/g, '/');
    if (!s || /^[-—–_]+$/.test(s)) return '';
    /* 「让」优先：竞彩界面把「让球主胜」简写成一个「让」字 */
    if (/^让胜?$/.test(s)) return '让胜';
    if (/^让平$/.test(s)) return '让平';
    if (/^让负$/.test(s)) return '让负';
    if (/^(主胜|胜)$/.test(s)) return '主胜';
    if (/^(平局|平)$/.test(s)) return '平局';
    if (/^(客胜|负)$/.test(s)) return '客胜';
    var g = /^(\d{1,2})\s*球?\+?$/.exec(s);
    if (g) { var n = +g[1]; return n >= 7 ? '7+球' : n + '球'; }
    if (/^[胜平负]{2}$/.test(s)) return s;
    var c = /^(\d{1,2})[:：](\d{1,2})$/.exec(s);
    if (c) return (+c[1]) + ':' + (+c[2]);
    return s;                       /* 认不出就原样留着，交给校准标红 */
  }

  /* 逐格校准：官方有没有开卖、值合不合法、缺哪一种玩法 */
  function calOf(r) {
    var sold = r.official || null;
    var st = { ok: 0, total: 0, missing: [], invalid: [], unsold: [] };
    PLAYS.forEach(function (p) {
      var key = PLAY_OFFICIAL[p];
      var isSold = !sold || sold[key] !== false;
      var vals = (r.picks && r.picks[p]) || [];
      if (!isSold) { if (vals.length) st.unsold.push(p); return; }
      st.total++;
      if (!vals.length) { st.missing.push(p); return; }
      var bad = vals.filter(function (v) { return !S.legal(p, v); });
      if (bad.length) { st.invalid.push(p); return; }
      st.ok++;
    });
    return st;
  }

  function flash(text, cls) {
    state.msg = text;
    state.msgCls = cls || '';
    var box = U.byId('shot-alert');
    if (box) {
      box.className = 'shot-alert ' + state.msgCls;
      box.innerHTML = text;
      box.style.display = '';
    }
  }

  /* 测试/调试用：把「云模型识读结果」走一遍官方对位与值规范化（不依赖浏览器解码图片） */
  JX.shotBuildDoc = function (recog) { return buildDocFrom(recog); };

  /* 测试/调试用：直接投喂一个「文件」（走完整的 识读 → 落批次 → 复核 两段式） */
  JX.shotFeed = function (f) { return onFile(f); };

  /* 测试/调试用：强制重新从数据层读一遍（相当于刷新清单） */
  JX.shotReload = function () { state.loaded = false; state.doc = null; loadAll(); };

  JX.renderShot = function () {
    if (!state.loaded) { render(); loadAll(); return; }
    render();
  };
})(window);
