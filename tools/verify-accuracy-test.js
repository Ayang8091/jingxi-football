#!/usr/bin/env node
/* ==========================================================================
   竞析 JINGXI · 真实准确率链路单测
   1) judge() 五玩法映射正确性（用官方开奖 combination 结构）
   2) 锁定文件 / 结果文件 / accuracy 输出的结构完整性
   运行： NODE_PATH=<workspace>/node_modules node tools/verify-accuracy-test.js
   ========================================================================== */
'use strict';
var fs = require('fs');
var path = require('path');
var judge = require('./verify-accuracy').judge;

var ROOT = path.join(__dirname, '..');
var pass = 0, fail = 0;
function ck(name, cond) { if (cond) { pass++; console.log('  ✓ ' + name); } else { fail++; console.log('  ✘ ' + name); } }

console.log('[1] judge 玩法映射');
var real = {
  had: { combination: 'H' }, hhad: { combination: 'D', goalLine: '-1' },
  ttg: { combination: '3' }, crs: { combination: '2:1' }, hafu: { combination: 'A:H' }
};
ck('胜平负 主胜=H 命中', judge({ play: '胜平负', sel: '主胜' }, real) === true);
ck('胜平负 客胜≠H 未中', judge({ play: '胜平负', sel: '客胜' }, real) === false);
ck('让球 让平=D 命中', judge({ play: '让球胜平负', sel: '让平' }, real) === true);
ck('让球 让胜≠D 未中', judge({ play: '让球胜平负', sel: '让胜' }, real) === false);
ck('总进球 3球 命中', judge({ play: '总进球', sel: '3球' }, real) === true);
ck('总进球 2球 未中', judge({ play: '总进球', sel: '2球' }, real) === false);
ck('总进球 3+ 命中(real=3)', judge({ play: '总进球', sel: '3+球' }, real) === true);
ck('比分 2:1 命中', judge({ play: '比分', sel: '2:1' }, real) === true);
ck('比分 1:0 未中', judge({ play: '比分', sel: '1:0' }, real) === false);
ck('半全场 负胜=A:H 命中', judge({ play: '半全场', sel: '负胜' }, real) === true);
ck('半全场 胜胜 未中', judge({ play: '半全场', sel: '胜胜' }, real) === false);
ck('无对应彩果 → null 不判定', judge({ play: '胜平负', sel: '主胜' }, {}) === null);

console.log('[2] 流水线产物结构');
var lockedDir = path.join(ROOT, 'api', 'cache', 'locked');
var resultDir = path.join(ROOT, 'api', 'cache', 'results');
/* 当日无验证数据时 accuracy.json 会被归档为 history 文件；两者任一存在即通过 */
var accFile = path.join(ROOT, 'api', 'accuracy.json');
if (!fs.existsSync(accFile)) {
  var hist = fs.readdirSync(path.join(ROOT, 'api')).filter(function (f) { return /^accuracy-history-.*\.json$/.test(f); });
  if (hist.length) accFile = path.join(ROOT, 'api', hist.sort().pop());
}
function countJson(dir) { return fs.existsSync(dir) ? fs.readdirSync(dir).filter(function (f) { return /\.json$/.test(f); }) : []; }
ck('有锁定文件', countJson(lockedDir).length > 0);
ck('有结果文件', countJson(resultDir).length > 0);
if (countJson(lockedDir).length) {
  var lk = JSON.parse(fs.readFileSync(path.join(lockedDir, countJson(lockedDir)[0]), 'utf8'));
  ck('锁定含 matchId', lk.matches && lk.matches[0] && lk.matches[0].matchId);
  ck('锁定含 recs', lk.matches && lk.matches[0] && (lk.matches[0].recs || []).length > 0);
}
ck('有 accuracy.json', fs.existsSync(accFile));
if (fs.existsSync(accFile)) {
  var acc = JSON.parse(fs.readFileSync(accFile, 'utf8'));
  ck('accuracy 含命中统计', typeof acc.hit === 'number' && typeof acc.total === 'number');
  ck('accuracy rate 在 0-1', acc.rate === null || (acc.rate >= 0 && acc.rate <= 1));
  ck('accuracy 逐场明细', acc.matches && acc.matches.length > 0);
  ck('逐条 hit ∈ {true,false,null}', acc.matches.every(function (m) {
    return (m.recs || []).every(function (r) { return r.hit === true || r.hit === false || r.hit === null; });
  }));
  console.log('\n  当前真实准确率:', acc.businessDate, acc.hit + '/' + acc.total,
    '=', acc.rate === null ? '—' : (acc.rate * 100).toFixed(1) + '%');
}
console.log('\n' + (fail === 0 ? '✅ 全部通过：' + pass + '/' + (pass + fail) : '❌ 失败 ' + fail + ' 项'));
process.exit(fail === 0 ? 0 : 1);
