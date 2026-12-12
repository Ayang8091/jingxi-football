#!/usr/bin/env node
'use strict';
/*
 * 截图数据池 · 次日复盘判定
 * ---------------------------------------------------------------------------
 * 读 api/inbox/linked.json（人工复核确认的预测），按比赛编号从官方开奖接口
 * 取真实彩果，判定三列预测（胜平负 / 总进球 / 半全场）是否命中。
 *
 * 产出：api/inbox/review.json —— 仅此一个文件；
 *       绝不写 api/accuracy.json / api/sim-review.json / api/snapshot.json。
 *
 * 用法：node tools/inbox-review.js
 */
var fs = require('fs');
var path = require('path');
var cp = require('child_process');

var ROOT = path.join(__dirname, '..');
var INBOX = path.join(ROOT, 'api', 'inbox');
var LINKED = path.join(INBOX, 'linked.json');
var SNAPSHOT = path.join(ROOT, 'api', 'snapshot.json');
var OUT = path.join(INBOX, 'review.json');
var API = 'https://webapi.sporttery.cn/gateway/uniform/football/getFixedBonusV1.qry?clientCode=3001&matchId=';

function readJSON(f, def) { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch (e) { return def; } }
function fetchResult(matchId) {
  var raw = cp.execFileSync('curl', ['-s', '--max-time', '12', '-H', 'Referer: https://www.sporttery.cn/', API + matchId],
    { encoding: 'utf8', timeout: 20000, maxBuffer: 2 * 1024 * 1024 });
  var j = JSON.parse(raw);
  if (!j || j.errorCode !== '0' || !j.value) return {};
  var out = {};
  (j.value.matchResultList || []).forEach(function (h) {
    var c = String(h.code || '').toUpperCase();
    if (c === 'HAD') out.had = h.combination;
    else if (c === 'TTG') out.ttg = h.combination;
    else if (c === 'HAFU') out.hafu = h.combination;
  });
  return out;
}
function hadCode(s) { return /胜/.test(s) ? 'H' : (/平/.test(s) ? 'D' : (/负/.test(s) ? 'A' : '')); }
function ttgNum(s) { var m = String(s || '').match(/(\d+)/); return m ? m[1] : ''; }
function hafuCode(s) {
  var m = String(s || '').match(/([胜平负])([胜平负])/);
  if (!m) return '';
  var a = hadCode(m[1]), b = hadCode(m[2]);
  return a && b ? a + ':' + b : '';
}

function main() {
  var linked = readJSON(LINKED, null);
  if (!linked || !linked.items || !linked.items.length) throw new Error('linked.json 无联动数据');
  var snap = readJSON(SNAPSHOT, {});
  var batches = ((snap.payload || {}).value || {}).matchInfoList || [];
  var batch = batches.filter(function (b) { return b.businessDate === linked.businessDate; })[0] || batches[0];
  var idByNum = {};
  (batch && batch.subMatchList || []).forEach(function (m) { if (m.matchNumStr) idByNum[m.matchNumStr] = m.matchId; });

  var matches = [], sum = { had: { judged: 0, hit: 0 }, ttg: { judged: 0, hit: 0 }, hafu: { judged: 0, hit: 0 } };
  linked.items.forEach(function (it) {
    var mid = it.matchId || idByNum[it.matchNumStr];
    var real = {};
    if (mid) { try { real = fetchResult(mid); } catch (e) { real = {}; } }
    var row = {
      matchNumStr: it.matchNumStr, matchId: mid || null,
      home: it.home, away: it.away, league: it.league, sourceSite: linked.sourceSite,
      pred: { had: it.had || '', ttg: it.ttg || '', hafu: it.hafu || '' },
      real: { had: real.had || '', ttg: real.ttg || '', hafu: real.hafu || '' },
      hit: { had: null, ttg: null, hafu: null }
    };
    [['had', hadCode(it.had), real.had], ['ttg', ttgNum(it.ttg), ttgNum(real.ttg)],
      ['hafu', hafuCode(it.hafu), real.hafu]].forEach(function (p) {
        var key = p[0], predCode = p[1], realCode = p[2];
        if (predCode && realCode) {
          row.hit[key] = predCode === String(realCode).trim();
          sum[key].judged++;
          if (row.hit[key]) sum[key].hit++;
        }
      });
    matches.push(row);
  });

  var judged = sum.had.judged + sum.ttg.judged + sum.hafu.judged;
  var hit = sum.had.hit + sum.ttg.hit + sum.hafu.hit;
  var doc = {
    businessDate: linked.businessDate,
    generatedAt: new Date().toISOString(),
    source: 'webapi.sporttery.cn/gateway/uniform/football/getFixedBonusV1.qry',
    sourceSite: linked.sourceSite,
    note: '仅判定截图投喂人工复核数据；官方复盘文件 api/accuracy.json / api/sim-review.json 不受影响。',
    summary: {
      total: matches.length, judged: judged, hit: hit,
      rate: judged ? +(hit / judged).toFixed(4) : null,
      byPlay: sum
    },
    matches: matches
  };
  fs.writeFileSync(OUT, JSON.stringify(doc, null, 2), 'utf8');
  console.log('复盘完成：' + linked.businessDate + ' 判定 ' + judged + ' 项 / 命中 ' + hit +
    ' / ' + (judged ? (100 * hit / judged).toFixed(1) + '%' : '—') + ' → api/inbox/review.json');
}
try { main(); } catch (e) { console.error('FATAL', e.message); process.exit(1); }
