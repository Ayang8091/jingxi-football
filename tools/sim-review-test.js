#!/usr/bin/env node
/* ==========================================================================
   竞析 JINGXI · 串关模拟「昨日复盘」测试（联动版）
   1) 判定口径单测：judgeLeg / judgeCombo（accuracy 命中映射 + 官方彩果兜底）
   2) 全链路：构造快照+赛果+今日预测判定 → 跑 review-sim.js → 校验逐注产物
   3) 前端门禁与联动：jsdom 加载 sim.html，切「昨日复盘」tab 校验空态/日期门禁/逐注表格/参数联动
   ========================================================================== */
'use strict';
var assert = require('assert');
var fs = require('fs');
var path = require('path');
var cp = require('child_process');
var ROOT = path.join(__dirname, '..');
var rv = require('./review-sim');

var errors = [], pass = 0;
function ok(name, fn) {
  try { fn(); console.log('  ✓', name); pass++; }
  catch (e) { errors.push(name + ' — ' + e.message); console.log('  ✗', name, '—', e.message); }
}

/* ---------- 1) 判定口径 ---------- */
var results = {
  '2041781': { had: { combination: 'A' }, hhad: { combination: 'A' }, ttg: { combination: '3' }, crs: { combination: '0:3' }, hafu: { combination: 'A:A' } },
  '2041782': { had: { combination: 'H' }, hhad: { combination: 'D' }, ttg: { combination: '2' }, crs: { combination: '1:1' }, hafu: { combination: 'D:H' } }
};
var hitMap = { '2041781|胜平负|客胜': true, '2041781|胜平负|主胜': false, '2041782|胜平负|主胜': true };
console.log('判定口径:');
ok('胜平负命中判定（accuracy 映射）', function () {
  var a = rv.judgeLeg(['2041781', '周五004', '胜平负', ['客胜']], results, hitMap);
  var b = rv.judgeLeg(['2041781', '周五004', '胜平负', ['主胜']], results, hitMap);
  assert.strictEqual(a.hit, true); assert.strictEqual(a.src, 'accuracy');
  assert.strictEqual(b.hit, false);
});
ok('官方彩果兜底（无 accuracy 映射）', function () {
  var a = rv.judgeLeg(['2041781', '周五004', '胜平负', ['客胜']], results, {});
  assert.strictEqual(a.hit, true); assert.strictEqual(a.src, 'result');
});
ok('复式腿任一命中即中', function () {
  var hitMap2 = { '2041781|总进球|2球': false, '2041781|总进球|3球': true };
  assert.strictEqual(rv.judgeLeg(['2041781', '周五004', '总进球', ['2球', '3球']], results, hitMap2).hit, true);
  assert.strictEqual(rv.judgeLeg(['2041781', '周五004', '总进球', ['1球', '2球']], results, hitMap2).hit, false);
});
ok('无对应彩果返回 null', function () {
  assert.strictEqual(rv.judgeLeg(['9999999', '周五006', '胜平负', ['主胜']], results, {}), null);
});
ok('整注全中才为对（带 legHits）', function () {
  var a = rv.judgeCombo({ legs: [['2041781', 'x', '胜平负', ['客胜']], ['2041782', 'y', '胜平负', ['主胜']]] }, results, hitMap);
  var b = rv.judgeCombo({ legs: [['2041781', 'x', '胜平负', ['主胜']], ['2041782', 'y', '胜平负', ['主胜']]] }, results, {});
  assert.strictEqual(a.hit, true);
  assert.strictEqual(a.legHits.length, 2);
  assert.deepStrictEqual(a.legHits, [true, true]);
  assert.strictEqual(b.hit, false);
});
ok('整注含无彩果腿不计入', function () {
  var j = rv.judgeCombo({ legs: [['2041781', 'x', '胜平负', ['客胜']], ['9999999', 'y', '胜平负', ['主胜']]] }, results, hitMap);
  assert.strictEqual(j.hit, null);
});

