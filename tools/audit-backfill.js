#!/usr/bin/env node
/* ==========================================================================
   竞析 JINGXI · 锁定批次官方核对 + 漏锁自动补录
   --------------------------------------------------------------------------
   背景：中国体彩网赛程接口只返回「当前在售」场次。若某场次当天下午才挂出，
         11:00 那轮锁定自然锁不到它（例：12-16 周三003/周三007、12-14 周一001）。
   做法：用官方「按日赛果」全集（getUniformMatchResultV1，按编号星期归属业务日）
         核对 locked/<date>.json 是否漏场，漏的按以下顺序自动补录：
           ① .snapshots/ 赛前快照存档（make-snapshot 每次成功抓取都会留档）
              —— 取「抓取时间早于开赛时间」的最新一份，原样走 normalizeMatch；
           ② 官方赔率历史 getFixedBonusV1.oddsHistory（赛前最后赔率，即收盘盘口）
              重建原始盘口再走 normalizeMatch —— 官方真实赛前数据，非编造。
         补录条目带 appended:true / backfilled:true / backfillSource / oddsAt；
         补录后自动执行 fetch-results.js（增量抓赛果）+ verify-accuracy.js（重算准确率）。
   产出：api/lock-audit.json（按业务日累积）：官方场次 / 已锁 / 缺失 / 补录 / 无法补录清单。

   用法：
     node tools/audit-backfill.js                          # 审计昨日（北京时间）
     node tools/audit-backfill.js --date 2026-12-14        # 指定业务日
     node tools/audit-backfill.js --date 2026-12-16 --days 3   # 连审 12-14~12-16
     node tools/audit-backfill.js --date 2026-12-14 --no-fetch # 只核对补录，不抓赛果不重算
   ========================================================================== */
'use strict';
var fs = require('fs');
var path = require('path');
var cp = require('child_process');
var jsdom = require('jsdom');

var ROOT = path.join(__dirname, '..');
var LOCK_DIR = path.join(ROOT, 'api', 'cache', 'locked');
var ARCHIVE = path.join(ROOT, '.snapshots');
var AUDIT_OUT = path.join(ROOT, 'api', 'lock-audit.json');
var UG_API = 'https://webapi.sporttery.cn/gateway/uniform/football/getUniformMatchResultV1.qry';
var FB_API = 'https://webapi.sporttery.cn/gateway/uniform/football/getFixedBonusV1.qry?clientCode=3001&matchId=';
var UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/126 Safari/537.36';
var WD = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];

var argv = process.argv.slice(2);
function argOf(f) { var i = argv.indexOf(f); return i >= 0 ? argv[i + 1] : null; }
var noFetch = argv.indexOf('--no-fetch') >= 0;

function p2(n) { return (n < 10 ? '0' : '') + n; }
function bjToday() { var d = new Date(Date.now() + 8 * 3600 * 1000); return d.getUTCFullYear() + '-' + p2(d.getUTCMonth() + 1) + '-' + p2(d.getUTCDate()); }
function addDays(dateStr, n) { var t = Date.parse(dateStr + 'T12:00:00+08:00') + n * 86400000; var d = new Date(t + 8 * 3600 * 1000); return d.getUTCFullYear() + '-' + p2(d.getUTCMonth() + 1) + '-' + p2(d.getUTCDate()); }

/* 在 jsdom 沙箱里加载 datasource.js 拿 normalizeMatch（与前端/锁定脚本同一套推荐逻辑） */
function loadNormalizer() {
  var vc = new jsdom.VirtualConsole();
  vc.on('error', function () {}); vc.on('jsdomError', function () {});
  var dom = new jsdom.JSDOM('<!doctype html><html><body></body></html>', { runScripts: 'outside-only', virtualConsole: vc });
  var w = dom.window; w.fetch = undefined;
  ['assets/js/core.js', 'assets/js/data.js', 'assets/js/datasource.js'].forEach(function (f) {
    w.eval(fs.readFileSync(path.join(ROOT, f), 'utf8'));
  });
  return w.JX.DS.normalizeMatch;
}

function getJson(url, tries) {
  tries = tries || 3;
  return fetch(url, { headers: { 'Accept': 'application/json', 'Referer': 'https://www.sporttery.cn/', 'User-Agent': UA } })
    .then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
    .catch(function (e) { if (tries > 1) return new Promise(function (res) { setTimeout(res, 800); }).then(function () { return getJson(url, tries - 1); }); throw e; });
}

