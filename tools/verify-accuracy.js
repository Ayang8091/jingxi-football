#!/usr/bin/env node
/* ==========================================================================
   竞析 JINGXI · 真实准确率判定
   --------------------------------------------------------------------------
   对比 api/cache/locked/<date>.json（赛前锁定推荐）与
        api/cache/results/<date>.json（赛后真实开奖），逐条判定命中，
   汇总写入 api/cache/accuracy.json 供首页「昨日」视图读取。

   推荐 sel ↔ 彩果 combination 映射：
     胜平负     主胜/平局/客胜        ↔ HAD.H / D / A
     让球胜平负 让胜/让平/让负        ↔ HHAD.H / D / A
     总进球     N球 / 7+球           ↔ TTG.N（7+ 表示 ≥7）
     比分       2:1                  ↔ CRS."2:1"
     半全场     胜胜/胜平/…（半:全）  ↔ HAFU."H:D"（H/D/A）

   用法：
     node tools/verify-accuracy.js --date 2026-09-29
   ========================================================================== */
'use strict';
var fs = require('fs');
var path = require('path');

var ROOT = path.join(__dirname, '..');
var LOCK_DIR = path.join(ROOT, 'api', 'cache', 'locked');
var RESULT_DIR = path.join(ROOT, 'api', 'cache', 'results');
/* 最终产物放 api/ 下（非 cache）：随站点发布，线上「昨日」页才能读到真实验证；
   cache/ 被 .gitignore 排除，仅作本地重现中间产物。 */
var OUT = path.join(ROOT, 'api', 'accuracy.json');

/* -------- 命中判定（纯函数，可单测） -------- */
var HDA = { '主胜': 'H', '平局': 'D', '客胜': 'A', '胜': 'H', '平': 'D', '负': 'A' };
function comboHDA(sel, prefix) {
  // 让胜/让平/让负 → H/D/A；主胜/平局/客胜 → H/D/A
  var s = String(sel || '').trim();
  var tail = prefix ? s.replace(prefix, '') : s;
  return HDA[tail] || HDA[s] || null;
}
/* rec: {play, sel}；result: {had,hhad,ttg,crs,hafu} 归一化对象
   返回 true/false/null（null=无对应彩果，不纳入判定） */
function judge(rec, result) {
  if (!rec || !result || !rec.sel) return null;
  var play = rec.play, sel = String(rec.sel);
  if (play === '胜平负') {
    if (!result.had) return null;
    return comboHDA(sel) === String(result.had.combination).toUpperCase();
  }
  if (play === '让球胜平负') {
    if (!result.hhad) return null;
    return comboHDA(sel, '让') === String(result.hhad.combination).toUpperCase();
  }
  if (play === '总进球') {
    if (!result.ttg) return null;
    var real = parseInt(result.ttg.combination, 10);
    var mt = sel.match(/(\d+)\s*\+?/);
    if (!mt || isNaN(real)) return false;
    var n = parseInt(mt[1], 10);
    return sel.indexOf('+') > -1 ? real >= n : real === n;
  }
  if (play === '比分') {
    if (!result.crs) return null;
    return sel.replace(/\s/g, '') === String(result.crs.combination).replace(/\s/g, '');
  }
  if (play === '半全场') {
    if (!result.hafu || sel.length < 2) return null;
    var want = (HDA[sel.charAt(0)] || '?') + ':' + (HDA[sel.charAt(1)] || '?');
    return want === String(result.hafu.combination).toUpperCase().replace(/\s/g, '');
  }
  return null;
}

