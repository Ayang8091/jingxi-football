#!/usr/bin/env node
/* ==========================================================================
   竞析 JINGXI · 流水线健康自检（守卫）
   --------------------------------------------------------------------------
   目的：把「静默失败」变成「可见失败」。
         GitHub Actions 各数据步骤均为 continue-on-error，抓取挂了 run 仍是绿色，
         次日看页面只觉得"数据没动"。本脚本显式校验关键产物，产出：
           api/health.json   供前端显示「最后更新时间 / 状态」
           HEALTH_FAILED=1   写入 $GITHUB_ENV，由 workflow 末尾守卫步骤 exit 1（run 变红触发邮件）

   判定（只对"应有数据却没有"判失败，无赛事不算失败）：
     results  api/cache/results/<昨日>.json
              无锁定批次  → skip（昨日根本没锁，正常）
              文件缺失    → FAIL（fetch-results 没跑成）
              matchCount>0→ OK
              0 场且 failCount=0 → skip（未开奖 / 无赛事）
              0 场且 failCount>0 → FAIL（抓取全灭，典型境外 IP 被拦）
     accuracy api/accuracy.json 必须 businessDate === 昨日（仅当 results 有果）
     locked   api/cache/locked/<今日>.json 存在（赛前锁定）
     snapshot api/snapshot.json fetchedAt 36 小时内
     inbox / sim 有产物才校验日期，无产物 skip

   用法：
     node tools/health-check.js --expected 2026-12-12 --today 2026-12-13
     node tools/health-check.js --expected 2026-12-12 --today 2026-12-13 --strict
   ========================================================================== */
'use strict';
var fs = require('fs');
var path = require('path');

var ROOT = path.join(__dirname, '..');
var API = path.join(ROOT, 'api');

var argv = process.argv.slice(2);
function argOf(f) { var i = argv.indexOf(f); return i >= 0 ? argv[i + 1] : null; }
var strict = argv.indexOf('--strict') >= 0;

function bjToday() {
  var d = new Date(Date.now() + 8 * 3600 * 1000), p = function (n) { return (n < 10 ? '0' : '') + n; };
  return d.getUTCFullYear() + '-' + p(d.getUTCMonth() + 1) + '-' + p(d.getUTCDate());
}
function bjYesterday() {
  var d = new Date(Date.now() + 8 * 3600 * 1000 - 86400000), p = function (n) { return (n < 10 ? '0' : '') + n; };
  return d.getUTCFullYear() + '-' + p(d.getUTCMonth() + 1) + '-' + p(d.getUTCDate());
}
var EXPECTED = argOf('--expected') || bjYesterday();   // 昨日（复盘日）
var TODAY = argOf('--today') || bjToday();             // 今日（锁定日）

function readJson(p) {
  try { return JSON.parse(fs.readFileSync(p, 'utf8')); } catch (e) { return null; }
}
function exists(p) { try { return fs.existsSync(p); } catch (e) { return false; } }

var checks = [];
function push(k, label, ok, date, detail) {
  checks.push({ k: k, label: label, ok: ok, date: date || null, detail: detail || '' });
}

/* 1. 官方赛程快照（只判新鲜度，官方接口无 businessDate 字段） */
(function () {
  var snap = readJson(path.join(API, 'snapshot.json'));
  if (!snap) return push('snapshot', '官方赛程快照', false, null, 'snapshot.json 缺失或解析失败');
  var ft = String(snap.fetchedAt || '').replace(' ', 'T') + '+08:00';
  var ts = Date.parse(ft);
  if (isNaN(ts)) return push('snapshot', '官方赛程快照', null, null, '无 fetchedAt，跳过');
  var hours = (Date.now() - ts) / 3600000;
  push('snapshot', '官方赛程快照', hours <= 36, String(snap.fetchedAt).slice(0, 10),
    snap.matchCount + ' 场 · ' + hours.toFixed(1) + ' 小时前');
})();

/* 2. 今日赛前锁定（软检查：官方当日赛程未发布时不锁，不算失败） */
(function () {
  var f = path.join(API, 'cache', 'locked', TODAY + '.json');
  if (!exists(f)) return push('locked', '今日赛前锁定', null, TODAY, '今日赛程未发布或未锁定（软提示）');
  var d = readJson(f);
  push('locked', '今日赛前锁定', true, TODAY, (d && d.matches ? d.matches.length : 0) + ' 场已锁定');
})();

/* 3. 昨日开奖抓取 */
var resultsVerdict = null;
(function () {
  var lockF = path.join(API, 'cache', 'locked', EXPECTED + '.json');
  var f = path.join(API, 'cache', 'results', EXPECTED + '.json');
  if (!exists(lockF)) return push('results', '昨日开奖抓取', null, EXPECTED, '昨日无锁定批次，跳过');
  if (!exists(f)) return push('results', '昨日开奖抓取', false, EXPECTED, '未生成赛果文件（抓取脚本未执行或崩溃）');
  var d = readJson(f) || {};
  var ok = d.matchCount || 0, fail = d.failCount || 0, empty = d.emptyCount || 0;
  /* 部分场次失败同样亮红灯：否则 13/16 这类缺场会被判 ok，次日复盘静默少场 */
  var lock = readJson(lockF) || {};
  var rs = d.results || {};
  var missing = (lock.matches || []).filter(function (m) {
    var k = Date.parse((m.matchDate || m.businessDate) + 'T' + (m.kickoff || '').split(' ')[1] + '+08:00');
    return !rs[m.matchId] && !isNaN(k) && Date.now() - k > 4 * 3600 * 1000;
  }).map(function (m) { return m.matchNum; });
  if (ok > 0 && fail === 0 && missing.length === 0) {
    resultsVerdict = 'ok';
    return push('results', '昨日开奖抓取', true, EXPECTED, ok + ' 场有果 / ' + empty + ' 场未开 / 0 场失败');
  }
  if (ok === 0 && fail > 0) { resultsVerdict = 'fail'; return push('results', '昨日开奖抓取', false, EXPECTED, '全部抓取失败（' + fail + ' 场），疑境外 IP 被拦截'); }
  if (fail > 0 || missing.length > 0) {
    if (ok > 0) resultsVerdict = 'ok';
    return push('results', '昨日开奖抓取', false, EXPECTED, '缺场 ' + missing.join(',') + ' / 失败 ' + fail + ' 场（已开赛超 4 小时），需补抓');
  }
  resultsVerdict = 'empty';
  push('results', '昨日开奖抓取', null, EXPECTED, '0 场有果，未开奖或无赛事');
})();