function kickoffMs(raw) {
  var d = raw.matchDate || raw.businessDate; if (!d) return NaN;
  var t = raw.matchTime || '00:00:00';
  if (!/^\d{1,2}:\d{2}(:\d{2})?$/.test(t)) return NaN;
  return Date.parse(d + 'T' + (t.length === 5 ? t + ':00' : t) + '+08:00');
}

/* 官方按日赛果全集：业务日 D = 编号星期(D) 的场次（开球跨 D、D+1 两天，各分页取全） */
async function officialMatches(D) {
  var wd = WD[new Date(D + 'T12:00:00+08:00').getUTCDay()];
  var all = [], seen = {};
  var days = [D, addDays(D, 1)];
  for (var i = 0; i < days.length; i++) {
    var kd = days[i], got = 0, total = 0;
    for (var page = 1; page <= 5; page++) {
      var u = UG_API + '?matchPage=1&matchBeginDate=' + kd + '&matchEndDate=' + kd + '&leagueId=&pageSize=100&pageNo=' + page + '&isFix=0&pcOrWap=1';
      var j = await getJson(u);
      var v = (j && j.value) || {};
      var l = v.matchResult || [];
      total = v.total || 0;
      l.forEach(function (x) { if (!seen[x.matchId]) { seen[x.matchId] = 1; all.push(x); } });
      got += l.length;
      if (got >= total || l.length < 100) break;
    }
  }
  return all.filter(function (m) { return String(m.matchNumStr || '').indexOf(wd) === 0; });
}

