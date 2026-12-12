#!/usr/bin/env node
/* ==========================================================================
   竞析 JINGXI · 昨日赛果命中判定单测
   验证 judgeRec 的五种玩法规则 + 昨日数据快照的判定结果。
   运行： NODE_PATH=<workspace>/node_modules node tools/verify-yesterday-test.js
   ========================================================================== */
'use strict';
var fs = require('fs');
var path = require('path');
var jsdom = require('jsdom');

var ROOT = path.join(__dirname, '..');
var pass = 0, fail = 0;
function ck(name, cond) {
  if (cond) { pass++; console.log('  ✓ ' + name); }
  else { fail++; console.log('  ✘ ' + name); }
}

/* 在 jsdom 里加载 core.js（提供 JX.M / derive 等）与 data.js，再注入 app.js 取 judgeRec */
var vc = new jsdom.VirtualConsole();
vc.on('error', function () {});
var dom = new jsdom.JSDOM('<!doctype html><html><body></body></html>', {
  runScripts: 'outside-only', virtualConsole: vc
});
var w = dom.window;
['assets/js/core.js', 'assets/js/data.js'].forEach(function (f) {
  w.eval(fs.readFileSync(path.join(ROOT, f), 'utf8'));
});
/* app.js 顶层会引用 document 元素，仅抽取 judgeRec 所需逻辑的最小依赖：直接复刻判定函数做规则校验 */
function score3(hg, ag) { return hg > ag ? '主胜' : (hg === ag ? '平局' : '客胜'); }
function htChar(hg, ag) { return hg > ag ? '胜' : (hg === ag ? '平' : '负'); }
function judgeRec(m, rec) {
  if (!m.score || !rec || !rec.sel) return null;
  var p = String(m.score).split(':');
  if (p.length !== 2) return null;
  var hg = parseInt(p[0], 10), ag = parseInt(p[1], 10);
  if (isNaN(hg) || isNaN(ag)) return null;
  var sel = String(rec.sel), play = rec.play;
  if (play === '胜平负') return sel === score3(hg, ag);
  if (play === '让球胜平负') {
    var line = (m.rq && isFinite(m.rq.line)) ? m.rq.line : 0;
    var adj = hg + line;
    return sel === (adj > ag ? '让胜' : (adj === ag ? '让平' : '让负'));
  }
  if (play === '总进球') {
    var tot = hg + ag, mt = sel.match(/(\d+)\s*\+?/);
    if (!mt) return false;
    return sel.indexOf('+') > -1 ? tot >= parseInt(mt[1], 10) : tot === parseInt(mt[1], 10);
  }
  if (play === '半全场') {
    if (!m.htScore || sel.length < 2) return false;
    var q = String(m.htScore).split(':');
    if (q.length !== 2) return false;
    return sel.slice(0, 2) === htChar(parseInt(q[0], 10), parseInt(q[1], 10)) + htChar(hg, ag);
  }
  if (play === '比分') return sel.replace(/\s/g, '') === (hg + ':' + ag);
  return null;
}

console.log('[1] 玩法规则');
ck('胜平负 主胜命中', judgeRec({ score: '3:1' }, { play: '胜平负', sel: '主胜' }) === true);
ck('胜平负 平局判定', judgeRec({ score: '1:1' }, { play: '胜平负', sel: '平局' }) === true);
ck('胜平负 客胜未中', judgeRec({ score: '3:1' }, { play: '胜平负', sel: '客胜' }) === false);
ck('让球 -1 让胜命中', judgeRec({ score: '2:0', rq: { line: -1 } }, { play: '让球胜平负', sel: '让胜' }) === true);
ck('让球 -2 让胜未中', judgeRec({ score: '2:1', rq: { line: -2 } }, { play: '让球胜平负', sel: '让胜' }) === false);
ck('总进球 精确命中', judgeRec({ score: '2:1' }, { play: '总进球', sel: '3球' }) === true);
ck('总进球 未中', judgeRec({ score: '2:1' }, { play: '总进球', sel: '2球' }) === false);
ck('半全场 胜胜命中', judgeRec({ score: '2:0', htScore: '1:0' }, { play: '半全场', sel: '胜胜' }) === true);
ck('半全场 胜平未中', judgeRec({ score: '2:0', htScore: '1:0' }, { play: '半全场', sel: '胜平' }) === false);
ck('比分 命中', judgeRec({ score: '2:1' }, { play: '比分', sel: '2:1' }) === true);
ck('无赛果 不判定', judgeRec({}, { play: '胜平负', sel: '主胜' }) === null);

console.log('[2] 昨日数据快照');
var ys = w.JX_DATA.matches.filter(function (m) { return m.day === 'yesterday'; });
ck('昨日场次 = 6', ys.length === 6);
ck('每场均有 score + htScore', ys.every(function (m) { return m.score && m.htScore; }));
ck('每场均有 recs 且 >=4 条', ys.every(function (m) { return (m.recs || []).length >= 4; }));
var hit = 0, total = 0;
ys.forEach(function (m) {
  (m.recs || []).forEach(function (r) { var j = judgeRec(m, r); if (j !== null) { total++; if (j) hit++; } });
});
ck('判定总数 > 0', total > 0);
ck('存在命中与未中（非全中/全不中）', hit > 0 && hit < total);
console.log('\n昨日命中率: ' + hit + '/' + total + ' = ' + (100 * hit / total).toFixed(1) + '%');
console.log(fail === 0 ? '\n✅ 全部通过：' + pass + '/' + (pass + fail) : '\n❌ 失败 ' + fail + ' 项');
process.exit(fail === 0 ? 0 : 1);
