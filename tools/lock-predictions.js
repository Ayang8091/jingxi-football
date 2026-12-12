#!/usr/bin/env node
/* ==========================================================================
   竞析 JINGXI · 赛前预测快照锁定
   --------------------------------------------------------------------------
   逻辑：读取 api/snapshot.json（官方赛事+赔率原始响应），复用 datasource.js
         的 normalizeMatch 生成与首页完全一致的 5 玩法推荐 recs，
         按 businessDate 锁定到 api/cache/locked/<date>.json。
         每条含 matchId / 场次号 / 队名 / recs / lockedAt，供赛后查开奖判定。

   用法：
     node tools/lock-predictions.js                    # 锁定快照里全部日期
     node tools/lock-predictions.js --date 2026-09-29  # 只锁指定业务日
     node tools/lock-predictions.js --force            # 覆盖已锁定文件
   ========================================================================== */
'use strict';
var fs = require('fs');
var path = require('path');
var jsdom = require('jsdom');

var ROOT = path.join(__dirname, '..');
var SNAPSHOT = path.join(ROOT, 'api', 'snapshot.json');
var LOCK_DIR = path.join(ROOT, 'api', 'cache', 'locked');

var argv = process.argv.slice(2);
function argOf(f) { var i = argv.indexOf(f); return i >= 0 ? argv[i + 1] : null; }
var onlyDate = argOf('--date');
var force = argv.indexOf('--force') >= 0;

/* 在 jsdom 沙箱里加载浏览器脚本，拿到 DS.normalizeMatch */
function loadNormalizer() {
  var vc = new jsdom.VirtualConsole();
  vc.on('error', function () {});
  vc.on('jsdomError', function () {});
  var dom = new jsdom.JSDOM('<!doctype html><html><body></body></html>', {
    runScripts: 'outside-only', virtualConsole: vc
  });
  var w = dom.window;
  w.fetch = undefined;                       // 阻止 init 自动拉网络，纯用注入的快照
  ['assets/js/core.js', 'assets/js/data.js', 'assets/js/datasource.js'].forEach(function (f) {
    w.eval(fs.readFileSync(path.join(ROOT, f), 'utf8'));
  });
  return w.JX.DS.normalizeMatch;
}

function main() {
  if (!fs.existsSync(SNAPSHOT)) { console.error('缺少快照:', SNAPSHOT, '先跑 node tools/make-snapshot.js'); process.exit(1); }
  var snap = JSON.parse(fs.readFileSync(SNAPSHOT, 'utf8'));
  var value = snap.payload && snap.payload.value || {};
  var normalize = loadNormalizer();

  var byDate = {};
  (value.matchInfoList || []).forEach(function (day) {
    (day.subMatchList || []).forEach(function (raw) {
      if (raw.isHide) return;
      var d = raw.businessDate;
      if (onlyDate && d !== onlyDate) return;
      var m;
      try { m = normalize(raw); } catch (e) { return; }
      if (!m.matchId || !(m.recs || []).length) return;
      (byDate[d] = byDate[d] || []).push({
        matchId: m.matchId,
        matchNum: m.no,
        businessDate: d,
        matchDate: m.date,
        kickoff: m.kickoffFull || (m.date + ' ' + m.kickoff),
        league: m.league,
        home: m.home.name,
        away: m.away.name,
        homeShort: m.home.short,
        awayShort: m.away.short,
        recs: m.recs.map(function (r) {
          return { play: r.play, sel: r.sel, sp: r.sp, p: Math.round(r.p * 10000) / 10000, basis: r.basis };
        })
      });
    });
  });

  fs.mkdirSync(LOCK_DIR, { recursive: true });
  var dates = Object.keys(byDate).sort();
  if (!dates.length) { console.error('没有可锁定的场次（检查 --date 或快照内容）'); process.exit(1); }
  dates.forEach(function (d) {
    var out = path.join(LOCK_DIR, d + '.json');
    if (fs.existsSync(out) && !force) { console.log('跳过已锁定:', d, '（用 --force 覆盖）'); return; }
    var doc = {
      _note: '赛前锁定的推荐快照，未经修改。赛后由 fetch-results.js + verify-accuracy.js 判定命中。',
      businessDate: d,
      lockedAt: new Date().toISOString(),
      source: 'api/snapshot.json (中国体彩网官方接口)',
      matchCount: byDate[d].length,
      matches: byDate[d]
    };
    fs.writeFileSync(out, JSON.stringify(doc, null, 1));
    console.log('✓ 锁定', d, byDate[d].length, '场 →', out);
  });
}
main();
