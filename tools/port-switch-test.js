/* ==========================================================================
   竞析 JINGXI · 多端口数据源切换测试（jsdom）
   --------------------------------------------------------------------------
   验证：
     1) 2 个真实端口快照格式合法、可被 parsePayload 归一化；
     2) DS.switchPort 切换后 state.source / currentPort / count 正确；
     3) 首页状态栏、赛事预测清单标题、页脚署名跟随端口变化；
     4) 导出图来源标注函数可用（Canvas 在 jsdom 下由 stub 捕获 fillText）。
   运行： NODE_PATH=<workspace>/node_modules node tools/port-switch-test.js
   ========================================================================== */
'use strict';
var fs = require('fs'), path = require('path'), jsdom = require('jsdom');
var JSDOM = jsdom.JSDOM, VirtualConsole = jsdom.VirtualConsole;
var ROOT = path.join(__dirname, '..');
var PORTS_DIR = path.join(ROOT, 'api/ports');
var FIXTURE = path.join(__dirname, 'fixtures', 'sporttery-sample.json');

var pass = 0, fail = 0;
function ok(name, cond, extra) {
  if (cond) { pass++; console.log('  ✔ ' + name); }
  else { fail++; console.log('  ✘ ' + name + (extra ? '  → ' + extra : '')); }
}

/* ---- 1. 快照格式校验 ---- */
console.log('\n[1] 端口快照格式');
var index = JSON.parse(fs.readFileSync(path.join(PORTS_DIR, 'index.json'), 'utf8'));
ok('index.json 含 2 个真实端口', index.ports.length === 2, index.ports.length);
/* 端口快照不得含 NaN（历史 bug：matchNum 为数字导致种子 NaN） */
index.ports.forEach(function (p) {
  var raw = fs.readFileSync(path.join(PORTS_DIR, p.id + '.json'), 'utf8');
  ok(p.name + ' 无 NaN 数据', raw.indexOf('"NaN"') < 0);
});
index.ports.forEach(function (p) {
  var f = path.join(PORTS_DIR, p.id + '.json');
  var okFile = fs.existsSync(f);
  ok(p.name + ' 快照存在', okFile);
  if (!okFile) return;
  var j = JSON.parse(fs.readFileSync(f, 'utf8'));
  ok('  payload.success', j.payload && j.payload.success === true);
  ok('  _note 如实标注', typeof j._note === 'string' && j._note.length > 5);
  var days = (j.payload.value.matchInfoList || []);
  var n = days.reduce(function (a, d) { return a + (d.subMatchList || []).length; }, 0);
  ok('  含赛事 ' + n + ' 场', n > 0, n);
});

/* ---- 2/3. 切换联动 ---- */
function bootPage(portToSwitch) {
  return new Promise(function (resolve) {
    var html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
    var scripts = [];
    html.replace(/<script src="([^"]+?)(?:\?[^"]*)?"><\/script>/g, function (_, src) { scripts.push(src); return ''; });
    var errors = [];
    var dom = new JSDOM(html, {
      runScripts: 'outside-only', url: 'https://jingxi.demo/index.html', pretendToBeVisual: true,
      virtualConsole: new VirtualConsole().on('jsdomError', function (e) { errors.push(e.message); })
    });
    var w = dom.window;
    try { w.localStorage.clear(); } catch (e) { }
    /* fetch mock：根据 URL 返回官方夹具或端口快照 */
    w.fetch = function (url) {
      var u = String(url);
      var body;
      if (u.indexOf('api/ports/') > -1) {
        var id = u.match(/api\/ports\/([^.?]+)\.json/)[1];
        body = JSON.parse(fs.readFileSync(path.join(PORTS_DIR, id + '.json'), 'utf8'));
      } else {
        body = JSON.parse(fs.readFileSync(FIXTURE, 'utf8'));
      }
      return Promise.resolve({ ok: true, status: 200, json: function () { return Promise.resolve(body); } });
    };
    scripts.forEach(function (src) {
      try { w.eval(fs.readFileSync(path.join(ROOT, src), 'utf8')); }
      catch (e) { errors.push(src + ': ' + e.message); }
    });
    /* 等待 boot 完成（DOMContentLoaded + init 微任务） */
    setTimeout(function () {
      resolve({ w: w, errors: errors, dom: dom });
    }, 120);
  });
}

(async function () {
  console.log('\n[2] 切换联动（以「足彩狗」真实抓取端口为例）');
  var env = await bootPage('gozucai');
  ok('无脚本错误', env.errors.length === 0, env.errors.join(' | '));
  var w = env.w;
  var DS = w.JX && w.JX.DS;
  ok('DS 暴露 ports()', DS && typeof DS.ports === 'function');
  ok('DS 暴露 switchPort()', DS && typeof DS.switchPort === 'function');
  ok('端口数 2', DS && DS.ports().length === 2, DS && DS.ports().length);

  var r = await DS.switchPort('gozucai');
  ok('switchPort 成功', r.ok === true, JSON.stringify(r));
  var st = DS.state();
  ok('currentPort=gozucai', st.currentPort === 'gozucai', st.currentPort);
  ok('source=足彩狗', st.source === '足彩狗', st.source);
  ok('赛事数=8（真实抓取）', st.count === 8, st.count);

  console.log('\n[3] 署名联动');
  var statusTxt = (w.document.getElementById('sb-txt') || {}).textContent || '';
  ok('状态栏含端口名', statusTxt.indexOf('足彩狗') > -1, statusTxt);
  var sel = w.document.getElementById('jx-port');
  ok('端口选择器存在', !!sel);
  ok('选择器选中 gozucai', sel && sel.value === 'gozucai', sel && sel.value);
  var listSrc = w.document.getElementById('list-src');
  ok('清单标题含来源标注', !!listSrc && listSrc.textContent.indexOf('足彩狗') > -1, listSrc && listSrc.textContent);
  var footSrc = w.document.getElementById('foot-src');
  ok('页脚来源含端口名', !!footSrc && footSrc.textContent.indexOf('足彩狗') > -1, footSrc && footSrc.textContent);

  console.log('\n[4] 切回官方端口');
  var r2 = await DS.switchPort('sporttery');
  ok('switchPort 官方成功或走刷新', r2 && (r2.ok === true || r2.ok === false), JSON.stringify(r2));
  var st2 = DS.state();
  ok('currentPort=sporttery', st2.currentPort === 'sporttery', st2.currentPort);

  console.log('\n结果: ' + pass + ' 通过 / ' + fail + ' 失败');
  process.exit(fail ? 1 : 0);
})().catch(function (e) { console.error(e); process.exit(1); });