/* ---------- 2) 全链路 ---------- */
console.log('全链路:');
var TEST_DATE = '2099-01-01';
var snapDir = path.join(ROOT, 'api', 'cache', 'sim-snapshots');
var resDir = path.join(ROOT, 'api', 'cache', 'results');
var outFile = path.join(ROOT, 'api', 'sim-review.json');
var accFile = path.join(ROOT, 'api', 'accuracy.json');
var tSnap = path.join(snapDir, TEST_DATE + '.json');
var tRes = path.join(resDir, TEST_DATE + '.json');
var backup = fs.existsSync(outFile) ? fs.readFileSync(outFile, 'utf8') : null;
var backupAcc = fs.readFileSync(accFile, 'utf8');
var snapDoc = {
  businessDate: TEST_DATE, snapshottedAt: TEST_DATE + 'T10:00:00Z', paramSets: 1,
  legPool: {},
  params: [{
    combo: 'had', comboLabel: '胜平负组合', k: 2, lo: 3, hi: 5, day: 'today', count: 2,
    combos: [
      { sp: 3.1, p: 0.2, legs: [['2041781', '周五004', '胜平负', ['客胜']], ['2041782', '周五005', '胜平负', ['主胜']]] },
      { sp: 3.2, p: 0.15, legs: [['2041781', '周五004', '胜平负', ['主胜']], ['2041782', '周五005', '胜平负', ['主胜']]] }
    ]
  }]
};
var resDoc = { businessDate: TEST_DATE, fetchedAt: TEST_DATE + 'T11:00:00Z', results: results };
var accDoc = {
  businessDate: TEST_DATE, hit: 2, total: 4, rate: 0.5, matchCount: 2,
  matches: [
    { matchId: '2041781', matchNum: '周五004', recs: [
      { play: '胜平负', sel: '客胜', hit: true }, { play: '胜平负', sel: '主胜', hit: false }
    ] },
    { matchId: '2041782', matchNum: '周五005', recs: [
      { play: '胜平负', sel: '主胜', hit: true }
    ] }
  ]
};
try {
  fs.writeFileSync(tSnap, JSON.stringify(snapDoc));
  fs.writeFileSync(tRes, JSON.stringify(resDoc));
  fs.writeFileSync(accFile, JSON.stringify(accDoc));
  ok('review-sim.js 生成逐注联动产物', function () {
    cp.execFileSync(process.execPath, [path.join(__dirname, 'review-sim.js'), '--date', TEST_DATE], { cwd: ROOT });
    assert.ok(fs.existsSync(outFile), '未生成 api/sim-review.json');
    var doc = JSON.parse(fs.readFileSync(outFile, 'utf8'));
    assert.strictEqual(doc.businessDate, TEST_DATE);
    assert.strictEqual(doc.accuracyDate, TEST_DATE);
    assert.strictEqual(doc.total, 2);
    assert.strictEqual(doc.hit, 1);
    assert.strictEqual(doc.rate, 0.5);
    assert.strictEqual(doc.byCombo['胜平负组合'].total, 2);
    assert.ok(doc.paramDetails && doc.paramDetails.length === 1, '缺 paramDetails');
    var pd = doc.paramDetails[0];
    assert.strictEqual(pd.total, 2); assert.strictEqual(pd.hit, 1);
    assert.strictEqual(pd.combos.length, 2);
    assert.deepStrictEqual(pd.combos[0].legHits, [true, true]);
    assert.strictEqual(pd.combos[0].hit, true);
    assert.strictEqual(pd.combos[0].src, 'accuracy');
    assert.deepStrictEqual(pd.combos[1].legHits, [false, true]);
    assert.strictEqual(pd.combos[1].hit, false);
    assert.ok(doc.legPool, '缺 legPool');
  });
} finally {
  if (backup !== null) fs.writeFileSync(outFile, backup); else if (fs.existsSync(outFile)) fs.unlinkSync(outFile);
  fs.writeFileSync(accFile, backupAcc);
  if (fs.existsSync(tSnap)) fs.unlinkSync(tSnap);
  if (fs.existsSync(tRes)) fs.unlinkSync(tRes);
}

