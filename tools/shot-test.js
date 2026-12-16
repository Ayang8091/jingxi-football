#!/usr/bin/env node
/* ==========================================================================
   竞析 JINGXI · 截图预测清单（批次 / 校准 / 开赛 / 唯一数据源）测试
   --------------------------------------------------------------------------
   覆盖用户确认的四条口径（本轮需求）：
     1) 五个玩法全部识读、全部校准 —— 半全场不再漏，值里带「让」归让球，
        走势符号（↑↓★）不进格子；核对列按「N/M 玩法」逐格报缺/错；
     2) 多次识读 / 多个设备 → 一天多批次，上一张图绝不会被下一张改写；
     3) 已开赛的场次既不进骨架、也不进识读结果（skipped 计数）；
     4) 串关模拟只认「已确认」的那一份批次作唯一数据源，草稿/其它批次不参与。
   另含：空态（骨架 + 预测列全空 + 按钮禁用）、保存/确认/撤销/清空的状态流转。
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
/* 异步断言：两段式识读要走 Promise，必须等它落地再断言 */
async function okA(name, fn) {
  try { await fn(); console.log('  ✓', name); pass++; }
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
/* 业务日 TODAY 的某个时刻（北京时间），用于注入「现在几点」 */
function tsAt(hhmm) {
  var p = String(hhmm).split(':');
  return Date.parse(TODAY + 'T00:00:00+08:00') + (+p[0]) * 3600000 + (+p[1]) * 60000;
}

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
function bodyText(w) { return w.document.getElementById('shot-body').innerHTML; }
function filledCount(w) {
  return Array.prototype.filter.call(w.document.querySelectorAll('#shot-rows input.pk'),
    function (el) { return el.value !== ''; }).length;
}
/* 官方骨架夹具：3 场「今日」赛程，开赛 13:00 / 20:00 / 23:00（用来测开赛过滤） */
function officialFixture() {
  var src = SHOT.rows.slice(0, 3);
  var times = ['13:00', '20:00', '23:00'];
  return src.map(function (r, i) {
    var num = ('00' + (i + 1)).slice(-3);
    return {
      id: 'fx' + num, no: num, matchNum: num, matchId: 'm' + num,
      businessDate: TODAY, day: 'today', kickoff: times[i], league: r.league,
      home: { name: r.home, short: r.home }, away: { name: r.away, short: r.away },
      _raw: {
        had: { h: 2.1, d: 3.2, a: 3.6 },
        hhad: { h: 1.9, d: 3.4, a: 3.9, goalLine: '-1' },
        ttg: { s0: 9, s1: 5, s2: 3.6, s3: 3.8, s4: 5, s5: 8, s6: 12, s7: 20 },
        crs: { s01s01: 6.5, s02s01: 8, s01s00: 7.5, s00s00: 9, s02s00: 11 },
        hafu: { hh: 3.4, hd: 11, ha: 26, dh: 5.5, dd: 9, da: 15, ah: 15, ad: 22, aa: 21 }
      }
    };
  });
}
/* 一张「五个玩法都有」的识读结果（模拟云视觉模型返回的 JSON） */
function recogFixture(FX) {
  return {
    date: TODAY,
    rows: [
      {
        home: FX[0].home.name, away: FX[0].away.name, plays: {
          '胜平负': '胜/平', '让球胜平负': '', '总进球': '2球/3球',
          '半全场': '胜胜/平平', '比分': '1:1/2:1/1:0'
        }
      },
      {
        /* 截图里「让」被写进了胜平负那一列，且带走势箭头 —— 必须归位并清掉箭头 */
        home: FX[1].home.name, away: FX[1].away.name, plays: {
          '胜平负': '↑让/让平', '让球胜平负': '', '总进球': '1球/2球',
          '半全场': '平胜', '比分': '0:0'
        }
      },
      {
        home: FX[2].home.name, away: FX[2].away.name, plays: {
          '胜平负': '平局↓', '让球胜平负': '让负', '总进球': '3球',
          '半全场': '负胜', '比分': '1:2'
        }
      }
    ]
  };
}

/* ==========================================================================
   A. 截图预测清单页
   ========================================================================== */
async function inboxPart() {
  var w1 = loadPage('inbox.html');
  await wait(340);
  /* 把「现在」固定在今日 09:00：三场（13:00 / 20:00 / 23:00）都还没开赛 */
  w1.JX.shot.__now = tsAt('09:00');
  var FX = officialFixture();
  w1.JX_DATA.matches = FX;
  w1.JX.shotReload();
  await wait(340);

  var doc = w1.document;
  console.log('截图预测清单 · 空态:');

  ok('标题与状态条在场', function () {
    assert.ok(bodyText(w1).indexOf('截图预测清单') > -1, '缺少标题');
    assert.ok(doc.querySelector('.shot-strip .sb-txt'), '缺少状态条');
  });

  ok('未识读：官方骨架在场，预测列一律空白', function () {
    var rows = doc.querySelectorAll('#shot-rows tr');
    assert.strictEqual(rows.length, FX.length, '骨架应为 ' + FX.length + ' 场，实际 ' + rows.length);
    assert.strictEqual(filledCount(w1), 0, '未识读时不应有任何预测值');
    assert.ok(bodyText(w1).indexOf('未识读 · 预测列为空') > -1, '状态徽章应为未识读');
    assert.ok(bodyText(w1).indexOf('预测列留空') > -1, '缺少留空说明');
  });

  ok('未识读：确认 / 保存草稿 / 清空当前值 全部禁用', function () {
    assert.ok(doc.querySelector('[data-shot-confirm]').hasAttribute('disabled'), '确认按钮应禁用');
    assert.ok(doc.querySelector('[data-shot-save]').hasAttribute('disabled'), '保存草稿应禁用');
    assert.ok(doc.querySelector('[data-shot-reset]').hasAttribute('disabled'), '清空当前值应禁用');
  });

  ok('今天没有历史清单时，日期下拉也显示今天（不再错位到上一次识读的日期）', function () {
    var sel = doc.getElementById('shot-date');
    var vals = Array.prototype.map.call(sel.options, function (o) { return o.value; });
    assert.ok(vals.indexOf(TODAY) > -1, '下拉里没有今天：' + vals.join(','));
    assert.strictEqual(sel.value, TODAY, '下拉选中项不是今天：' + sel.value);
    assert.ok(bodyText(w1).indexOf('尚无 shot-' + TODAY + '.json') > -1, '没说明这是官方骨架、尚无清单文件');
  });

  /* ------------------------------------------------ 识读第一张图（批次 1） */
  console.log('截图预测清单 · 五玩法识读:');
  var built = w1.JX.shotBuildDoc(recogFixture(FX));
  w1.JX.shot.addBatch(built.date, w1.JX.shot.snapshotRows(built), { source: 'cloud-vision_test' });
  w1.JX.shotReload();
  await wait(340);

  ok('五个玩法全部读到，一格两个结果就留两个', function () {
    assert.strictEqual(val(w1, '[data-pk="001|胜平负"]'), '主胜,平局');
    assert.strictEqual(val(w1, '[data-pk="001|总进球"]'), '2球,3球');
    /* 这一条是本轮的核心修复：半全场此前从未被读出来 */
    assert.strictEqual(val(w1, '[data-pk="001|半全场"]'), '胜胜,平平', '半全场漏读了');
    assert.strictEqual(val(w1, '[data-pk="001|比分"]'), '1:1,2:1,1:0');
  });

  ok('值里带「让」自动归让球胜平负，原列清空', function () {
    assert.strictEqual(val(w1, '[data-pk="002|让球胜平负"]'), '让胜,让平', '「让」没归位');
    assert.strictEqual(val(w1, '[data-pk="002|胜平负"]'), '', '胜平负列不该留值');
  });

  ok('走势符号 ↑↓★ 不进格子', function () {
    assert.strictEqual(val(w1, '[data-pk="003|胜平负"]'), '平局', '↓ 没清掉');
    var bad = Array.prototype.filter.call(doc.querySelectorAll('#shot-rows input.pk'),
      function (el) { return /[↑↓→←▲▼★☆]/.test(el.value); });
    assert.strictEqual(bad.length, 0, '仍有 ' + bad.length + ' 格带走势符号');
  });

  ok('识读结果落为草稿（不联动）', function () {
    assert.ok(bodyText(w1).indexOf('草稿 · 未联动') > -1, '状态应为草稿');
    assert.strictEqual(w1.JX.shot.batches(TODAY).length, 1, '应只有一个批次');
  });

  /* -------------------------------------------------------- 逐格校准 */
  console.log('截图预测清单 · 逐格校准:');
  ok('逐格校准：核对列按「N/M 玩法」报覆盖，缺的列出来', function () {
    var b = bodyText(w1);
    assert.ok(b.indexOf('5/5 玩法') > -1, '第一场应是 5/5 玩法');
    assert.ok(b.indexOf('4/5 玩法') > -1, '第二场应是 4/5 玩法（缺胜平负）');
    assert.ok(b.indexOf('缺 胜平负') > -1, '没有列出缺的玩法');
    assert.ok(b.indexOf('✓ 名称一致') === -1, '不该再只是「名称一致」');
  });

  ok('逐格校准：全表统计 13/15 格合规 · 空 2 格', function () {
    var b = bodyText(w1);
    assert.ok(/13\/15 格合规/.test(b), '统计不对：' + (b.match(/\d+\/\d+ 格合规/) || ['无'])[0]);
    assert.ok(/空 2 格/.test(b), '没有统计空格');
  });

  ok('填了不合法的值 → 立刻标红并计入「错值」', function () {
    var el = type(w1, '[data-pk="003|比分"]', '2:1x');
    assert.ok(el.classList.contains('bad'), '格子没标红');
    assert.ok(/错值 1 格（比分 1）/.test(bodyText(w1)), '未计入错值');
  });

  ok('「按官方口径修正」删掉错值，并说明空格补不了', function () {
    click(w1, '[data-shot-calib]');
    assert.strictEqual(val(w1, '[data-pk="003|比分"]'), '', '错值没被删掉');
    var b = bodyText(w1);
    assert.ok(b.indexOf('已按官方口径修正') > -1, '缺少修正提示');
    assert.ok(/12\/15 格合规/.test(b), '修正后统计不对：' + (b.match(/\d+\/\d+ 格合规/) || ['无'])[0]);
    assert.ok(/仍有 3 格是空的/.test(b), '应提示还有空格需人工核');
  });

  /* -------------------------------------------------------- 批次隔离 */
  console.log('截图预测清单 · 批次隔离:');
  var firstBatchId = w1.JX.shot.activeBatch(TODAY).id;
  var recog2 = {
    date: TODAY,
    rows: [{
      home: FX[0].home.name, away: FX[0].away.name, plays: {
        '胜平负': '负', '让球胜平负': '让负', '总进球': '4球', '半全场': '负负', '比分': '0:1'
      }
    }]
  };
  var built2 = w1.JX.shotBuildDoc(recog2);
  w1.JX.shot.addBatch(built2.date, w1.JX.shot.snapshotRows(built2), { source: 'cloud-vision_test' });
  w1.JX.shotReload();
  await wait(340);

  ok('第二次识读 = 新批次，两个批次并存', function () {
    var list = w1.JX.shot.batches(TODAY);
    assert.strictEqual(list.length, 2, '应有 2 个独立批次，实际 ' + list.length);
    assert.notStrictEqual(list[0].id, firstBatchId, '最新批次应是新的一份');
    assert.strictEqual(doc.querySelectorAll('#shot-rows tr').length, 1, '当前应只显示新批次那 1 场');
    assert.ok(doc.getElementById('shot-batch'), '缺批次选择器');
  });

  ok('上一张图的结果原封不动（没被污染）', function () {
    var prev = w1.JX.shot.batches(TODAY).filter(function (b) { return b.id === firstBatchId; })[0];
    assert.strictEqual(prev.rows.length, 3, '旧批次场次被改了');
    assert.strictEqual((prev.rows[0].picks['胜平负'] || []).join(','), '主胜,平局', '旧批次胜平负被覆盖');
    assert.strictEqual((prev.rows[0].picks['半全场'] || []).join(','), '胜胜,平平', '旧批次半全场被覆盖');
  });

  w1.JX.shot.setActive(TODAY, firstBatchId);
  w1.JX.shotReload();
  await wait(340);
  ok('切回旧批次，格子回到旧值', function () {
    assert.strictEqual(doc.querySelectorAll('#shot-rows tr').length, 3, '切回后应显示 3 场');
    assert.strictEqual(val(w1, '[data-pk="001|胜平负"]'), '主胜,平局', '切回后值不对');
  });

  /* ------------------------------------------------- 确认 / 撤销 / 保存 */
  console.log('截图预测清单 · 确认联动:');
  w1.confirm = function () { return true; };

  ok('确认并联动 → 只把当前批次转成已确认', function () {
    click(w1, '[data-shot-confirm]');
    var list = w1.JX.shot.batches(TODAY);
    var cur = list.filter(function (b) { return b.id === firstBatchId; })[0];
    var other = list.filter(function (b) { return b.id !== firstBatchId; })[0];
    assert.strictEqual(cur.status, 'confirmed', '当前批次未确认');
    assert.ok(cur.confirmedAt, '缺确认时间');
    assert.strictEqual(other.status, 'draft', '另一个批次不该被连带确认');
    assert.strictEqual(w1.JX.shot.confirmedBatch(TODAY).id, firstBatchId, 'confirmedBatch 取错了批次');
    assert.ok(bodyText(w1).indexOf('已确认 · 串关可用') > -1, '状态条未更新');
  });

  ok('撤销确认 → 退回草稿', function () {
    click(w1, '[data-shot-undo]');
    assert.strictEqual(w1.JX.shot.confirmedBatch(TODAY), null, '撤销后不应再有已确认批次');
    assert.ok(bodyText(w1).indexOf('草稿 · 未联动') > -1, '状态条未回退');
  });

  /* -------------------------------------------------------- 开赛过滤 */
  console.log('截图预测清单 · 已开赛过滤:');
  ok('已开赛的场次不进识读结果（skipped 计数）', function () {
    w1.JX.shot.__now = tsAt('15:00');       /* 13:00 那场已开赛 */
    var late = w1.JX.shotBuildDoc(recogFixture(FX));
    assert.strictEqual(late.rows.length, 2, '应只剩 2 场未开赛，实际 ' + late.rows.length);
    assert.strictEqual(late.skipped, 1, '应跳过 1 场已开赛，实际 ' + late.skipped);
    assert.strictEqual(late.rows[0].no, '002', '剩下的场次顺序不对');
    w1.JX.shot.__now = tsAt('09:00');
  });

  /* -------------------------------------------------------- 清空当前值 */
  console.log('截图预测清单 · 清空与骨架:');
  click(w1, '[data-shot-reset]');
  await wait(340);
  ok('清空后：预测列全空、徽章回未识读、按钮重新禁用', function () {
    assert.strictEqual(filledCount(w1), 0, '仍有 ' + filledCount(w1) + ' 格有值');
    var b = bodyText(w1);
    assert.ok(b.indexOf('未识读 · 预测列为空') > -1, '未回到未识读状态');
    assert.ok(doc.querySelector('[data-shot-confirm]').hasAttribute('disabled'), '确认按钮应重新禁用');
    assert.strictEqual(w1.JX.shot.hasLocal(TODAY), false, '本机记录应被清掉');
  });

  w1.JX.shot.__now = tsAt('15:00');
  w1.JX.shotReload();
  await wait(340);
  ok('已开赛的场次也不进骨架（只留还没开打的）', function () {
    assert.strictEqual(doc.querySelectorAll('#shot-rows tr').length, 2,
      '骨架应只剩 2 场，实际 ' + doc.querySelectorAll('#shot-rows tr').length);
  });
}

/* ==========================================================================
   B. 自动校准（比分「其他」/ 三色 / 隐藏未匹对与已开赛）
   ========================================================================== */
async function autoCalPart() {
  console.log('截图预测清单 · 自动校准与隐藏:');
  var w = loadPage('inbox.html');
  await wait(340);
  w.JX.shot.__now = tsAt('09:00');
  var FX = officialFixture();
  w.JX_DATA.matches = FX;
  w.JX.shotReload();
  await wait(340);
  var doc0 = w.document;

  ok('比分「其他」三项是合法值', function () {
    ['胜其他', '平其他', '负其他', '3:1'].forEach(function (v) {
      assert.strictEqual(w.JX.shot.legal('比分', v), true, v + ' 应合法');
    });
    assert.strictEqual(w.JX.shot.legal('比分', '乱写'), false);
  });

  /* 2 场对得上 + 2 场对不上；第 1 场比分带「负其他」；第 2 场带一条两遍不一致 */
  var recog = {
    date: TODAY, rows: [
      { home: FX[0].home.name, away: FX[0].away.name, plays: { '胜平负': '胜', '让球胜平负': '让胜', '总进球': '2球', '半全场': '胜胜', '比分': '1:2/负其他' } },
      { home: FX[1].home.name, away: FX[1].away.name, plays: { '胜平负': '平', '让球胜平负': '让平', '总进球': '1球', '半全场': '平平', '比分': '0:0' } },
      { home: '不存在的甲队', away: '不存在的乙队', plays: { '胜平负': '负' } },
      { home: '不存在的丙队', away: '不存在的丁队', plays: { '胜平负': '主胜' } }
    ]
  };
  var doc = w.JX.shotBuildDoc(recog);
  doc.rows[1].verify = { '比分': { a: '0:0', b: '1:0' } };
  w.JX.shot.addBatch(doc.date, w.JX.shot.snapshotRows(doc), { source: 'test' });
  w.JX.shotReload();
  await wait(340);

  ok('「负其他」不再被当成错值', function () {
    assert.strictEqual(val(w, '[data-pk="001|比分"]'), '1:2,负其他');
    var td = doc0.querySelector('[data-pk="001|比分"]').parentNode;
    assert.ok(!/ct-bad/.test(td.className), '不该标成错值：' + td.className);
  });

  ok('未匹对官方的场次默认收起，不再挡住确认', function () {
    assert.strictEqual(doc0.querySelectorAll('#shot-rows tr').length, 2, '表格应只显示 2 场');
    assert.ok(bodyText(w).indexOf('已隐藏') > -1, '缺少隐藏说明');
    assert.ok(doc0.querySelector('[data-shot-showun]'), '缺少展开开关');
    assert.ok(!doc0.querySelector('[data-shot-confirm]').hasAttribute('disabled'), '确认按钮不该被未匹对场次挡住');
  });

  ok('展开开关能把没匹对的 2 场显示回来（数据没删）', function () {
    click(w, '[data-shot-showun]');
    assert.strictEqual(doc0.querySelectorAll('#shot-rows tr').length, 4, '展开后应为 4 场');
  });
  click(w, '[data-shot-showun]');
  await wait(120);

  ok('三色：默认浅黄、两遍不一致浅红、人工复核后浅蓝', function () {
    var c1 = doc0.querySelector('[data-pk="001|胜平负"]').parentNode.className;
    assert.ok(/ct-ok/.test(c1), '自动校准通过应是 ct-ok：' + c1);
    var c2 = doc0.querySelector('[data-pk="002|比分"]').parentNode.className;
    assert.ok(/ct-diff/.test(c2), '两遍不一致应是 ct-diff：' + c2);
    assert.ok(doc0.querySelector('.cell-diff'), '缺少「≠」标记');
    type(w, '[data-pk="002|比分"]', '1:0');
    var c3 = doc0.querySelector('[data-pk="002|比分"]').parentNode.className;
    assert.ok(/ct-rev/.test(c3), '人工改过应收成 ct-rev：' + c3);
    assert.strictEqual(doc0.querySelectorAll('.cell-diff').length, 0, '复核后不该还留 ≠');
  });

  /* 已开赛的场次从表格里消失 */
  w.JX.shot.__now = tsAt('14:00');      /* 001 的 13:00 已开赛 */
  w.JX.shotReload();
  await wait(340);
  ok('已开赛的场次从表格里消失（只报「已隐藏 N 场已开赛」）', function () {
    var trs = Array.prototype.map.call(doc0.querySelectorAll('#shot-rows tr'), function (t) { return t.getAttribute('data-no'); });
    assert.strictEqual(trs.indexOf('001'), -1, '已开赛的 001 不该还在表里：' + trs.join(','));
    assert.ok(/已隐藏 1 场已开赛/.test(bodyText(w)) || bodyText(w).indexOf('已开赛') > -1, '缺少已开赛提示');
  });
}

/* ==========================================================================
   D. 两段式识读：先出结果 → 再自动校准
   ========================================================================== */
async function twoStagePart() {
  console.log('截图预测清单 · 两段式识读（先出结果 → 再复核）:');

  async function page() {
    var w = loadPage('inbox.html');
    await wait(340);
    w.JX.shot.__now = tsAt('09:00');
    var FX = officialFixture();
    w.JX_DATA.matches = FX;
    w.JX.shotReload();
    await wait(340);
    w.URL.createObjectURL = function () { return 'blob:stub'; };
    return { w: w, doc: w.document, FX: FX };
  }

  var P = await page();
  var w = P.w, doc0 = P.doc, FX = P.FX;
  var calls = [];
  var recog = {
    date: TODAY, rows: [
      { home: FX[0].home.name, away: FX[0].away.name, plays: { '胜平负': '胜', '总进球': '2球', '比分': '1:0' } },
      { home: FX[1].home.name, away: FX[1].away.name, plays: { '胜平负': '平', '比分': '0:0' } }
    ]
  };
  var release = null;
  w.JX.cloud = {
    recognize: function () { calls.push('recognize'); return Promise.resolve(JSON.parse(JSON.stringify(recog))); },
    canRecheck: function () { return true; },
    recheck: function () {
      calls.push('recheck');
      return new Promise(function (res) { release = res; });
    },
    explain: function (e) { return (e && e.message) || '识读失败'; }
  };
  var file = { type: 'image/png', name: 'shot.png', size: 1024 };

  w.JX.shotFeed(file);
  await wait(120);

  okA('第一遍出结果就渲染，不等复核（长图 2~3 分钟能看到全部场次）', async function () {
    assert.strictEqual(doc0.querySelectorAll('#shot-rows tr').length, 2, '应立刻显示 2 场');
    assert.ok(/识读完成/.test(bodyText(w)), '缺少识读完成提示：' + bodyText(w).slice(0, 120));
    var td = doc0.querySelector('[data-pk="001|胜平负"]').parentNode;
    assert.ok(/ct-ok/.test(td.className), '还没复核时应是浅黄待复核：' + td.className);
    assert.strictEqual(doc0.querySelectorAll('.cell-diff').length, 0, '还没复核就标了红');
    assert.ok(calls.indexOf('recheck') > -1, '勾了校准却没触发第二遍');
  });

  /* 第二遍返回：第 2 场比分不一致 + 第 3 场只有复核读到 */
  release({
    slices: 2,
    diffs: [
      { home: FX[1].home.name, away: FX[1].away.name, no: '002', play: '比分', a: '0:0', b: '1:1' },
      {
        home: FX[2].home.name, away: FX[2].away.name, no: '003', all: true,
        row: { home: FX[2].home.name, away: FX[2].away.name, plays: { '胜平负': '负', '总进球': '3球' } }
      }
    ]
  });
  await wait(200);

  okA('不一致只标红不改值：值仍是第一遍读到的', async function () {
    assert.strictEqual(val(w, '[data-pk="002|比分"]'), '0:0', '复核值把第一遍覆盖了');
    var td = doc0.querySelector('[data-pk="002|比分"]').parentNode;
    assert.ok(/ct-diff/.test(td.className), '不一致应标浅红：' + td.className);
    assert.ok(doc0.querySelector('.cell-diff'), '缺少「≠」标记');
    assert.ok(/两遍不一致 1 格/.test(bodyText(w)), '提示里没报差异格数');
  });

  okA('第一遍漏读的整场被补进表格，并标明「第一遍漏读」', async function () {
    assert.strictEqual(doc0.querySelectorAll('#shot-rows tr').length, 3, '补录后应为 3 场');
    assert.strictEqual(val(w, '[data-pk="003|胜平负"]'), '客胜');
    assert.ok(/第一遍漏读/.test(bodyText(w)), '缺少「第一遍漏读」标注');
    assert.ok(/另有 1 场/.test(bodyText(w)), '提示里没报补录场次');
  });

  okA('人工改一格 → 浅蓝（第二次复核完成），保存后痕迹跟着行走', async function () {
    type(w, '[data-pk="002|比分"]', '1:1');
    var td = doc0.querySelector('[data-pk="002|比分"]').parentNode;
    assert.ok(/ct-rev/.test(td.className), '人工复核后应是浅蓝：' + td.className);
    assert.strictEqual(doc0.querySelectorAll('.cell-diff').length, 0, '复核后不该还留 ≠');
    /* 手改是草稿态，按「保存草稿」才落库 */
    click(w, '[data-shot-save]');
    var v = w.JX.shot.batches(TODAY)[0].rows.filter(function (r) { return String(r.no) === '002'; })[0];
    assert.ok(v && v.reviewed && v.reviewed['比分'], '复核痕迹没写进批次');
    assert.ok(!(v.verify && v.verify['比分']), '人工复核后不该再留着「两遍不一致」');
  });

  /* 复核失败：已出的结果不受影响 */
  var Q = await page();
  Q.w.JX.cloud = {
    recognize: function () { return Promise.resolve(JSON.parse(JSON.stringify(recog))); },
    canRecheck: function () { return true; },
    recheck: function () { return Promise.reject(new Error('网关超时')); },
    explain: function (e) { return '识读后端等模型超时：' + (e && e.message); }
  };
  await Q.w.JX.shotFeed(file);
  await wait(120);

  okA('复核失败不影响已出的结果（表格还在、可照常确认）', async function () {
    assert.strictEqual(Q.doc.querySelectorAll('#shot-rows tr').length, 2, '复核失败把结果也弄丢了');
    assert.ok(/自动校准没跑完/.test(bodyText(Q.w)), '缺少复核失败说明');
    assert.ok(!Q.doc.querySelector('[data-shot-confirm]').hasAttribute('disabled'), '确认按钮不该被禁用');
    assert.strictEqual(Q.w.JX.shot.batches(TODAY)[0].status, 'draft', '应仍是草稿');
  });

  /* 不勾「双读校准」：只跑第一遍 */
  var R = await page();
  var calls2 = [];
  R.w.JX.cloud = {
    recognize: function () { calls2.push('recognize'); return Promise.resolve(JSON.parse(JSON.stringify(recog))); },
    canRecheck: function () { return true; },
    recheck: function () { calls2.push('recheck'); return Promise.resolve({ slices: 1, diffs: [] }); },
    explain: function (e) { return 'err'; }
  };
  var cb = R.doc.getElementById('shot-verify');
  assert.ok(cb, '缺少「双读校准」开关');
  cb.checked = false;
  await R.w.JX.shotFeed(file);
  await wait(120);

  okA('取消勾选「双读校准」→ 只跑第一遍，不浪费第二次调用', async function () {
    assert.strictEqual(calls2.indexOf('recheck'), -1, '没勾选却仍跑了第二遍');
    assert.strictEqual(R.doc.querySelectorAll('#shot-rows tr').length, 2, '第一遍结果应正常显示');
    assert.ok(/浅黄＝待你复核/.test(bodyText(R.w)), '缺少底色说明');
  });
}

/* ==========================================================================
   C. 串关模拟页：唯一数据源
   ========================================================================== */
function simRows(tag) {
  return SHOT.rows.slice(0, 5).map(function (r, i) {
    var num = ('00' + (i + 1)).slice(-3);
    return {
      no: num, matchNum: num, matchId: 'sp' + num,
      league: r.league, time: '20:00',
      home: r.home, away: r.away,
      picks: tag === 'draft'
        ? { '胜平负': ['客胜'] }
        : { '胜平负': ['主胜', '平局'], '总进球': ['2球', '3球'] },
      matched: true, nameMatched: true, official: null, edited: false, note: ''
    };
  });
}
function batch(id, createdAt, status, rows) {
  return {
    id: id, createdAt: createdAt, confirmedAt: status === 'confirmed' ? createdAt : null,
    status: status, source: 'test', image: { name: id + '.png' }, device: 'dtest', rows: rows
  };
}
function simFixture(w) {
  var base = w.JX_DATA.matches && w.JX_DATA.matches[0];
  assert.ok(base, 'sim 页缺少官方赛程基线');
  return SHOT.rows.slice(0, 5).map(function (r, i) {
    var num = ('00' + (i + 1)).slice(-3);
    var m = JSON.parse(JSON.stringify(base));
    m.id = 'sp' + num;
    m.matchId = 'sp' + num;
    m.no = num;
    m.matchNum = num;
    m.day = 'today';
    m.businessDate = TODAY;
    m.kickoff = '20:00';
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
}

async function simPart() {
  console.log('串关模拟 · 唯一数据源:');

  /* --- 情形 1：当天只有草稿 → 硬门禁，不出任何组合 --- */
  var onlyDraft = {};
  onlyDraft[TODAY] = { active: 'bd', batches: [batch('bd', '2026-12-13T10:00:00Z', 'draft', simRows('draft'))] };
  var wd = loadPage('sim.html', { storage: { 'jx.shot.v2': JSON.stringify(onlyDraft) } });
  await wait(200);
  wd.JX.shot.__now = tsAt('09:00');   /* 夹具 20:00 开赛，把「现在」钉在上午，否则都算已开赛 */
  wd.JX_DATA.matches = simFixture(wd);
  wd.JX.rerender();
  await wait(300);
  click(wd, '[data-ssrc="shot"]');
  await wait(340);

  ok('只有草稿：不产出任何组合，只给去核准的入口', function () {
    var b = wd.document.getElementById('sim-body').innerHTML;
    assert.ok(b.indexOf('还是草稿') > -1, '缺少草稿拦截提示');
    assert.ok(!wd.document.querySelector('[data-simexport]'), '草稿不应产出任何组合');
    assert.ok(wd.document.querySelector('a[href*="inbox.html"]'), '缺少去核准的入口');
  });

  /* --- 情形 2：草稿（更新）+ 已确认（更旧）→ 只能用已确认那一份 --- */
  var mixed = {};
  mixed[TODAY] = {
    active: 'bd2',  /* 当前正在看的是草稿 */
    batches: [
      batch('bd2', '2026-12-13T12:00:00.000Z', 'draft', simRows('draft')),
      batch('bok', '2026-12-13T09:00:00.000Z', 'confirmed', simRows('ok'))
    ]
  };
  var w2 = loadPage('sim.html', { storage: { 'jx.shot.v2': JSON.stringify(mixed) } });
  await wait(200);
  w2.JX.shot.__now = tsAt('09:00');
  w2.JX_DATA.matches = simFixture(w2);
  w2.JX.rerender();
  await wait(300);
  click(w2, '[data-ssrc="shot"]');
  await wait(340);

  ok('已确认后可选作数据源并产出组合', function () {
    var b = w2.document.getElementById('sim-body').innerHTML;
    assert.ok(b.indexOf('数据源 截图清单') > -1, '缺少数据源标注');
    assert.ok(b.indexOf('模拟结果') > -1, '未产出模拟结果');
  });

  ok('腿池只取「已确认」的批次（当前查看的草稿不参与）', function () {
    var b = w2.document.getElementById('sim-body').innerHTML;
    assert.ok(b.indexOf('主胜、平局') > -1, '未取到已确认批次的复式腿');
    assert.strictEqual(b.indexOf('客胜'), -1, '草稿批次的值混进了腿池');
  });

  ok('依据列标明来自截图清单', function () {
    assert.ok(w2.document.getElementById('sim-body').innerHTML.indexOf('截图清单依据') > -1, '缺少截图清单依据标签');
  });

  ok('已开赛的场次不进串关腿池', function () {
    w2.JX.shot.__now = tsAt('21:00');     /* 夹具 20:00 开赛，此时全部已开赛 */
    click(w2, '[data-ssrc="official"]');
    click(w2, '[data-ssrc="shot"]');
    var b = w2.document.getElementById('sim-body').innerHTML;
    assert.strictEqual(b.indexOf('主胜、平局'), -1, '已开赛的场次不该出现在腿池');
    assert.strictEqual(b.indexOf('截图清单依据'), -1, '已开赛的场次不该产出截图依据的组合');
  });

  ok('切回官方推荐可用', function () {
    click(w2, '[data-ssrc="official"]');
    assert.strictEqual(w2.document.getElementById('sim-body').innerHTML.indexOf('截图清单依据'), -1,
      '切回官方后仍标截图依据');
  });
}

(async function () {
  await inboxPart();
  await autoCalPart();
  await twoStagePart();
  await simPart();
  console.log('\n' + (errors.length ? '✗ 失败 ' + errors.length + ':' : '✓ 全部通过 ' + pass + ' 项'));
  errors.forEach(function (e) { console.log('  -', e); });
  process.exit(errors.length ? 1 : 0);
})().catch(function (e) {
  console.log('✗ 测试脚本异常：' + (e && e.stack || e));
  process.exit(1);
});
