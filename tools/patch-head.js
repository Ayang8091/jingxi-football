#!/usr/bin/env node
/* 给所有页面补上「装到手机桌面」与 App 化所需的头部标签（可重复执行，不会重复插入） */
'use strict';
var fs = require('fs');
var path = require('path');
var ROOT = path.join(__dirname, '..');

var PAGES = fs.readdirSync(ROOT).filter(function (f) { return /\.html$/.test(f); });
var BLOCK = [
  '<meta name="theme-color" content="#0b1220">',
  '<meta name="color-scheme" content="dark light">',
  '<meta name="mobile-web-app-capable" content="yes">',
  '<meta name="apple-mobile-web-app-capable" content="yes">',
  '<meta name="apple-mobile-web-app-status-bar-style" content="black-translucent">',
  '<meta name="apple-mobile-web-app-title" content="竞析">',
  '<meta name="format-detection" content="telephone=no">',
  '<link rel="manifest" href="manifest.webmanifest">',
  '<link rel="apple-touch-icon" sizes="180x180" href="assets/icon-180.png">',
  '<link rel="icon" type="image/png" sizes="48x48" href="assets/icon-48.png">'
].join('\n');

var changed = 0;
PAGES.forEach(function (f) {
  var p = path.join(ROOT, f);
  var html = fs.readFileSync(p, 'utf8');
  if (html.indexOf('manifest.webmanifest') > -1) return;       // 已处理过
  var idx = html.indexOf('<meta name="viewport"');
  if (idx < 0) { console.log('  - 跳过（无 viewport）：' + f); return; }
  var lineEnd = html.indexOf('>', idx) + 1;
  var out = html.slice(0, lineEnd) + '\n' + BLOCK + html.slice(lineEnd);
  fs.writeFileSync(p, out);
  changed++;
  console.log('  ✓ ' + f);
});
console.log('共更新 ' + changed + ' 个页面');