/* ---------- 3) 前端门禁与联动渲染 ---------- */
console.log('前端门禁与联动:');
var JSDOM;
try { JSDOM = require('jsdom').JSDOM; }
catch (e) { console.log('  (skip jsdom:', e.message + ')'); }
if (JSDOM) {
  function bjDate(d) {
    d = d || new Date();
    var bj = new Date(d.getTime() + 8 * 3600 * 1000);
    var p = function (n) { return (n < 10 ? '0' : '') + n; };
    return bj.getUTCFullYear() + '-' + p(bj.getUTCMonth() + 1) + '-' + p(bj.getUTCDate());
  }
  var YD = bjDate(new Date(Date.now() - 24 * 3600 * 1000));
  var html = fs.readFileSync(path.join(ROOT, 'sim.html'), 'utf8');
  var scripts = [];
  html.replace(/<script src="([^"]+?)(?:\?[^"]*)?"><\/script>/g, function (_, src) { scripts.push(src); return ''; });
  var dom = new JSDOM(html, { runScripts: 'outside-only', url: 'https://jingxi.demo/sim.html', pretendToBeVisual: true });
  var w = dom.window;
  w.fetch = undefined;
  w.HTMLCanvasElement.prototype.getContext = function () {
    return { scale: function(){}, fillRect: function(){}, beginPath: function(){}, moveTo: function(){}, lineTo: function(){}, stroke: function(){}, arc: function(){}, fill: function(){}, fillText: function(){}, measureText: function(){ return { width: 10 }; }, createLinearGradient: function(){ return { addColorStop: function(){} }; }, roundRect: function(){}, arcTo: function(){}, closePath: function(){}, bezierCurveTo: function(){} };
  };
  w.HTMLCanvasElement.prototype.toDataURL = function () { return 'data:image/png;base64,STUB'; };
  scripts.forEach(function (src) {
    var code = fs.readFileSync(path.join(ROOT, src.replace(/^\.?\//, '')), 'utf8');
    try { w.eval(code); } catch (e) { errors.push('执行 ' + src + ' 失败: ' + e.message); }
  });
  try { w.document.dispatchEvent(new w.Event('DOMContentLoaded', { bubbles: true })); } catch (e) { }
  setTimeout(function () {
    try {
      var btn = w.document.querySelector('[data-sday="review"]');
      ok('日期栏含「昨日复盘」', function () { assert.ok(btn, '未找到昨日复盘 tab'); });
      if (btn) btn.dispatchEvent(new w.MouseEvent('click', { bubbles: true }));
      var body = w.document.getElementById('sim-body');
      ok('无数据时显示空态', function () {
        assert.ok(body.innerHTML.indexOf('暂无可复盘的模拟结果') > -1, '空态文案缺失');
      });
      ok('历史批次被门禁拦截', function () {
        w.JX.setSimReview({ businessDate: '2000-01-01', total: 1, hit: 1, rate: 1 });
        assert.ok(body.innerHTML.indexOf('历史批次') > -1, '未标记历史批次');
        assert.ok(body.innerHTML.indexOf('对 <b>') === -1, '历史批次不应展示复盘统计');
      });
      var POOL = {
        '2043393': { matchId: 2043393, no: '周五004', name: 'Team A vs Team B', legs: [] },
        '2043396': { matchId: 2043396, no: '周五007', name: 'Team C vs Team D', legs: [] },
        '2043401': { matchId: 2043401, no: '周五012', name: 'Team E vs Team F', legs: [] }
      };
      function note(sp, a, b, hits, hit) {
        return { sp: sp, p: 0.17, legs: [a, b], legHits: hits, hit: hit, src: 'accuracy' };
      }
      var L = function (mid, no, play, sel) { return [String(mid), no, play, sel]; };
      w.JX.setSimReview({
        businessDate: YD, accuracyDate: YD, computedAt: YD + 'T12:00:00Z',
        hit: 1, total: 3, rate: 1 / 3, snapshotParamSets: 3, matchCount: 3,
        legPool: POOL,
        byCombo: {}, byK: {}, byRange: {}, paramStats: [],
        paramDetails: [
          /* 胜平负 · 2 串 1 · 全部：2 注 1 中 */
          {
            combo: 'had', comboLabel: '胜平负组合', k: 2, lo: 3, hi: 999999, day: 'today',
            count: 2, hit: 1, total: 2, rate: 0.5,
            combos: [
              note(4.6, L(2043393, '周五004', '胜平负', ['主胜']), L(2043396, '周五007', '胜平负', ['客胜']), [true, true], true),
              note(3.2, L(2043393, '周五004', '胜平负', ['主胜']), L(2043396, '周五007', '胜平负', ['主胜']), [true, false], false)
            ]
          },
          /* 总进球 · 2 串 1 · 全部：1 注 0 中 */
          {
            combo: 'ttg', comboLabel: '总进球组合', k: 2, lo: 3, hi: 999999, day: 'today',
            count: 1, hit: 0, total: 1, rate: 0,
            combos: [
              note(6.8, L(2043401, '周五012', '总进球', ['2球', '3球']), L(2043396, '周五007', '总进球', ['1球', '2球']), [true, false], false)
            ]
          },
          /* 胜平负 · 2 串 1 · 3~5：另一档口径，用于验证切换不复用其它档 */
          {
            combo: 'had', comboLabel: '胜平负组合', k: 2, lo: 3, hi: 5, day: 'today',
            count: 1, hit: 0, total: 1, rate: 0,
            combos: [
              note(3.9, L(2043393, '周五004', '胜平负', ['主胜']), L(2043396, '周五007', '胜平负', ['主胜']), [true, false], false)
            ]
          }
        ],
        sampleHits: [], sampleMisses: []
      });
      function clickSel(sel) { var el = w.document.querySelector(sel); if (el) el.dispatchEvent(new w.MouseEvent('click', { bubbles: true })); }
      ok('1:1 对照：6 种固定搭配逐项 + 合计条', function () {
        var grps = w.document.querySelectorAll('.rv-grp');
        assert.ok(grps.length >= 6, '应渲染 6 行玩法，实际 ' + grps.length);
        assert.ok(body.innerHTML.indexOf('6 种玩法合计') > -1, '缺少合计条');
        assert.ok(body.innerHTML.indexOf('胜平负组合') > -1, '缺少胜平负组合');
        assert.ok(body.innerHTML.indexOf('让球+总进球组合') > -1, '缺少让球+总进球组合行');
        assert.ok(body.innerHTML.indexOf('未生成快照注集') > -1, '缺快照的玩法应显式说明');
      });
      ok('默认口径 = 2 串 1 · 全部，且不跟随今日预测参数', function () {
        assert.ok(body.innerHTML.indexOf('2 串 1 · 全部（3 倍以上）') > -1, '默认口径标题不对');
        assert.ok(body.innerHTML.indexOf('命中 <b>1</b> / 判定 <b>3</b> 注') > -1, '合计命中/判定不对');
        assert.ok(body.innerHTML.indexOf('33.3%') > -1, '合计命中率应为 1/3');
      });
      ok('逐注明细默认折叠（不把全部注摊在页面上）', function () {
        var det = w.document.querySelector('.rv-grp');
        assert.strictEqual(det.tagName.toLowerCase(), 'details');
        assert.ok(!det.hasAttribute('open'), '明细不应默认展开');
        assert.ok(det.querySelector('.rv-detail'), '展开区应含逐注表');
        assert.ok(det.querySelectorAll('.rv-detail tbody tr').length === 2, '胜平负应含 2 注');
      });
      ok('切换复盘口径只看该档快照，不回退其它档', function () {
        clickSel('[data-rvrange="3-5"]');
        assert.ok(body.innerHTML.indexOf('rv-fallback') === -1, '精确命中时不应出现回退提示');
        assert.ok(body.innerHTML.indexOf('命中 <b>0</b> / 判定 <b>1</b> 注') > -1, '3~5 档合计应为 0/1');
        clickSel('[data-rvrange="3-999999"]');
        assert.ok(body.innerHTML.indexOf('命中 <b>1</b> / 判定 <b>3</b> 注') > -1, '切回全部应恢复 1/3');
      });
      ok('无该口径快照时显式提示，不静默改', function () {
        clickSel('[data-rvk="4"]');
        assert.ok(body.innerHTML.indexOf('rv-fallback') > -1, '缺少显式切换提示');
        clickSel('[data-rvk="2"]');
      });
      ok('导出结果图片按钮存在', function () {
        assert.ok(w.document.querySelector('[data-rvexport]'), '缺少昨日复盘导出按钮');
      });
      ok('导出 PNG 可生成', function () {
        var url = w.JX.reviewExportDataURL();
        assert.ok(url && url.indexOf('data:image/png') === 0, '导出 PNG 失败');
      });
      finish();
    } catch (e) { errors.push('前端联动 — ' + e.message); finish(); }
  }, 300);
} else { finish(); }

function finish() {
  console.log('\n' + (errors.length ? '✗ 失败 ' + errors.length + ':' : '✓ 全部通过 ' + pass + ' 项'));
  errors.forEach(function (e) { console.log('  -', e); });
  process.exit(errors.length ? 1 : 0);
}