/* -------- CLI 主流程 -------- */
function main() {
  var argv = process.argv.slice(2);
  function argOf(f) { var i = argv.indexOf(f); return i >= 0 ? argv[i + 1] : null; }
  var date = argOf('--date');
  if (!date) { console.error('需 --date <业务日>'); process.exit(1); }
  /* --out：历史日期补录重算时写到独立文件，避免覆盖「昨日」公示的 api/accuracy.json */
  var outArg = argOf('--out');
  var outPath = outArg ? (path.isAbsolute(outArg) ? outArg : path.join(ROOT, outArg)) : OUT;
  if (outArg) fs.mkdirSync(path.dirname(outPath), { recursive: true });
  var lockFile = path.join(LOCK_DIR, date + '.json');
  var resultFile = path.join(RESULT_DIR, date + '.json');
  if (!fs.existsSync(lockFile)) { console.error('缺少锁定文件:', lockFile); process.exit(1); }
  if (!fs.existsSync(resultFile)) { console.error('缺少结果文件:', resultFile, '先跑 fetch-results.js'); process.exit(1); }
  var lock = JSON.parse(fs.readFileSync(lockFile, 'utf8'));
  var resDoc = JSON.parse(fs.readFileSync(resultFile, 'utf8'));
  var results = resDoc.results || {};

  var matches = [];
  var byPlay = {};
  var totalHit = 0, totalN = 0;
  lock.matches.forEach(function (m) {
    var r = results[m.matchId];
    if (!r) return;
    var recs = (m.recs || []).map(function (rec) {
      var j = judge(rec, r);
      if (j !== null) {
        totalN++;
        if (j) totalHit++;
        var b = byPlay[rec.play] || (byPlay[rec.play] = { hit: 0, total: 0 });
        b.total++;
        if (j) b.hit++;
      }
      return { play: rec.play, sel: rec.sel, sp: rec.sp, p: rec.p, basis: rec.basis, hit: j };
    });
    matches.push({
      matchId: m.matchId, matchNum: m.matchNum, businessDate: date,
      home: m.home, away: m.away, league: m.league,
      appended: m.appended ? true : undefined,
      had: r.had ? r.had.combination : null,
      hhad: r.hhad ? r.hhad.combination : null,
      ttg: r.ttg ? r.ttg.combination : null,
      crs: r.crs ? r.crs.combination : null,
      hafu: r.hafu ? r.hafu.combination : null,
      recs: recs
    });
  });

  var doc = {
    _note: '真实准确率：赛前锁定推荐 vs 中国体彩网官方开奖结果，逐条判定。',
    businessDate: date,
    computedAt: new Date().toISOString(),
    lockedAt: lock.lockedAt,
    resultFetchedAt: resDoc.fetchedAt,
    matchCount: matches.length,
    hit: totalHit,
    total: totalN,
    rate: totalN ? Math.round(totalHit / totalN * 10000) / 10000 : null,
    byPlay: byPlay,
    matches: matches
  };
  /* 结果无实质变化（如傍晚补锁轮次无新增）时不重写，避免只有 computedAt 变化的无意义 diff */
  var prevDoc = null;
  if (fs.existsSync(outPath)) { try { prevDoc = JSON.parse(fs.readFileSync(outPath, 'utf8')); } catch (e) { prevDoc = null; } }
  function sig(d) { return JSON.stringify({ b: d.businessDate, m: d.matchCount, h: d.hit, t: d.total, by: d.byPlay, rows: d.matches }); }
  if (prevDoc && sig(prevDoc) === sig(doc)) {
    console.log('✓ 真实准确率', date, '无变化:', totalHit + '/' + totalN, '（跳过重写）→', outPath);
    return;
  }
  fs.writeFileSync(outPath, JSON.stringify(doc, null, 1));
  console.log('✓ 真实准确率', date, ':', totalHit + '/' + totalN,
    '=', doc.rate === null ? '—' : (doc.rate * 100).toFixed(1) + '%', '→', outPath);
  Object.keys(byPlay).forEach(function (p) {
    var b = byPlay[p];
    console.log('   ', p, b.hit + '/' + b.total, '(' + (100 * b.hit / b.total).toFixed(1) + '%)');
  });
}
module.exports = { judge: judge, comboHDA: comboHDA };
if (require.main === module) main();
