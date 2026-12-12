#!/usr/bin/env node
'use strict';
/*
 * 截图数据池 · OCR 编排器
 * ---------------------------------------------------------------------------
 * 扫描 api/inbox/uploads/ 下的图片，调用 inbox_ocr.py（本地 Vision OCR），
 * 从识别文本中抽取赛事编号 / 队名 / 预测方向 / 赛果比分，生成结构化记录：
 *   api/inbox/recognized/<id>.json   单张识别结果（含原始 OCR 行 + 置信度）
 *   api/inbox/manifest.json          数据池总账（状态/复核/归档）
 *
 * 与官方实时数据、昨日复盘（accuracy/sim-review/snapshot）完全隔离。
 *
 * 置信度与复核规则：
 *   - uncertainRatio > 0.25 或 未抽到赛事编号 → needsReview=true（低置信度）
 *   - OCR 失败 → status=failed，保留错误
 *   - 识别成功需人工在 inbox.html 复核确认后，才由 inbox-analyze.js 归档并纳入统计
 *
 * 用法：
 *   node tools/inbox-ocr.js                 # 处理所有待识别图片
 *   node tools/inbox-ocr.js --file xxx.png  # 只处理指定图片
 */
var fs = require('fs');
var path = require('path');
var cp = require('child_process');

var ROOT = path.join(__dirname, '..');
var INBOX = path.join(ROOT, 'api', 'inbox');
var UPLOADS = path.join(INBOX, 'uploads');
var RECOG = path.join(INBOX, 'recognized');
var MANIFEST = path.join(INBOX, 'manifest.json');
var OCR_PY = path.join(__dirname, 'inbox_ocr.py');

function ensureDirs() {
  ['uploads', 'recognized', 'archive', 'review'].forEach(function (d) {
    var p = path.join(INBOX, d);
    if (!fs.existsSync(p)) fs.mkdirSync(p);
  });
}
function readManifest() {
  try { return JSON.parse(fs.readFileSync(MANIFEST, 'utf8')); }
  catch (e) { return { version: 1, updatedAt: '', items: [] }; }
}
function writeManifest(m) {
  m.updatedAt = new Date().toISOString();
  fs.writeFileSync(MANIFEST, JSON.stringify(m, null, 2), 'utf8');
}
function safeId(name) {
  return path.basename(name).replace(/\.[^.]+$/, '').replace(/[^a-zA-Z0-9_-]/g, '_');
}

/* ---------------- 抽取规则（通用正则，保守；抽不到就交人工复核） -------------- */
var RE_NUM = /(周[一二三四五六日]\d{2,3}|星期[一二三四五六日]\d{2,3}|[一二三四五六日]\d{2,3}|编号[:：]?\s*\d{2,4})/;
var RE_VS = /(.{1,12}?)\s*(?:VS|vs|Vs|对阵|:|-|—)\s*(.{1,12}?)(?:\s|$)/;
var RE_SCORE = /(\d{1,2})\s*[:：]\s*(\d{1,2})/;
var RE_PRED = /(预测|推荐)[:：]?\s*([主胜平负客胜]{1,4}|胜|平|负|主胜|客胜|让胜|让负|大球|小球|[0-9]球)/;

function extract(lines, fullText) {
  var text = fullText || lines.map(function (l) { return l.text; }).join('\n');
  var out = { number: '', home: '', away: '', league: '', prediction: '', score: '', sp: [] };
  var m;
  /* 赛事编号 */
  if ((m = text.match(RE_NUM))) out.number = m[1];
  /* 对阵：优先找含 VS 的行 */
  for (var i = 0; i < lines.length; i++) {
    var ln = lines[i].text || '';
    var vm = ln.match(RE_VS);
    if (vm && vm[1].trim() && vm[2].trim()) {
      out.home = vm[1].trim(); out.away = vm[2].trim(); break;
    }
  }
  /* 比分（取第一个 x:y） */
  if ((m = fullText.match(RE_SCORE))) out.score = m[1] + ':' + m[2];
  /* 预测方向 */
  if ((m = fullText.match(RE_PRED))) out.prediction = m[2];
  /* SP：抓取形如 1.85 / 3.20 / 2.45 的赔率 */
  var odds = fullText.match(/\b\d\.\d{2}\b/g) || [];
  out.sp = odds.slice(0, 12);
  /* 联赛：包含"超/甲/杯/联"的短词 */
  var lm = fullText.match(/(英超|西甲|德甲|意甲|法甲|中超|欧冠|英冠|澳超|日职|韩K|解放者杯|足总杯|联赛杯|\S{2,6}甲|\S{2,6}超)/);
  if (lm) out.league = lm[1];
  return out;
}

