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

  var OVR_KEY = 'jx.shot.v1';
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

  function overrideAll() {
    try { return JSON.parse(localStorage.getItem(OVR_KEY) || '{}') || {}; } catch (e) { return {}; }
  }
  function saveOverrideAll(o) {
    try { localStorage.setItem(OVR_KEY, JSON.stringify(o)); } catch (e) { }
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

  /* 把本机的修改与确认状态叠到文件上 */
  function applyLocal(doc) {
    doc.__local = false;
    var o = overrideAll()[doc.date];
    if (!o) return doc;
    doc.__local = true;
    if (o.status) doc.status = o.status;
    if (o.confirmedAt !== undefined) doc.confirmedAt = o.confirmedAt;
    if (Array.isArray(o.rows) && o.rows.length) {
      var by = {};
      o.rows.forEach(function (r) { by[String(r.no)] = r; });
      doc.rows = doc.rows.map(function (r) {
        var x = by[String(r.no)];
        if (!x) return r;
        r.picks = x.picks || r.picks;
        r.edited = !!x.edited;
        r.note = x.note || '';
        /* 人工填过结果的场次，就算名称没对上也算「已核准」 */
        if (r.edited) r.matched = true;
        return r;
      });
      doc.matchedCount = doc.rows.filter(function (r) { return r.matched !== false; }).length;
    }
    return doc;
  }

  function load(date) {
    if (!date) return Promise.resolve(null);
    if (docs[date]) return Promise.resolve(docs[date]);
    return getJSON(DOC_URL + date + '.json').then(function (j) {
      var d = normalize(j);
      /* 没有随站点发布的文件基线：用本机（云端识读后）的草稿兜底，
         否则刷新一次刚识读的清单就"消失"了。 */
      if (!d) {
        var o = overrideAll()[date];
        if (o && Array.isArray(o.rows) && o.rows.length) {
          d = normalize({ date: date, status: 'draft', source: 'cloud-vision', rows: JSON.parse(JSON.stringify(o.rows)) });
        }
      }
      if (!d) return null;
      docs[date] = applyLocal(d);
      return docs[date];
    });
  }

  /* ------------------------------------------------ 本机写入（草稿 / 确认） */
  function snapshotRows(doc) {
    return (doc.rows || []).map(function (r) {
      return {
        no: r.no, matchNum: r.matchNum, matchId: r.matchId,
        league: r.league, time: r.time, home: r.home, away: r.away,
        picks: JSON.parse(JSON.stringify(r.picks || {})),
        matched: r.matched !== false, nameMatched: !!r.nameMatched,
        official: r.official || null, edited: !!r.edited, note: r.note || ''
      };
    });
  }

  function saveRows(date, rows) {
    var all = overrideAll();
    var o = all[date] || {};
    o.rows = rows;
    all[date] = o;
    saveOverrideAll(all);
    if (docs[date]) { docs[date] = applyLocal(normalize(JSON.parse(JSON.stringify(docs[date])))); }
    return docs[date];
  }

  function setStatus(date, status, rows) {
    var all = overrideAll();
    var o = all[date] || {};
    if (rows) o.rows = rows;
    o.status = status;
    o.confirmedAt = status === 'confirmed' ? new Date().toISOString() : null;
    all[date] = o;
    saveOverrideAll(all);
    var d = docs[date];
    if (!d && o.rows) {
      d = normalize({ date: date, status: 'draft', source: 'cloud-vision', rows: JSON.parse(JSON.stringify(o.rows)) });
      docs[date] = d;
    }
    if (d) {
      if (o.rows) d.rows = applyLocal(normalize(JSON.parse(JSON.stringify(d)))).rows;
      d.status = o.status;
      d.confirmedAt = o.confirmedAt;
      d.__local = true;
    }
    return d;
  }

  function reset(date) {
    var all = overrideAll();
    delete all[date];
    saveOverrideAll(all);
    delete docs[date];
    return load(date);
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
    var o = overrideAll()[date];
    return !!(o && Array.isArray(o.rows) && o.rows.length);
  }

  JX.shot = {
    PLAYS: PLAYS,
    HMAP: HMAP,
    index: index,
    load: load,
    saveRows: saveRows,
    setStatus: setStatus,
    reset: reset,
    snapshotRows: snapshotRows,
    oddsOf: oddsOf,
    probOf: probOf,
    recsFor: recsFor,
    playOfValue: playOfValue,
    parsePicks: parsePicks,
    hasLocal: hasLocal,
    overrideAll: overrideAll
  };
})(window);