/* ① 赛前快照存档：找抓取时间早于开赛的、包含该场的最新一份 */
function fromArchive(matchId) {
  if (!fs.existsSync(ARCHIVE)) return null;
  var best = null;
  fs.readdirSync(ARCHIVE).filter(function (d) { return /^\d{4}-\d{2}-\d{2}$/.test(d); }).sort().forEach(function (day) {
    var dir = path.join(ARCHIVE, day);
    var files;
    try { files = fs.readdirSync(dir).filter(function (f) { return /^\d{6}\.json$/.test(f); }).sort(); } catch (e) { return; }
    files.forEach(function (f) {
      var doc;
      try { doc = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')); } catch (e) { return; }
      var ft = Date.parse(String(doc.fetchedAt || '').replace(' ', 'T') + '+08:00');
      var lists = (doc.payload && doc.payload.value && doc.payload.value.matchInfoList) || [];
      for (var i = 0; i < lists.length; i++) {
        var subs = lists[i].subMatchList || [];
        for (var j = 0; j < subs.length; j++) {
          var raw = subs[j];
          if (String(raw.matchId) !== String(matchId)) continue;
          var kick = kickoffMs(raw);
          if (!isNaN(kick) && !isNaN(ft) && ft >= kick) return;      // 抓取时已开赛，不算赛前
          if (!best || ft > best.ft) best = { raw: raw, ft: ft, src: 'archive', snapshotAt: doc.fetchedAt || (day + ' ' + f.slice(0, 2) + ':' + f.slice(2, 4)), oddsAt: '' };
        }
      }
    });
  });
  return best;
}

/* ② 官方赔率历史（收盘盘口）重建原始盘口 */
async function fromOddsHistory(matchId, rec, D) {
  var j = await getJson(FB_API + matchId);
  var v = j && j.value;
  var oh = v && v.oddsHistory;
  if (!oh) return null;
  function last(a) { return (a && a.length) ? a[a.length - 1] : null; }
  var had = last(oh.hadList), hhad = last(oh.hhadList), ttg = last(oh.ttgList), crs = last(oh.crsList), hafu = last(oh.hafuList);
  if (!had && !hhad && !ttg) return null;
  var oddsAt = '';
  [had, hhad, ttg, crs, hafu].forEach(function (x) { if (x && x.updateDate) oddsAt = x.updateDate + ' ' + (x.updateTime || ''); });
  var raw = {
    matchId: matchId, matchNumStr: rec.matchNumStr || '', businessDate: D,
    matchDate: rec.matchDate || '', matchTime: rec.matchTime || '00:00:00',
    matchStatus: 'Selling', isHide: false,
    homeTeamAllName: oh.homeTeamAllName || rec.homeTeam || '', homeTeamAbbName: oh.homeTeamAbbName || rec.homeTeam || '', homeTeamAbbEnName: '', homeTeamCode: '',
    awayTeamAllName: oh.awayTeamAllName || rec.awayTeam || '', awayTeamAbbName: oh.awayTeamAbbName || rec.awayTeam || '', awayTeamAbbEnName: '', awayTeamCode: '',
    leagueAbbName: oh.leagueAbbName || rec.leagueNameAbbr || '', leagueAllName: oh.leagueAllName || rec.leagueName || '',
    homeRank: '', awayRank: '', oddsList: [], poolList: [],
    had: had || {}, hhad: hhad || {}, ttg: ttg || {}, crs: crs || {}, hafu: hafu || {}
  };
  return { raw: raw, src: 'oddsHistory', snapshotAt: '', oddsAt: oddsAt };
}

function buildEntry(m, extra) {
  var e = {
    matchId: m.matchId, matchNum: m.no, businessDate: m.businessDate, matchDate: m.date,
    kickoff: m.kickoffFull || (m.date + ' ' + m.kickoff), league: m.league,
    home: m.home.name, away: m.away.name, homeShort: m.home.short, awayShort: m.away.short,
    recs: m.recs.map(function (r) { return { play: r.play, sel: r.sel, sp: r.sp, p: Math.round(r.p * 10000) / 10000, basis: r.basis }; })
  };
  Object.keys(extra || {}).forEach(function (k) { e[k] = extra[k]; });
  return e;
}

function readAudit() {
  try { var d = JSON.parse(fs.readFileSync(AUDIT_OUT, 'utf8')); if (d && d.dates) return d; } catch (e) { }
  return { _note: '锁定批次官方核对记录：由 tools/audit-backfill.js 生成，官方赛果全集 vs 赛前锁定批次，漏锁场次的补录与无法补录清单。', updatedAt: '', dates: {} };
}


async function auditOne(D, normalize) {
  var official = await officialMatches(D);
  var audit = readAudit();
  var lockFile = path.join(LOCK_DIR, D + '.json');
  var lock = null;
  if (fs.existsSync(lockFile)) { try { lock = JSON.parse(fs.readFileSync(lockFile, 'utf8')); } catch (e) { lock = null; } }
  var have = {};
  ((lock && lock.matches) || []).forEach(function (x) { have[String(x.matchId)] = 1; });
  var missing = official.filter(function (x) { return !have[String(x.matchId)]; });

  if (!official.length) {
    audit.dates[D] = { businessDate: D, checkedAt: new Date().toISOString(), officialCount: 0, lockedBefore: null, lockedAfter: lock ? lock.matches.length : 0, status: 'no-official-data', missing: [], backfilled: 0, unrecoverable: 0 };
    audit.updatedAt = new Date().toISOString();
    fs.mkdirSync(path.dirname(AUDIT_OUT), { recursive: true });
    fs.writeFileSync(AUDIT_OUT, JSON.stringify(audit, null, 1));
    console.log('○ 核对', D, '：官方赛果尚未公布（0 场），跳过');
    return { D: D, added: 0 };
  }

  var rows = [], addedEntries = [], nowIso = new Date().toISOString();
  for (var i = 0; i < missing.length; i++) {
    var o = missing[i];
    var row = { matchId: o.matchId, matchNum: o.matchNumStr || '', matchDate: o.matchDate || '', league: o.leagueNameAbbr || o.leagueName || '', home: o.homeTeam || '', away: o.awayTeam || '', status: '', source: '', oddsAt: '' };
    if (!lock) { row.status = 'unrecoverable'; row.reason = 'no-lock-file（当日无锁定文件，不事后整日补造）'; rows.push(row); continue; }
    var cand = null;
    try { cand = fromArchive(o.matchId); } catch (e) { cand = null; }
    if (!cand) { try { cand = await fromOddsHistory(o.matchId, o, D); } catch (e) { cand = null; } }
    if (!cand) { row.status = 'unrecoverable'; row.reason = '无赛前快照存档，且官方赔率历史为空'; rows.push(row); continue; }
    var m = null;
    try { m = normalize(cand.raw); } catch (e) { m = null; }
    if (!m || !(m.recs || []).length) { row.status = 'unrecoverable'; row.reason = '赛前盘口不足以生成推荐（' + cand.src + '）'; rows.push(row); continue; }
    var entry = buildEntry(m, {
      lockedAt: nowIso, appended: true, backfilled: true,
      backfillSource: cand.src,                         // archive | oddsHistory
      snapshotAt: cand.snapshotAt || undefined,          // archive：存档快照抓取时间
      oddsAt: cand.oddsAt || undefined                   // oddsHistory：官方最后赔率更新时间
    });
    addedEntries.push(entry);
    row.status = 'backfilled'; row.source = cand.src; row.oddsAt = cand.oddsAt || cand.snapshotAt || '';
    rows.push(row);
    console.log('  ✓ 漏锁补录', o.matchNumStr, o.matchId, o.homeTeam, 'vs', o.awayTeam, '←', cand.src, cand.oddsAt || cand.snapshotAt || '', '· recs=' + m.recs.length);
  }

  var added = addedEntries.length;
  if (added) {
    if (!lock) lock = { _note: '赛前锁定的推荐快照，未经修改。赛后由 fetch-results.js + verify-accuracy.js 判定命中。', businessDate: D, lockedAt: nowIso, source: 'api/snapshot.json (中国体彩网官方接口)', matchCount: 0, matches: [] };
    lock.matches = lock.matches.concat(addedEntries);
    lock.matchCount = lock.matches.length;
    lock.updatedAt = nowIso;
    lock.appendLog = (lock.appendLog || []).concat([{
      at: nowIso,
      added: addedEntries.map(function (x) { return x.matchId; }),
      addedNums: addedEntries.map(function (x) { return x.matchNum; }),
      reason: 'audit-backfill',
      source: Array.from(new Set(addedEntries.map(function (x) { return x.backfillSource; }))).join('+')
    }]);
    fs.mkdirSync(LOCK_DIR, { recursive: true });
    fs.writeFileSync(lockFile, JSON.stringify(lock, null, 1));
  }

  audit.dates[D] = {
    businessDate: D, checkedAt: nowIso,
    officialCount: official.length,
    lockedBefore: official.length - missing.length,
    lockedAfter: lock ? lock.matches.length : 0,
    status: missing.length ? (rows.some(function (r) { return r.status === 'unrecoverable'; }) ? 'gap-unrecoverable' : 'backfilled') : 'ok',
    missing: rows, backfilled: added, unrecoverable: rows.filter(function (r) { return r.status === 'unrecoverable'; }).length
  };
  audit.updatedAt = nowIso;
  fs.mkdirSync(path.dirname(AUDIT_OUT), { recursive: true });
  fs.writeFileSync(AUDIT_OUT, JSON.stringify(audit, null, 1));
  console.log('✓ 核对', D, '：官方', official.length, '场 / 原已锁', official.length - missing.length, '场 / 缺失', missing.length, '场 / 本次补录', added, '场 / 无法补录', rows.filter(function (r) { return r.status === 'unrecoverable'; }).length);

  if (added && !noFetch) {
    var yest = addDays(bjToday(), -1);
    console.log('  → 运行 fetch-results.js --date', D);
    var r1 = cp.spawnSync(process.execPath, [path.join(__dirname, 'fetch-results.js'), '--date', D], { stdio: 'inherit' });
    if (r1.status !== 0) console.log('  ✘ fetch-results 退出码', r1.status);
    /* 昨日重算写 api/accuracy.json（线上公示）；历史日期补录重算写独立文件，避免覆盖昨日公示 */
    var vArgs = [path.join(__dirname, 'verify-accuracy.js'), '--date', D];
    if (D !== yest) vArgs.push('--out', 'api/cache/accuracy-history/' + D + '.json');
    console.log('  → 运行 verify-accuracy.js --date', D, (D !== yest ? '--out api/cache/accuracy-history/' + D + '.json' : ''));
    var r2 = cp.spawnSync(process.execPath, vArgs, { stdio: 'inherit' });
    if (r2.status !== 0) console.log('  ✘ verify-accuracy 退出码', r2.status);
  }
  return { D: D, added: added };
}

async function main() {
  var date = argOf('--date') || addDays(bjToday(), -1);
  var days = parseInt(argOf('--days') || '1', 10) || 1;
  var normalize = loadNormalizer();
  var totalAdded = 0;
  for (var i = days - 1; i >= 0; i--) {
    var D = addDays(date, -i);
    try { var r = await auditOne(D, normalize); totalAdded += r.added; }
    catch (e) { console.error('✘ 核对失败', D, e.message); }
  }
  console.log(totalAdded ? ('完成：本次共补录 ' + totalAdded + ' 场') : '完成：无漏锁');
}

if (require.main === module) main().catch(function (e) { console.error('FATAL', e); process.exit(1); });
module.exports = { officialMatches: officialMatches, fromArchive: fromArchive, fromOddsHistory: fromOddsHistory, buildEntry: buildEntry };