function ocrOne(file) {
  var abs = path.resolve(file);
  var res = cp.spawnSync('python3', [OCR_PY, abs], {
    encoding: 'utf8', timeout: 60000, maxBuffer: 16 * 1024 * 1024,
    env: Object.assign({}, process.env)
  });
  if (res.error || res.status !== 0) {
    throw new Error((res.stderr || '').slice(0, 300) || ('OCR 进程退出 ' + res.status));
  }
  return JSON.parse(res.stdout);
}

function processFile(file, manifest) {
  var name = path.basename(file);
  var id = safeId(name) + '_' + Date.now().toString(36);
  var item = {
    id: id, file: name, addedAt: new Date().toISOString(),
    status: 'recognized', needsReview: false, reviewReason: '',
    sourceSite: '', number: '', home: '', away: '', league: '',
    prediction: '', score: '', sp: [],
    confidence: null, uncertainRatio: null, ocr: null, error: ''
  };
  try {
    var ocr = ocrOne(file);
    if (!ocr.ok) throw new Error(ocr.error || 'OCR 返回失败');
    item.ocr = {
      engine: ocr.engine, lineCount: ocr.lineCount,
      uncertainCount: ocr.uncertainCount, uncertainRatio: ocr.uncertainRatio,
      lines: (ocr.lines || []).map(function (l) {
        return { text: l.text, confidence: l.confidence, alternatives: l.alternatives || [], box: l.box };
      }),
      rawText: ocr.text || ''
    };
    item.confidence = ocr.averageConfidence === undefined ? null : ocr.averageConfidence;
    item.uncertainRatio = ocr.uncertainRatio;
    var ex = extract(ocr.lines || [], ocr.text || '');
    Object.keys(ex).forEach(function (k) { item[k] = ex[k]; });
    /* 来源网站：从文件名猜测（upload_网易红彩_xxx.png） */
    var sm = name.match(/(?:upload_|截图_)?([^_]+)_/);
    if (sm) item.sourceSite = sm[1];
    /* 低置信度 / 抽取不足 → 需复核 */
    var reasons = [];
    if (item.uncertainRatio !== null && item.uncertainRatio > 0.25) reasons.push('OCR不确定行占比' + (item.uncertainRatio * 100).toFixed(0) + '%');
    if (!item.number) reasons.push('未抽到赛事编号');
    if (!item.home || !item.away) reasons.push('未抽到对阵双方');
    if (reasons.length) {
      item.needsReview = true;
      item.reviewReason = reasons.join('；');
      item.status = 'review';
    }
  } catch (e) {
    item.status = 'failed';
    item.needsReview = true;
    item.reviewReason = '识别失败';
    item.error = e.message;
  }
  /* 写识别结果文件 */
  fs.writeFileSync(path.join(RECOG, id + '.json'), JSON.stringify(item, null, 2), 'utf8');
  var idx = manifest.items.findIndex(function (x) { return x.file === name; });
  if (idx > -1) manifest.items[idx] = item; else manifest.items.push(item);
  return item;
}

(function () {
  ensureDirs();
  var manifest = readManifest();
  var fi = process.argv.indexOf('--file');
  var files = [];
  if (fi > -1 && process.argv[fi + 1]) {
    files = [process.argv[fi + 1]];
  } else {
    files = fs.readdirSync(UPLOADS).filter(function (f) { return /\.(png|jpe?g|webp|bmp|tiff?)$/i.test(f); })
      .map(function (f) { return path.join(UPLOADS, f); });
  }
  if (!files.length) { console.log('数据池无待识别图片'); return; }
  console.log('待识别', files.length, '张');
  files.forEach(function (f) {
    var item = processFile(f, manifest);
    console.log('  ' + item.file + ' → ' + item.status +
      (item.needsReview ? '（需复核：' + item.reviewReason + '）' : '') +
      '  编号=' + (item.number || '-') + ' ' + (item.home || '?') + 'vs' + (item.away || '?'));
  });
  writeManifest(manifest);
  console.log('\n完成。识别结果见 api/inbox/recognized/，总账 api/inbox/manifest.json');
})();
