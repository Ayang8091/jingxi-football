#!/usr/bin/env node
/* ==========================================================================
   竞析 JINGXI · 赛前预测快照锁定
   --------------------------------------------------------------------------
   逻辑：读取 api/snapshot.json（官方赛事+赔率原始响应），复用 datasource.js
         的 normalizeMatch 生成与首页完全一致的 5 玩法推荐 recs，
         按 businessDate 锁定到 api/cache/locked/<date>.json。
         每条含 matchId / 场次号 / 队名 / recs / lockedAt，供赛后查开奖判定。

   用法：
     node tools/lock-predictions.js                    # 锁定快照里全部日期
     node tools/lock-predictions.js --date 2026-09-29  # 只锁指定业务日
     node tools/lock-predictions.js --force            # 覆盖已锁定文件（全量重锁）
     node tools/lock-predictions.js --date X --backfill# 历史补录：放宽「已开赛不补锁」守卫

   ① 已锁过的场次永不改动（赛前预测不可事后修改）；
      文件已存在时做「增量补锁」：只追加快照里新挂出、尚未锁定、且未开赛的场次
      （官方赛程接口只返回当前在售场次，当天下午才挂出的比赛 11:00 那轮锁不到）。
   ② 已开赛（开赛时间 <= 现在）的场次默认不补锁，除非显式 --backfill。
   ========================================================================== */
'use strict';
var fs = require('fs');
var path = require('path');
var jsdom = require('jsdom');

var ROOT = path.join(__dirname, '..');
var SNAPSHOT = path.join(ROOT, 'api', 'snapshot.json');
var LOCK_DIR = path.join(ROOT, 'api', 'cache', 'locked');

var argv = process.argv.slice(2);
function argOf(f) { var i = argv.indexOf(f); return i >= 0 ? argv[i + 1] : null; }
var onlyDate = argOf('--date');
var force = argv.indexOf('--force') >= 0;
var backfill = argv.indexOf('--backfill') >= 0;   // 历史补录：放宽「已开赛不补锁」守卫

/* 开赛时刻（官方 matchDate + matchTime 均为北京时间）；解析失败按「已开赛」处理（保守，不补锁） */
function kickoffMs(raw) {
  var d = raw.matchDate || raw.businessDate;
  if (!d) return NaN;
  var t = raw.matchTime || '00:00:00';
  if (!/^\d{1,2}:\d{2}(:\d{2})?$/.test(t)) return NaN;
  return Date.parse(d + 'T' + (t.length === 5 ? t + ':00' : t) + '+08:00');
}
function started(raw) {
  var k = kickoffMs(raw);
  return isNaN(k) ? true : k <= Date.now();
}

/* 在 jsdom 沙箱里加载浏览器脚本，拿到 DS.normalizeMatch */
function loadNormalizer() {
  var vc = new jsdom.VirtualConsole();
  vc.on('error', function () {});
  vc.on('jsdomError', function () {});
  var dom = new jsdom.JSDOM('<!doctype html><html><body></body></html>', {
    runScripts: 'outside-only', virtualConsole: vc
  });
  var w = dom.window;
  w.fetch = undefined;                       // 阻止 init 自动拉网络，纯用注入的快照
  ['assets/js/core.js', 'assets/js/data.js', 'assets/js/datasource.js'].forEach(function (f) {
    w.eval(fs.readFileSync(path.join(ROOT, f), 'utf8'));
  });
  return w.JX.DS.normalizeMatch;
}

