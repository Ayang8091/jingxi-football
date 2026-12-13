#!/usr/bin/env node
/* 临时验证：cloud.js 在「非应用域名」下走 /api/llm/* 的整条链路（需要本机 node server.js 在 8788） */
'use strict';
var fs = require('fs');
var path = require('path');
var JSDOM = require('jsdom').JSDOM;
var ROOT = path.join(__dirname, '..');

(async function () {
  var dom = new JSDOM('<!doctype html><html><body></body></html>', {
    runScripts: 'outside-only', url: 'http://127.0.0.1:8788/inbox.html', pretendToBeVisual: true
  });
  var w = dom.window;
  w.fetch = function (u, o) { return fetch(u, o); };          // 用 Node 的真实 fetch
  w.TextDecoder = TextDecoder;
  var code = fs.readFileSync(path.join(ROOT, 'assets/js/cloud.js'), 'utf8');
  w.eval(code);

  console.log('viaProxy =', w.JX.cloud.viaProxy(), ' proxy =', w.JX.cloud.proxy);
  var models = await w.JX.cloud.ready();
  console.log('模型数 =', models.length, models.slice(0, 4).map(function (m) { return m.id; }).join(','));

  var text = await w.JX.cloud._complete({
    model: 'auto',
    messages: [
      { role: 'system', content: '只输出 JSON，不要任何解释' },
      { role: 'user', content: '输出 {"ok":1,"via":"proxy"}' }
    ],
    stream: true, temperature: 0.1
  });
  console.log('SSE 拼回内容 =', JSON.stringify(text));
  console.log(/ok/.test(text) ? '✓ 走通了后端透传' : '✗ 没拿到内容');
  process.exit(0);
})().catch(function (e) {
  console.log('✗ ' + (e && e.message || e), e && e.code ? '(' + e.code + ')' : '');
  process.exit(1);
});
