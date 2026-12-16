/* ==========================================================================
   数据源取数链测试（App 实时数据）
   --------------------------------------------------------------------------
   覆盖三件事：
     ① 第一方实时中继 api/live.json 必须排在第一位（手机上官方直连/公共中继常不通）
     ② 中继挂了要能退回官方直连，仍算实时数据
     ③ 全挂了才退内置快照，并明确告诉用户是快照不是实时
   ========================================================================== */
'use strict';
var assert = require('assert');
var fs = require('fs');
var path = require('path');
var ROOT = path.join(__dirname, '..');
var JSDOM = require('jsdom').JSDOM;

var pass = 0, errors = [];
function ok(name, fn) {
  try { fn(); console.log('  ✓', name); pass++; }
  catch (e) { errors.push(name + ' — ' + e.message); console.log('  ✗', name, '—', e.message); }
}
function read(rel) { return fs.readFileSync(path.join(ROOT, rel), 'utf8'); }
function response(j) {
  return Promise.resolve({
    ok: true, status: 200,
    json: function () { return Promise.resolve(j); },
    text: function () { return Promise.resolve(JSON.stringify(j)); }
  });
}
function official() {
  return {
    success: true,
    value: {
      lastUpdateTime: '2026-12-16 14:41:13',
      matchInfoList: [{
        matchDate: '2026-12-16',
        subMatchList: [{
          matchNum: '001', matchNumDate: '12-16', matchDate: '2026-12-16', matchTime: '20:00',
          leagueAbbName: '联赛', homeTeamAbbName: '主队', awayTeamAbbName: '客队',
          had: { h: '2.10', d: '3.20', a: '3.60' },
          hhad: { h: '1.90', d: '3.40', a: '3.90', goalLine: '-1' },
          ttg: { s0: '9', s1: '5', s2: '3.6', s3: '3.8', s4: '5', s5: '8', s6: '12', s7: '20' }
        }]
      }]
    }
  };
}
function snapshot() {
  var j = official();
  return { fetchedAt: '2026-12-16 11:02:47', remoteUpdate: j.value.lastUpdateTime, payload: j };
}

/* 每个用例都重新 eval 一遍，state / localStorage 互不污染 */
function make(mode) {
  var dom = new JSDOM('<!doctype html><html><body><div id="sb-txt"></div></body></html>',
    { url: 'https://jingxi.demo/', runScripts: 'outside-only' });
  var w = dom.window;
  w.eval(read('assets/js/core.js'));
  w.JX_DATA = { matches: [], meta: {}, model: { params: { evThreshold: 0.02 } } };
  w.__calls = [];
  w.fetch = function (url) {
    var u = String(url);
    w.__calls.push(u);
    if (u.indexOf('api/live.json') > -1) {
      return mode === 'relay-ok' ? response(official()) : Promise.reject(new Error('relay unreachable'));
    }
    if (u.indexOf('webapi.sporttery.cn') > -1) {
      return mode === 'all-fail' ? Promise.reject(new Error('dns fail')) : response(official());
    }
    if (/api\.(allorigins|codetabs|cors)/.test(u) || u.indexOf('raw?url=') > -1 || u.indexOf('quest=') > -1) {
      return Promise.reject(new Error('proxy blocked'));
    }
    if (u.indexOf('api/snapshot.json') > -1) return response(snapshot());
    return Promise.reject(new Error('unknown url ' + u));
  };
  w.eval(read('assets/js/datasource.js'));
  return w;
}

(async function () {
  console.log('数据源 · 第一方实时中继:');

  var a = make('relay-ok');
  var ra = await a.JX.DS.refresh();
  ok('中继排第一：先请求 api/live.json，成功就不再碰外部接口', function () {
    assert.ok(a.__calls[0].indexOf('api/live.json') > -1, '第一请求不是中继：' + a.__calls[0]);
    assert.strictEqual(a.__calls.filter(function (u) { return u.indexOf('webapi.sporttery.cn') > -1; }).length, 0,
      '中继成功却还去打了官方接口');
    assert.strictEqual(ra.ok, true, '中继成功应判为实时');
  });
  ok('状态条能看出走的是「云端实时中继」', function () {
    var st = a.JX.DS.state();
    assert.strictEqual(st.mode, 'live');
    assert.strictEqual(st.channel, '云端实时中继');
    assert.strictEqual(st.remoteUpdate, '2026-12-16 14:41:13');
  });

  var b = make('relay-fail');
  var rb = await b.JX.DS.refresh();
  ok('中继不通 → 自动退回官方直连，仍是实时数据', function () {
    assert.strictEqual(rb.ok, true, '应退回官方直连');
    assert.strictEqual(b.JX.DS.state().channel, '官方接口直连');
    assert.ok(b.__calls.some(function (u) { return u.indexOf('api/live.json') > -1; }), '没试过中继');
    assert.ok(b.__calls.some(function (u) { return u.indexOf('webapi.sporttery.cn') > -1; }), '没试官方直连');
  });

  var c = make('all-fail');
  var rc = await c.JX.DS.refresh();
  ok('所有实时通道都不通 → 才退内置快照，并明说是快照', function () {
    assert.strictEqual(rc.ok, false);
    assert.ok(/内置.*快照/.test(rc.reason), '提示没说是快照：' + rc.reason);
    assert.ok(/11:02:47/.test(rc.reason), '提示没带快照时间：' + rc.reason);
    assert.strictEqual(c.JX.DS.state().mode, 'live', '快照也是真实官方数据，不该落回演示态');
  });

  console.log('\n' + (errors.length ? '✗ 失败 ' + errors.length + ':' : '✓ 全部通过 ' + pass + ' 项'));
  errors.forEach(function (e) { console.log('  -', e); });
  process.exit(errors.length ? 1 : 0);
})().catch(function (e) {
  console.log('✗ 测试脚本异常：' + (e && e.stack || e));
  process.exit(1);
});
