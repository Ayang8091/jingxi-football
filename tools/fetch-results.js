#!/usr/bin/env node
/* ==========================================================================
   竞析 JINGXI · 赛后真实开奖结果抓取
   --------------------------------------------------------------------------
   逻辑：读取 api/cache/locked/<date>.json 里的 matchId，
         逐个调用中国体彩网官方「固定奖金/开奖」接口：
           GET https://webapi.sporttery.cn/gateway/uniform/football/getFixedBonusV1.qry
               ?clientCode=3001&matchId=<matchId>
         返回 value.matchResultList（code/combination/odds/goalLine），
         归一化成统一结果结构写入 api/cache/results/<date>.json。

   彩果 code 映射：
     HAD  胜平负        combination: H/D/A
     HHAD 让球胜平负    combination: H/D/A + goalLine
     TTG  总进球        combination: 数字（0-7，7+）
     CRS  比分          combination: "2:1"
     HAFU 半全场        combination: "H:D" 等（半场:全场 H/D/A）

   用法：
     node tools/fetch-results.js --date 2026-09-29
     node tools/fetch-results.js --date 2026-09-29 --force
   ========================================================================== */
'use strict';
var fs = require('fs');
var path = require('path');

var ROOT = path.join(__dirname, '..');
var LOCK_DIR = path.join(ROOT, 'api', 'cache', 'locked');
var RESULT_DIR = path.join(ROOT, 'api', 'cache', 'results');
var API = 'https://webapi.sporttery.cn/gateway/uniform/football/getFixedBonusV1.qry?clientCode=3001&matchId=';
var UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/126 Safari/537.36';

var argv = process.argv.slice(2);
function argOf(f) { var i = argv.indexOf(f); return i >= 0 ? argv[i + 1] : null; }
var onlyDate = argOf('--date');
var force = argv.indexOf('--force') >= 0;

function fetchOne(matchId) {
  return fetch(API + matchId, {
    headers: { 'Accept': 'application/json', 'Referer': 'https://www.sporttery.cn/', 'User-Agent': UA }
  }).then(function (r) {
    if (!r.ok) throw new Error('HTTP ' + r.status);
    return r.json();
  }).then(function (j) {
    if (!j || j.errorCode !== '0' || !j.value) throw new Error('接口异常: ' + (j && j.errorMessage));
    return j.value.matchResultList || [];
  });
}

/* 把 matchResultList 归并成 { had, hhad, ttg, crs, hafu } */
function normalizeResults(list) {
  var out = {};
  list.forEach(function (h) {
    var code = String(h.code || '').toUpperCase();
    var item = { combination: h.combination, combinationDesc: h.combinationDesc, odds: h.odds, goalLine: h.goalLine };
    if (code === 'HAD') out.had = item;
    else if (code === 'HHAD') out.hhad = item;
    else if (code === 'TTG') out.ttg = item;
    else if (code === 'CRS') out.crs = item;
    else if (code === 'HAFU') out.hafu = item;
  });
  return out;
}

function sleep(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }

async function main() {
  if (!onlyDate) { console.error('需 --date <业务日>'); process.exit(1); }
  var lockFile = path.join(LOCK_DIR, onlyDate + '.json');
  if (!fs.existsSync(lockFile)) { console.error('缺少锁定文件:', lockFile, '先跑 lock-predictions.js'); process.exit(1); }
  var lock = JSON.parse(fs.readFileSync(lockFile, 'utf8'));
  var outFile = path.join(RESULT_DIR, onlyDate + '.json');
  if (fs.existsSync(outFile) && !force) { console.log('结果已存在:', outFile, '（用 --force 重抓）'); return; }

  var results = {};
  var ok = 0, empty = 0, fail = 0;
  for (var i = 0; i < lock.matches.length; i++) {
    var m = lock.matches[i];
    try {
      var list = await fetchOne(m.matchId);
      var norm = normalizeResults(list);
      if (!Object.keys(norm).length) { empty++; console.log('  ○', m.matchNum, m.matchId, '暂无开奖结果'); }
      else { results[m.matchId] = norm; ok++; console.log('  ✓', m.matchNum, m.matchId, Object.keys(norm).join('/')); }
    } catch (e) {
      fail++; console.log('  ✘', m.matchNum, m.matchId, e.message);
    }
    await sleep(120);                          // 轻度限速，避免被 WAF 拦
  }
  fs.mkdirSync(RESULT_DIR, { recursive: true });
  var doc = {
    _note: '中国体彩网官方开奖结果（getFixedBonusV1.qry），由 tools/fetch-results.js 抓取。',
    businessDate: onlyDate,
    fetchedAt: new Date().toISOString(),
    source: 'webapi.sporttery.cn/gateway/uniform/football/getFixedBonusV1.qry',
    matchCount: ok, emptyCount: empty, failCount: fail,
    results: results
  };
  fs.writeFileSync(outFile, JSON.stringify(doc, null, 1));
  console.log('\n完成:', onlyDate, '有结果', ok, '场 / 暂无', empty, '场 / 失败', fail, '场 →', outFile);
}
main().catch(function (e) { console.error('FATAL', e); process.exit(1); });
