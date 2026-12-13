#!/usr/bin/env node
/* ==========================================================================
   竞析 JINGXI · 串关模拟赛后复盘
   --------------------------------------------------------------------------
   逻辑：读 api/cache/sim-snapshots/<date>.json（赛前快照）与
         api/accuracy.json（今日预测页「昨日」已逐条判定的推荐命中，赛前锁定 vs 官方开奖），
         对每个参数组的每条注：
           · 一条腿 = 一场 + 玩法 + 若干选项（复式覆盖），任一选项命中即该腿中；
           · 单条腿命中 = 直接取 accuracy.json 中该场该玩法该选项已判定的 hit（与今日预测页「昨日」清单联动，不事后重算）；
           · 整注「对」= 所有腿都命中（串关全中才中）。
         输出：
           · 聚合：总体 / 按模式 / 按关数 / 按赔率区间 的命中率；
           · 逐注明细 paramDetails：按 combo/k/lo/hi 索引，每注含组合赔率、每条腿的命中标记、整注对/错——
             供前端「昨日复盘」按当前参数过滤展示，与「今日」栏目逐注表格同构。
         写 api/sim-review.json（发布到站点，前端「昨日复盘」读取）。

   用法：
     node tools/review-sim.js --date 2026-12-11
   ========================================================================== */
'use strict';
var fs = require('fs');
var path = require('path');
var judge = require('./verify-accuracy').judge;

var ROOT = path.join(__dirname, '..');
var SNAP_DIR = path.join(ROOT, 'api', 'cache', 'sim-snapshots');
var RESULT_DIR = path.join(ROOT, 'api', 'cache', 'results');
var OUT = path.join(ROOT, 'api', 'sim-review.json');

/* 只复盘「赛前页面实际展示」的注数：显示多少就判多少。
   旧快照每组存了 50 注，这里统一裁到前 15 注 —— 前 N 注与页面 shown 同序，
   多出来的 35 注用户赛前没看见，不能算进命中率分母。 */
var SHOW_N = 15;

var argv = process.argv.slice(2);
function argOf(f) { var i = argv.indexOf(f); return i >= 0 ? argv[i + 1] : null; }
var date = argOf('--date');

/* 把 fetch-results 的结果归并成 verify-accuracy.judge 期望的归一化结构 */
function normResult(r) {
  if (!r) return {};
  var out = {};
  ['had', 'hhad', 'ttg', 'crs', 'hafu'].forEach(function (k) {
    if (r[k] && r[k].combination !== undefined && r[k].combination !== '') {
      out[k] = { combination: r[k].combination };
    }
  });
  return out;
}

/* 判定一条腿：leg = [matchId, no, play, [sel…]]。任一选项命中即腿中。
   命中来源优先级：① hitMap（今日预测页昨日清单已判定，联动）→ ② 官方彩果 judge（兜底）。
   返回 { hit: true/false/null, each: [每选项命中], src: 'accuracy'|'result' } 或 null（该场无彩果）。 */
function judgeLeg(leg, results, hitMap) {
  var mid = String(leg[0]), play = leg[2], sels = leg[3] || [];
  var each = [], judged = false, any = false, usedAccuracy = false;
  sels.forEach(function (sel) {
    var key = mid + '|' + play + '|' + String(sel);
    var j;
    if (hitMap && Object.prototype.hasOwnProperty.call(hitMap, key)) {
      j = hitMap[key]; usedAccuracy = true;
    } else {
      var real = results[mid];
      if (!real) { each.push(null); return; }
      j = judge({ play: play, sel: sel }, normResult(real));
    }
    each.push(j === true || j === false ? j : null);
    if (j === true || j === false) { judged = true; if (j) any = true; }
  });
  if (!judged) return null;
  return { hit: any, each: each, src: usedAccuracy ? 'accuracy' : 'result' };
}

/* 判定一注：全腿命中=对；任一腿无彩果→null（不计入）；任一腿未中→错
   返回 { hit, legHits:[每腿命中], src }；hit=null 表示不计入 */
