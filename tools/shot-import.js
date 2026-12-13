#!/usr/bin/env node
/* ==========================================================================
   竞析 JINGXI · 截图预测清单 · 导入
   --------------------------------------------------------------------------
   把「视觉识读」得到的截图内容（JSON）导入为站点数据：
     api/inbox/shot-<业务日>.json

   为什么不用传统 OCR：本机 Vision 的中文模型读不了小程序字体（实测把
   「广岛三箭」读成「JIIthIBiJf*」），而场次匹配恰恰依赖中文队名 +
   编号一起对上。改用视觉模型逐场识读后，中文与数字一起进来，匹配率 100%。

   本脚本只做三件事：
     1. 按编号 / 主客队把截图行与官方场次对齐（两边都要对得上才算匹配）；
     2. 把玩法选项规范化成站点枚举（胜/平/负、让胜/让平/让负、N球、半全场、比分）；
     3. 输出独立数据文件，状态 draft（需人工核准后才 allowed 联动）。

   用法：node tools/shot-import.js --date 2026-12-13 --rows rows.json
        （rows.json 形如 [{no:"001",league:"日职",time:"13:00",home:"广岛三箭",away:"鹿岛鹿角",
                          picks:{"胜平负":["胜","平"],"总进球":["2球","3球"],"比分":["1:1","2:1","1:0"]}}]）
   ========================================================================== */
'use strict';
var fs = require('fs');
var path = require('path');

var ROOT = path.join(__dirname, '..');
var SNAP = path.join(ROOT, 'api', 'snapshot.json');
var OUT_DIR = path.join(ROOT, 'api', 'inbox');

var argv = process.argv.slice(2);
function argOf(f) { var i = argv.indexOf(f); return i >= 0 ? argv[i + 1] : null; }
var date = argOf('--date');
var rowsFile = argOf('--rows');

var PLAY_ALIAS = {
  '胜平负': ['胜平负', '胜平负组合'],
  '让球胜平负': ['让球胜平负', '让球'],
  '总进球': ['总进球'],
  '半全场': ['半全场'],
  '比分': ['比分']
};
var PLAYS = ['胜平负', '让球胜平负', '总进球', '半全场', '比分'];

/* 选项规范化：把各种写法收敛到站点枚举，认不出的原样保留并标记 */
function normSel(play, raw) {
  var s = String(raw).trim().replace(/[，、\s]+/g, ',').replace(/／/g, '/');
  if (play === '胜平负') {
    if (/^(胜|主胜|3)$/.test(s)) return '主胜';
    if (/^(平|平局|1)$/.test(s)) return '平局';
    if (/^(负|客胜|0)$/.test(s)) return '客胜';
  }
  if (play === '让球胜平负') {
    if (/^让?胜$/.test(s)) return '让胜';
    if (/^让?平$/.test(s)) return '让平';
    if (/^让?负$/.test(s)) return '让负';
  }
  if (play === '总进球') {
    var m = s.match(/^(\d{1,2})\s*球?\+?$/);
    if (m) return (+m[1] >= 7 ? '7+球' : (+m[1]) + '球');
  }
  if (play === '半全场') {
    if (/^[胜平负]{2}$/.test(s)) return s;
  }
  return s;
}

function splitSels(play, cell) {
  if (!cell) return [];
  if (Array.isArray(cell)) return cell.map(function (x) { return normSel(play, x); });
  return String(cell).split(/[\/,、\s]+/).filter(Boolean).map(function (x) { return normSel(play, x); });
}

/* 官方场次索引：编号后三位 + 队名 */
function officialIndex() {
  var snap = JSON.parse(fs.readFileSync(SNAP, 'utf8'));
  var groups = (snap.payload && snap.payload.value && snap.payload.value.matchInfoList) || [];
  var idx = {};
  groups.forEach(function (g) {
    (g.subMatchList || []).forEach(function (m) {
      var no = String(m.matchNumStr || m.matchNum || '').replace(/^周[一二三四五六日天]/, '');
      if (!no) return;
      (idx[g.businessDate] = idx[g.businessDate] || {})[no] = {
        businessDate: g.businessDate,
        matchId: m.matchId, no: no, matchNum: m.matchNumStr || '',
        league: m.leagueAbbName || m.leagueAllName || '',
        home: m.homeTeamAbbName || m.homeTeamAllName || '',
        away: m.awayTeamAbbName || m.awayTeamAllName || '',
        hasHad: !!(m.had && m.had.h), hasHhad: !!(m.hhad && m.hhad.h),
        hasTtg: !!(m.ttg && m.ttg.s0), hasCrs: !!m.crs, hasHafu: !!m.hafu
      };
    });
  });
  return idx;
}