function main() {
  if (!fs.existsSync(SNAPSHOT)) { console.error('缺少快照:', SNAPSHOT, '先跑 node tools/make-snapshot.js'); process.exit(1); }
  var snap = JSON.parse(fs.readFileSync(SNAPSHOT, 'utf8'));
  var value = snap.payload && snap.payload.value || {};
  var normalize = loadNormalizer();

  var byDate = {};
  (value.matchInfoList || []).forEach(function (day) {
    (day.subMatchList || []).forEach(function (raw) {
      if (raw.isHide) return;
      var d = raw.businessDate;
      if (onlyDate && d !== onlyDate) return;
      var m;
      try { m = normalize(raw); } catch (e) { return; }
      if (!m.matchId || !(m.recs || []).length) return;
      (byDate[d] = byDate[d] || []).push({
        raw: raw,
        entry: {
          matchId: m.matchId,
          matchNum: m.no,
          businessDate: d,
          matchDate: m.date,
          kickoff: m.kickoffFull || (m.date + ' ' + m.kickoff),
          league: m.league,
          home: m.home.name,
          away: m.away.name,
          homeShort: m.home.short,
          awayShort: m.away.short,
          recs: m.recs.map(function (r) {
            return { play: r.play, sel: r.sel, sp: r.sp, p: Math.round(r.p * 10000) / 10000, basis: r.basis };
          })
        }
      });
    });
  });

  fs.mkdirSync(LOCK_DIR, { recursive: true });
  var dates = Object.keys(byDate).sort();
  if (!dates.length) { console.error('没有可锁定的场次（检查 --date 或快照内容）'); process.exit(1); }
  dates.forEach(function (d) {
    var out = path.join(LOCK_DIR, d + '.json');
    var nowIso = new Date().toISOString();
    var existing = null;
    if (fs.existsSync(out)) {
      try { existing = JSON.parse(fs.readFileSync(out, 'utf8')); } catch (e) { existing = null; }
    }

    /* 已有锁定文件且非 --force：增量补锁（老场次原样保留，只追加新挂出的未开赛/未锁场次） */
    if (existing && !force) {
      var have = {};
      (existing.matches || []).forEach(function (x) { have[x.matchId] = 1; });
      var fresh = byDate[d].filter(function (x) { return !have[x.entry.matchId]; });
      var startedN = 0;
      var added = fresh.filter(function (x) {
        if (backfill || !started(x.raw)) return true;
        startedN++;
        return false;
      });
      if (!added.length) {
        console.log('已锁定', d, (existing.matches || []).length, '场，无新增可补锁场次' +
          (startedN ? '（' + startedN + ' 场已开赛，未补锁）' : ''));
        return;
      }
      added.forEach(function (x) {
        x.entry.lockedAt = nowIso;
        x.entry.appended = true;                 // 非首批锁定（当天晚些时候补锁）
      });
      existing.matches = (existing.matches || []).concat(added.map(function (x) { return x.entry; }));
      existing.matchCount = existing.matches.length;
      existing.updatedAt = nowIso;
      existing.appendLog = (existing.appendLog || []).concat([{
        at: nowIso,
        added: added.map(function (x) { return x.entry.matchId; }),
        addedNums: added.map(function (x) { return x.entry.matchNum; }),
        reason: backfill ? 'backfill' : 'late-open',
        snapshot: snap.remoteUpdate || ''
      }]);
      fs.writeFileSync(out, JSON.stringify(existing, null, 1));
      console.log('✓ 补锁', d, '+' + added.length, '场（共', existing.matchCount, '场）:',
        added.map(function (x) { return x.entry.matchNum + ' ' + x.entry.matchId; }).join(', '), '→', out);
      return;
    }

    if (existing && force){
      /* --force：全量重锁（仅首批，覆盖既有文件） */
      var docF = {
        _note: '赛前锁定的推荐快照，未经修改。赛后由 fetch-results.js + verify-accuracy.js 判定命中。',
        businessDate: d,
        lockedAt: nowIso,
        source: 'api/snapshot.json (中国体彩网官方接口)',
        matchCount: byDate[d].length,
        matches: byDate[d].map(function (x) { return x.entry; })
      };
      fs.writeFileSync(out, JSON.stringify(docF, null, 1));
      console.log('✓ 重锁(--force)', d, byDate[d].length, '场 →', out);
      return;
    }

    var doc = {
      _note: '赛前锁定的推荐快照，未经修改。赛后由 fetch-results.js + verify-accuracy.js 判定命中。',
      businessDate: d,
      lockedAt: nowIso,
      source: 'api/snapshot.json (中国体彩网官方接口)',
      matchCount: byDate[d].length,
      matches: byDate[d].map(function (x) { return x.entry; })
    };
    fs.writeFileSync(out, JSON.stringify(doc, null, 1));
    console.log('✓ 锁定', d, byDate[d].length, '场 →', out);
  });
}
main();
