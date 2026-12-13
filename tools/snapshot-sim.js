#!/usr/bin/env node
/* ==========================================================================
   竞析 JINGXI · 串关模拟结果快照
   --------------------------------------------------------------------------
   逻辑：用 jsdom 驱动真实 sim.html 页面，遍历用户「所有可按出的」参数组合
         （业务日 × 8 模式 × 关数 2/3/4 × 7 赔率区间），每次读取 JX.simLast()
         的 EV 降序注集，压缩后按业务日快照到
         api/cache/sim-snapshots/<date>.json，供赛后 review-sim.js 复盘。

   每注压缩为：legs = [[matchId, 场次号, 玩法, [选项…]], …]，sp/p 保留。
   每个参数组只存页面实际展示的 TOP_N 注（= pages-sim.js SHOW_N = 15）。
   多存的注用户赛前没看见，算进复盘命中率就是虚的，所以不再存 50 注。

   用法：
     node tools/snapshot-sim.js                       # 快照快照里全部业务日
     node tools/snapshot-sim.js --date 2026-12-11     # 指定业务日
     node tools/snapshot-sim.js --top 100             # 每组存前 100 注
   ========================================================================== */
'use strict';
var fs = require('fs');
var path = require('path');
var jsdom = require('jsdom');

var ROOT = path.join(__dirname, '..');
var SNAPSHOT = path.join(ROOT, 'api', 'snapshot.json');
var OUT_DIR = path.join(ROOT, 'api', 'cache', 'sim-snapshots');
var TOP_N = 15;   // = 页面展示注数（pages-sim.js SHOW_N），显示多少就快照多少

var argv = process.argv.slice(2);
function argOf(f) { var i = argv.indexOf(f); return i >= 0 ? argv[i + 1] : null; }
var onlyDate = argOf('--date');
if (argOf('--top')) TOP_N = Math.max(1, +argOf('--top') || 15);

function stubCanvas(win) {
  var proto = {
    measureText: function (t) { return { width: String(t).length * 7 }; },
    fillText: function () { }, strokeText: function () { }, beginPath: function () { }, closePath: function () { },
    moveTo: function () { }, lineTo: function () { }, arc: function () { }, arcTo: function () { },
    ellipse: function () { }, rect: function () { }, roundRect: function () { }, quadraticCurveTo: function () { },
    bezierCurveTo: function () { }, fill: function () { }, stroke: function () { }, fillRect: function () { },
    strokeRect: function () { }, clearRect: function () { }, save: function () { }, restore: function () { },
    scale: function () { }, translate: function () { }, rotate: function () { }, setTransform: function () { },
    clip: function () { }, setLineDash: function () { }, drawImage: function () { },
    createLinearGradient: function () { return { addColorStop: function () { } }; },
    createRadialGradient: function () { return { addColorStop: function () { } }; }
  };
  win.HTMLCanvasElement.prototype.getContext = function () {
    var c = Object.create(proto);
    c.canvas = this; c.font = ''; c.fillStyle = ''; c.strokeStyle = ''; c.lineWidth = 1;
    return c;
  };
  win.HTMLCanvasElement.prototype.toDataURL = function () { return 'data:image/png;base64,STUB'; };
}

function click(w, sel) {
  var el = w.document.querySelector(sel);
  if (!el) return false;
  el.dispatchEvent(new w.MouseEvent('click', { bubbles: true, cancelable: true }));
  return true;
}

function compactList(list) {
  return (list || []).slice(0, TOP_N).map(function (c) {
    return {
      sp: Math.round(c.sp * 100) / 100,
      p: Math.round(c.p * 10000) / 10000,
      legs: (c.legs || []).map(function (x) {
        return [x.g.matchId || '', x.g.no || '', x.play, (x.legs || []).map(function (l) { return l.sel; })];
      })
    };
  });
}

function compact(last) {
  if (!last) return { count: 0, combos: [] };
  var combos = compactList(last.combos);
  return {
    count: (last.combos || []).length,
    stored: combos.length,
    combos: combos
  };
}