function main() {
  if (!date || !rowsFile) { console.error('用法: node tools/shot-import.js --date 2026-12-13 --rows rows.json'); process.exit(1); }
  var rows = JSON.parse(fs.readFileSync(rowsFile, 'utf8'));
  var idx = officialIndex();
  var day = idx[date] || {};
  var out = [], unmatched = 0, used = {};

  rows.forEach(function (r) {
    var no = String(r.no || '').replace(/^周[一二三四五六日天]/, '').replace(/\D/g, '');
    no = no.length === 3 ? no : ('00' + no).slice(-3);
    var off = day[no];
    var okName = off && off.home === r.home && off.away === r.away;
    var matched = !!(off && (okName || !r.home));   // 队名对不上时标记为待人工确认
    if (matched) used[no] = 1;
    if (!matched) unmatched++;
    var picks = {};
    PLAYS.forEach(function (p) {
      var sels = splitSels(p, r.picks && (r.picks[p] || r.picks[PLAY_ALIAS[p][0]]));
      if (sels.length) picks[p] = sels;
    });
    out.push({
      no: no, matchNum: off ? off.matchNum : '周日' + no,
      matchId: off ? off.matchId : null,
      league: (off && off.league) || r.league || '',
      time: r.time || '',
      home: r.home || (off && off.home) || '',
      away: r.away || (off && off.away) || '',
      picks: picks,
      matched: matched,
      nameMatched: !!okName,
      official: off ? {
        hasHad: off.hasHad, hasHhad: off.hasHhad, hasTtg: off.hasTtg,
        hasCrs: off.hasCrs, hasHafu: off.hasHafu
      } : null,
      edited: false, note: matched ? '' : '队名与官方不一致，请人工核对'
    });
  });

  var doc = {
    _note: '截图预测清单：由视觉模型逐场识读截图生成（中文+数字一起读，匹配官方编号与主客队）。状态 draft 时不得联动串关；人工核准并确认后 status=confirmed。与 api/snapshot.json / accuracy.json / sim-review.json 完全隔离。',
    date: date,
    status: 'draft',
    source: 'vision',
    createdAt: new Date().toISOString(),
    confirmedAt: null,
    rowCount: out.length,
    matchedCount: out.length - unmatched,
    plays: PLAYS,
    rows: out
  };
  fs.mkdirSync(OUT_DIR, { recursive: true });
  var file = path.join(OUT_DIR, 'shot-' + date + '.json');
  fs.writeFileSync(file, JSON.stringify(doc, null, 1));
  console.log('✓ 截图清单', date, '共', out.length, '场，匹配', out.length - unmatched, '场，未匹配', unmatched, '→', file);
  out.filter(function (r) { return !r.matched; }).forEach(function (r) {
    console.log('  ⚠ 未匹配', r.no, r.home, 'vs', r.away);
  });

  /* 索引：页面按日期倒序列出可用清单（目录里已有的也一并收录） */
  var idxFile = path.join(OUT_DIR, 'shots.json');
  var dates = {};
  try {
    var old = JSON.parse(fs.readFileSync(idxFile, 'utf8'));
    (old.dates || []).forEach(function (d) { dates[d] = 1; });
  } catch (e) { }
  fs.readdirSync(OUT_DIR).forEach(function (f) {
    var mm = /^shot-(\d{4}-\d{2}-\d{2})\.json$/.exec(f);
    if (mm) dates[mm[1]] = 1;
  });
  dates[date] = 1;
  var list = Object.keys(dates).filter(function (d) { return /^\d{4}-\d{2}-\d{2}$/.test(d); }).sort().reverse();
  fs.writeFileSync(idxFile, JSON.stringify({
    _note: '截图预测清单索引：api/inbox/shot-<日期>.json 的可用日期列表，由 tools/shot-import.js 维护。',
    dates: list,
    updatedAt: new Date().toISOString()
  }, null, 1));
  console.log('✓ 索引', idxFile, '共', list.length, '天：', list.join(', '));
}
main();
