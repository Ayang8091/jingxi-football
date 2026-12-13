#!/usr/bin/env node
/* ==========================================================================
   竞析 JINGXI · 截图预测清单（新框架）测试
   1) 页面渲染：20 场核准表格、状态条、草稿/已确认门禁
   2) 人工核准：改格子 → 保存草稿；「让」字自动归让球玩法
   3) 确认 / 撤销确认：localStorage 状态流转
   4) 串关联动：已确认才可选作数据源；草稿时明确拦下
   ========================================================================== */
'use strict';
var assert = require('assert');
var fs = require('fs');
var path = require('path');
var ROOT = path.join(__dirname, '..');

var errors = [], pass = 0;
function ok(name, fn) {
  try { fn(); console.log('  ✓', name); pass++; }
  catch (e) { errors.push(name + ' — ' + e.message); console.log('  ✗', name, '—', e.message); }
}

var JSDOM;
try { JSDOM = require('jsdom').JSDOM; }
catch (e) { console.log('(skip: jsdom 未安装 — ' + e.message + ')'); process.exit(0); }

var SHOT = JSON.parse(fs.readFileSync(path.join(ROOT, 'api', 'inbox', 'shot-2026-12-13.json'), 'utf8'));
var IDX = { dates: ['2026-12-13'], updatedAt: SHOT.createdAt };

function bjDate(d) {
  d = d || new Date();
  var bj = new Date(d.getTime() + 8 * 3600 * 1000);
  var p = function (n) { return (n < 10 ? '0' : '') + n; };
  return bj.getUTCFullYear() + '-' + p(bj.getUTCMonth() + 1) + '-' + p(bj.getUTCDate());
}
var TODAY = bjDate();

