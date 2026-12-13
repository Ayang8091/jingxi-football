#!/usr/bin/env node
/* ==========================================================================
   竞析 JINGXI · 截图预测清单（新框架）测试
   1) 空态：没识读过就是官方骨架 + 预测列全空，确认/保存/清空一律禁用
   2) 识读后：照搬截图结果、没给的玩法留空、与官方按「编号+主客队」对位
   3) 人工核准：「让」字自动归让球、脏值计数、保存草稿不转已确认
   4) 确认 / 撤销 / 清空当前值：状态流转
   5) 串关联动：草稿硬拦，已确认才可选作数据源，可切回官方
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
function wait(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }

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
  /* 文件桩：只有夹具那一天的 shot-*.json 存在，其他日期一律 404（走「无文件基线」路径） */
  w.fetch = function (url) {
    var u = String(url);
    if (u.indexOf('api/inbox/shots.json') > -1) {
      return Promise.resolve({ ok: true, json: function () { return Promise.resolve(IDX); } });
    }
    if (u.indexOf('api/inbox/shot-') > -1) {
      if (u.indexOf('shot-' + SHOT.date) > -1) {
        return Promise.resolve({ ok: true, json: function () { return Promise.resolve(JSON.parse(JSON.stringify(SHOT))); } });
      }
      return Promise.resolve({ ok: false, json: function () { return Promise.resolve(null); } });
    }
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
function val(w, sel) {
  var el = w.document.querySelector(sel);
  assert.ok(el, '找不到格子 ' + sel);
  return el.value;
}
/* 官方骨架夹具：取清单前三场的真实队名，造 3 场「今日」官方赛程（带官方 SP） */
function officialFixture() {
  return SHOT.rows.slice(0, 3).map(function (r) {
    return {
      no: r.matchNum, matchId: r.matchId, businessDate: TODAY, day: 'today',
      kickoff: r.time, league: r.league,
      home: { name: r.home, short: r.home }, away: { name: r.away, short: r.away },
      _raw: {
        had: { h: 2.1, d: 3.2, a: 3.6 }, hhad: { h: 1.9, d: 3.4, a: 3.9, goalLine: '-1' },
        ttg: { s0: 9, s1: 5, s2: 3.6, s3: 3.8, s4: 5, s5: 8, s6: 12, s7: 20 },
        crs: { s01s01: 6.5, s02s01: 8, s01s00: 7.5 }, hafu: { hh: 3.4, dd: 9 }
      }
    };
  });
}

async function inboxPart() {
  var w1 = loadPage('inbox.html');
  await wait(340);
  w1.JX_DATA.matches = officialFixture();
  w1.JX.shotReload();
  await wait(340);

  var doc = w1.document;
  var FX = w1.JX_DATA.matches;
  console.log('截图预测清单页 · 空态:');

  ok('标题与状态条在场', function () {
    var b = doc.getElementById('shot-body');
    assert.ok(b && b.innerHTML.indexOf('截图预测清单') > -1, '缺少标题');
    assert.ok(doc.querySelector('.shot-strip .sb-txt'), '缺少状态条');
  });

  ok('未识读：官方骨架在场，预测列一律空白', function () {
    var rows = doc.querySelectorAll('#shot-rows tr');
    assert.strictEqual(rows.length, FX.length, '骨架应为 ' + FX.length + ' 场，实际 ' + rows.length);
    var filled = Array.prototype.filter.call(doc.querySelectorAll('#shot-rows input.pk'),
      function (el) { return el.value !== ''; });
    assert.strictEqual(filled.length, 0, '未识读时不应有任何预测值，实际 ' + filled.length + ' 格有值');
    var b = doc.getElementById('shot-body');
    assert.ok(b.innerHTML.indexOf('未识读 · 预测列为空') > -1, '状态徽章应为未识读');
    assert.ok(b.innerHTML.indexOf('预测列留空') > -1, '缺少留空说明');
  });

  ok('未识读：确认 / 保存草稿 / 清空当前值 全部禁用', function () {
    assert.ok(doc.querySelector('[data-shot-confirm]').hasAttribute('disabled'), '确认按钮应禁用');
    assert.ok(doc.querySelector('[data-shot-save]').hasAttribute('disabled'), '保存草稿应禁用');
    assert.ok(doc.querySelector('[data-shot-reset]').hasAttribute('disabled'), '清空当前值应禁用');
  });

  /* ---------------- 模拟一次识读：走页面同一套对位 + 规范化，再落本机存储 ---------------- */
  console.log('截图预测清单页 · 识读后:');
  var recog = {
    date: TODAY,
    rows: SHOT.rows.slice(0, 3).map(function (r) {
      return { no: r.no, league: r.league, time: r.time, home: r.home, away: r.away, picks: r.picks };
    })
  };
  var built = w1.JX.shotBuildDoc(recog);
  w1.JX.shot.saveRows(built.date, w1.JX.shot.snapshotRows(built));
  w1.JX.shot.setStatus(built.date, 'draft');
  w1.JX.shotReload();
  await wait(340);

  ok('识读完成后才把预测值匹配进表', function () {
    assert.strictEqual(val(w1, '[data-pk="001|胜平负"]'), '主胜,平局', '应照搬两个结果');
    assert.strictEqual(val(w1, '[data-pk="001|总进球"]'), '2球,3球');
    assert.ok(doc.getElementById('shot-body').innerHTML.indexOf('草稿 · 未联动') > -1, '状态应为草稿');
  });

  ok('截图没给的玩法留空（不补、不猜）', function () {
    assert.strictEqual(val(w1, '[data-pk="001|半全场"]'), '');
    assert.strictEqual(val(w1, '[data-pk="001|让球胜平负"]'), '');
  });

  ok('按编号 + 主客队对上官方才算匹配', function () {
    var b = doc.getElementById('shot-body').innerHTML;
    assert.ok(b.indexOf('✓ 名称一致') > -1, '缺少匹配标记');
    assert.strictEqual(b.indexOf('✗ 未匹配官方'), -1, '都应对上官方');
  });

  /* ---------------- 人工核准 ---------------- */
  console.log('截图预测清单页 · 人工核准:');
  ok('值里带「让」字自动归让球胜平负', function () {
    type(w1, '[data-pk="002|胜平负"]', '让平');
    assert.strictEqual(val(w1, '[data-pk="002|让球胜平负"]'), '让平', '未自动归位');
    assert.strictEqual(val(w1, '[data-pk="002|胜平负"]'), '', '原列应被清掉');
  });

  ok('改了格子会记成待保存', function () {
    var dt = doc.getElementById('shot-dirty');
    assert.ok(/处修改待保存/.test(dt.textContent), '待保存提示缺失：' + dt.textContent);
  });

  ok('保存草稿后仍不联动', function () {
    click(w1, '[data-shot-save]');
    var o = JSON.parse(w1.localStorage.getItem('jx.shot.v1') || '{}');
    assert.notStrictEqual(o[TODAY].status, 'confirmed', '保存草稿不应变成已确认');
    assert.strictEqual(o[TODAY].rows.length, 3, '修改未保存');
    assert.ok(doc.getElementById('shot-body').innerHTML.indexOf('草稿 · 未联动') > -1, '状态应仍为草稿');
  });

  ok('确认并联动 → 状态转为已确认', function () {
    click(w1, '[data-shot-confirm]');
    var o = JSON.parse(w1.localStorage.getItem('jx.shot.v1') || '{}');
    assert.strictEqual(o[TODAY].status, 'confirmed', '确认状态未写入');
    assert.ok(o[TODAY].confirmedAt, '缺确认时间');
    var b = doc.getElementById('shot-body').innerHTML;
    assert.ok(b.indexOf('已确认 · 串关可用') > -1, '状态条未更新');
  });

  ok('撤销确认 → 退回草稿', function () {
    w1.confirm = function () { return true; };
    click(w1, '[data-shot-undo]');
    var o = JSON.parse(w1.localStorage.getItem('jx.shot.v1') || '{}');
    assert.strictEqual(o[TODAY].status, 'draft', '撤销后应为 draft');
    assert.ok(doc.getElementById('shot-body').innerHTML.indexOf('草稿 · 未联动') > -1, '状态条未回退');
  });

  /* ---------------- 清空当前值 ---------------- */
  console.log('截图预测清单页 · 清空当前值:');
  w1.confirm = function () { return true; };
  click(w1, '[data-shot-reset]');
  await wait(340);
  ok('清空后：预测列全空、徽章回未识读、按钮重新禁用', function () {
    var filled = Array.prototype.filter.call(doc.querySelectorAll('#shot-rows input.pk'),
      function (el) { return el.value !== ''; });
    assert.strictEqual(filled.length, 0, '仍有 ' + filled.length + ' 格有值');
    var b = doc.getElementById('shot-body').innerHTML;
    assert.ok(b.indexOf('未识读 · 预测列为空') > -1, '未回到未识读状态');
    assert.ok(doc.querySelector('[data-shot-confirm]').hasAttribute('disabled'), '确认按钮应重新禁用');
    assert.strictEqual(w1.JX.shot.hasLocal(TODAY), false, '本机记录应被清掉');
  });
}

async function simPart() {
  console.log('串关模拟 · 数据源切换:');
  /* 5 场「今日」官方赛程：带 _raw 赔率、recs 清空（模拟 live 官方数据 + 截图清单接管） */
  var rows = SHOT.rows.slice(0, 5).map(function (r) {
    return {
      no: r.no, matchNum: r.matchNum, matchId: r.matchId,
      league: r.league, time: r.time, home: r.home, away: r.away,
      picks: JSON.parse(JSON.stringify(r.picks)),
      matched: true, nameMatched: true, official: null, edited: false, note: ''
    };
  });
  var store = {};
  store[TODAY] = { status: 'draft', confirmedAt: null, rows: rows };

  var w2 = loadPage('sim.html', { storage: { 'jx.shot.v1': JSON.stringify(store) } });
  var base = w2.JX_DATA.matches && w2.JX_DATA.matches[0];
  assert.ok(base, 'sim 页缺少官方赛程基线');
  w2.JX_DATA.matches = rows.map(function (r, i) {
    var m = JSON.parse(JSON.stringify(base));
    m.id = 'sp' + r.matchNum + i;
    m.matchId = r.matchId;
    m.no = r.matchNum;
    m.matchNum = r.matchNum;
    m.day = 'today';
    m.businessDate = TODAY;
    m.recs = [];
    m.picks = [];
    m._raw = {
      had: { h: 2.1 + i * 0.1, d: 3.2, a: 3.6 },
      hhad: { h: 1.9, d: 3.4, a: 3.9, goalLine: '-1' },
      ttg: { s0: 9, s1: 5.5, s2: 3.6, s3: 3.8, s4: 5.2, s5: 8, s6: 13, s7: 20 },
      crs: { s01s01: 6.5, s02s01: 8, s01s00: 7.5, s00s00: 9, s02s00: 11 },
      hafu: { hh: 3.4, hd: 11, ha: 26, dh: 5.5, dd: 9, da: 15, ah: 15, ad: 22, aa: 21 }
    };
    return m;
  });
  w2.JX.rerender();
  await wait(300);

  click(w2, '[data-ssrc="shot"]');
  await wait(340);

  ok('草稿清单不会被联动，并给出核准入口', function () {
    var b = w2.document.getElementById('sim-body').innerHTML;
    assert.ok(b.indexOf('还是草稿') > -1, '缺少草稿拦截提示');
    assert.ok(!w2.document.querySelector('[data-simexport]'), '草稿不应产出任何组合');
    assert.ok(w2.document.querySelector('a[href*="inbox.html"]'), '缺少去核准的入口');
  });

  /* 已确认：切过去按截图结果重新搭配 */
  w2.JX.shot.setStatus(TODAY, 'confirmed');
  click(w2, '[data-sday="tomorrow"]');
  await wait(200);
  click(w2, '[data-sday="today"]');
  await wait(340);
  click(w2, '[data-ssrc="shot"]');
  await wait(340);

  ok('已确认后可选作数据源并产出组合', function () {
    var b = w2.document.getElementById('sim-body').innerHTML;
    assert.ok(b.indexOf('数据源 截图清单') > -1, '缺少数据源标注');
    assert.ok(b.indexOf('模拟结果') > -1, '未产出模拟结果');
  });

  ok('腿池照搬截图结果（主胜、平局 两个结果合成一条复式腿）', function () {
    var b = w2.document.getElementById('sim-body').innerHTML;
    assert.ok(b.indexOf('主胜、平局') > -1, '未按截图的两个结果合并成一条腿');
  });

  ok('依据列标明来自截图清单', function () {
    var b = w2.document.getElementById('sim-body').innerHTML;
    assert.ok(b.indexOf('截图清单依据') > -1, '缺少截图清单依据标签');
  });

  ok('切回官方推荐可用', function () {
    click(w2, '[data-ssrc="official"]');
    assert.strictEqual(w2.document.getElementById('sim-body').innerHTML.indexOf('截图清单依据'), -1,
      '切回官方后仍标截图依据');
  });
}

(async function () {
  await inboxPart();
  await simPart();
  console.log('\n' + (errors.length ? '✗ 失败 ' + errors.length + ':' : '✓ 全部通过 ' + pass + ' 项'));
  errors.forEach(function (e) { console.log('  -', e); });
  process.exit(errors.length ? 1 : 0);
})().catch(function (e) {
  console.log('✗ 测试脚本异常：' + (e && e.stack || e));
  process.exit(1);
});