function main() {
  if (!fs.existsSync(SNAPSHOT)) { console.error('缺少快照，先跑 make-snapshot.js'); process.exit(1); }
  var snap = JSON.parse(fs.readFileSync(SNAPSHOT, 'utf8'));
  var payload = snap.payload;

  var html = fs.readFileSync(path.join(ROOT, 'sim.html'), 'utf8');
  var scripts = [];
  html.replace(/<script src="([^"]+?)(?:\?[^"]*)?"><\/script>/g, function (_, s) { scripts.push(s); return ''; });
  var vc = new jsdom.VirtualConsole();
  vc.on('error', function () {}); vc.on('jsdomError', function () {});
  var dom = new jsdom.JSDOM(html, {
    runScripts: 'outside-only', url: 'https://jingxi.demo/sim.html',
    pretendToBeVisual: true, virtualConsole: vc
  });
  var w = dom.window;
  w.fetch = function () { return Promise.resolve({ ok: true, status: 200, json: function () { return Promise.resolve(payload); } }); };
  try { w.localStorage.clear(); } catch (e) {}
  stubCanvas(w);
  scripts.forEach(function (src) {
    try { w.eval(fs.readFileSync(path.join(ROOT, src.replace(/^\.?\//, '')), 'utf8')); }
    catch (e) { console.error('加载脚本失败', src, e.message); }
  });
  w.document.dispatchEvent(new w.Event('DOMContentLoaded', { bubbles: true }));

  setTimeout(function () {
    var JX = w.JX;
    if (!JX || !JX.simLast) { console.error('sim 引擎未就绪'); process.exit(1); }
    var days = ['today', 'tomorrow', 'after'];
    /* 收录「模拟参数」卡里的全部关系因子（与页面控件一一对应）：
       模式 × 关数 × 选注排序 × 单腿复用上限 × 赔率区间。
       手动混合组合依赖用户当日勾选，脚本无法代选，单独排除并记录原因。 */
    var combos = ['had', 'hhad', 'ttg', 'had_hhad', 'had_ttg', 'hhad_ttg', 'mix3'];
    var ks = [2, 3, 4];
    var sorts = ['p', 'ev'];
    var reuses = [0, 2, 3, 5];
    var ranges = ['3-5', '5-8', '8-15', '15-25', '25-50', '3-50', '50-999999', '3-999999'];
    var byDate = {};

    days.forEach(function (day) {
      if (!click(w, '[data-sday="' + day + '"]')) return;
      combos.forEach(function (combo) {
        if (!click(w, '[data-scombo="' + combo + '"]')) return;
        ks.forEach(function (k) {
          if (!click(w, '[data-sk="' + k + '"]')) return;
          sorts.forEach(function (sortBy) {
            if (!click(w, '[data-ssort="' + sortBy + '"]')) return;
            reuses.forEach(function (reuse) {
              if (!click(w, '[data-sreuse="' + reuse + '"]')) return;
              ranges.forEach(function (rng) {
                if (!click(w, '[data-srange="' + rng + '"]')) return;
                var last = JX.simLast();
                if (!last || !last.groups || !last.groups.length) return;
                var d = last.groups[0].date || '';
                if (!d || (onlyDate && d !== onlyDate)) return;
                var g = (byDate[d] = byDate[d] || { groups: {}, params: [] });
                /* 记录该业务日的场次腿池（原子预测），供复盘核对与追溯 */
                last.groups.forEach(function (gg) {
                  g.groups[gg.matchId || gg.mid] = {
                    matchId: gg.matchId || '', no: gg.no, name: gg.name,
                    legs: (gg.legs || []).map(function (l) { return { play: l.play, sel: l.sel, sp: l.sp, p: Math.round(l.p * 10000) / 10000, src: l.src }; })
                  };
                });
                /* 策略对照注集只挂在默认档（概率 · ≤3）上，避免每个参数组都重复存两份 15 注 */
                var isDefault = (sortBy === 'p' && reuse === 3);
                g.params.push({
                  day: day, combo: combo, comboLabel: last.cfg.l, k: k,
                  sortBy: sortBy, maxReuse: reuse,
                  lo: last.lo, hi: last.hi,
                  count: (last.combos || []).length,
                  pick: last.pick ? {
                    sortBy: last.pick.sortBy, maxReuse: last.pick.maxReuse,
                    maxUsed: last.pick.maxUsed, total: last.pick.total
                  } : null,
                  compare: (isDefault && last.compare) ? {
                    base: compactList(last.compare.base && last.compare.base.list),
                    next: compactList(last.compare.next && last.compare.next.list)
                  } : null,
                  combos: compact(last).combos
                });
              });
            });
          });
        });
      });
    });

    fs.mkdirSync(OUT_DIR, { recursive: true });
    var dates = Object.keys(byDate).sort();
    if (!dates.length) { console.error('没有可快照的业务日'); process.exit(1); }
    dates.forEach(function (d) {
      var out = path.join(OUT_DIR, d + '.json');
      var gp = byDate[d];
      var doc = {
        _note: '串关模拟结果快照：赛前由 snapshot-sim.js 遍历「模拟参数」卡的全部关系因子（模式 × 关数 × 选注排序 × 单腿复用上限 × 赔率区间）生成，每组只存页面实际展示的 15 注；赛后由 review-sim.js 复盘。手动混合组合需当日人工勾选，无法代选，故不在快照范围。',
        businessDate: d,
        snapshottedAt: new Date().toISOString(),
        source: 'api/snapshot.json + sim.html 页面引擎',
        strategy: '概率优先排序 + 单腿复用上限（避免单胆错导致大面积报废）',
        topNPerParam: TOP_N,
        paramSets: gp.params.length,
        legPoolCount: Object.keys(gp.groups).length,
        legPool: gp.groups,
        params: gp.params
      };
      fs.writeFileSync(out, JSON.stringify(doc));
      console.log('✓ 快照', d, gp.params.length, '组参数 /', Object.keys(gp.groups).length, '场腿池 →', out);
    });
    dom.window.close();
  }, 150);
}
main();
