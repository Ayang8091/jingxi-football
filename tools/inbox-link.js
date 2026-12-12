#!/usr/bin/env node
'use strict';
/*
 * 截图数据池 · 联动写入器
 * ---------------------------------------------------------------------------
 * 输入：os.tmpdir()/jx-inbox-link-input.json（由 inbox-server.js /api/inbox/link 写入）
 *   { businessDate, sourceSite, imageFile, ocrText,
 *     items: [{ matchNumStr, had, ttg, hafu }] }
 *
 * 输出：
 *   api/inbox/linked.json                    ← 供全部栏目联动读取（比赛编号为主键）
 *   api/inbox/snapshots/<date>_<site>_<ts>.json ← 只追加、不修改的批次快照
 *
 * 原则：只读官方快照 api/snapshot.json 取 matchNum/队名/联赛；
 *       绝不写回官方实时数据与昨日复盘文件。
 */
var fs = require('fs');
var path = require('path');
var crypto = require('crypto');
var cp = require('child_process');

var ROOT = path.join(__dirname, '..');
var INBOX = path.join(ROOT, 'api', 'inbox');
var SNAPSHOT = path.join(ROOT, 'api', 'snapshot.json');
var LINKED = path.join(INBOX, 'linked.json');
var SNAPSHOTS = path.join(INBOX, 'snapshots');
var INPUT = path.join(require('os').tmpdir(), 'jx-inbox-link-input.json');

function readJSON(f, def) { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch (e) { return def; } }
function writeJSON(f, o) { fs.writeFileSync(f, JSON.stringify(o, null, 2), 'utf8'); }
function safe(s) { return String(s || '未知').replace(/[^\w\u4e00-\u9fa5-]/g, '_').slice(0, 24); }
function normHad(s) {
  var t = String(s || '').trim();
  if (!t) return '';
  if (/主胜|让胜|^胜$/.test(t)) return '胜';
  if (/平局|让平|^平$/.test(t)) return '平';
  if (/客胜|让负|^负$/.test(t)) return '负';
  return '';
}
function normTtg(s) {
  var m = String(s || '').match(/(\d+)/);
  return m ? m[1] + '球' : '';
}
function normHafu(s) {
  var t = String(s || '').replace(/[\s\/－—-]/g, '');
  var m = t.match(/([胜平负])([胜平负])/);
  return m ? m[1] + m[2] : '';
}

function main() {
  var input = readJSON(INPUT, null);
  if (!input || !input.businessDate) throw new Error('缺少 businessDate 输入');
  if (!fs.existsSync(SNAPSHOTS)) fs.mkdirSync(SNAPSHOTS);

  var snap = readJSON(SNAPSHOT, {});
  var batches = ((snap.payload || {}).value || {}).matchInfoList || [];
  var batch = batches.filter(function (b) { return b.businessDate === input.businessDate; })[0] || batches[0];
  var official = {};
  (batch && batch.subMatchList || []).forEach(function (m) {
    if (m.matchNumStr) official[m.matchNumStr] = m;
  });

  var items = (input.items || []).map(function (it, i) {
    var key = it.matchNumStr || (batch && batch.subMatchList && batch.subMatchList[i] && batch.subMatchList[i].matchNumStr) || '';
    var m = official[key] || {};
    return {
      matchNumStr: key,
      matchNum: m.matchNum || null,
      matchId: m.matchId || null,
      home: m.homeTeamAbbName || it.home || '',
      away: m.awayTeamAbbName || it.away || '',
      league: m.leagueAbbName || it.league || '',
      had: normHad(it.had),
      ttg: normTtg(it.ttg),
      hafu: normHafu(it.hafu)
    };
  }).filter(function (it) { return it.matchNumStr && (it.had || it.ttg || it.hafu); });

  if (!items.length) throw new Error('没有可联动的预测项（三列均为空）');

  var sha = crypto.createHash('sha256')
    .update(String(input.ocrText || '') + '|' + JSON.stringify(items))
    .digest('hex').slice(0, 16);

  var doc = {
    businessDate: input.businessDate,
    weekday: (batch && batch.weekday) || '',
    sourceSite: input.sourceSite || '未知网站',
    imageFile: input.imageFile || '',
    imageSha16: sha,
    generatedAt: new Date().toISOString(),
    matchCount: items.length,
    note: '由截图投喂人工复核生成；比赛编号/队名/联赛只读官方快照回填，不写回官方数据链路。',
    items: items
  };
  writeJSON(LINKED, doc);

  var sid = input.businessDate + '_' + safe(doc.sourceSite) + '_' + Date.now().toString(36) + '.json';
  writeJSON(path.join(SNAPSHOTS, sid), {
    snapshotId: sid,
    capturedAt: doc.generatedAt,
    sourceSite: doc.sourceSite,
    imageFile: doc.imageFile,
    ocrText: input.ocrText || '',
    linked: doc
  });

  try {
    cp.execFileSync('node', [path.join(__dirname, 'inbox-analyze.js')], { encoding: 'utf8', timeout: 60000 });
  } catch (e) { /* 统计失败不影响联动写入 */ }

  console.log('联动完成：' + items.length + ' 场 → api/inbox/linked.json');
  console.log('快照已归档：api/inbox/snapshots/' + sid);
}
try { main(); } catch (e) { console.error('FATAL', e.message); process.exit(1); }