function judgeCombo(combo, results, hitMap) {
  var allHit = true, anyUnknown = false, legHits = [], srcSet = {};
  for (var i = 0; i < combo.legs.length; i++) {
    var r = judgeLeg(combo.legs[i], results, hitMap);
    if (!r) { anyUnknown = true; legHits.push(null); continue; }
    legHits.push(r.hit);
    srcSet[r.src] = true;
    if (!r.hit) allHit = false;
  }
  var hit = (anyUnknown && allHit) ? null : allHit;
  return { hit: hit, legHits: legHits, src: srcSet.accuracy ? 'accuracy' : 'result' };
}

function acc(bucket, hit) {
  bucket.total++; if (hit) bucket.hit++;
}
function rate(b) { return b.total ? Math.round(b.hit / b.total * 10000) / 10000 : null; }

function main() {
  if (!date) { console.error('需 --date <业务日>'); process.exit(1); }
  var snapFile = path.join(SNAP_DIR, date + '.json');
  var resultFile = path.join(RESULT_DIR, date + '.json');
  if (!fs.existsSync(snapFile)) { console.error('缺少快照:', snapFile, '先跑 snapshot-sim.js'); process.exit(1); }
  if (!fs.existsSync(resultFile)) { console.error('缺少赛果:', resultFile, '先跑 fetch-results.js'); process.exit(1); }
  var accFile = path.join(ROOT, 'api', 'accuracy.json');
  if (!fs.existsSync(accFile)) { console.error('缺少今日预测页判定:', accFile, '先跑 verify-accuracy.js'); process.exit(1); }
  var snap = JSON.parse(fs.readFileSync(snapFile, 'utf8'));
  var resDoc = JSON.parse(fs.readFileSync(resultFile, 'utf8'));
  var accDoc = JSON.parse(fs.readFileSync(accFile, 'utf8'));
  var results = resDoc.results || {};
  /* 今日预测页「昨日」清单已判定的命中映射：matchId|play|sel -> true/false。
     串关复盘直接复用这份判定，保证两处数据联动、口径完全一致。 */
  var hitMap = {};
  (accDoc.matches || []).forEach(function (m) {
    var mid = String(m.matchId);
    (m.recs || []).forEach(function (r) {
      var key = mid + '|' + r.play + '|' + String(r.sel);
      if (r.hit === true || r.hit === false) hitMap[key] = r.hit;
    });
  });

  var overall = { hit: 0, total: 0 };
  var byCombo = {}, byK = {}, byRange = {};
  /* 策略对照：base = 旧口径（EV 降序·复用不限），next = 新口径（概率降序·单腿 ≤3）。
     ret 为中奖注的组合赔率之和，用来对比返奖（每注 1 单位时可直接比）。 */
  var cmp = {
    base: { hit: 0, total: 0, ret: 0 },
    next: { hit: 0, total: 0, ret: 0 },
    paramStats: []
  };
  var paramStats = [], paramDetails = [], perKey = [];
  var sampleHits = [], sampleMisses = [];

  /* 复盘覆盖 6 种固定搭配 + 玩法混合（mix3）；手动混合取决于当日人工勾选，快照里没有注集 */
  var REVIEW_COMBOS = { had: 1, hhad: 1, ttg: 1, had_hhad: 1, had_ttg: 1, hhad_ttg: 1, mix3: 1 };
  snap.params.forEach(function (p) {
    if (!REVIEW_COMBOS[p.combo]) return;
    var pSort = p.sortBy || 'p', pReuse = (p.maxReuse === undefined ? 3 : p.maxReuse);
    var ps = { combo: p.combo, comboLabel: p.comboLabel, k: p.k, sortBy: pSort, maxReuse: pReuse, lo: p.lo, hi: p.hi, hit: 0, total: 0 };
    var pd = {
      combo: p.combo, comboLabel: p.comboLabel, k: p.k, sortBy: pSort, maxReuse: pReuse, lo: p.lo, hi: p.hi,
      day: p.day, count: p.count, limit: SHOW_N,
      cand: (p.pick && p.pick.total) || 0,     // 候选注数（选注前的全量组合数）
      hit: 0, total: 0, combos: []
    };
    /* 先判对照注集：两套口径用同一份赛果判定，保证可比 */
    if (p.compare && (p.compare.base || p.compare.next)) {
      var cbs = { combo: p.combo, comboLabel: p.comboLabel, k: p.k, lo: p.lo, hi: p.hi,
        base: { hit: 0, total: 0, ret: 0 }, next: { hit: 0, total: 0, ret: 0 } };
      ['base', 'next'].forEach(function (side) {
        (p.compare[side] || []).slice(0, SHOW_N).forEach(function (c) {
          var jd2 = judgeCombo(c, results, hitMap);
          if (jd2.hit === null) return;
          cmp[side].total++; cbs[side].total++;
          if (jd2.hit) { cmp[side].hit++; cmp[side].ret += c.sp; cbs[side].hit++; cbs[side].ret += c.sp; }
        });
      });
      cmp.paramStats.push(cbs);
      /* 逐档对照：前端只展示「当前这一档」的旧/新并排，不再把 168 档加总 */
      pd.compare = cbs;
      perKey.push(cbs);
    }

    (p.combos || []).slice(0, SHOW_N).forEach(function (c) {
      var jd = judgeCombo(c, results, hitMap);
      var j = jd.hit;
      /* 逐注明细：即使该注含无彩果腿（j=null）也保留，前端标注「待定」，与今日栏目同构展示 */
      pd.combos.push({ sp: c.sp, p: c.p, legs: c.legs, legHits: jd.legHits, hit: j, src: jd.src });
      if (j === null) return;
      acc(overall, j); acc(ps, j);
      var cb = byCombo[p.comboLabel] || (byCombo[p.comboLabel] = { hit: 0, total: 0 });
      var kb = byK[p.k] || (byK[p.k] = { hit: 0, total: 0 });
      var rb = byRange[p.lo + '-' + p.hi] || (byRange[p.lo + '-' + p.hi] = { hit: 0, total: 0 });
      acc(cb, j); acc(kb, j); acc(rb, j);
      pd.total++; if (j) pd.hit++;
      var rec = { combo: p.comboLabel, k: p.k, lo: p.lo, hi: p.hi, sp: c.sp, legs: c.legs, hit: j };
      if (j && sampleHits.length < 20) sampleHits.push(rec);
      if (!j && sampleMisses.length < 20) sampleMisses.push(rec);
    });
    ps.rate = rate(ps);
    pd.rate = rate(pd);
    paramStats.push(ps);
    paramDetails.push(pd);
  });
  ['base', 'next'].forEach(function (side) {
    cmp[side].rate = rate(cmp[side]);
    cmp[side].ret = Math.round(cmp[side].ret * 100) / 100;
    cmp[side].net = Math.round((cmp[side].ret - cmp[side].total) * 100) / 100;
    cmp[side].label = side === 'base' ? '旧口径：EV 降序 · 单腿复用不限' : '新口径：命中概率降序 · 单腿复用 ≤3';
  });
  /* 说明：cmp 只是全站汇总，仅用于命令行日志；站点上展示的是「当前这一档」的 pd.compare，
     绝不把 168 档加总后当成一个命中率（那样混了 2 串 1 与 4 串 1，没有可比性）。 */
  cmp.diff = {
    notes: cmp.next.total - cmp.base.total,
    hit: cmp.next.hit - cmp.base.hit,
    rate: (cmp.next.rate === null || cmp.base.rate === null) ? null
      : Math.round((cmp.next.rate - cmp.base.rate) * 10000) / 10000,
    ret: Math.round((cmp.next.ret - cmp.base.ret) * 100) / 100
  };
  cmp.paramStats.forEach(function (c) {
    ['base', 'next'].forEach(function (side) {
      c[side].rate = rate(c[side]);
      c[side].ret = Math.round(c[side].ret * 100) / 100;
    });
  });

  /* 策略对照历史：按「模式|关数|赔率档」逐日存一行，前端只取当前这一档累加。
     旧格式（按日期聚合、混了所有档）无法拆回去，直接丢弃；顺带清掉 2099 之类的脏日期。 */
  var HISTORY = path.join(ROOT, 'api', 'sim-compare-history.json');
  var HIST_DAYS = 30;
  function dayNum(str) { return Math.round(new Date(str + 'T00:00:00Z').getTime() / 86400000); }
  var histRows = [];
  try {
    var h = JSON.parse(fs.readFileSync(HISTORY, 'utf8')) || {};
    if (Array.isArray(h.rows)) histRows = h.rows;
  } catch (e) { histRows = []; }
  var todayNum = dayNum(date);
  histRows = histRows.filter(function (r) {
    if (!r || !r.combo || !/^\d{4}-\d{2}-\d{2}$/.test(r.date || '')) return false;
    var n = dayNum(r.date);
    return n <= todayNum && n > todayNum - HIST_DAYS && r.date !== date;   // 今日的重新写
  });
  perKey.forEach(function (c) {
    histRows.push({
      date: date, combo: c.combo, k: c.k, lo: c.lo, hi: c.hi,
      base: { hit: c.base.hit, total: c.base.total, ret: Math.round(c.base.ret * 100) / 100 },
      next: { hit: c.next.hit, total: c.next.total, ret: Math.round(c.next.ret * 100) / 100 }
    });
  });
  histRows.sort(function (a, b) { return a.date < b.date ? -1 : (a.date > b.date ? 1 : 0); });
  fs.writeFileSync(HISTORY, JSON.stringify({
    _note: '串关策略对照历史：每行 = 某一天某一档（模式|关数|赔率）旧/新选注口径的命中与返奖，前端按当前档累加近 7/30 日，不跨档混算。',
    days: HIST_DAYS,
    generatedAt: new Date().toISOString(),
    rows: histRows
  }));

  Object.keys(byCombo).forEach(function (k) { byCombo[k].rate = rate(byCombo[k]); });
  Object.keys(byK).forEach(function (k) { byK[k].rate = rate(byK[k]); });
  Object.keys(byRange).forEach(function (k) { byRange[k].rate = rate(byRange[k]); });

  var doc = {
    _note: '串关模拟赛后复盘：赛前快照注集（= 页面展示的前 15 注，显示多少就快照多少）vs 今日预测页「昨日」已判定命中（api/accuracy.json），腿任一命中即中、整注全中才中；逐注明细 paramDetails 供前端按参数过滤展示。',
    businessDate: date,
    accuracyDate: accDoc.businessDate,
    computedAt: new Date().toISOString(),
    snapshottedAt: snap.snapshottedAt,
    resultFetchedAt: resDoc.fetchedAt,
    snapshotParamSets: paramDetails.length,
    snapshotParamSetsRaw: snap.paramSets,
    matchCount: Object.keys(results).length,
    hit: overall.hit,
    total: overall.total,
    rate: rate(overall),
    byCombo: byCombo,
    byK: byK,
    byRange: byRange,
    paramStats: paramStats,
    paramDetails: paramDetails,
    legPool: snap.legPool || {},
    sampleHits: sampleHits,
    sampleMisses: sampleMisses,
    compare: cmp,                 // 仅日志用；前端不读，避免跨档混算
    compareHistory: { days: HIST_DAYS, rows: perKey.map(function (c) {
      return { date: date, combo: c.combo, k: c.k, lo: c.lo, hi: c.hi, base: c.base, next: c.next };
    }) }
  };
  fs.writeFileSync(OUT, JSON.stringify(doc, null, 1));
  console.log('✓ 模拟复盘', date, ':', overall.hit + '/' + overall.total,
    '=', doc.rate === null ? '—' : (doc.rate * 100).toFixed(1) + '%', '→', OUT);
  console.log('  按模式:', Object.keys(byCombo).map(function (k) {
    return k + ' ' + (byCombo[k].rate === null ? '—' : (byCombo[k].rate * 100).toFixed(0) + '%');
  }).join(' · '));
}
module.exports = { judgeLeg: judgeLeg, judgeCombo: judgeCombo, normResult: normResult };
if (require.main === module) main();
