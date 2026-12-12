#!/usr/bin/env node
'use strict';
/*
 * 截图数据池 · 分析器
 * ---------------------------------------------------------------------------
 * 读 api/inbox/archive/ 下的人工复核确认快照，做统计：
 *   - 总量 / 来源网站分布 / 联赛分布
 *   - 预测命中率：prediction（胜/平/负 或 主胜/平/客胜）vs 赛果比分推出的实际方向
 *   - 识别质量：OCR 平均不确定行占比、人工复核率
 * 产出 api/inbox/stats.json，供 inbox.html 与首页栏目展示。
 *
 * 只用已复核确认（status=confirmed / archive 中存在）的记录，未复核不入统计。
 *
 * 用法：node tools/inbox-analyze.js
 */
var fs = require('fs');
var path = require('path');
var ROOT = path.join(__dirname, '..');
var INBOX = path.join(ROOT, 'api', 'inbox');
var ARCHIVE = path.join(INBOX, 'archive');
var MANIFEST = path.join(INBOX, 'manifest.json');
var OUT = path.join(INBOX, 'stats.json');

function readJSON(f, def) { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch (e) { return def; } }

/* predicition → H/D/A */
function predToHDA(p) {
  var s = String(p || '').trim();
  if (!s) return null;
  if (/主胜|^胜$|让胜/.test(s)) return 'H';
  if (/^平$|平局|让平/.test(s)) return 'D';
  if (/客胜|^负$|让负/.test(s)) return 'A';
  return null;
}
/* 比分 → 实际方向（相对主队） */
function scoreToHDA(score) {
  var m = String(score || '').match(/(\d{1,2})\s*[:：]\s*(\d{1,2})/);
  if (!m) return null;
  var h = +m[1], a = +m[2];
  return h > a ? 'H' : (h < a ? 'A' : 'D');
}

(function () {
  var files = fs.existsSync(ARCHIVE) ? fs.readdirSync(ARCHIVE).filter(function (f) { return /\.json$/.test(f); }) : [];
  var recs = files.map(function (f) { return readJSON(path.join(ARCHIVE, f), null); }).filter(Boolean);
  var mf = readJSON(MANIFEST, { items: [] });
  var items = mf.items || [];

  var bySite = {}, byLeague = {}, playStats = { total: 0, judged: 0, hit: 0, byPlay: {} };
  recs.forEach(function (r) {
    var site = r.sourceSite || '未知网站';
    bySite[site] = (bySite[site] || 0) + 1;
    if (r.league) byLeague[r.league] = (byLeague[r.league] || 0) + 1;
    var pred = predToHDA(r.prediction);
    var real = scoreToHDA(r.score);
    if (pred && real) {
      playStats.total++;
      playStats.judged++;
      if (pred === real) playStats.hit++;
    }
  });

  var uncertain = items.filter(function (x) { return x.ocr && x.ocr.uncertainRatio != null; });
  var avgUncertain = uncertain.length
    ? uncertain.reduce(function (a, x) { return a + (x.ocr.uncertainRatio || 0); }, 0) / uncertain.length : 0;
  var stats = {
    generatedAt: new Date().toISOString(),
    total: items.length,
    byStatus: items.reduce(function (a, x) { a[x.status || 'unknown'] = (a[x.status || 'unknown'] || 0) + 1; return a; }, {}),
    confirmed: recs.length,
    pendingReview: items.filter(function (x) { return x.status === 'review' || x.needsReview; }).length,
    failed: items.filter(function (x) { return x.status === 'failed'; }).length,
    bySite: bySite,
    byLeague: byLeague,
    accuracy: {
      judged: playStats.judged,
      hit: playStats.hit,
      rate: playStats.judged ? +(playStats.hit / playStats.judged).toFixed(4) : null
    },
    ocrQuality: {
      samples: uncertain.length,
      avgUncertainRatio: +avgUncertain.toFixed(4),
      note: 'Vision OCR 的 confidence 恒为 0.5，此处 uncertainRatio = 存在不同次选文本的行占比；越高越需人工复核。'
    },
    note: '仅统计经人工复核确认（归档）的记录；未复核或识别失败的数据不纳入命中率。'
  };
  fs.writeFileSync(OUT, JSON.stringify(stats, null, 2), 'utf8');
  console.log('分析完成：' + stats.confirmed + ' 条确认 / ' + stats.total + ' 条总记录 / 命中率 ' +
    (stats.accuracy.rate === null ? '—' : (stats.accuracy.rate * 100).toFixed(1) + '%'));
})();
