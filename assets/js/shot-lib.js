/* ==========================================================================
   竞析 JINGXI · 截图预测清单（shot）数据层
   --------------------------------------------------------------------------
   定位：一条**独立的截图识别线**——像识别身份证一样，从一张截图里读出
   日期 / 场次编号 / 场子名称 / 主客队 / 各玩法的预测结果，映射到官方的
   「赛事预测清单」骨架上，再联动串关模拟重新搭配。

   与官方链路的关系：
     · 只读官方赛程与赔率（编号、主客队、SP 一律取官方），
       截图只提供「预测结果」，不写回 api/snapshot.json / accuracy.json；
     · 草稿（draft）绝不联动；人工核准并「确认」后（confirmed）才可被
       串关模拟选作数据源。

   文件：
     api/inbox/shots.json            索引 { dates: [...] }
     api/inbox/shot-<YYYY-MM-DD>.json 一天的清单（rows 一场一行）

   本机覆盖：人工核准的修改与「确认/撤销确认」存在 localStorage（静态站无后端），
   换设备时用「导出 JSON」把结果交回仓库即可长期生效。
   ========================================================================== */
(function (global) {
  'use strict';

  var JX = global.JX = global.JX || {};

  var OVR_KEY = 'jx.shot.v2';
  var LEGACY_KEY = 'jx.shot.v1';
  var DEV_KEY = 'jx.device.v1';
  var BASE = (global.JX_BASE || '');
  var IDX_URL = BASE + 'api/inbox/shots.json';
  var DOC_URL = BASE + 'api/inbox/shot-';

  /* 五种玩法固定顺序（与官方「赛事预测清单」一致） */
  var PLAYS = ['胜平负', '让球胜平负', '总进球', '半全场', '比分'];
  /* 官方字段 → 玩法选项文案 */
  var HMAP = { '胜胜': 'hh', '胜平': 'hd', '胜负': 'ha', '平胜': 'dh', '平平': 'dd', '平负': 'da', '负胜': 'ah', '负平': 'ad', '负负': 'aa' };
  var HMAP_R = {};
  Object.keys(HMAP).forEach(function (s) { HMAP_R[HMAP[s]] = s; });

  var docs = {};        /* date -> doc（已叠加本机覆盖） */
  var idxCache = null;

  function pad2(n) { n = String(n); return n.length < 2 ? '0' + n : n; }

  function getJSON(url) {
    if (typeof fetch !== 'function') return Promise.resolve(null);
    return fetch(url + (url.indexOf('?') < 0 ? '?' : '&') + 't=' + Date.now(), { cache: 'no-store' })
      .then(function (r) { return r.ok ? r.json() : null; })
      .catch(function () { return null; });
  }

  /* ------------------------------------------------------------ 索引 / 读取 */
  function index() {
    if (idxCache) return Promise.resolve(idxCache);
    return getJSON(IDX_URL).then(function (j) {
      if (j && Array.isArray(j.dates) && j.dates.length) idxCache = j;
      else idxCache = { dates: [], _note: '索引缺失：请先运行 tools/shot-import.js 写入清单' };
      idxCache.dates = idxCache.dates.filter(function (d) { return /^\d{4}-\d{2}-\d{2}$/.test(d); })
        .sort().reverse();
      return idxCache;
    });
  }

  /* ======================================================================
     本机存储：**一天多批次**
     ----------------------------------------------------------------------
     为什么要这么存：换一张图、换一个人、隔一会儿再识读，都是**新的批次**。
     旧实现按日期整天覆盖，第二次识读会把第一次的格子改掉/粘在一起，
     于是出现「上一张图污染下一张」「串行」这类问题。现在一天可以并存多份，
     每份带自己的图片指纹、时间、状态，互不覆盖；联动只认「已确认」的那一份。
     ====================================================================== */
  function deviceId() {
    var v = '';
    try { v = localStorage.getItem(DEV_KEY) || ''; } catch (e) { }
    if (!v) {
      v = 'd' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
      try { localStorage.setItem(DEV_KEY, v); } catch (e) { }
    }
    return v;
  }

  function storeAll() {
    try { return JSON.parse(localStorage.getItem(OVR_KEY) || '{}') || {}; } catch (e) { return {}; }
  }
  function storeSave(o) { try { localStorage.setItem(OVR_KEY, JSON.stringify(o)); } catch (e) { } }

  /* 旧的「一天一份」记录 → 迁移成一个批次，旧键保留只读，不丢用户数据 */
  function migrate() {
    var o = storeAll();
    var legacy = null;
    try { legacy = JSON.parse(localStorage.getItem(LEGACY_KEY) || 'null'); } catch (e) { }
    if (!legacy || typeof legacy !== 'object') return o;
    var changed = false;
    Object.keys(legacy).forEach(function (d) {
      var it = legacy[d];
      if (!it || !Array.isArray(it.rows) || !it.rows.length) return;
      if (o[d] && o[d].batches && o[d].batches.length) return;
      o[d] = {
        active: 'b_legacy',
        batches: [{
          id: 'b_legacy', createdAt: it.createdAt || new Date().toISOString(),
          confirmedAt: it.confirmedAt || null, status: it.status || 'draft',
          source: 'legacy', image: null, device: deviceId(), rows: it.rows
        }]
      };
      changed = true;
    });
    if (changed) storeSave(o);
    return o;
  }

  function dayOf(date) { return migrate()[date] || null; }

  function batches(date) {
    var d = dayOf(date);
    if (!d || !Array.isArray(d.batches)) return [];
    return d.batches.slice().sort(function (a, b) {
      return String(b.createdAt || '').localeCompare(String(a.createdAt || ''));
    });
  }

  function activeBatch(date) {
    var d = dayOf(date);
    if (!d) return null;
    var list = d.batches || [];
    for (var i = 0; i < list.length; i++) if (list[i].id === d.active) return list[i];
    return list[list.length - 1] || null;
  }

  /* 联动只认「已确认」：多份里取最近确认的那一份 */
  function confirmedBatch(date) {
    return batches(date).filter(function (b) { return b.status === 'confirmed'; })[0] || null;
  }

  function normalize(doc) {
    if (!doc || !doc.date) return null;
    doc.plays = (doc.plays && doc.plays.length) ? doc.plays : PLAYS.slice();
    doc.rows = (doc.rows || []).map(function (r) {
      r.picks = r.picks || {};
      r.no = String(r.no || '');
      return r;
    });
    doc.rowCount = doc.rows.length;
    doc.matchedCount = doc.rows.filter(function (r) { return r.matched !== false; }).length;
    return doc;
  }

  function docOf(batch, date) {
    if (!batch) return null;
    return normalize({
      date: date, status: batch.status || 'draft', source: batch.source || 'cloud-vision',
      createdAt: batch.createdAt, confirmedAt: batch.confirmedAt,
      batchId: batch.id, image: batch.image || null, device: batch.device || '',
      plays: PLAYS.slice(), rows: JSON.parse(JSON.stringify(batch.rows || []))
    });
  }

  /* 仓库里的文件基线（没识读过的情况下只读展示） */
  function fileDoc(date) {
    if (docs[date]) return Promise.resolve(docs[date]);
    return getJSON(DOC_URL + date + '.json').then(function (j) {
      var d = normalize(j);
      if (d) docs[date] = d;
      return d;
    });
  }

  function load(date) {
    if (!date) return Promise.resolve(null);
    var b = activeBatch(date);
    if (b) return Promise.resolve(docOf(b, date));
    return fileDoc(date);
  }

  /* 串关模拟专用：只有「已确认」的批次能被当成数据源。
     同类里若有多个批次，永远取**已确认**的那一份（不论它新旧、是不是当前查看的那份）；
     一份都没确认时把草稿也交出去——串关页要据此提示「清单还是草稿」，
     但那边 shotActive() 只认 status=confirmed，草稿进不了腿池。 */
  function loadForSim(date) {
    if (!date) return Promise.resolve(null);
    var b = confirmedBatch(date);
    if (b) return Promise.resolve(docOf(b, date));
    var a = activeBatch(date);
    if (a) return Promise.resolve(docOf(a, date));
    return fileDoc(date).then(function (d) { return d || null; });
  }

  /* ------------------------------------------------ 本机写入（批次 / 状态） */
  function snapshotRows(doc) {
    return (doc.rows || []).map(function (r) {
      return {
        no: r.no, matchNum: r.matchNum, matchId: r.matchId,
        league: r.league, time: r.time, home: r.home, away: r.away,
        picks: JSON.parse(JSON.stringify(r.picks || {})),
        matched: r.matched !== false, nameMatched: !!r.nameMatched,
        official: r.official || null, edited: !!r.edited, note: r.note || '',
        /* 自动校准的痕迹要跟着行一起存：
           verify   = 两遍识读不一致的格子 { 玩法: {a:第一遍, b:复核} }
           reviewed = 人工已经复核过的玩法 { 玩法: 1 } */
        verify: r.verify ? JSON.parse(JSON.stringify(r.verify)) : null,
        reviewed: r.reviewed ? JSON.parse(JSON.stringify(r.reviewed)) : null
      };
    });
  }

  /* 新建一个批次（每次识读都是一份新的，绝不覆盖上一份） */
  function addBatch(date, rows, meta) {
    meta = meta || {};
    var all = migrate();
    var d = all[date] || { active: '', batches: [] };
    d.batches = d.batches || [];
    var id = 'b' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
    var b = {
      id: id,
      createdAt: new Date().toISOString(),
      confirmedAt: null,
      status: 'draft',
      source: meta.source || 'cloud-vision',
      image: meta.image || null,
      device: deviceId(),
      rows: rows || []
    };
    d.batches.push(b);
    /* 只保留最近 12 个批次，避免 localStorage 撑爆 */
    if (d.batches.length > 12) {
      var drop = d.batches.slice().sort(function (x, y) {
        return String(x.createdAt || '').localeCompare(String(y.createdAt || ''));
      }).slice(0, d.batches.length - 12).map(function (x) { return x.id; });
      d.batches = d.batches.filter(function (x) { return drop.indexOf(x.id) < 0; });
    }
    d.active = id;
    all[date] = d;
    storeSave(all);
    delete docs[date];
    return docOf(b, date);
  }

  /* 人工核准保存：只改「当前批次」 */
  function saveRows(date, rows, batchId) {
    var all = migrate();
    var d = all[date];
    if (!d || !Array.isArray(d.batches)) {
      return addBatch(date, rows, { source: 'manual' });
    }
    var id = batchId || d.active;
    var b = null;
    d.batches.forEach(function (x) { if (x.id === id) b = x; });
    if (!b) { return addBatch(date, rows, { source: 'manual' }); }
    b.rows = rows;
    storeSave(all);
    delete docs[date];
    return docOf(b, date);
  }

  /* 复核结果写回批次：只写 verify 标记，**不动 picks 的值**
     （第二遍也可能读错，用错覆盖对是净损失；差异交给人工拍板）
     diffs: [{no,home,away,play,a,b}] 或 [{no,home,away,all:true,row}] */
  function patchVerify(date, batchId, diffs) {
    var all = migrate();
    var d = all[date];
    if (!d || !Array.isArray(d.batches)) return null;
    var id = batchId || d.active;
    var b = null;
    d.batches.forEach(function (x) { if (x.id === id) b = x; });
    if (!b || !diffs || !diffs.length) return b ? docOf(b, date) : null;

    var byNo = {}, byName = {};
    (b.rows || []).forEach(function (r) {
      var no = String(r.no == null ? '' : r.no);
      if (/^\d+$/.test(no)) byNo[('00' + no).slice(-3)] = r;     /* u1/u2 是未匹配行的内部键，不参与按编号对位 */
      byName[String(r.home || '').trim() + '|' + String(r.away || '').trim()] = r;
    });

    diffs.forEach(function (df) {
      if (!df) return;
      var no = String(df.no == null ? '' : df.no).replace(/\D/g, '');
      var r = (no && byNo[('00' + no).slice(-3)]) ||
        byName[String(df.home || '').trim() + '|' + String(df.away || '').trim()];
      if (!r) return;
      if (df.all) { (r.verify || (r.verify = {})).__all = true; return; }
      if (!df.play) return;
      (r.verify || (r.verify = {}))[df.play] = { a: df.a, b: df.b };
    });
    storeSave(all);
    delete docs[date];
    return docOf(b, date);
  }

  function setStatus(date, status, batchId) {
    var all = migrate();
    var d = all[date];
    if (!d || !Array.isArray(d.batches)) return null;
    var id = batchId || d.active;
    var b = null;
    d.batches.forEach(function (x) { if (x.id === id) b = x; });
    if (!b) return null;
    b.status = status;
    b.confirmedAt = status === 'confirmed' ? new Date().toISOString() : null;
    storeSave(all);
    delete docs[date];
    return docOf(b, date);
  }

  function setActive(date, batchId) {
    var all = migrate();
    var d = all[date];
    if (!d) return null;
    d.active = batchId;
    storeSave(all);
    delete docs[date];
    return docOf(activeBatch(date), date);
  }

  function removeBatch(date, batchId) {
    var all = migrate();
    var d = all[date];
    if (!d || !Array.isArray(d.batches)) return null;
    d.batches = d.batches.filter(function (x) { return x.id !== batchId; });
    if (!d.batches.length) {
      delete all[date];
      storeSave(all);
      delete docs[date];
      return null;
    }
    if (d.active === batchId) d.active = d.batches[d.batches.length - 1].id;
    all[date] = d;
    storeSave(all);
    delete docs[date];
    return docOf(activeBatch(date), date);
  }

  function reset(date) {
    var all = migrate();
    delete all[date];
    storeSave(all);
    delete docs[date];
    return Promise.resolve(null);
  }

/* --------------------------------------------------- 官方赔率 / 概率换算 */
  function rawOf(m) { return (m && m._raw) || null; }

  /* 官方 SP：截图没有赔率，一律按官方（缺 SP 的选项不能参与串关） */
  function oddsOf(m, play, sel) {
    var raw = rawOf(m);
    if (!raw) return null;
    var s = String(sel || '').trim();
    if (!s) return null;
    if (play === '胜平负') {
      var h = raw.had || {};
      return num(s.indexOf('主胜') === 0 ? h.h : (s.indexOf('平') === 0 ? h.d : h.a));
    }
    if (play === '让球胜平负') {
      var q = raw.hhad || {};
      return num(s.indexOf('让胜') === 0 ? q.h : (s.indexOf('让平') === 0 ? q.d : q.a));
    }
    if (play === '总进球') {
      var mm = /(\d+)/.exec(s);
      if (!mm) return null;
      return num((raw.ttg || {})['s' + mm[1]]);
    }
    if (play === '半全场') return num((raw.hafu || {})[HMAP[s]]);
    if (play === '比分') {
      /* 「胜其他 / 平其他 / 负其他」在官方 crs 里是三档独立赔率：s1sh / s1sd / s1sa */
      var oth = { '胜其他': 's1sh', '平其他': 's1sd', '负其他': 's1sa' }[s];
      if (oth) return num((raw.crs || {})[oth]);
      var mc = /^(\d+)\s*[:：]\s*(\d+)$/.exec(s);
      if (!mc) return null;
      return num((raw.crs || {})['s' + pad2(mc[1]) + 's' + pad2(mc[2])]);
    }
    return null;
  }
  function num(v) { v = +v; return (isFinite(v) && v > 1) ? v : null; }

  /* 该玩法全部可用赔率（用于去水） */
  function oddsSet(m, play) {
    var raw = rawOf(m);
    if (!raw) return [];
    var out = [];
    if (play === '胜平负') { var h = raw.had || {}; out = [h.h, h.d, h.a]; }
    else if (play === '让球胜平负') { var q = raw.hhad || {}; out = [q.h, q.d, q.a]; }
    else if (play === '总进球') { for (var i = 0; i <= 7; i++) out.push((raw.ttg || {})['s' + i]); }
    else if (play === '半全场') { Object.keys(HMAP).forEach(function (k) { out.push((raw.hafu || {})[HMAP[k]]); }); }
    else if (play === '比分') {
      var crs = raw.crs || {};
      Object.keys(crs).forEach(function (k) { if (/^s\d+s\d+$/.test(k)) out.push(crs[k]); });
    }
    return out.map(Number).filter(function (v) { return isFinite(v) && v > 1; });
  }

  /* 选项概率：
     胜平负 / 让球胜平负 / 总进球 用模型（与全站同口径）；
     半全场 / 比分 模型不产出分布，退化为官方赔率去水后的隐含概率。 */
  function probOf(m, play, sel) {
    if (!m) return 0;
    var sp = oddsOf(m, play, sel);
    if (!sp) return 0;
    if (play === '胜平负' || play === '让球胜平负' || play === '总进球') {
      var p = (typeof JX.pickProb === 'function') ? JX.pickProb(m, { play: play, sel: sel }) : 0;
      if (p > 0.001) return p;
    }
    var set = oddsSet(m, play), sum = 0;
    set.forEach(function (v) { sum += 1 / v; });
    if (!(sum > 0)) return 0;
    return Math.min(1, (1 / sp) / sum);
  }

  /* 一场比赛的「截图清单腿池」：截图给了几个结果就是几个结果 */
  function recsFor(row, m) {
    var out = [];
    if (!row) return out;
    PLAYS.forEach(function (play) {
      var sels = row.picks[play] || [];
      sels.forEach(function (sel) {
        var sp = oddsOf(m, play, sel);
        if (!(sp > 1)) return;
        var p = probOf(m, play, sel);
        if (!(p > 0)) return;
        out.push({ play: play, sel: sel, sp: sp, p: p, basis: 'shot' });
      });
    });
    return out;
  }

  /* 让球玩法判定：值里带「让」字 → 让球胜平负；不带 → 标准胜平负。
     （人工手改时也走这条规则，避免把「平」写进让球玩法） */
  function playOfValue(v) {
    var s = String(v || '').trim();
    if (!s) return null;
    if (s.indexOf('让') === 0) return '让球胜平负';
    if (/^(胜|平|负|主胜|客胜|平局)$/.test(s)) return '胜平负';
    if (/^\d+\s*\+?\s*球$/.test(s)) return '总进球';
    if (/^\d+\s*[:：]\s*\d+$/.test(s)) return '比分';
    if (HMAP[s]) return '半全场';
    return null;
  }

  /* 文本 → 选项数组（人工编辑用：逗号 / 顿号 / 空格分隔） */
  function parsePicks(text) {
    return String(text || '').split(/[,，、;；\s]+/).map(function (s) { return s.trim(); })
      .filter(function (s) { return !!s; })
      .filter(function (s, i, arr) { return arr.indexOf(s) === i; });
  }

  /* 本机是否已有这一天的识读/编辑记录（没有就应该显示空白骨架） */
  function hasLocal(date) {
    return batches(date).some(function (b) { return (b.rows || []).length > 0; });
  }

  /* ------------------------------------------------- 开赛判定 / 值合法性 */
  function nowTs() {
    return (typeof (JX.shot && JX.shot.__now) === 'number') ? JX.shot.__now : Date.now();
  }

  /* 开赛时刻（北京时间）。竞彩营业日从 11:00 起算，开赛时间 < 11 点算次日凌晨 */
  function kickoffTs(m) {
    if (!m) return null;
    var d = m.businessDate;
    var mm = /^(\d{1,2})[:：](\d{2})/.exec(String(m.kickoff || m.time || ''));
    if (!d || !mm) return null;
    var base = Date.parse(d + 'T00:00:00+08:00');
    if (!(base > 0)) return null;
    var h = +mm[1], mi = +mm[2];
    return base + (h < 11 ? 24 * 3600 * 1000 : 0) + (h * 60 + mi) * 60000;
  }

  function started(m) {
    var k = kickoffTs(m);
    return k != null && nowTs() >= k;
  }

  /* 比分玩法：除了「主:客」数字比分，竞彩还有三档「其他」——
     胜其他 / 平其他 / 负其他（官方 crs 里各有独立赔率 s1sh / s1sd / s1sa）。
     少了这三项，截图里读到「负其他」就会被当成错值标红、还会被「按官方口径修正」删掉。 */
  var LEGAL = {
    '胜平负': /^(主胜|平局|客胜)$/,
    '让球胜平负': /^(让胜|让平|让负)$/,
    '总进球': /^([0-7]球|7\+球)$/,
    '半全场': /^(胜胜|胜平|胜负|平胜|平平|平负|负胜|负平|负负)$/,
    '比分': /^(\d{1,2}:\d{1,2}|胜其他|平其他|负其他)$/
  };
  function legal(play, v) {
    var re = LEGAL[play];
    return !!re && re.test(String(v == null ? '' : v));
  }

  JX.shot = {
    PLAYS: PLAYS,
    HMAP: HMAP,
    index: index,
    load: load,
    loadForSim: loadForSim,
    saveRows: saveRows,
    patchVerify: patchVerify,
    addBatch: addBatch,
    batches: batches,
    activeBatch: activeBatch,
    confirmedBatch: confirmedBatch,
    setActive: setActive,
    removeBatch: removeBatch,
    setStatus: setStatus,
    reset: reset,
    kickoffTs: kickoffTs,
    started: started,
    legal: legal,
    deviceId: deviceId,
    snapshotRows: snapshotRows,
    oddsOf: oddsOf,
    probOf: probOf,
    recsFor: recsFor,
    playOfValue: playOfValue,
    parsePicks: parsePicks,
    hasLocal: hasLocal,
    store: storeAll
  };
})(window);