/* 4. 真实准确率（仅当昨日确实有赛果时强校验日期） */
(function () {
  var acc = readJson(path.join(API, 'accuracy.json'));
  if (!acc) return push('accuracy', '真实准确率', false, null, 'accuracy.json 缺失');
  var hit = (acc.businessDate === EXPECTED);
  if (resultsVerdict === 'ok' && !hit) {
    return push('accuracy', '真实准确率', false, acc.businessDate, '仍停在 ' + acc.businessDate + '，应为 ' + EXPECTED);
  }
  if (resultsVerdict !== 'ok') return push('accuracy', '真实准确率', null, acc.businessDate, '昨日无赛果，沿用历史批次');
  push('accuracy', '真实准确率', true, acc.businessDate, acc.hit + '/' + acc.total + '（' + (acc.rate != null ? (acc.rate * 100).toFixed(1) + '%' : '—') + '）');
})();

/* 5. 截图预测清单（有产物才校验；草稿不算失败，只是没联动） */
(function () {
  var idx = readJson(path.join(API, 'inbox', 'shots.json'));
  var dates = (idx && idx.dates) || [];
  if (!dates.length) return push('shot', '截图预测清单', null, null, '暂无清单，跳过');
  var doc = readJson(path.join(API, 'inbox', 'shot-' + dates[0] + '.json'));
  if (!doc) return push('shot', '截图预测清单', null, dates[0], '清单文件缺失');
  push('shot', '截图预测清单', null, doc.date,
    (doc.status === 'confirmed' ? '已确认（可联动串关）' : '草稿（未联动）') +
    ' · ' + doc.rowCount + ' 场 · 匹配 ' + doc.matchedCount);
})();

/* 7. 锁定核对（官方按日赛果全集 vs 锁定批次，audit-backfill 产出） */
(function () {
  var a = readJson(path.join(API, 'lock-audit.json'));
  var rec = a && a.dates && a.dates[EXPECTED];
  if (!rec) return push('audit', '锁定核对', null, EXPECTED, '尚未核对（audit-backfill 未跑）');
  if (!rec.officialCount) return push('audit', '锁定核对', null, EXPECTED, '官方赛果尚未公布，待核对');
  var detail = '官方 ' + rec.officialCount + ' 场 · 已锁 ' + rec.lockedAfter + ' 场' +
    (rec.backfilled ? ' · 补录 ' + rec.backfilled + ' 场' : '') +
    (rec.unrecoverable ? ' · 无法补录 ' + rec.unrecoverable + ' 场' : '');
  push('audit', '锁定核对', rec.unrecoverable ? false : true, EXPECTED, detail);
})();

/* 6. 串关复盘（有快照才校验） */
(function () {
  var snapF = path.join(API, 'cache', 'sim-snapshots', EXPECTED + '.json');
  var sr = readJson(path.join(API, 'sim-review.json'));
  if (!exists(snapF)) return push('sim', '串关复盘', null, null, '昨日无串关快照，跳过');
  if (!sr) return push('sim', '串关复盘', false, null, 'sim-review.json 未生成');
  var hit = (sr.businessDate === EXPECTED);
  push('sim', '串关复盘', hit, sr.businessDate, hit ? (sr.hit + '/' + sr.total) : '仍停在 ' + sr.businessDate);
})();

var failed = checks.filter(function (c) { return c.ok === false; });
var status = failed.length ? 'broken' : (checks.some(function (c) { return c.ok === true; }) ? 'ok' : 'no-match');

var doc = {
  _note: '云端流水线健康状态：由 tools/health-check.js 在 GitHub Actions 每日运行后生成，供前端显示数据新鲜度与失败原因。',
  generatedAt: new Date().toISOString(),
  expectedDate: EXPECTED,
  todayDate: TODAY,
  status: status,
  failedKeys: failed.map(function (c) { return c.k; }),
  failedLabels: failed.map(function (c) { return c.label; }),
  checks: checks
};
try { fs.mkdirSync(API, { recursive: true }); } catch (e) { }
fs.writeFileSync(path.join(API, 'health.json'), JSON.stringify(doc, null, 1));

console.log('健康自检 expected=' + EXPECTED + ' today=' + TODAY + ' → ' + status);
checks.forEach(function (c) {
  console.log('  ' + (c.ok === true ? '✓' : c.ok === false ? '✘' : '○') + ' ' + c.label + ' [' + (c.date || '-') + '] ' + c.detail);
});

if (failed.length) {
  failed.forEach(function (c) { console.log('::error title=数据流水线异常::' + c.label + ' — ' + c.detail); });
  if (process.env.GITHUB_ENV) fs.appendFileSync(process.env.GITHUB_ENV, 'HEALTH_FAILED=1\n');
  if (strict) process.exit(1);
}
