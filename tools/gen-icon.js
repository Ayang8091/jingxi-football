#!/usr/bin/env node
/* 生成竞析图标（纯 JS 写 PNG，不依赖任何图形库）
   设计：深蓝圆角底 + 橙色上扬折线 + 白色终点圆点，缩到 48px 仍认得出。
   输出：android/app/src/main/res 下各密度 ic_launcher.png，以及网页 PWA 图标 */
'use strict';
var fs = require('fs');
var path = require('path');
var zlib = require('zlib');

var ROOT = path.join(__dirname, '..');
var S = 1024;            // 超采样画布，最后缩到目标尺寸
var SS = 2;              // 先画 2 倍再降采样做抗锯齿

function clamp01(x) { return x < 0 ? 0 : (x > 1 ? 1 : x); }

/* 圆角矩形 SDF：返回 0..1 覆盖度 */
function roundRect(x, y, w, h, r) {
  var dx = Math.abs(x - w / 2) - (w / 2 - r);
  var dy = Math.abs(y - h / 2) - (h / 2 - r);
  var ax = Math.max(dx, 0), ay = Math.max(dy, 0);
  var d = Math.sqrt(ax * ax + ay * ay) + Math.min(Math.max(dx, dy), 0) - r;
  return d <= 0 ? 1 : 0;
}

function segDist(px, py, ax, ay, bx, by) {
  var vx = bx - ax, vy = by - ay;
  var wx = px - ax, wy = py - ay;
  var t = (vx * wx + vy * wy) / (vx * vx + vy * vy || 1);
  t = clamp01(t);
  var qx = ax + vx * t, qy = ay + vy * t;
  return Math.sqrt((px - qx) * (px - qx) + (py - qy) * (py - qy));
}

function render(size) {
  var W = size, H = size;
  var buf = Buffer.alloc(W * H * 4);
  var N = S;
  var acc = new Float32Array(N * N * 4);
  var R = N * 0.225;

  var pts = [[0.24, 0.71], [0.41, 0.47], [0.56, 0.615], [0.775, 0.285]];
  var lw = N * 0.082;

  for (var y = 0; y < N; y++) {
    for (var x = 0; x < N; x++) {
      var i = (y * N + x) * 4;
      var inside = roundRect(x, y, N, N, R);
      if (!inside) { acc[i + 3] = 0; continue; }
      /* 底：左上深蓝 → 右下更深，斜向渐变 */
      var t = (x / N * 0.55 + y / N * 0.45);
      var r = 0x10 + (0x0a - 0x10) * t;
      var g = 0x22 + (0x14 - 0x22) * t;
      var b = 0x39 + (0x26 - 0x39) * t;
      /* 折线 */
      var dmin = 1e9;
      for (var k = 0; k < pts.length - 1; k++) {
        var d = segDist(x, y, pts[k][0] * N, pts[k][1] * N, pts[k + 1][0] * N, pts[k + 1][1] * N);
        if (d < dmin) dmin = d;
      }
      var lineA = dmin <= lw / 2 ? 1 : 0;
      if (lineA) {
        var lg = (y / N);
        r = 0xf2 + (0xe0 - 0xf2) * lg;
        g = 0xc4 + (0x8f - 0xc4) * lg;
        b = 0x6a + (0x3d - 0x6a) * lg;
      }
      /* 终点白点 */
      var dx = x - pts[3][0] * N, dy = y - pts[3][1] * N;
      if (Math.sqrt(dx * dx + dy * dy) <= N * 0.052) { r = 0xff; g = 0xff; b = 0xff; }
      acc[i] = r; acc[i + 1] = g; acc[i + 2] = b; acc[i + 3] = 255;
    }
  }

  /* 降采样到目标尺寸（盒式滤波，顺带抗锯齿） */
  var f = N / W;
  for (var oy = 0; oy < H; oy++) {
    for (var ox = 0; ox < W; ox++) {
      var sr = 0, sg = 0, sb = 0, sa = 0, n = 0;
      for (var sy = 0; sy < f; sy++) {
        for (var sx = 0; sx < f; sx++) {
          var si = (((oy * f + sy) | 0) * N + ((ox * f + sx) | 0)) * 4;
          var a = acc[si + 3] / 255;
          sr += acc[si] * a; sg += acc[si + 1] * a; sb += acc[si + 2] * a; sa += a; n++;
        }
      }
      var oi = (oy * W + ox) * 4;
      if (sa > 0) {
        buf[oi] = Math.round(sr / sa); buf[oi + 1] = Math.round(sg / sa); buf[oi + 2] = Math.round(sb / sa);
      }
      buf[oi + 3] = Math.round(sa / n * 255);
    }
  }
  return encodePNG(W, H, buf);
}

/* 最小 PNG 编码器（RGBA8，无滤波） */
function encodePNG(w, h, rgba) {
  var raw = Buffer.alloc((w * 4 + 1) * h);
  for (var y = 0; y < h; y++) {
    raw[y * (w * 4 + 1)] = 0;
    rgba.copy(raw, y * (w * 4 + 1) + 1, y * w * 4, (y + 1) * w * 4);
  }
  var idat = zlib.deflateSync(raw, { level: 9 });
  function chunk(type, data) {
    var len = Buffer.alloc(4); len.writeUInt32BE(data.length, 0);
    var t = Buffer.from(type, 'ascii');
    var crcTable = encodePNG._t || (encodePNG._t = (function () {
      var t = new Int32Array(256);
      for (var n = 0; n < 256; n++) { var c = n; for (var k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c; }
      return t;
    })());
    var crc = -1;
    Buffer.concat([t, data]).forEach(function (b) { crc = crcTable[(crc ^ b) & 0xff] ^ (crc >>> 8); });
    var c = Buffer.alloc(4); c.writeUInt32BE((crc ^ -1) >>> 0, 0);
    return Buffer.concat([len, t, data, c]);
  }
  var ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8; ihdr[9] = 6; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr), chunk('IDAT', idat), chunk('IEND', Buffer.alloc(0))
  ]);
}

/* ------------------------------------------------------------------ 输出 */
var android = [
  ['mipmap-mdpi', 48], ['mipmap-hdpi', 72], ['mipmap-xhdpi', 96],
  ['mipmap-xxhdpi', 144], ['mipmap-xxxhdpi', 192]
];
var web = [
  ['assets/icon-48.png', 48], ['assets/icon-180.png', 180],
  ['assets/icon-192.png', 192], ['assets/icon-512.png', 512]
];

var cache = {};
function png(size) { if (!cache[size]) cache[size] = render(size); return cache[size]; }

android.forEach(function (it) {
  var dir = path.join(ROOT, 'android/app/src/main/res', it[0]);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'ic_launcher.png'), png(it[1]));
  console.log('  ✓', it[0] + '/ic_launcher.png', it[1] + 'px');
});
web.forEach(function (it) {
  var f = path.join(ROOT, it[0]);
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, png(it[1]));
  console.log('  ✓', it[0], it[1] + 'px');
});
console.log('图标生成完毕');