/* 页面加载器：按页面脚本顺序 eval，fetch 用桩 */
function loadPage(file, opts) {
  opts = opts || {};
  var html = fs.readFileSync(path.join(ROOT, file), 'utf8');
  var scripts = [];
  html.replace(/<script src="([^"]+?)(?:\?[^"]*)?"><\/script>/g, function (_, src) { scripts.push(src); return ''; });
  var dom = new JSDOM(html, { runScripts: 'outside-only', url: 'https://jingxi.demo/' + file, pretendToBeVisual: true });
  var w = dom.window;
  if (opts.storage) {
    Object.keys(opts.storage).forEach(function (k) { w.localStorage.setItem(k, opts.storage[k]); });
  }
  w.fetch = function (url) {
    var u = String(url);
    if (u.indexOf('api/inbox/shots.json') > -1) return Promise.resolve({ ok: true, json: function () { return Promise.resolve(IDX); } });
    if (u.indexOf('api/inbox/shot-') > -1) return Promise.resolve({ ok: true, json: function () { return Promise.resolve(JSON.parse(JSON.stringify(SHOT))); } });
    return Promise.resolve({ ok: false, json: function () { return Promise.resolve(null); } });
  };
  w.HTMLCanvasElement.prototype.getContext = function () {
    return {
      scale: function () { }, fillRect: function () { }, beginPath: function () { }, moveTo: function () { },
      lineTo: function () { }, stroke: function () { }, arc: function () { }, fill: function () { },
      fillText: function () { }, measureText: function () { return { width: 10 }; },
      createLinearGradient: function () { return { addColorStop: function () { } }; },
      roundRect: function () { }, arcTo: function () { }, closePath: function () { }, bezierCurveTo: function () { }
    };
  };
  w.HTMLCanvasElement.prototype.toDataURL = function () { return 'data:image/png;base64,STUB'; };
  scripts.forEach(function (src) {
    var code = fs.readFileSync(path.join(ROOT, src.replace(/^\.?\//, '')), 'utf8');
    try { w.eval(code); } catch (e) { errors.push('执行 ' + src + ' 失败: ' + e.message); }
  });
  try { w.document.dispatchEvent(new w.Event('DOMContentLoaded', { bubbles: true })); } catch (e) { }
  return w;
}
function click(w, sel) {
  var el = w.document.querySelector(sel);
  assert.ok(el, '找不到元素 ' + sel);
  el.dispatchEvent(new w.MouseEvent('click', { bubbles: true }));
  return el;
}
function type(w, sel, val) {
  var el = w.document.querySelector(sel);
  assert.ok(el, '找不到输入框 ' + sel);
  el.value = val;
  el.dispatchEvent(new w.Event('input', { bubbles: true }));
  return el;
}

/* ====================== 1) 截图预测清单页 ====================== */
var w1 = loadPage('inbox.html');
setTimeout(function () {
  console.log('截图预测清单页:');
  var body = w1.document.getElementById('shot-body');

  ok('页面标题与状态条同官方状态条配色', function () {
    assert.ok(body.innerHTML.indexOf('截图预测清单') > -1, '缺少标题');
    assert.ok(w1.document.querySelector('.shot-strip .sb-txt'), '缺少状态条');
    assert.ok(body.innerHTML.indexOf('草稿 · 未联动') > -1, '草稿态徽章缺失');
  });

  ok('一天的全部场次都进表（20 场）', function () {
    var rows = w1.document.querySelectorAll('#shot-rows tr');
    assert.strictEqual(rows.length, SHOT.rows.length, '应为 ' + SHOT.rows.length + ' 场，实际 ' + rows.length);
  });

  ok('截图给的玩法照搬，一格两个结果就留两个', function () {
    var cell = w1.document.querySelector('[data-pk="001|胜平负"]');
    assert.ok(cell, '缺 001 胜平负格');
    assert.strictEqual(cell.value, '主胜,平局', '应照搬两个结果，实际 ' + cell.value);
    var tg = w1.document.querySelector('[data-pk="001|总进球"]');
    assert.strictEqual(tg.value, '2球,3球');
  });

  ok('截图没给的玩法留空（不补、不猜）', function () {
    assert.strictEqual(w1.document.querySelector('[data-pk="001|半全场"]').value, '');
    assert.strictEqual(w1.document.querySelector('[data-pk="001|让球胜平负"]').value, '');
  });

  /* --- 云识读结果 → 官方对位 + 值规范化（模型输出的脏值在这里被收敛） --- */
  ok('云识读结果按编号+主客队对齐官方，并规范化脏值', function () {
    /* 用清单里的真实官方队名做骨架，保证能对上 */
    w1.JX_DATA.matches = SHOT.rows.slice(0, 3).map(function (r, i) {
      return {
        no: r.matchNum, matchId: r.matchId, businessDate: SHOT.date, kickoff: r.time, league: r.league,
        home: { name: r.home, short: r.home }, away: { name: r.away, short: r.away },
        _raw: { had: { h: 2.1, d: 3.2, a: 3.6 }, hhad: { h: 1.9, d: 3.4, a: 3.9 },
          ttg: { s0: 9, s1: 5, s2: 3.6, s3: 3.8, s4: 5, s5: 8, s6: 12, s7: 20 },
          crs: { s01s01: 6.5 }, hafu: { hh: 3.4 } }
      };
    });
    var recog = {
      date: SHOT.date,
      rows: [
        { no: '1', league: '日职', time: '13:00', home: SHOT.rows[0].home, away: SHOT.rows[0].away,
          picks: { '胜平负': ['胜', '平'], '总进球': ['2球', '3球'], '比分': ['1:1'] } },
        { no: '002', league: '日乙', time: '13:00', home: SHOT.rows[1].home, away: SHOT.rows[1].away,
          picks: { '胜平负': ['让平'], '总进球': ['3'] } }
      ]
    };
    var doc = w1.JX.shotBuildDoc(recog);
    assert.strictEqual(doc.date, SHOT.date, '日期取自识读结果');
    assert.strictEqual(doc.rows[0].no, '001', '编号应补齐三位，实际 ' + doc.rows[0].no);
    /* 跨 realm 的数组原型不同，用 JSON 比较 */
    assert.strictEqual(JSON.stringify(doc.rows[0].picks['胜平负']), JSON.stringify(['主胜', '平局']), '胜/平 应规范成 主胜/平局');
    assert.strictEqual(JSON.stringify(doc.rows[0].picks['总进球']), JSON.stringify(['2球', '3球']));
    assert.strictEqual(JSON.stringify(doc.rows[1].picks['让球胜平负']), JSON.stringify(['让平']), '带「让」字应归让球玩法');
    assert.ok(!doc.rows[1].picks['胜平负'], '让平不应留在标准胜平负');
    assert.strictEqual(JSON.stringify(doc.rows[1].picks['总进球']), JSON.stringify(['3球']), '裸数字 3 应规范成 3球');
    assert.strictEqual(doc.rows[0].matched, true, '应匹配到官方场次');
    assert.strictEqual(doc.rows[0].nameMatched, true, '主客队应一致');
    assert.strictEqual(doc.matchedCount, 2);
  });

  ok('官方赔率作为提示带出（截图没有赔率）', function () {
    /* 演示数据里没有这场官方比赛时不出提示，有则必须是「官方 SP：」 */
    var cell = w1.document.querySelector('[data-pk="001|胜平负"]');
    var t = cell.getAttribute('title') || '';
    assert.ok(t === '' || t.indexOf('官方 SP') === 0, '提示文案不对：' + t);
  });

  ok('名称/编号都对上才算匹配', function () {
    assert.ok(body.innerHTML.indexOf('✓ 名称一致') > -1, '缺少匹配标记');
    assert.ok(body.innerHTML.indexOf('✗ 未匹配官方') === -1, '20 场全部匹配，不应有未匹配行');
  });

  /* --- 人工核准：带「让」字自动归让球玩法 --- */
  ok('值里带「让」字自动归让球胜平负', function () {
    type(w1, '[data-pk="002|胜平负"]', '让平');
    var sg = w1.document.querySelector('[data-pk="002|让球胜平负"]');
    assert.strictEqual(sg.value, '让平', '未自动归位，实际 ' + sg.value);
    assert.strictEqual(w1.document.querySelector('[data-pk="002|胜平负"]').value, '');
  });

  ok('改了格子会记成待保存', function () {
    var dt = w1.document.getElementById('shot-dirty');
    assert.ok(/处修改待保存/.test(dt.textContent), '待保存提示缺失：' + dt.textContent);
  });

  /* --- 保存草稿：仍然不联动 --- */
  ok('保存草稿后仍是草稿（不联动）', function () {
    click(w1, '[data-shot-save]');
    var o = JSON.parse(w1.localStorage.getItem('jx.shot.v1') || '{}');
    assert.strictEqual(o[SHOT.date].status, undefined, '草稿不应写入 confirmed');
    assert.ok(o[SHOT.date].rows.length === SHOT.rows.length, '修改未保存');
    assert.ok(w1.document.getElementById('shot-body').innerHTML.indexOf('草稿 · 未联动') > -1, '状态应仍为草稿');
  });

  /* --- 确认并联动 --- */
  ok('确认并联动 → 状态转为已确认', function () {
    click(w1, '[data-shot-confirm]');
    var o = JSON.parse(w1.localStorage.getItem('jx.shot.v1') || '{}');
    assert.strictEqual(o[SHOT.date].status, 'confirmed', '确认状态未写入');
    assert.ok(o[SHOT.date].confirmedAt, '缺确认时间');
    var html = w1.document.getElementById('shot-body').innerHTML;
    assert.ok(html.indexOf('已确认 · 串关可用') > -1, '状态条未更新');
    assert.ok(html.indexOf('已确认') > -1, '联动卡未更新');
  });

  /* --- 撤销确认（后门） --- */
  ok('撤销确认 → 退回草稿', function () {
    /* confirm 对话框在 jsdom 里默认 false，先放开 */
    w1.confirm = function () { return true; };
    click(w1, '[data-shot-undo]');
    var o = JSON.parse(w1.localStorage.getItem('jx.shot.v1') || '{}');
    assert.strictEqual(o[SHOT.date].status, 'draft', '撤销后应为 draft');
    assert.ok(w1.document.getElementById('shot-body').innerHTML.indexOf('草稿 · 未联动') > -1, '状态条未回退');
  });

  /* ====================== 2) 串关模拟：数据源切换 ====================== */
  console.log('串关模拟 · 数据源切换:');

  /* 造 4 场「今日」官方赛程：带 _raw 赔率，recs 清空（模拟 live 官方数据 + 截图清单接管） */
  function fixture(w) {
    var base = JSON.parse(JSON.stringify(w.JX_DATA.matches[0]));
    var out = [];
    SHOT.rows.slice(0, 5).forEach(function (r, i) {
      var m = JSON.parse(JSON.stringify(base));
      m.id = 'sp' + r.matchNum + i;
      m.matchId = r.matchId;
      m.no = r.matchNum;
      m.matchNum = r.matchNum;
      m.day = 'today';
      m.recs = [];
      m.picks = [];
      m._raw = {
        had: { h: 2.1 + i * 0.1, d: 3.2, a: 3.6 },
        hhad: { h: 1.9, d: 3.4, a: 3.9, goalLine: '-1' },
        ttg: { s0: 9, s1: 5.5, s2: 3.6, s3: 3.8, s4: 5.2, s5: 8, s6: 13, s7: 20 },
        crs: { s01s01: 6.5, s02s01: 8, s01s00: 7.5, s00s00: 9, s02s00: 11 },
        hafu: { hh: 3.4, hd: 11, ha: 26, dh: 5.5, dd: 9, da: 15, ah: 15, ad: 22, aa: 21 }
      };
      out.push(m);
    });
    w.JX_DATA.matches = out;
    return out;
  }

  /* --- 草稿态：切到截图清单必须被拦下 --- */
  var w2 = loadPage('sim.html', { storage: { 'jx.shot.v1': JSON.stringify({ '2026-12-13': { status: 'draft' } }) } });
  setTimeout(function () {
    fixture(w2);
    w2.JX.rerender();
    click(w2, '[data-ssrc="shot"]');
    var sbody = w2.document.getElementById('sim-body');
    setTimeout(function () {
      ok('草稿清单不会被联动，并给出核准入口', function () {
        var html = w2.document.getElementById('sim-body').innerHTML;
        assert.ok(html.indexOf('还是草稿') > -1, '缺少草稿拦截提示');
        assert.ok(!w2.document.querySelector('[data-simexport]'), '草稿不应产出任何组合');
        assert.ok(w2.document.querySelector('a[href="inbox.html"]'), '缺少去核准的入口');
      });

      /* --- 已确认：切过去按截图结果重新搭配 --- */
      w2.localStorage.setItem('jx.shot.v1', JSON.stringify({ '2026-12-13': { status: 'confirmed' } }));
      delete w2.JX.shot.__cache;
      click(w2, '[data-sday="tomorrow"]');   /* 换日期会重新 ensureShot（清缓存） */
      click(w2, '[data-sday="today"]');
      setTimeout(function () {
        var html = w2.document.getElementById('sim-body').innerHTML;
        ok('已确认后可选作数据源并产出组合', function () {
          assert.ok(html.indexOf('数据源 截图清单') > -1, '缺少数据源标注');
          assert.ok(html.indexOf('模拟结果') > -1, '未产出模拟结果');
        });
        ok('腿池照搬截图结果（主胜、平局 两个结果合成一条复式腿）', function () {
          assert.ok(html.indexOf('主胜、平局') > -1, '未按截图的两个结果合并成一条腿');
        });
        ok('依据列标明来自截图清单', function () {
          assert.ok(html.indexOf('截图清单依据') > -1, '缺少截图清单依据标签');
        });
        ok('切回官方推荐可用', function () {
          click(w2, '[data-ssrc="official"]');
          assert.ok(w2.document.getElementById('sim-body').innerHTML.indexOf('截图清单依据') === -1, '切回官方后仍标截图依据');
        });
        done();
      }, 260);
    }, 260);
  }, 300);
}, 320);

function done() {
  console.log('\n' + (errors.length ? '✗ 失败 ' + errors.length + ':' : '✓ 全部通过 ' + pass + ' 项'));
  errors.forEach(function (e) { console.log('  -', e); });
  process.exit(errors.length ? 1 : 0);
}
