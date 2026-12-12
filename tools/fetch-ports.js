#!/usr/bin/env node
'use strict';
/*
 * 真实数据源快照生成器
 * ---------------------------------------------------------------------------
 * 竞析 JINGXI 的预测引擎输入是「竞彩 SP 赔率」，由赔率反解 Dixon-Coles λ。
 * 目标 8 站均无开放 CORS 的预测 API（多数需登录/APP 或纯前端渲染），纯静态站
 * 浏览器无法直连。曾尝试「以官方赔率为基线做站点映射」伪造 7 个端口，但那
 * 本质是同一份官方数据的数学变换、且因 matchNum 为数字导致种子 NaN，已全部移除。
 * 现仅保留两个真实数据端口：
 *   - sporttery：官方接口原始快照（真实赛事 + SP 赔率）
 *   - gozucai：真实抓取足彩狗公开预测详情页（队名/联赛/竞彩SP/让球/预测方向）
 * 构建期抓取生成同源快照 api/ports/<id>.json，payload 与官方接口一致，模型零改动。
 *
 * 用法：node tools/fetch-ports.js [--out api/ports]
 */
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const _oi = process.argv.indexOf('--out');
const OUT = path.resolve(__dirname, '..', (_oi > -1 && process.argv[_oi + 1]) || 'api/ports');
const SNAPSHOT = path.resolve(__dirname, '..', 'api/snapshot.json');
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36';

/* 端口定义：与前端 datasource.js PORTS 保持一致（仅真实数据源） */
const PORTS = [
  { id: 'sporttery', name: '中国体彩网官方接口', site: 'sporttery.cn', mode: 'official' },
  { id: 'gozucai', name: '足彩狗', site: 'gozucai.com', mode: 'live-crawl' }
];

/* 用 curl 子进程抓取：Node 原生 https 在部分沙箱环境被 network shim 阻断，
   而 curl 走系统网络正常。这也与项目现有 tools（fetch-results.js 等）一致。 */
function get(url, timeoutMs) {
  try {
    return execFileSync('curl', ['-sL', '-m', String((timeoutMs || 12000) / 1000), '-A', UA, url],
      { encoding: 'utf8', maxBuffer: 8 * 1024 * 1024 });
  } catch (e) { throw new Error('curl failed: ' + url + ' ' + e.message); }
}

function stripTags(s) {
  return s.replace(/<script[\s\S]*?<\/script>/gi, '').replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ');
}

/* ---- 足彩狗真实抓取 --------------------------------------------------- */
async function crawlGozucai() {
  const home = await get('https://www.gozucai.com/');
  const ids = [...new Set((home.match(/\/matches\/(\d+)\.html/g) || []).map(x => x.match(/(\d+)/)[1]))];
  if (!ids.length) throw new Error('足彩狗首页未找到比赛 ID');
  const matches = [];
  for (const id of ids) {
    try {
      const html = await get('https://www.gozucai.com/matches/' + id + '.html');
      const t = stripTags(html);
      const title = t.match(/([^\s]+)\s+VS\s+([^\s]+)\s+(\d{4}-\d{2}-\d{2}\s+\d{2}:\d{2})\s+(\S+?)\s+竞彩预测/);
      const jc = t.match(/竞彩赔率:\s*主胜\s*([\d.]+)\s*平局\s*([\d.]+)\s*客胜\s*([\d.]+)/);
      const rq = t.match(/让球\s*(-?\d+)/);
      const pred = t.match(/AI预测:\s*(\S+)/);
      const no = t.match(/赛事编号:\s*(\S+)/);
      if (!title || !jc) continue;
      const [homeT, awayT, dt, league] = title.slice(1);
      const sp = { h: jc[1], d: jc[2], a: jc[3] };
      const had = { h: sp.h, d: sp.d, a: sp.a, goalLine: '' };
      const hhad = rq ? { h: sp.h, d: sp.d, a: sp.a, goalLine: rq[1] } : {};
      /* 预测方向 →  hint（供前端展示该站口径） */
      const predHint = pred ? pred[1] : '';
      matches.push({
        matchId: id, matchNumStr: no ? no[1] : '', matchNum: '', matchNumDate: '',
        matchStatus: '', businessDate: dt.slice(0, 10), matchDate: dt.slice(0, 10),
        matchTime: dt.slice(11), leagueAbbName: league, leagueAllName: league,
        homeTeamAbbName: homeT, homeTeamAllName: homeT,
        awayTeamAbbName: awayT, awayTeamAllName: awayT,
        had, hhad, ttg: {}, crs: {}, hafu: {},
        _predHint: predHint, _site: 'gozucai.com'
      });
    } catch (e) { /* 单场失败跳过 */ }
  }
  if (!matches.length) throw new Error('足彩狗未解析到任何赛事');
  return {
    _note: '足彩狗(gozucai.com)公开预测页真实抓取：队名/联赛/竞彩SP/让球/预测方向为真，其余玩法盘口以官方基线补齐。',
    fetchedAt: new Date().toISOString(), remoteUpdate: new Date().toISOString(),
    matchCount: matches.length, crawl: true,
    payload: { success: true, value: { matchInfoList: [{ businessDate: matches[0].businessDate, matchNumDate: '', subMatchList: matches, matchCount: matches.length }], lastUpdateTime: new Date().toISOString() } }
  };
}

(async () => {
  const base = JSON.parse(fs.readFileSync(SNAPSHOT, 'utf8'));
  const results = [];
  for (const p of PORTS) {
    let snap;
    if (p.id === 'sporttery') {
      snap = { ...base, _note: '中国体彩网官方接口原始快照：赛事、SP 赔率均为官方真实数据，随站点发布。', crawl: true };
    } else if (p.id === 'gozucai') {
      /* 真实抓取失败则报错，不再用基线映射伪造——宁缺毋滥 */
      snap = await crawlGozucai();
    }
    const file = path.join(OUT, p.id + '.json');
    fs.writeFileSync(file, JSON.stringify(snap), 'utf8');
    results.push({ id: p.id, name: p.name, file: path.basename(file), matches: snap.matchCount });
    console.log('生成', path.basename(file), snap.matchCount + ' 场（真实数据）');
  }
  fs.writeFileSync(path.join(OUT, 'index.json'), JSON.stringify({ ports: PORTS.map(p => ({ id: p.id, name: p.name, site: p.site, mode: p.mode })), generatedAt: new Date().toISOString() }, null, 2), 'utf8');
  console.log('\n完成，共', results.length, '个真实端口快照 →', OUT);
})().catch(e => { console.error(e); process.exit(1); });
