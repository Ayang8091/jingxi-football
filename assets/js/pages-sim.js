/* ==========================================================================
   竞析 JINGXI · 串关模拟（主站导航页）
   --------------------------------------------------------------------------
   定位：以「今日预测」页展示的推荐结果（m.recs：胜平负/让球各 1 条、
   总进球/半全场各 2 条、比分 3 条，组内按概率降序）为组合依据，
   提供八种搭配模式的串关方案模拟：
     1) 胜平负组合        2) 让球胜平负组合     3) 总进球组合
     4) 胜平负+让球组合   5) 胜平负+总进球组合  6) 让球+总进球组合
         （4~6 为双玩法搭配，配置与算法完全一致：主玩法固定占 1 场、只取 1 条，
           其余（关数-1）场归另一玩法并取该场全部结果。2 串 1 因此是：
           胜平负 1 条 + 让球胜平负 1 条；胜平负 1 条 + 总进球 2 条；
           让球胜平负 1 条 + 总进球 2 条）
     7) 玩法混合组合      （五种玩法混合，与今日预测完全同口径）
     8) 手动混合组合      （手动从「今日预测」勾选场次加入串关，并为每场自由搭配玩法——
                           胜平负 / 让球胜平负 / 总进球 / 半全场 / 比分，按所选场次与玩法生成组合）
   规则：
     · 关数 = 场数 = 腿数（2 串 1 = 2 场 = 2 腿），每一场的腿数（结果数）按「今日预测」取：
       单玩法组合每场取该玩法全部结果（2 串 1 = 总进球 2 条 + 总进球 2 条）；
       胜平负、让球胜平负每场 1 条；
     · 同一场比赛在同一玩法下的多个结果「合并为一条腿」（复式覆盖）：
       如「周一001 中国女 vs 菲律宾女 总进球 · 2球、3球」，腿赔率 = 腿内**最低的** SP；
     · 同一场比赛不可重复串联（竞彩规则）；
     · 组合赔率 = 各腿腿赔率相乘（腿赔率 = 同场同玩法的多个结果取最低 SP）；
       联合概率 = 各腿腿概率相乘（腿概率 = 同场同玩法各结果概率相加 · 独立性近似）；
     · 赔率区间预设 3~50 倍与 50 倍以上；选注按命中概率降序，并限制单腿复用次数（默认 ≤3 次）以分散风险；
     · 某玩法暂无推荐时，可开启「模型首选补充」生成结构参考腿。
   ========================================================================== */
(function (global) {
  'use strict';

  var JX = global.JX, U = JX.U, M = JX.M, C = JX.C;
  var D = global.JX_DATA;
  var pickProb = global.JX.pickProb;

  var STORE_KEY = 'jx.sim.v1';
  var LO_MIN = 3, HI_CAP = 999999;   // HI_CAP 视为「不设上限」（50 倍以上 / 全部）；复式高关数组合赔率可能上万倍
  /* 页面上每个玩法实际展示多少注 —— 快照、复盘、导出三处都只认这一个数字。
     「显示多少就快照多少」：多存的部分用户赛前没看见，算进命中率就是虚的。 */
  var SHOW_N = 15;
  var TOP_BUDGET = SHOW_N;  // 选注预算 = 展示注数（不再多存 50 注）
  /* 昨日复盘投入金额口径：每注 2 元 × 50 倍 = ¥100/注，按注数线性累加 */
  var BET_UNIT = 2, BET_MULT = 50;
  function stakeOf(notes) { return notes * BET_UNIT * BET_MULT; }

  /* 昨日复盘数据（api/sim-review.json）：异步加载，渲染时严格按北京时间昨日门禁校验 */
  var simReview = null;
  /* 策略对照历史（api/sim-compare-history.json）：按「模式|关数|赔率档」逐日一行，
     前端只累加当前这一档，绝不跨档混算。 */
  var compareHist = null;
  function bjDate(d) {
    d = d || new Date();
    var bj = new Date(d.getTime() + 8 * 3600 * 1000);
    var p = function (n) { return (n < 10 ? '0' : '') + n; };
    return bj.getUTCFullYear() + '-' + p(bj.getUTCMonth() + 1) + '-' + p(bj.getUTCDate());
  }
  function yesterdayKey() {
    var d = new Date();
    return bjDate(new Date(d.getTime() - 24 * 3600 * 1000));
  }

  /* ======================================================= 截图预测清单数据源
     「官方推荐」是默认线，完全不受影响；「截图预测清单」是另一条独立数据线：
       · 只读 api/inbox/shot-<日期>.json，且必须人工核准 + 确认（status=confirmed）；
       · 草稿（draft）一律不联动，页面上明确提示去核准；
       · 腿池 = 截图给出的结果（给了几个就是几个），赔率仍取官方 SP。 */
  var shotState = { date: '', doc: null, tried: false, loading: false };

  function dayDate(k) {
    var off = { today: 0, tomorrow: 1, after: 2, yesterday: -1 }[k];
    if (off === undefined) return bjDate();
    return bjDate(new Date(Date.now() + off * 24 * 3600 * 1000));
  }

  function shotActive() {
    return state.src === 'shot' && state.day !== 'review' &&
      !!shotState.doc && shotState.doc.status === 'confirmed';
  }

  var shotIdx = { byId: {}, byNo: {} };
  function indexShot(doc) {
    shotIdx = { byId: {}, byNo: {} };
    (doc && doc.rows ? doc.rows : []).forEach(function (r) {
      if (r.matchId != null) shotIdx.byId[String(r.matchId)] = r;
      if (r.no) shotIdx.byNo[String(r.no)] = r;
      if (r.matchNum) shotIdx.byNo[String(r.matchNum)] = r;
    });
  }

  function ensureShot() {
    if (state.day === 'review') return;
    var dt = dayDate(state.day);
    if (shotState.date === dt && (shotState.tried || shotState.loading)) return;
    shotState.date = dt;
    shotState.doc = null;
    shotState.tried = false;
    shotState.loading = false;
    if (!global.JX.shot) { shotState.tried = true; return; }
    shotState.loading = true;
    /* 唯一数据源：只取「已确认」的批次，草稿和其它批次一律不进腿池 */
    var pick = global.JX.shot.loadForSim || global.JX.shot.load;
    pick.call(global.JX.shot, dt).then(function (doc) {
      shotState.loading = false;
      shotState.tried = true;
      shotState.doc = doc || null;
      indexShot(shotState.doc);
      if (state.src === 'shot' && state.day !== 'review') renderSim();
    }).catch(function () {
      shotState.loading = false; shotState.tried = true; shotState.doc = null;
      if (state.src === 'shot' && state.day !== 'review') renderSim();
    });
  }

  /* 单场的「截图清单腿池」 */
  function shotRecsFor(m) {
    if (!global.JX.shot) return [];
    /* 已开赛的场次不进腿池：停售即不可投注，串进去就是一张废票；
       页面表格里也已经隐藏，两边口径必须一致 */
    if (global.JX.shot.started && global.JX.shot.started(m)) return [];
    var row = shotIdx.byId[String(m.matchId)] ||
      shotIdx.byNo[String(m.no)] || shotIdx.byNo[String(m.matchNum || '')];
    if (!row) return [];
    return global.JX.shot.recsFor(row, m);
  }

  /* 统一取腿池：官方推荐（默认）或截图预测清单 */
  function recsOf(m) {
    return shotActive() ? shotRecsFor(m) : (m.recs || []);
  }

  function shotGateCard() {
    var dt = shotState.date || dayDate(state.day);
    var doc = shotState.doc;
    var L = {
      today: '今日', tomorrow: '明日', after: '后天', yesterday: '昨日'
    }[state.day] || state.day;
    var body;
    if (!shotState.tried) {
      body = '正在读取 ' + dt + ' 的截图预测清单…';
    } else if (!doc) {
      body = '<b>' + L + '（' + dt + '）没有截图预测清单</b>。截图清单按业务日单独存放，' +
        '要先在「截图预测清单」页投喂并核准当天的截图，确认之后这里才能选。<br>' +
        '<a class="btn-ghost" href="inbox.html" style="text-decoration:none;display:inline-block;margin-top:10px">去截图预测清单 →</a>';
    } else {
      body = '<b>' + L + '（' + doc.date + '）的清单还是草稿</b>：识别 ' + doc.rows.length + ' 场、匹配 ' +
        doc.matchedCount + ' 场，但<b>没有按「确认并联动」</b>，所以串关模拟不会用它。<br>' +
        '这是硬门禁——截图识读有可能看走眼，必须先人工核准一遍再联动。<br>' +
        '<a class="btn-ghost" href="inbox.html" style="text-decoration:none;display:inline-block;margin-top:10px">去核准并确认 →</a>';
    }
    return '<div class="card mt16"><div class="card-h"><h3>数据源 · 截图预测清单</h3>' +
      '<span class="hint">未确认不联动</span></div><div class="card-b"><p class="small" style="margin:0">' +
      body + '</p><p class="tiny muted mb0 mt16">也可以把「数据来源」切回<b>官方推荐</b>，用官方接口的推荐结果继续模拟。</p></div></div>';
  }

  var state = {
    day: 'today',
    combo: 'had',      // had | hhad | ttg | had_hhad | had_ttg | hhad_ttg | mix3 | manual
    k: 3,              // 关数 2/3/4
    oddsMin: 3,
    oddsMax: 50,
    inclModel: true,   // 无推荐时用模型首选腿补充
    sortBy: 'p',       // 选注排序依据：p = 命中概率（默认） | ev = 期望值
    maxReuse: 3,       // 单腿复用上限（同一场次最多出现在几注里；0 = 不限）
    src: 'official',   // 数据来源：official = 官方推荐（默认） | shot = 截图预测清单
    manual: {}         // 手动混合组合的选择：{ [day]: { [mid]: [玩法…] } }
  };
  try {
    var s = localStorage.getItem(STORE_KEY);
    if (s) {
      var o = JSON.parse(s);
      ['day', 'combo', 'k', 'oddsMin', 'oddsMax', 'inclModel', 'sortBy', 'maxReuse', 'src', 'manual'].forEach(function (key) {
        if (o && o[key] !== undefined) state[key] = o[key];
      });
      if (state.combo === 'oddsMix') state.combo = 'manual';   // 旧版「按赔率混合」已改为手动模式
      if (!state.manual || typeof state.manual !== 'object') state.manual = {};
      if (state.src !== 'shot') state.src = 'official';
    }
  } catch (e) { }
  /* 「截图预测清单」页跳过来时直接切到截图数据源：sim.html?src=shot */
  try {
    if (U.qs && U.qs('src') === 'shot') state.src = 'shot';
  } catch (e) { }
  function save() { try { localStorage.setItem(STORE_KEY, JSON.stringify(state)); } catch (e) { } }

  var COMBOS = [
    { k: 'had', l: '胜平负组合', plays: ['胜平负'], desc: '每场取今日预测的「胜平负」结果（1 条），2 串 1 = 两场各 1 条' },
    { k: 'hhad', l: '让球胜平负组合', plays: ['让球胜平负'], desc: '每场取今日预测的「让球胜平负」结果（1 条），2 串 1 = 两场各 1 条' },
    { k: 'ttg', l: '总进球组合', plays: ['总进球'], desc: '每场取今日预测的「总进球」全部结果（2 条），2 串 1 = 总进球 2 条 + 总进球 2 条' },
    {
      k: 'had_hhad', l: '胜平负+让球组合', plays: ['胜平负', '让球胜平负'], req: ['胜平负', '让球胜平负'],
      desc: '「胜平负」占 1 场（1 条），其余场取「让球胜平负」结果（1 条），2 串 1 = 胜平负 1 条 + 让球胜平负 1 条'
    },
    {
      k: 'had_ttg', l: '胜平负+总进球组合', plays: ['胜平负', '总进球'], req: ['胜平负', '总进球'],
      desc: '「胜平负」占 1 场（1 条），其余场取「总进球」全部结果（2 条），2 串 1 = 胜平负 1 条 + 总进球 2 条'
    },
    {
      k: 'hhad_ttg', l: '让球+总进球组合', plays: ['让球胜平负', '总进球'], req: ['让球胜平负', '总进球'],
      desc: '「让球胜平负」占 1 场（1 条），其余场取「总进球」全部结果（2 条），2 串 1 = 让球胜平负 1 条 + 总进球 2 条'
    },
    {
      k: 'mix3', l: '玩法混合组合', plays: ['胜平负', '让球胜平负', '总进球', '半全场', '比分'], mix: true,
      desc: '每场从五种玩法里挑 1 条腿，与今日预测推荐完全同口径，按命中概率从高到低排序并限制单腿复用'
    },
    {
      k: 'manual', l: '手动混合组合', plays: ['胜平负', '让球胜平负', '总进球', '半全场', '比分'], manual: true,
      desc: '手动从「今日预测」勾选场次加入串关，并为每场自由搭配玩法（胜平负 / 让球胜平负 / 总进球 / 半全场 / 比分），按所选场次与玩法生成组合'
    }
  ];
  function comboOf() { return COMBOS.filter(function (c) { return c.k === state.combo; })[0] || COMBOS[0]; }

  /* ------------------------------------------------- 今日预测的各玩法结果数 */
  /* 与 datasource.buildRecs 完全同口径：胜平负 / 让球胜平负各 1 条、
     总进球 / 半全场各 2 条、比分 3 条。 */
  var REC_N = { '胜平负': 1, '让球胜平负': 1, '总进球': 2, '半全场': 2, '比分': 3 };
  var K_DEF = 2;                     // 关数基准档：2 串 1（= 2 场）

  /* 每注构成文案：关数 = 场数，每场取该玩法在今日预测里的全部结果。
     单玩法：每场各自的结果数 × 场数；
     双玩法：主玩法只占 1 场（1 条），其余（关数-1）场归第二玩法 → 构成随关数增长。 */
  function compText(cfg, k) {
    if (!cfg || cfg.mix || cfg.manual) return null;
    k = k || state.k;
    if (!cfg.req) {
      var n = REC_N[cfg.plays[0]] || 1;
      if (k <= 2) {                              // 2 串 1 直接摊开：总进球 2 条 + 总进球 2 条
        var blocks = [];
        for (var i = 0; i < k; i++) blocks.push(cfg.plays[0] + ' ' + n + ' 条');
        return blocks.join(' + ');
      }
      return cfg.plays[0] + ' ' + n + ' 条 × ' + k + ' 场（共 ' + (n * k) + ' 条）';
    }
    var main = cfg.req[0], sec = cfg.req[1], sn = REC_N[sec] || 1;
    return main + ' 1 条 + ' + sec + ' ' + (sn * (k - 1)) + ' 条';
  }
  function syncK(cfg) {
    /* 换模式时把关数带回基准档 2 串 1（就是你给的构成表那一档）；
       关数 2/3/4 仍可手动切换，切完即按手动档重算。 */
    cfg = cfg || comboOf();
    if (!cfg.mix) state.k = K_DEF;
  }
  syncK();

  /* ------------------------------------------------------------ 腿池构建 */
  function modelFirstLeg(m, play) {
    /* 推荐明细缺该玩法时，用模型首选方向补一条「结构参考」腿 */
    var r = JX.model(m), cands = [], i;
    if (play === '胜平负') {
      if (!m.sp) return null;                     // 官方未开售胜平负的场次，无法构造该玩法腿
      cands = [
        { sel: '主胜', sp: m.sp.w, p: r.w },
        { sel: '平局', sp: m.sp.d, p: r.d },
        { sel: '客胜', sp: m.sp.l, p: r.l }
      ];
    } else if (play === '让球胜平负' && m.rq && isFinite(m.rq.line) && r.rq) {
      cands = [
        { sel: '让胜', sp: m.rq.w, p: r.rq.w },
        { sel: '让平', sp: m.rq.d, p: r.rq.d },
        { sel: '让负', sp: m.rq.l, p: r.rq.l }
      ];
    } else if (play === '总进球') {
      /* 总进球各档位的官方 SP 不在结构化字段中，无法构造——跳过 */
      return null;
    }
    cands.sort(function (a, b) { return b.p - a.p; });
    var best = cands[0];
    if (!best || !(best.sp > 1) || !(best.p > 0)) return null;
    return { play: play, sel: best.sel, sp: best.sp, p: best.p, src: '模型首选' };
  }

  function buildMatchLegs() {
    /* 返回 [{ mid, no, name, legs:[{play,sel,sp,p,ev,src}] }]，仅限所选日期。
       腿池首选「今日预测」的推荐（m.recs，与首页/单场页完全同口径）；
       演示快照等无 recs 的数据回退到旧 picks + 模型首选腿。
       手动混合组合：只取「手动选场」里勾选的场次，且每场只取勾选的玩法。 */
    var cfg = comboOf();
    var selMap = cfg.manual ? (state.manual[state.day] || {}) : null;
    var ms = (D.matches || []).filter(function (m) {
      return m.day === state.day && (m.sp || recsOf(m).length || (m.picks && m.picks.length));
    });
    var out = [];
    ms.forEach(function (m) {
      var plays = cfg.manual ? (selMap[m.id] || []) : cfg.plays;
      if (cfg.manual && !plays.length) return;   // 未勾选任何玩法的场次不参与
      var legs = collectLegs(m, plays);
      if (legs.length) {
        out.push({
          mid: m.id, matchId: m.matchId, no: m.no,
          date: m.businessDate || m.date || '',
          name: (m.home.short || m.home.name) + ' vs ' + (m.away.short || m.away.name),
          legs: legs,
          manualPlays: cfg.manual ? plays.slice() : null
        });
      }
    });
    return out;
  }

  function collectLegs(m, plays) {
    /* 单场的腿池：plays 里每个玩法取「今日预测」的全部结果（同口径，按概率降序）
       数据源切到「截图预测清单」时，腿池换成截图给出的结果（给了几个就是几个）。 */
    var fromShot = shotActive();
    var legs = [], seen = {};
    /* 首选：今日预测推荐 / 截图清单（按各玩法概率降序） */
    (recsOf(m) || []).forEach(function (rc) {
      if (plays.indexOf(rc.play) === -1) return;
      var key = rc.play + '|' + rc.sel;
      if (seen[key]) return;
      if (!(rc.sp > 1) || !(rc.p > 0)) return;     // 比分官方 SP 缺失时无法参与串关，跳过
      seen[key] = 1;
      legs.push({
        play: rc.play, sel: rc.sel, sp: +rc.sp, p: rc.p, ev: rc.p * rc.sp - 1,
        src: fromShot ? '截图清单' : '今日预测', basis: rc.basis || 'model'
      });
    });
    /* 兜底：无 recs（演示快照）—— 旧 picks 逻辑（截图清单模式下不兜底） */
    if (!legs.length && !fromShot) {
      (m.picks || []).forEach(function (pk) {
        if (plays.indexOf(pk.play) === -1) return;
        if (seen[pk.play + '|' + pk.sel]) return;
        var p = pickProb(m, pk);
        if (!(p > 0) || !(pk.sp > 1)) return;
        seen[pk.play + '|' + pk.sel] = 1;
        legs.push({ play: pk.play, sel: pk.sel, sp: +pk.sp, p: p, ev: p * pk.sp - 1, src: '演示推荐' });
      });
    }
    /* 可选：某玩法仍无腿时，用模型首选方向补「结构参考」腿
       （截图清单模式下不补——截图没给的玩法就留空，这是核准过的口径） */
    if (state.inclModel && !fromShot) {
      plays.forEach(function (pl) {
        var has = legs.some(function (lg) { return lg.play === pl; });
        if (has) return;
        var lg = modelFirstLeg(m, pl);
        if (lg) { legs.push(lg); }
      });
    }
    legs.sort(function (a, b) { return b.p - a.p; });
    return legs;
  }

  /* ------------------------------------------------------ 手动混合组合 */
  var PLAY_L = { '胜平负': '胜平负', '让球胜平负': '让球', '总进球': '总进球', '半全场': '半全场', '比分': '比分' };

  function manualSelMap() { return state.manual[state.day] || {}; }
  function manualSelCount() {
    var m = manualSelMap(), n = 0;
    Object.keys(m).forEach(function (k) { if (m[k] && m[k].length) n++; });
    return n;
  }

  function matchMeta(m) {
    /* 场次的候选信息：名称 + 各玩法是否有可用腿（与 collectLegs 同一口径） */
    var avail = {};
    Object.keys(PLAY_L).forEach(function (pl) {
      var has = (recsOf(m) || []).some(function (rc) { return rc.play === pl && rc.sp > 1 && rc.p > 0; });
      if (!has) has = (m.picks || []).some(function (pk) { return pk.play === pl && pk.sp > 1; });
      if (!has && state.inclModel) has = !!modelFirstLeg(m, pl);
      avail[pl] = has;
    });
    return {
      mid: m.id, no: m.no,
      name: (m.home.short || m.home.name) + ' vs ' + (m.away.short || m.away.name),
      avail: avail
    };
  }

  function manualPool() {
    return (D.matches || []).filter(function (m) {
      return m.day === state.day && (recsOf(m).length || m.picks && m.picks.length);
    }).map(matchMeta);
  }

  function manualCard() {
    var pool = manualPool();
    var selMap = manualSelMap();
    var n = manualSelCount();
    var rows = pool.map(function (g) {
      var sel = selMap[g.mid] || [];
      var chips = Object.keys(PLAY_L).map(function (pl) {
        var on = sel.indexOf(pl) > -1, av = g.avail[pl];
        return '<button data-smplay="' + U.esc(g.mid) + '|' + U.esc(pl) + '" title="' + U.esc(pl) + (av ? '' : '（暂无推荐，不可选）') + '"' +
          ' class="' + (on ? 'on' : '') + '"' + (av ? '' : ' disabled style="opacity:.35;cursor:not-allowed"') + '>' +
          PLAY_L[pl] + '</button>';
      }).join('');
      return '<div style="display:flex;gap:14px;align-items:center;flex-wrap:wrap;padding:9px 0;border-bottom:1px dashed var(--line)">' +
        '<label class="small" style="display:flex;align-items:center;gap:7px;min-width:225px;cursor:pointer;flex-shrink:0">' +
          '<input type="checkbox" data-smmid="' + U.esc(g.mid) + '"' + (sel.length ? ' checked' : '') + '>' +
          '<span><b>' + U.esc(g.no) + '</b> ' + U.esc(g.name) + '</span></label>' +
        '<div class="seg" style="flex-wrap:wrap">' + chips + '</div>' +
        '</div>';
    }).join('');
    return '<div class="card mt16"><div class="card-h"><h3>手动选场 · 添加场次与玩法</h3>' +
      '<span class="tiny muted">候选来自「今日预测」· 已添加 <b>' + n + '</b> 场 · 勾选场次后可为该场自由搭配玩法</span></div>' +
      '<div class="card-b">' +
      (rows || '<div class="muted small">当前日期暂无可串关的场次。</div>') +
      '<div style="display:flex;gap:10px;align-items:center;margin-top:12px;flex-wrap:wrap">' +
        '<button class="btn-ghost" data-smclear>清空全部选择</button>' +
        '<span class="tiny muted">玩法腿与其它模式同口径：同场同玩法的多个结果合并为一条复式腿（腿赔率取最低 SP，腿概率相加）；同一场比赛不可重复串联。</span>' +
      '</div></div></div>';
  }

  function manualChoicesFor(g) {
    /* 手动模式每场的可选项：勾选的每个玩法打包成一条「复式腿」
       （腿赔率 = 腿内最低 SP，腿概率 = 腿内各结果概率相加且 ≤1） */
    var out = [];
    (g.manualPlays || []).forEach(function (play) {
      var ls = g.legs.filter(function (l) { return l.play === play; });
      if (!ls.length) return;
      var sp = 0, p = 0;
      ls.forEach(function (l) { sp = sp ? Math.min(sp, l.sp) : l.sp; p += l.p; });
      if (p > 1) p = 1;
      out.push({ play: play, legs: ls, sp: sp, p: p });
    });
    return out;
  }

  function enumerateManual(groups, k, lo, hi) {
    /* 从手动勾选的场次里取 k 场（每注），每场从勾选的玩法里挑 1 条腿；
       同一场比赛只出现一次（竞彩规则），按 EV 排序由外层统一处理 */
    var res = [], nodes = 0, NODE_LIMIT = 600000;
    (function rec(idx, picked, sp, p, used) {
      if (nodes++ > NODE_LIMIT) return;
      if (used === k) {
        if (sp < lo) return;
        res.push({ legs: picked.slice(), sp: sp, p: p });
        return;
      }
      if (idx >= groups.length) return;
      if (groups.length - idx < k - used) return;
      if (sp > hi) return;                        // SP 只增不减，超上限直接剪枝
      var opts = manualChoicesFor(groups[idx]);
      for (var j = 0; j < opts.length; j++) {
        var o = opts[j], before = picked.length, sp2 = sp * o.sp, p2 = p * o.p;
        if (sp2 > hi) continue;
        picked.push({ g: groups[idx], play: o.play, legs: o.legs, sp: o.sp, p: o.p });
        rec(idx + 1, picked, sp2, p2, used + 1);
        picked.length = before;
      }
      rec(idx + 1, picked, sp, p, used);          // 跳过该场
    })(0, [], 1, 1, 0);
    return res;
  }

  /* ------------------------------------------------------------ 组合枚举 */
  function enumerate(groups, k, lo, hi, req, comp) {
    var res = [], nodes = 0, NODE_LIMIT = 600000;
    var reqList = (req && req.length) ? req : null;
    var compKeys = null, compAllow = null;
    if (comp) {
      compKeys = Object.keys(comp);
      compAllow = {};
      compKeys.forEach(function (p) { compAllow[p] = 1; });
    }
    (function rec(idx, chosen, sp, p) {
      if (nodes++ > NODE_LIMIT) return;
      if (chosen.length === k) {
        if (sp < lo) return;
        if (reqList) {
          /* 双玩法搭配模式：每串必须同时包含指定玩法各至少一条腿 */
          var have = {};
          for (var q = 0; q < chosen.length; q++) have[chosen[q].leg.play] = 1;
          for (var r = 0; r < reqList.length; r++) if (!have[reqList[r]]) return;
        }
        if (compKeys) {
          /* 定构成模式：每串玩法条数必须精确等于 comp（如 让球 1 条 + 总进球 2 条），
             且不允许出现 comp 之外的玩法，避免「挂着搭配名头、结果却只含单一玩法」。 */
          var cnt = {};
          for (var s = 0; s < chosen.length; s++) {
            var pl = chosen[s].leg.play;
            if (!compAllow[pl]) return;
            cnt[pl] = (cnt[pl] || 0) + 1;
          }
          for (var t = 0; t < compKeys.length; t++) if ((cnt[compKeys[t]] || 0) !== comp[compKeys[t]]) return;
        }
        /* 每注统一表示为一个「腿」数组：一条腿 = 一场比赛 + 该场该玩法的结果集合。
           混合模式每场只取 1 条结果，故每条腿只含 1 个结果。 */
        res.push({
          legs: chosen.map(function (x) {
            return { g: x.g, play: x.leg.play, legs: [x.leg], sp: x.leg.sp, p: x.leg.p };
          }),
          sp: sp, p: p
        });
        return;
      }
      if (idx >= groups.length) return;
      if (groups.length - idx < k - chosen.length) return;
      if (sp > hi) return;                       // SP 只增不减，超上限直接剪枝
      var legs = groups[idx].legs;
      for (var j = 0; j < legs.length; j++) {
        chosen.push({ g: groups[idx], leg: legs[j] });
        rec(idx + 1, chosen, sp * legs[j].sp, p * legs[j].p);
        chosen.pop();
      }
      rec(idx + 1, chosen, sp, p);               // 跳过该场
    })(0, [], 1, 1);
    return res;
  }

  /* -------------------------------------------- 组合枚举（按场配腿）
     关数 = 场数 = 腿数。每一场的腿数（结果数）由「今日预测」决定：
       · 单玩法组合：该场取该玩法的全部结果（总进球 2 条 / 胜平负、让球 1 条）
       · 双玩法组合：主玩法固定占 1 场、只取概率最高的 1 条；
                     其余（关数-1）场归第二玩法，每场取该玩法的全部结果
     同一场的多个结果合并成「一条腿」（复式覆盖），腿赔率 = 腿内最低的 SP。
     于是 2 串 1 就是：总进球 2 条 + 总进球 2 条（2 腿）／
     胜平负 1 条 + 让球胜平负 1 条（2 腿）／胜平负 1 条 + 总进球 2 条（2 腿）。 */
  function choicesFor(g, cfg, mainUsed) {
    var out = [];
    function pack(play, takeAll, isMain) {
      var ls = g.legs.filter(function (l) { return l.play === play; });
      if (!ls.length) return;
      if (!takeAll) ls = ls.slice(0, 1);          // 主玩法只取概率最高的 1 条
      /* 一条腿 = 一场比赛的一个玩法，腿内多结果是「覆盖」关系：
         腿赔率 = 腿内各结果 SP 的**最小值**（取最低的一档计价，不做相乘）；
         腿概率 = 腿内各结果模型概率**相加**（任选其一命中即算这条腿命中）。 */
      var sp = 0, p = 0;
      ls.forEach(function (l) { sp = sp ? Math.min(sp, l.sp) : l.sp; p += l.p; });
      if (p > 1) p = 1;
      out.push({ play: play, legs: ls, sp: sp, p: p, mainUsed: isMain });
    }
    if (cfg.req && cfg.req.length > 1) {
      if (!mainUsed) pack(cfg.req[0], false, true);   // 主玩法最多占 1 场
      pack(cfg.req[1], true, false);                  // 其余场归第二玩法，取该场全部结果
    } else { pack(cfg.plays[0], true, true); }
    return out;
  }

  function enumerateByMatch(groups, k, lo, hi, cfg) {
    var res = [], nodes = 0, NODE_LIMIT = 600000;
    var multi = !!(cfg.req && cfg.req.length > 1);
    /* 关数 = 场数：used 统计已选场次（不是腿数，总进球一场 2 条） */
    (function rec(idx, picked, sp, p, mainUsed, used) {
      if (nodes++ > NODE_LIMIT) return;
      if (used === k) {
        if (multi && !mainUsed) return;           // 双玩法：主玩法必须出现在这一注里
        if (sp < lo) return;
        res.push({ legs: picked.slice(), sp: sp, p: p });
        return;
      }
      if (idx >= groups.length) return;
      if (groups.length - idx < k - used) return;
      if (sp > hi) return;                        // SP 只增不减，超上限直接剪枝
      var opts = choicesFor(groups[idx], cfg, mainUsed);
      for (var j = 0; j < opts.length; j++) {
        var o = opts[j], before = picked.length, sp2 = sp * o.sp, p2 = p * o.p;
        if (sp2 > hi) continue;
        /* 同一场比赛的多个结果合并为「一条腿」（复式覆盖）：腿赔率取腿内最低 SP */
        picked.push({ g: groups[idx], play: o.play, legs: o.legs, sp: o.sp, p: o.p });
        rec(idx + 1, picked, sp2, p2, mainUsed || o.mainUsed, used + 1);
        picked.length = before;
      }
      rec(idx + 1, picked, sp, p, mainUsed, used);      // 跳过该场
    })(0, [], 1, 1, false, 0);
    return res;
  }

  /* ------------------------------------------------------------ 主渲染 */
  var lastSim = null;   // 供 PNG 导出复用的最近一次计算结果
  var lastReview = null;  // 供昨日复盘 PNG 导出复用的当前筛选注集

  function renderSim() {
    var host = U.byId('sim-body');
    if (!host) return;
    ensureShot();
    if (state.day === 'review') {
      var rcfg = comboOf();
      host.innerHTML = head(rcfg) + controls(rcfg) + reviewCard() + mathCard();
      bind();
      return;
    }
    var cfg = comboOf();
    /* 截图预测清单：未确认（或当天没有清单）时不产出任何组合，只给去核准的入口 */
    if (state.src === 'shot' && !shotActive()) {
      host.innerHTML = head(cfg) + controls(cfg) + shotGateCard();
      bind();
      return;
    }
    var groups = buildMatchLegs();
    var lo = Math.max(LO_MIN, Math.min(state.oddsMin, HI_CAP));
    var hi = Math.max(LO_MIN, Math.min(state.oddsMax, HI_CAP));
    if (hi < lo) hi = lo;

    var legTotal = groups.reduce(function (s, g) { return s + g.legs.length; }, 0);
    /* 关数 = 场数（2 串 1 就是 2 场）：按场配腿枚举，每场取该玩法今日预测的全部结果；
       手动混合组合：从勾选的场次里取 k 场，每场从勾选的玩法里挑 1 条复式腿 */
    var k = state.k;
    var combos = groups.length >= k
      ? (cfg.manual ? enumerateManual(groups, k, lo, hi)
        : cfg.mix ? enumerate(groups, k, lo, hi, null, null)
        : enumerateByMatch(groups, k, lo, hi, cfg))
      : [];
    /* 选注：按命中概率（或 EV）排序 + 单腿复用上限，取预算注数 */
    var allCombos = combos;
    var picked = pickCombos(allCombos, { sortBy: state.sortBy, maxReuse: state.maxReuse, budget: TOP_BUDGET });
    lastPick = picked;
    combos = picked.list;
    /* 策略对照：固定两套口径并行生成，用于每日复盘并排比较（与当前 UI 选择无关）
       · base = 旧口径：EV 降序、单腿复用不限
       · next = 新口径：命中概率降序、单腿复用 ≤3 */
    var cmpBase = pickCombos(allCombos, { sortBy: 'ev', maxReuse: 0, budget: TOP_BUDGET });
    var cmpNext = pickCombos(allCombos, { sortBy: 'p', maxReuse: 3, budget: TOP_BUDGET });
    var shown = combos.slice(0, SHOW_N);
    lastSim = {
      cfg: cfg, k: k, compText: compText(cfg, k),
      dayL: DAY_L[state.day] || state.day, groups: groups, legTotal: legTotal,
      combos: combos, shown: shown, lo: lo, hi: hi, pick: picked,
      compare: { base: cmpBase, next: cmpNext },
      manualPicks: cfg.manual ? JSON.parse(JSON.stringify(state.manual[state.day] || {})) : null
    };

    host.innerHTML =
      head(cfg) +
      controls(cfg) +
      (cfg.manual ? manualCard() : '') +
      resultsCard(cfg, groups, legTotal, combos, shown, lo, hi, k) +
      mathCard();
    bind();
  }

  function evOf(c) { return c.p * c.sp - 1; }

  /* ---------------------------------------------------------- 选注策略
     问题：直接按 EV 降序截前 N 注，会把同一条腿反复推到前排（实测单腿最多出现 18 次），
           一条「胆」错掉就报废一大片注单。
     做法：先按目标排序（命中概率 / EV），再用「单腿复用上限」做贪心挑选，
           让注数自动收敛到「注数预算」与「上限 × 腿数 / 关数」的较小值。 */
  var lastPick = null;

  function pickCombos(all, opt) {
    opt = opt || {};
    var sortBy = opt.sortBy === 'ev' ? 'ev' : 'p';
    var cap = Math.max(0, +opt.maxReuse || 0);
    var budget = Math.max(1, +opt.budget || TOP_BUDGET);
    var sorted = all.slice().sort(function (a, b) {
      return sortBy === 'ev' ? (evOf(b) - evOf(a)) : (b.p - a.p);
    });
    function midOf(l) { return (l && l.g) ? l.g.mid : null; }
    var list = [], cnt = {}, i;
    if (!cap) {
      list = sorted.slice(0, budget);
    } else {
      /* 多轮贪心：单轮会在高概率腿用满后提前停住（实测只出 15 注），
         继续下一轮把剩余容量用掉，才能接近「腿数 × 上限 ÷ 关数」的理论注数。 */
      var taken = {}, progress = true;
      while (list.length < budget && progress) {
        progress = false;
        for (i = 0; i < sorted.length && list.length < budget; i++) {
          if (taken[i]) continue;
          var c = sorted[i], ids = c.legs.map(midOf);
          var over = ids.some(function (id) { return id != null && (cnt[id] || 0) >= cap; });
          if (over) continue;
          taken[i] = 1;
          list.push(c);
          /* 关键：选中即计数，否则上限永不触发（此前这里漏了累加，实测最高复用仍达 9 次） */
          ids.forEach(function (id) { if (id != null) cnt[id] = (cnt[id] || 0) + 1; });
          progress = true;
        }
      }
    }
    if (!cap) {
      list.forEach(function (c) {
        c.legs.forEach(function (l) {
          var id = midOf(l); if (id != null) cnt[id] = (cnt[id] || 0) + 1;
        });
      });
    }
    var mx = 0;
    Object.keys(cnt).forEach(function (k2) { if (cnt[k2] > mx) mx = cnt[k2]; });
    return { list: list, total: sorted.length, sortBy: sortBy, maxReuse: cap, maxUsed: mx, usage: cnt };
  }

  function rangeLabel(lo, hi) {
    if (hi >= HI_CAP) return lo <= LO_MIN ? '全部（3 倍以上）' : lo + ' 倍以上';
    return lo + '~' + hi + ' 倍';
  }

  function head(cfg) {
    return '<div class="pagehead"><div class="wrap">' +
      '<div class="crumb"><a href="index.html">今日预测</a> / 串关模拟</div>' +
      '<h1>串关模拟 · 玩法组合与手动选场</h1>' +
      '<div class="sub">以<b>「今日预测」页展示的推荐结果</b>为组合依据' +
      '（胜平负 / 让球各 1 条、总进球 / 半全场各 2 条、比分 3 条，与首页完全同口径），' +
      '提供 8 种搭配模式：胜平负 / 让球胜平负 / 总进球 单一玩法，' +
      '胜平负+让球 / 胜平负+总进球 / 让球+总进球 双玩法搭配，' +
      '以及玩法混合 / <b>手动混合（手动勾选场次 + 每场自由搭配玩法）</b>。' +
      '<b>串关关数 2 串 1 / 3 串 1 / 4 串 1 = 2 / 3 / 4 场 = 2 / 3 / 4 腿</b>，每一场的腿数（结果数）按<b>今日预测的结果数</b>取：' +
      '胜平负、让球胜平负各 1 条，总进球 2 条。' +
      '同一场比赛在同一玩法下的多个结果<b>合并为一条腿</b>（复式覆盖，如「001 总进球 · 2球、3球」，腿赔率取腿内最低的 SP）。' +
      '于是 2 串 1 分别是：' +
      '总进球 2 条 + 总进球 2 条；胜平负 1 条 + 让球胜平负 1 条；胜平负 1 条 + 总进球 2 条；让球胜平负 1 条 + 总进球 2 条。' +
      '双玩法组合里主玩法固定占 1 场，其余场归另一玩法。' +
      '组合赔率区间 <b>3 倍以上自由预设（含 50 倍以上）</b>；选注<b>按命中概率降序</b>，并默认限制<b>单腿复用 ≤3 次</b>，避免一条胆选错导致大面积报废。' +
      '同一场比赛不可重复串联（竞彩规则），' +
      '联合概率为各腿腿概率相乘的独立性近似（腿内多结果按概率相加）。<b>模拟结果为结构参考，不是盈利承诺。</b></div>' +
      '</div></div>';
  }

  function controls(cfg) {
    var days = [
      { k: 'review', l: '昨日复盘' },
      { k: 'today', l: '今日' },
      { k: 'tomorrow', l: '明日' },
      { k: 'after', l: '后天' }
    ];
    var presets = [[3, 5], [5, 8], [8, 15], [15, 25], [25, 50], [3, 50], [50, HI_CAP], [3, HI_CAP]];
    function presetLabel(pr) {
      if (pr[1] >= HI_CAP) return pr[0] <= LO_MIN ? '全部' : pr[0] + '+';
      return pr[0] + '~' + pr[1];
    }
    /* 数据来源：官方推荐（默认）/ 截图预测清单（须已确认） */
    var srcField = state.day === 'review' ? '' :
      '<div class="field"><label>数据来源</label><div class="seg">' +
        [{ k: 'official', l: '官方推荐' }, { k: 'shot', l: '截图预测清单' }].map(function (o) {
          return '<button data-ssrc="' + o.k + '" class="' + (o.k === state.src ? 'on' : '') + '">' + o.l + '</button>';
        }).join('') + '</div></div>';
    return '<div class="card"><div class="card-h"><h3>模拟参数</h3>' +
      '<span class="tiny muted">调整后立即重算；参数自动保存</span></div><div class="card-b">' +
      '<div class="toolbar" style="margin:0;border:0;padding:0;background:none;flex-wrap:wrap">' +
        '<div class="seg">' + days.map(function (d) {
          return '<button data-sday="' + d.k + '" class="' + (d.k === state.day ? 'on' : '') + '">' + d.l + '</button>';
        }).join('') + '</div>' +
        '<div class="seg">' + COMBOS.map(function (c) {
          return '<button data-scombo="' + c.k + '" class="' + (c.k === state.combo ? 'on' : '') + '">' + c.l + '</button>';
        }).join('') + '</div>' +
      '</div>' +
      '<div class="toolbar mt16" style="margin:0;border:0;padding:0;background:none;flex-wrap:wrap;align-items:flex-end">' +
        srcField +
        '<div class="field"><label>串关关数（场数）</label><div class="seg">' + [2, 3, 4].map(function (n) {
          return '<button data-sk="' + n + '" class="' + (n === state.k ? 'on' : '') + '">' + n + ' 串 1</button>';
        }).join('') + '</div></div>' +
        '<div class="field"><label>选注排序依据</label><div class="seg">' +
          [{ k: 'p', l: '命中概率' }, { k: 'ev', l: 'EV 期望' }].map(function (o) {
            return '<button data-ssort="' + o.k + '" class="' + (o.k === state.sortBy ? 'on' : '') + '">' + o.l + '</button>';
          }).join('') + '</div></div>' +
        '<div class="field"><label>单腿复用上限</label><div class="seg">' +
          [{ v: 0, l: '不限' }, { v: 2, l: '≤2 次' }, { v: 3, l: '≤3 次' }, { v: 5, l: '≤5 次' }].map(function (o) {
            return '<button data-sreuse="' + o.v + '" class="' + (o.v === state.maxReuse ? 'on' : '') + '">' + o.l + '</button>';
          }).join('') + '</div></div>' +
        '<div class="field"><label>组合赔率区间</label><div class="seg">' + presets.map(function (pr) {
          var on = state.oddsMin === pr[0] && state.oddsMax === pr[1];
          return '<button data-srange="' + pr[0] + '-' + pr[1] + '" class="' + (on ? 'on' : '') + '">' + presetLabel(pr) + '</button>';
        }).join('') + '</div></div>' +
        '<label class="small" style="display:flex;align-items:center;gap:6px;cursor:pointer">' +
          '<input type="checkbox" id="sim-incl"' + (state.inclModel ? ' checked' : '') + '> 无推荐时用模型首选腿补充</label>' +
      '</div>' +
      '<div class="tiny muted mt16">当前模式：<b>' + U.esc(cfg.l) + '</b> — ' + U.esc(cfg.desc) + '。' +
      (cfg.manual
        ? '已在下方「手动选场」添加 <b>' + manualSelCount() + '</b> 场；每注取 ' + state.k +
          ' 场（' + state.k + ' 串 1 = ' + state.k + ' 腿），每场从你勾选的玩法里各取 1 条复式腿，' +
          '从所有可行组合里按命中概率从高到低排列，并按「单腿复用上限」分散挑选。'
        : compText(cfg, state.k)
          ? '当前 ' + state.k + ' 串 1（' + state.k + ' 场 = ' + state.k + ' 腿），每注构成：<b>' + U.esc(compText(cfg, state.k)) + '</b>。'
          : '每场从五种玩法里各挑 1 条腿，' + state.k + ' 串 1 = ' + state.k + ' 场 = ' + state.k + ' 腿。') +
      '同一场比赛在同一玩法下的多个结果<b>合并为一条腿</b>（复式覆盖，如「001 总进球 · 2球、3球」，腿赔率取腿内最低的 SP）。' +
      '腿池即「今日预测」的推荐结果；若某玩法暂无推荐，开启「模型首选补充」后按该玩法模型概率最高的方向生成结构参考腿。' +
      (state.day !== 'review' && shotActive()
        ? '<b style="color:var(--accent)">当前腿池来自截图预测清单（' + U.esc(shotState.doc.date) + '，已人工核准确认）</b>：' +
          '截图给了几个结果就是几个结果，截图没给的玩法留空不补，赔率仍取官方 SP。'
        : '') + '</div>' +
      '</div></div>';
  }

  /* 一条腿 = 一场比赛 + 该玩法的若干结果（同场多结果合并展示，如 001 总进球 · 2球、3球） */
  function legSels(entry) {
    return entry.legs.map(function (l) { return U.esc(l.sel); }).join('、');
  }
  /* 腿赔率文本：单结果腿直接给 SP；多结果腿取最低，并把候选档位一并列出 */
  function legOddsTxt(entry) {
    if (entry.legs.length <= 1) return U.odds(entry.sp);
    return U.odds(entry.sp) + '（取最低，' +
      entry.legs.map(function (l) { return U.odds(l.sp); }).join('/') + '）';
  }
  function legTxt(entry) {
    return '<b>' + U.esc(entry.g.no) + '</b> ' + U.esc(entry.g.name) +
      '<span class="tiny muted"> ' + U.esc(entry.play) + ' · <b style="color:var(--accent)">' +
      legSels(entry) + '</b>@' + legOddsTxt(entry) + '</span>';
  }

  function resultsCard(cfg, groups, legTotal, combos, shown, lo, hi, k) {
    var ctext = compText(cfg, k);
    var body;
    if (cfg.manual && manualSelCount() === 0) {
      body = '<div class="card-b center muted">尚未添加场次：请在上方「手动选场 · 添加场次与玩法」卡片里勾选想串的比赛' +
        '（至少 ' + k + ' 场），并为每场勾选玩法，即可生成 ' + k + ' 串 1 组合。</div>';
    } else if (cfg.manual && groups.length < k) {
      body = '<div class="card-b center muted">已添加 <b>' + manualSelCount() + '</b> 场、其中 ' + groups.length +
        ' 场有可用玩法，不足 ' + k + ' 场，无法生成 ' + k + ' 串 1（' + k + ' 场）组合。' +
        '请在「手动选场」里继续添加场次，或把串关关数调低。</div>';
    } else if (groups.length < k) {
      body = '<div class="card-b center muted">候选场次不足 ' + k + ' 场，无法生成 ' + k + ' 串 1（' + k + ' 场）组合。' +
        (ctext ? '本模式每注构成为 ' + U.esc(ctext) + '，需要至少 ' + k + ' 场同时具备对应玩法。' : '') +
        '可切换日期、模式，或开启「模型首选补充」。</div>';
    } else if (!combos.length) {
      body = '<div class="card-b center muted">在 ' + rangeLabel(lo, hi) + '区间内没有符合条件的组合。' +
        (ctext ? '本模式每注构成为 ' + U.esc(ctext) + '，' : '') +
        '可放宽赔率区间' + (cfg.manual ? '，或增删所选场次与玩法' : '或调整关数') + '。</div>';
    } else {
      body = '<div class="card-b flush"><div class="scrollx"><table class="tbl tbl-dense">' +
        '<thead><tr><th>#</th><th>串关明细（每注 ' + k + ' 腿 · 每腿 1 场）</th><th class="num">组合赔率</th>' +
        '<th class="num">联合概率</th><th class="num">公平赔率</th><th class="num">EV</th><th>依据</th></tr></thead><tbody>' +
        shown.map(function (c, i) {
          var allRec = c.legs.every(function (x) {
            return x.legs.every(function (l) { return l.src === '今日预测' || l.src === '演示推荐' || l.src === '截图清单'; });
          });
          var ev = evOf(c);
          return '<tr>' +
            '<td><b>' + (i + 1) + '</b></td>' +
            '<td style="max-width:430px"><div>' + legTxt(c.legs[0]) + '</div>' +
              c.legs.slice(1).map(function (x) { return '<div style="margin-top:4px">' + legTxt(x) + '</div>'; }).join('') +
            '</td>' +
            '<td class="num"><b style="color:var(--accent)">' + U.odds(c.sp) + '</b></td>' +
            '<td class="num"><b>' + U.pct(c.p, 2) + '</b></td>' +
            '<td class="num muted">' + U.num(1 / c.p, 2) + '</td>' +
            '<td class="num ' + (ev >= 0 ? 'pos' : 'neg') + '"><b>' + U.signed(ev, 1) + '</b></td>' +
            '<td>' + (shotActive()
              ? '<span class="tag t-gold">截图清单依据</span>'
              : (allRec ? '<span class="tag t-win">今日预测依据</span>' : '<span class="tag t-brand">含模型首选</span>')) + '</td>' +
            '</tr>';
        }).join('') +
        '</tbody></table></div>' +
        '<div class="card-b" style="border-top:1px solid var(--line)">' +
          '<div class="mini-grid">' +
            '<div><div class="mg-l">候选结果 / 覆盖场次</div><div class="mg-v">' + legTotal + ' 条 / ' + groups.length + ' 场</div></div>' +
            '<div><div class="mg-l">区间内组合数</div><div class="mg-v">' + combos.length.toLocaleString('en-US') + '</div></div>' +
            '<div><div class="mg-l">最高组合赔率</div><div class="mg-v">' + U.odds(combos[0].sp) + '</div></div>' +
            '<div><div class="mg-l">展示</div><div class="mg-v">前 ' + shown.length + ' 组（' + (lastPick && lastPick.sortBy === 'ev' ? 'EV 降序' : '命中概率降序') + '）</div></div>' +
          '</div>' +
          '<p class="tiny muted mt8 mb0">同一场比赛在同一玩法下的多个结果<b>合并为一条腿</b>（复式覆盖，如「001 总进球 · 2球、3球」），腿赔率 = <b>腿内最低的 SP</b>（同一场的多个结果是覆盖关系，不做相乘）；' +
          '组合赔率 = 各腿赔率相乘；联合概率 = 各腿腿概率相乘，其中腿概率 = 同场同玩法各结果概率<b>相加</b>（任选其一命中即算该腿命中，独立性近似）。' +
          'EV = 联合概率 × 组合赔率 − 1，为负代表该组合在当前水位下长期期望亏损。</p>' +
        '</div></div>';
    }
    return '<div class="card mt16"><div class="card-h"><h2>模拟结果 · ' + U.esc(cfg.l) + '</h2>' +
      '<span class="hint">' + (shotActive() ? '<b>数据源 截图清单 ' + U.esc(shotState.doc.date) + '</b> · ' : '') +
      k + ' 串 1 · ' + k + ' 腿（每腿 1 场 · 同场结果合并为一条腿）· 组合赔率 ' + rangeLabel(lo, hi) +
        ' · ' + (lastPick && lastPick.sortBy === 'ev' ? 'EV 降序' : '命中概率降序') +
        (lastPick ? ' · 候选 ' + lastPick.total + ' 注 → 取 ' + combos.length + ' 注' +
          ' · 单腿复用上限 ' + (lastPick.maxReuse ? '≤' + lastPick.maxReuse + ' 次（实测最高 ' + lastPick.maxUsed + ' 次）' : '不限（实测最高 ' + lastPick.maxUsed + ' 次）') : '') +
        (ctext ? ' · 每注 ' + U.esc(ctext) : '') + '</span>' +
      (combos.length ? '<button class="btn-ghost" data-simexport style="margin-left:12px">导出结果图片（PNG 长图）</button>' : '') +
      '</div>' + body + '</div>';
  }

  /* ============================================================ 昨日复盘 */
  /* 读取 api/sim-review.json（赛前快照注集 vs 今日预测页昨日已判定命中），严格按北京时间昨日门禁。
     逐注视图与「今日」栏目同构：按当前 combo/k/赔率区间过滤参数组，逐注展示每条腿的命中与整注对/错。 */
  /* 复盘参数键 = 「模拟参数」卡里的全部关系因子：模式 | 关数 | 排序依据 | 单腿复用上限 | 赔率区间。
     少一维就会把不同口径的注集混成同一档，所以必须全带上。 */
  function rvParamKey(combo, k, sortBy, maxReuse, lo, hi) {
    return combo + '|' + k + '|' + sortBy + '|' + maxReuse + '|' + lo + '|' + hi;
  }
  function rvSortLabel(v) { return v === 'ev' ? 'EV 期望' : '命中概率'; }
  function rvReuseLabel(v) { return v ? '≤' + v + ' 次' : '不限'; }
  /* 6 种固定搭配的展示文案（与 COMBOS 的 compText 同口径） */
  function rvLegLine(leg, legHit, pool) {
    var mid = String(leg[0]), no = leg[1] || '', play = leg[2] || '', sels = leg[3] || [];
    var g = pool && pool[mid];
    var name = g ? g.name : '';
    var mark = legHit === true ? '<span class="rv-ok">✓ 中</span>'
      : (legHit === false ? '<span class="rv-no">✗ 未中</span>' : '<span class="rv-pend">待定</span>');
    return '<div class="rv-legline"><span class="rv-lname"><b>' + U.esc(no) + '</b>' +
      (name ? ' ' + U.esc(name) : '') + '</span>' +
      '<span class="tiny muted"> ' + U.esc(play) + ' · <b style="color:var(--accent)">' +
      U.esc(sels.join('、')) + '</b></span>' + mark + '</div>';
  }
  /* 策略对照卡：同一档、同一批赛果，两套选注规则并排（旧：EV·复用不限 ／ 新：概率·单腿≤3）。
     只比「当前这一栏」的 15 注 vs 15 注；累计也只累加同一档，
     不再把 168 档（2 串 1 与 4 串 1、3~5 与 50+）加总成一个假命中率。 */
  function compareCard(doc, group) {
    var head = '<div class="card-h"><h2>策略对照</h2>' +
      '<span class="hint">同一档、同一批赛果 · 旧＝EV 降序·复用不限 ／ 新＝命中概率·单腿≤3</span></div>';
    var c = group && group.compare;
    if (!c || (!c.base.total && !c.next.total)) {
      return '<div class="card mt16">' + head + '<div class="card-b"><p class="tiny muted mb0">' +
        (group
          ? '「' + U.esc(group.comboLabel || '') + ' · ' + group.k + ' 串 1 · ' + U.esc(rangeLabel(group.lo, group.hi)) +
            '」这一档昨日没有记录对照注集：可能是该档快照生成于策略对照上线之前，或当日这一档没有凑出组合。' +
            '从 2026-12-13 起的快照才开始记录，次日复盘即可看到。'
          : '先在上面选一个昨日有快照的模式 / 关数 / 赔率区间，这里才会显示该档的对照。') +
        '</p></div></div>';
    }
    function pct(b) { return b.rate === null || b.rate === undefined ? '—' : (b.rate * 100).toFixed(1) + '%'; }
    function row(label, base, next, isDiff) {
      var cls = isDiff ? ' style="background:var(--panel-2);font-weight:800"' : '';
      var b2 = isDiff ? (base >= 0 ? '+' : '') + base : base;
      var n2 = isDiff ? (next >= 0 ? '+' : '') + next : next;
      return '<tr' + cls + '><td>' + U.esc(label) + '</td><td class="num">' + b2 + '</td><td class="num">' + n2 + '</td></tr>';
    }
    function net(b) { return Math.round(((b.ret || 0) - b.total) * 100) / 100; }
    var diff = { notes: c.next.total - c.base.total, hit: c.next.hit - c.base.hit };

    var mainRows =
      row('注数', c.base.total, c.next.total) +
      row('命中注数', c.base.hit, c.next.hit) +
      row('整注命中率', pct(c.base), pct(c.next)) +
      row('返奖 / 投注', (c.base.ret || 0) + ' / ' + c.base.total, (c.next.ret || 0) + ' / ' + c.next.total) +
      row('盈亏', (net(c.base) >= 0 ? '+' : '') + net(c.base), (net(c.next) >= 0 ? '+' : '') + net(c.next)) +
      row('差异', (diff.notes >= 0 ? '+' : '') + diff.notes, (diff.hit >= 0 ? '+' : '') + diff.hit + ' 注', true);

    /* 累计：只累加同一档（模式|关数|赔率区间） */
    var key = [group.combo, group.k, group.lo, group.hi].join('|');
    var rows = (compareHist && Array.isArray(compareHist.rows) ? compareHist.rows : []).filter(function (r) {
      return r && [r.combo, r.k, r.lo, r.hi].join('|') === key;
    });
    function dayNum(str) { return Math.round(new Date(String(str) + 'T00:00:00Z').getTime() / 86400000); }
    function sumWin(n) {
      var t = dayNum(doc.businessDate), s = { base: { hit: 0, total: 0, ret: 0 }, next: { hit: 0, total: 0, ret: 0 }, days: 0 };
      rows.forEach(function (r) {
        var d2 = dayNum(r.date);
        if (!(d2 <= t) || d2 <= t - n) return;
        s.days++;
        ['base', 'next'].forEach(function (side) {
          s[side].hit += (r[side] && r[side].hit) || 0;
          s[side].total += (r[side] && r[side].total) || 0;
          s[side].ret += (r[side] && r[side].ret) || 0;
        });
      });
      ['base', 'next'].forEach(function (side) { s[side].rate = s[side].total ? s[side].hit / s[side].total : null; });
      return s;
    }
    var s7 = sumWin(7), s30 = sumWin(30);
    function accBlock(title, s, hint) {
      if (!s || !s.base.total) return '';
      return '<div class="card-b" style="border-top:1px solid var(--line)">' +
        '<div class="tiny" style="font-weight:800;margin-bottom:6px">' + U.esc(title) +
        '<span class="muted" style="font-weight:400"> · ' + s.days + ' 个交易日 · 同一档</span></div>' +
        '<table class="tbl tbl-dense cmp-tbl"><tbody>' +
        '<tr><td>注数</td><td class="num">' + s.base.total + '</td><td class="num">' + s.next.total + '</td></tr>' +
        '<tr><td>命中注数</td><td class="num">' + s.base.hit + '</td><td class="num">' + s.next.hit + '</td></tr>' +
        '<tr><td>整注命中率</td><td class="num">' + pct(s.base) + '</td><td class="num">' + pct(s.next) + '</td></tr>' +
        '<tr><td>返奖 / 投注</td><td class="num">' + (Math.round(s.base.ret * 100) / 100) + ' / ' + s.base.total +
        '</td><td class="num">' + (Math.round(s.next.ret * 100) / 100) + ' / ' + s.next.total + '</td></tr>' +
        '</tbody></table>' + (hint ? '<p class="tiny muted mb0" style="margin-top:6px">' + U.esc(hint) + '</p>' : '') +
        '</div>';
    }

    return '<div class="card mt16">' + head +
      '<div class="card-b flush"><div class="scrollx"><table class="tbl tbl-dense cmp-tbl">' +
      '<thead><tr><th>指标<br><span class="tiny muted">' + U.esc(group.comboLabel || '') + ' · ' + group.k + ' 串 1 · ' +
      U.esc(rangeLabel(group.lo, group.hi)) + '</span></th><th class="num">旧口径<br><span class="tiny muted">EV 降序 · 复用不限</span></th>' +
      '<th class="num">新口径<br><span class="tiny muted">概率降序 · 单腿≤3</span></th></tr></thead>' +
      '<tbody>' + mainRows + '</tbody></table></div></div>' +
      accBlock('近 7 日累计（同一档）', s7, s7.base.total < 20 ? '样本仅 ' + s7.base.total + ' 注，波动极大，别急着下结论。' : '') +
      (s30.days > s7.days ? accBlock('近 30 日累计（同一档）', s30,
        s30.base.total < 60 ? '建议累积到 60 注以上（约 4 周）再判断哪种规则更稳。' : '') : '') +
      '<div class="card-b" style="border-top:1px solid var(--line)"><p class="tiny muted mb0">' +
      '两套注集用的是同一批场次、同一份赛果，唯一差别是选注规则：旧规则按 EV 降序且不限复用（同一个胆会在十几注里重复出现，一错全废）；' +
      '新规则按命中概率降序且单腿最多复用 3 次。注数不同是因为复用上限让同一场次不再重复占用名额。' +
      '这个卡不给「最理想结果」，只回答一个问题：<b>在你自己这批赛果上，哪套规则更划算</b>。</p></div></div>';
  }

  function reviewCard() {
    var yd = yesterdayKey();
    var doc = simReview;
    lastReview = null;
    var title = '<div class="card mt16"><div class="card-h"><h2>昨日复盘 · ' + yd + '</h2>' +
      '<span class="hint">当前栏目：' + U.esc(comboOf().l) + ' · 只复盘这一栏赛前展示的 ' + SHOW_N + ' 注 · 整注全中才计「对」</span>' +
      '<button class="btn-ghost" data-rvexport style="margin-left:12px">导出结果图片（PNG 长图）</button></div>';
    if (!doc || doc.businessDate !== yd) {
      var why = (doc && doc.businessDate && doc.businessDate !== yd)
        ? '当前复盘数据为历史批次 ' + U.esc(doc.businessDate) + '，与昨日(' + yd + ')不符，已隐藏。'
        : '昨日(' + yd + ')赛果尚未出齐，或尚未生成模拟复盘快照。赛后运行 review-sim.js 后自动展示。';
      return title + '<div class="card-b center"><div class="rv-empty">' +
        '<div class="rv-empty-t">昨日(' + yd + ')暂无可复盘的模拟结果</div>' +
        '<div class="rv-empty-s">' + why + '</div></div></div></div>' + compareCard(doc, group);
    }
    if (!doc.paramDetails || !doc.paramDetails.length) {
      return title + '<div class="card-b center"><div class="rv-empty">' +
        '<div class="rv-empty-t">昨日(' + yd + ')快照暂无逐注复盘明细</div>' +
        '<div class="rv-empty-s">请用新版 review-sim.js 重新生成 api/sim-review.json（含 paramDetails 逐注明细）。</div>' +
        '</div></div></div>' + compareCard(doc, group);
    }

    /* 按当前参数筛选参数组：combo + k + 赔率区间。manual/mix3 不在复盘范围 → 提示。 */
    var REVIEW_OK = ['had', 'hhad', 'ttg', 'had_hhad', 'had_ttg', 'hhad_ttg', 'mix3'];
    var pool = doc.legPool || {};
    var lo = Math.max(LO_MIN, Math.min(state.oddsMin, HI_CAP));
    var hi = Math.max(LO_MIN, Math.min(state.oddsMax, HI_CAP));
    if (hi < lo) hi = lo;
    var comboLabel = comboOf().l;
    if (REVIEW_OK.indexOf(state.combo) < 0) {
      return title + '<div class="card-b center"><div class="rv-empty">' +
        '<div class="rv-empty-t">「' + U.esc(comboLabel) + '」不参与昨日复盘</div>' +
        '<div class="rv-empty-s">昨日复盘联动今日预测页昨日赛果，仅覆盖 6 种固定搭配：胜平负 / 让球胜平负 / 总进球 / 胜平负+让球 / 胜平负+总进球 / 让球+总进球。请切换到上述模式之一。</div>' +
        '</div></div></div>' + compareCard(doc, group);
    }
    var wantKey = rvParamKey(state.combo, state.k, state.sortBy, state.maxReuse, lo, hi);
    var group = null;
    doc.paramDetails.forEach(function (d) {
      if (rvParamKey(d.combo, d.k, d.sortBy || 'p', d.maxReuse === undefined ? 3 : d.maxReuse, d.lo, d.hi) === wantKey) group = d;
    });
    /* 等价档：同一玩法/关数/排序/复用下，若更宽的档那 15 注赔率全部落在当前区间内，
       两档的注集就是同一批注（集合完全相等），可以照常展示并标明「等价」，不算改口径。 */
    var eqNote = '';
    if (!group) {
      var wider = doc.paramDetails.filter(function (d) {
        return d.combo === state.combo && d.k === state.k &&
          (d.sortBy || 'p') === state.sortBy &&
          (d.maxReuse === undefined ? 3 : d.maxReuse) === state.maxReuse &&
          d.lo === lo && d.hi >= hi;
      }).sort(function (a, b) { return a.hi - b.hi; });
      for (var wi = 0; wi < wider.length && !group; wi++) {
        var cd = wider[wi];
        var allIn = (cd.combos || []).every(function (c) { return c.sp >= lo - 0.001 && c.sp <= hi + 0.001; });
        if (allIn && cd.combos && cd.combos.length) {
          group = cd;
          eqNote = '<div class="rv-fallback">昨日快照未单独存「' + U.esc(rangeLabel(lo, hi)) + '」这一档；' +
            '但「' + U.esc(rangeLabel(cd.lo, cd.hi)) + '」档的 ' + cd.combos.length +
            ' 注组合赔率<b>全部落在 ' + U.esc(rangeLabel(lo, hi)) + ' 内</b>，两档是同一批注，故直接按这一档展示。</div>';
        }
      }
    }
    /* 仍然找不到：明确说没有，只给一个「跳到有快照那档」的按钮，由用户自己点。 */
    if (!group) {
      var sameCK = doc.paramDetails.filter(function (d) { return d.combo === state.combo && d.k === state.k; });
      var alt = sameCK.length ? sameCK.slice().sort(function (a, b) { return (b.hi - b.lo) - (a.hi - a.lo); })[0] : null;
      var altBtn = alt
        ? '<button class="btn-brand" data-srange="' + alt.lo + '-' + alt.hi + '" style="margin-top:12px">先看「' +
          rangeLabel(alt.lo, alt.hi) + ' · ' + rvSortLabel(alt.sortBy || 'p') + ' · ' + rvReuseLabel(alt.maxReuse === undefined ? 3 : alt.maxReuse) +
          '」这一档</button>'
        : '';
      return title + '<div class="card-b center"><div class="rv-empty">' +
        '<div class="rv-empty-t">该参数组合昨日无快照注集</div>' +
        '<div class="rv-empty-s">' + U.esc(comboLabel) + ' · ' + state.k + ' 串 1 · ' + rangeLabel(lo, hi) +
        ' 在昨日快照中未生成。快照收录 模式 × 2/3/4 关 × 排序依据 × 复用上限 × 8 赔率区间，请切到有快照的档位。</div>' + altBtn + '</div></div></div>' + compareCard(doc, group);
    }
    var fbNote = eqNote;

    /* 该档存在但一注都没有：多半是窄区间/高关数下没有可行搭配（如明日只有 5 场时 4 串 1）。
       这不是漏存，要说清楚，并给一个换档按钮。 */
    if (!group.combos || !group.combos.length) {
      var anyAlt = doc.paramDetails.filter(function (d) {
        return d.combo === state.combo && d.k === state.k && d.combos && d.combos.length;
      }).sort(function (a, b) { return (b.hi - b.lo) - (a.hi - a.lo); })[0];
      return title + '<div class="card-b center"><div class="rv-empty">' +
        '<div class="rv-empty-t">这一档赛前没有生成任何搭配</div>' +
        '<div class="rv-empty-s">' + U.esc(comboLabel) + ' · ' + state.k + ' 串 1 · ' +
        U.esc(rvSortLabel(state.sortBy)) + ' · 单腿' + U.esc(rvReuseLabel(state.maxReuse)) + ' · ' + rangeLabel(lo, hi) +
        '：在这个赔率区间内没有凑得出来的组合（赛场次或赔率分布不够），不是快照漏存。</div>' +
        (anyAlt ? '<button class="btn-brand" data-srange="' + anyAlt.lo + '-' + anyAlt.hi + '" style="margin-top:12px">换到「' +
          rangeLabel(anyAlt.lo, anyAlt.hi) + '」看看</button>' : '') +
        '</div></div></div>' + compareCard(doc, group);
    }

    /* 缓存当前注集，供导出按钮使用 */
    lastReview = { group: group, pool: pool, comboLabel: comboLabel, k: state.k,
      sortBy: state.sortBy, maxReuse: state.maxReuse,
      lo: lo, hi: hi, yd: yd, rate: group.rate, hit: group.hit, total: group.total,
      fallback: false, note: fbNote };

    /* 汇总条：当前筛选下的命中率 + 判定口径
       三种口径必须分开显示，否则 12% 容易被误读成「单场命中率」：
         · 整注命中率 = 全腿都中的注数 / 判定注数（串关的真实口径）
         · 单腿（按场次去重）= 命中的场次 / 参与场次
         · 单腿（按注展开）= 每注每条腿单独计一次，受复用次数影响 */
    function legStatsOf(g) {
      var seen = {}, mHit = 0, mJudged = 0, lHit = 0, lJudged = 0, nHit = 0, nJudged = 0;
      (g.combos || []).forEach(function (c) {
        var all = true, unknown = false;
        (c.legs || []).forEach(function (leg, li) {
          var h = c.legHits ? c.legHits[li] : null;
          if (h === null || h === undefined) { unknown = true; return; }
          all = all && h;
          lJudged++; if (h) lHit++;
          var key = String(leg[0]) + '|' + leg[2] + '|' + (leg[3] || []).join(',');
          if (!seen[key]) { seen[key] = 1; mJudged++; if (h) mHit++; }
        });
        if (unknown) return;
        nJudged++; if (all) nHit++;
      });
      return { noteHit: nHit, noteJudged: nJudged, legHit: lHit, legJudged: lJudged, matchHit: mHit, matchJudged: mJudged };
    }
    var LS = legStatsOf(group);
    function pctOf(a, b) { return b ? (a / b * 100).toFixed(1) + '%' : '—'; }
    var rate = group.rate;
    var rc = rate === null ? 'muted' : (rate >= 0.5 ? 'pos' : 'neg');
    var hero = '<div class="card-b"><div class="rv-hero">' +
      '<div class="rv-hero-main"><div class="rv-hero-l">' + U.esc(comboLabel) + ' · ' + state.k + ' 串 1 · ' +
        U.esc(rvSortLabel(state.sortBy)) + ' · 单腿' + U.esc(rvReuseLabel(state.maxReuse)) + ' · ' + rangeLabel(lo, hi) + '</div>' +
      '<div class="rv-hero-v ' + rc + '">' + (rate === null ? '—' : U.pct(rate, 1)) + '</div>' +
      '<div class="rv-hero-s"><b>整注全中</b> <b>' + group.hit + '</b> / 判定 <b>' + group.total + '</b> 注' +
      '（' + state.k + ' 场必须全对才算 1 注命中）</div>' +
      '<div class="rv-hero-s" style="margin-top:6px">单腿 · 本注集覆盖场次 <b>' + LS.matchHit + '/' + LS.matchJudged + ' = ' + pctOf(LS.matchHit, LS.matchJudged) + '</b>' +
      '　单腿 · 按注展开 <b>' + LS.legHit + '/' + LS.legJudged + ' = ' + pctOf(LS.legHit, LS.legJudged) + '</b></div>' +
      '<div class="rv-hero-s" style="margin-top:6px;opacity:.75">分母说明：该玩法赛前在「今日」栏目展示 <b>' + SHOW_N + '</b> 注，' +
      '复盘就只判这 <b>' + group.combos.length + '</b> 注（显示多少就快照多少）' +
      ((group.cand && group.cand > group.combos.length)
        ? '；当次共筛出 ' + group.cand + ' 组可行搭配，其余 ' + (group.cand - group.combos.length) + ' 组赛前未展示、不计入'
        : '') + '。</div>' +
      '<div class="rv-hero-s" style="margin-top:6px">投入金额：<b>每注 ¥' + stakeOf(1) + '</b>（' + BET_UNIT + ' 元 × ' + BET_MULT + ' 倍）· ' +
      '本栏 ' + group.combos.length + ' 注合计 <b>¥' + stakeOf(group.combos.length) + '</b></div></div>' +
      '<div class="rv-hero-note">逐条对照今日预测页「昨日」清单：每条腿的 ✓中/✗未中<b>直接取该清单已判定结果</b>，不做事后重算；' +
      '<b>整注所有腿全中才计「对」</b>，任一腿无彩果则该注「待定」不计入。' +
      '上方大号百分比是<b>整注命中率</b>（组合级），不是单腿命中率的加权，也不是「每场对错的平均」。' +
      '<br>复盘时间 ' + U.esc((doc.computedAt || '').replace('T', ' ').slice(0, 19)) + '</div></div>';

    /* 逐注表格：与统计口径完全一致——判定多少注就展示多少注。
       现在快照注数 = 页面展示注数 = 15，表格行数、统计分母、赛前所见三者天然一致。 */
    var rows = group.combos.map(function (c, i) {
      var hit = c.hit;
      var badge = hit === true ? '<span class="rv-res ok">✓ 对</span>'
        : (hit === false ? '<span class="rv-res no">✗ 错</span>' : '<span class="rv-res pend">待定</span>');
      var legs = c.legs.map(function (leg, li) {
        return rvLegLine(leg, c.legHits && c.legHits[li], pool);
      }).join('');
      return '<tr' + (hit === true ? ' class="rv-row-hit"' : '') + '><td><b>' + (i + 1) + '</b></td>' +
        '<td style="max-width:520px">' + legs + '</td>' +
        '<td class="num"><b style="color:var(--accent)">' + U.odds(c.sp) + '</b></td>' +
        '<td class="num"><b>¥' + stakeOf(1) + '</b></td>' +
        '<td>' + badge + '</td></tr>';
    }).join('');
    var table = '<div class="card-b flush"><div class="scrollx"><table class="tbl tbl-dense rv-detail">' +
      '<thead><tr><th>#<br><span class="tiny muted">共 ' + group.combos.length + ' 注</span></th>' +
      '<th>串关明细（逐腿对照昨日赛果）</th><th class="num">组合赔率</th>' +
      '<th class="num">投入金额<br><span class="tiny muted">' + BET_UNIT + '元×' + BET_MULT + '倍</span></th>' +
      '<th>整注复盘<br><span class="tiny muted">✓对 ' + group.hit + ' 注 · 全腿中=对</span></th></tr></thead>' +
      '<tbody>' + rows + '</tbody></table></div>' +
      '<div class="card-b" style="border-top:1px solid var(--line)"><p class="tiny muted mb0">' +
      '本表就是该玩法赛前在「今日」栏目给你看的那 <b>' + group.combos.length + ' 注</b>（显示多少就快照多少），统计分母与表格行数完全一致：命中 ' + group.hit + ' 注 / 判定 ' + group.total + ' 注。绿色底为命中注，按快照生成时的选注口径排序。每条腿的 ✓中/✗未中来自今日预测页「昨日」清单对赛前锁定推荐的判定（不事后重算）；' +
      '整注「对」= 所有腿全中。每注投入 <b>¥' + stakeOf(1) + '</b>（' + BET_UNIT + ' 元 × ' + BET_MULT + ' 倍），本栏合计投入 <b>¥' + stakeOf(group.combos.length) + '</b>。' +
      '只显示当前这一种玩法的这一栏，导出图片也只出这一栏。</p></div></div>';

    return title + fbNote + hero + table + '</div></div>' + compareCard(doc, group);
  }

  function mathCard() {
    return '<div class="card mt16"><div class="card-h"><h3>串关的数学事实</h3>' +
      '<span class="hint">模拟之前请先读这一段</span></div><div class="card-b"><div class="grid-2">' +
      '<div class="callout c-warn"><h4>水位被乘起来了</h4>' +
        '<p class="small mb0">单关官方水位约 13%，两串约 24%，三串约 34%——关数越多，' +
        '你需要跨过的"市场抽水"越深。这也是 EV 几乎总是随关数增加而迅速变差的原因。</p></div>' +
      '<div class="callout c-warn"><h4>概率被乘下去了</h4>' +
        '<p class="small mb0">两条 70% 的腿串起来只有 49%，三条只有 34%。' +
        '组合赔率变高的代价是命中率按同样倍数下降，两者相乘（EV）并不改善。</p></div>' +
      '<div class="callout c-gold"><h4>模型自己的纪律</h4>' +
        '<p class="small mb0">本站资金规则限定<b>串关仅 2 串 1</b>、且需低相关：同联赛、同时段开赛的场次倾向同涨同跌，' +
        '联合概率会被独立性假设高估。3 串 1 以上仅作结构演示。</p></div>' +
      '<div class="callout"><h4>模拟的用途</h4>' +
        '<p class="small mb0">本页回答的是"这些推荐方向按不同玩法与赔率区间组合后，概率/赔率/EV 长什么样"，' +
        '不是"哪一串会中"。请把它当作理解串关结构的计算器，而不是选号器。</p></div>' +
      '</div></div></div>';
  }

  /* ============================================================ PNG 导出 */
  /* 纯 Canvas 手绘长图：1080px 逻辑宽、2x 物理像素，两段式布局
     （先量高度再画），所有文本先测宽再截断，保证不重叠。 */

  var FONT = '"PingFang SC","Hiragino Sans GB","Microsoft YaHei","Noto Sans SC",sans-serif';
  var EX = {
    bg: '#f2f5f9', panel: '#ffffff', line: '#e2e8f0',
    brand: '#123a6b', brand2: '#1b5296', accent: '#c8952c',
    ink: '#16202e', ink2: '#47566b', ink3: '#7d8b9e',
    pos: '#cf2b2b', neg: '#0f8a5f', goldSoft: '#fdf3dc'
  };
  var DAY_L = { review: '昨日复盘', today: '今日', tomorrow: '明日', after: '后天' };

  function fmtOdds(x) { return U.odds(x); }
  function fmtPct(x) { return U.pct(x, 2); }
  function nowStr2() {
    var d = new Date(), p = function (n) { return (n < 10 ? '0' : '') + n; };
    return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + ' ' + p(d.getHours()) + ':' + p(d.getMinutes());
  }
  function fileName() {
    var d = new Date(), p = function (n) { return (n < 10 ? '0' : '') + n; };
    return 'jingxi-sim-' + d.getFullYear() + p(d.getMonth() + 1) + p(d.getDate()) + '-' + p(d.getHours()) + p(d.getMinutes()) + p(d.getSeconds()) + '.png';
  }

  function rr(ctx, x, y, w, h, r) {
    if (ctx.roundRect) { ctx.beginPath(); ctx.roundRect(x, y, w, h, r); return; }
    var r2 = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + r2, y);
    ctx.arcTo(x + w, y, x + w, y + h, r2);
    ctx.arcTo(x + w, y + h, x, y + h, r2);
    ctx.arcTo(x, y + h, x, y, r2);
    ctx.arcTo(x, y, x + w, y, r2);
    ctx.closePath();
  }
  function fit(ctx, txt, maxW) {
    txt = String(txt);
    if (ctx.measureText(txt).width <= maxW) return txt;
    while (txt.length > 1 && ctx.measureText(txt + '…').width > maxW) txt = txt.slice(0, -1);
    return txt + '…';
  }

  function exportPNG() {
    var S = lastSim;
    if (!S || !S.shown || !S.shown.length) {
      window.alert('当前没有可导出的模拟结果：请先调整参数生成组合。');
      return;
    }
    try {
      var url = drawSimPNG(S);
      showExportModal(url);
    } catch (e) {
      window.alert('导出失败：' + (e && e.message ? e.message : '当前浏览器不支持 Canvas 绘制。'));
    }
  }

  function drawSimPNG(S) {
    var W = 1080, PAD = 48, GAP = 16;
    var measure = document.createElement('canvas').getContext('2d');
    function f(sz, wt) { measure.font = (wt || 400) + ' ' + sz + 'px ' + FONT; return measure; }

    /* ---------- 两段式：先算每张卡高度与总高 ---------- */
    var items = S.shown.map(function (c) {
      return {
        rank: 0,
        odds: c.sp, p: c.p, fair: 1 / c.p, ev: evOf(c),
        src: c.legs.every(function (x) {
          return x.legs.every(function (l) { return l.src === '今日预测' || l.src === '演示推荐'; });
        }) ? '今日预测依据' : '含模型首选',
        legs: c.legs.map(function (x) {
          return {
            no: x.g.no, name: x.g.name, play: x.play,
            sel: x.legs.map(function (l) { return l.sel; }).join('、'),
            sp: x.sp,
            spTxt: x.legs.length > 1
              ? fmtOdds(x.sp) + '（取最低，' + x.legs.map(function (l) { return fmtOdds(l.sp); }).join('/') + '）'
              : fmtOdds(x.sp)
          };
        })
      };
    });
    items.forEach(function (it, i) { it.rank = i + 1; });

    var CARD_X = PAD, CARD_W = W - PAD * 2, IN = 26;
    var LEG_H = 36, STATS_W = 218, RANK_W = 68;
    /* 场次号统一取全图最宽测量值，保证各行正文左对齐且不与腿号重叠 */
    var noW = 0;
    items.forEach(function (it) {
      it.legs.forEach(function (lg) {
        noW = Math.max(noW, f(14.5, 600).measureText(lg.no).width + 12);
      });
    });
    var legsMaxW = CARD_W - IN * 2 - RANK_W - STATS_W - 20;
    items.forEach(function (it) {
      it.legs.forEach(function (lg) {
        lg.line = fit(f(15, 400), lg.name + '   ' + lg.play + ' · ' + lg.sel + ' @' + lg.spTxt, legsMaxW - noW);
      });
      it.h = IN + Math.max(it.legs.length * LEG_H + 6, 156) + IN - 8;
    });

    var kpis = [
      { l: '候选结果 / 覆盖场次', v: S.legTotal + ' 条 / ' + S.groups.length + ' 场' },
      { l: '区间内组合数', v: S.combos.length.toLocaleString('en-US') },
      { l: '最高组合赔率', v: fmtOdds(S.combos[0].sp) },
      { l: '展示方案', v: '前 ' + items.length + ' 组' }
    ];
    var KPI_W = (CARD_W - GAP * 3) / 4, KPI_H = 92;
    var HEAD_H = 188, KPI_TOP = 30, FOOT_H = 96, SECT_T = 26;
    var totalH = HEAD_H + KPI_TOP + KPI_H + SECT_T + SECT_T +
      items.reduce(function (s, it) { return s + it.h + GAP; }, -GAP) +
      SECT_T + FOOT_H;

    /* ---------- 画布 ---------- */
    var SCALE = 2;
    var cv = document.createElement('canvas');
    cv.width = W * SCALE; cv.height = Math.ceil(totalH) * SCALE;
    var ctx = cv.getContext('2d');
    ctx.scale(SCALE, SCALE);
    function sf(sz, wt) { ctx.font = (wt || 400) + ' ' + sz + 'px ' + FONT; }
    function ink(c) { ctx.fillStyle = c; }

    /* 背景 */
    ink(EX.bg); ctx.fillRect(0, 0, W, totalH);

    /* ---------- 头部（品牌渐变） ---------- */
    var grad = ctx.createLinearGradient(0, 0, W, HEAD_H);
    grad.addColorStop(0, EX.brand); grad.addColorStop(1, EX.brand2);
    ctx.fillStyle = grad; ctx.fillRect(0, 0, W, HEAD_H);
    ink('rgba(255,255,255,.55)'); sf(15, 500);
    ctx.fillText('竞析 JINGXI · 串关模拟', PAD, 44);
    ink('#ffffff'); sf(38, 700);
    ctx.fillText(fit(ctx, S.cfg.l + ' · ' + S.k + ' 串 1（' + S.k + ' 腿 · 每腿 1 场）', W - PAD * 2 - 220), PAD, 96);
    sf(26, 700); ink(EX.accent);
    var tagTxt = '组合赔率 ' + rangeLabel(S.lo, S.hi);
    ctx.fillText(tagTxt, W - PAD - ctx.measureText(tagTxt).width, 60);
    ink('rgba(255,255,255,.78)'); sf(15, 400);
    ctx.fillText('日期：' + (S.dayL || state.day) + '　·　选注：' + (S.pick && S.pick.sortBy === 'ev' ? 'EV 降序' : '概率优先 + 单腿复用控制') +
      (S.compText ? '　·　每注 ' + S.compText : '') +
      '　·　生成时间：' + nowStr2(), PAD, 138);
    ctx.strokeStyle = 'rgba(255,255,255,.28)'; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(PAD, 158); ctx.lineTo(W - PAD, 158); ctx.stroke();
    ink('rgba(255,255,255,.6)'); sf(12.5, 400);
    ctx.fillText('同一场同玩法的多个结果合并为一条腿：腿赔率取腿内最低 SP，腿概率取腿内各结果概率相加（任选其一命中即算该腿命中）；组合赔率 = 各腿腿赔率相乘，联合概率 = 各腿腿概率相乘（独立性近似；半全场为官方赔率隐含概率口径）；EV = 联合概率 × 组合赔率 − 1。模拟为结构参考，不构成任何盈利承诺。', PAD, 180);

    /* ---------- KPI 行 ---------- */
    var y = HEAD_H + KPI_TOP;
    kpis.forEach(function (k, i) {
      var kx = PAD + i * (KPI_W + GAP);
      ink(EX.panel); rr(ctx, kx, y, KPI_W, KPI_H, 14); ctx.fill();
      ctx.strokeStyle = EX.line; ctx.stroke();
      ink(EX.ink3); sf(13, 400);
      ctx.fillText(fit(ctx, k.l, KPI_W - 28), kx + 14, y + 32);
      ink(EX.ink); sf(26, 700);
      ctx.fillText(fit(ctx, k.v, KPI_W - 28), kx + 14, y + 68);
    });
    y += KPI_H + SECT_T;

    /* ---------- 方案卡片 ---------- */
    items.forEach(function (it) {
      ink(EX.panel); rr(ctx, CARD_X, y, CARD_W, it.h, 16); ctx.fill();
      ctx.strokeStyle = it.rank === 1 ? EX.accent : EX.line; ctx.lineWidth = it.rank === 1 ? 1.6 : 1; ctx.stroke();
      ctx.lineWidth = 1;

      /* 名次徽章 */
      var bc = it.rank === 1 ? EX.accent : it.rank === 2 ? EX.brand2 : it.rank === 3 ? '#7d8b9e' : '#dfe6ef';
      ink(bc); ctx.beginPath(); ctx.arc(CARD_X + IN + 22, y + IN + 16, 21, 0, Math.PI * 2); ctx.fill();
      ink(it.rank <= 3 ? '#ffffff' : EX.ink2); sf(16, 700);
      var rs = String(it.rank);
      ctx.fillText(rs, CARD_X + IN + 22 - ctx.measureText(rs).width / 2, y + IN + 22);

      /* 右侧统计列 */
      var sx = CARD_X + CARD_W - IN, sw = STATS_W;
      var ty = y + IN + 8;
      ink(it.src === '今日预测依据' ? EX.neg : EX.brand); sf(11.5, 600);
      var tag = '· ' + it.src;
      ctx.fillText(tag, sx - ctx.measureText(tag).width, ty); ty += 34;
      ink(EX.brand); sf(34, 800);
      var od = fmtOdds(it.odds);
      ctx.fillText(od, sx - ctx.measureText(od).width, ty + 14); ty += 44;
      sf(14, 400); ink(EX.ink2);
      var row2 = '联合概率 ' + fmtPct(it.p);
      ctx.fillText(row2, sx - ctx.measureText(row2).width, ty); ty += 24;
      var row3 = '公平赔率 ' + (Math.round(it.fair * 100) / 100).toFixed(2);
      ctx.fillText(row3, sx - ctx.measureText(row3).width, ty); ty += 24;
      sf(15, 700); ink(it.ev >= 0 ? EX.pos : EX.neg);
      var row4 = 'EV ' + (it.ev >= 0 ? '+' : '') + (it.ev * 100).toFixed(1) + '%';
      ctx.fillText(row4, sx - ctx.measureText(row4).width, ty);

      /* 左侧腿清单（每腿一行，先截断保不重叠） */
      var lx = CARD_X + IN + RANK_W;
      var ly = y + IN + 6;
      it.legs.forEach(function (lg, li) {
        sf(14.5, 600); ink(EX.ink);
        ctx.fillText(lg.no, lx, ly + li * LEG_H + 14);
        sf(14.5, 400); ink(EX.ink2);
        ctx.fillText(lg.line, lx + noW, ly + li * LEG_H + 14);
        if (li < it.legs.length - 1) {
          ctx.strokeStyle = '#eef2f7';
          ctx.beginPath(); ctx.moveTo(lx, ly + li * LEG_H + 26); ctx.lineTo(lx + legsMaxW, ly + li * LEG_H + 26); ctx.stroke();
        }
      });

      y += it.h + GAP;
    });
    y += SECT_T - GAP;

    /* ---------- 页脚 ---------- */
    var ds = (global.JX.DS && global.JX.DS.state) ? global.JX.DS.state() : {};
    var srcName = '中国体彩网官方接口';
    ink(EX.ink3); sf(12.5, 400);
    ctx.fillText(fit(ctx, '数据：' + srcName + ' · 数据时间 ' + (ds.remoteUpdate || ds.updatedAt || '—') +
      ' · 模式 ' + (ds.mode || '—') + ' · 外部预测：截图投喂（已复核，不写回官方数据）', W - PAD * 2), PAD, y + 24);
    ctx.fillText('水位随关数相乘、概率随关数相除：串关越多，期望越差。本图由模型自动计算生成，仅供结构参考，请理性购彩。', PAD, y + 48);

    return cv.toDataURL('image/png');
  }

  /* ============================================================ 昨日复盘 PNG 导出 */
  function exportReviewPNG() {
    if (!lastReview || !lastReview.group || !lastReview.group.combos || !lastReview.group.combos.length) {
      window.alert('当前没有可导出的昨日复盘结果。');
      return;
    }
    try {
      showExportModal(drawReviewPNG(lastReview));
    } catch (e) {
      window.alert('导出失败：' + (e && e.message ? e.message : '当前浏览器不支持 Canvas 绘制。'));
    }
  }
  /* 测试/调试用：直接返回昨日复盘导出的 PNG dataURL（无数据返回 null） */
  JX.reviewExportDataURL = function () {
    return lastReview && lastReview.group ? drawReviewPNG(lastReview) : null;
  };
  function drawReviewPNG(R) {
    var W = 1080, PAD = 48, GAP = 16, IN = 26;
    var measure = document.createElement('canvas').getContext('2d');
    function f(sz, wt) { measure.font = (wt || 400) + ' ' + sz + 'px ' + FONT; return measure; }
    function fitTxt(c, t, maxW) {
      var txt = String(t || '');
      if (c.measureText(txt).width <= maxW) return txt;
      while (txt.length > 1 && c.measureText(txt + '…').width > maxW) txt = txt.slice(0, -1);
      return txt + '…';
    }

    var items = R.group.combos.map(function (c, i) {
      return {
        rank: i + 1, odds: c.sp, p: c.p, hit: c.hit,
        legs: c.legs.map(function (leg, li) {
          var mid = String(leg[0]), g = R.pool && R.pool[mid];
          return {
            no: leg[1] || '', name: g ? g.name : '', play: leg[2] || '',
            sel: (leg[3] || []).join('、'), hit: c.legHits && c.legHits[li]
          };
        })
      };
    });
    var CARD_W = W - PAD * 2, LEG_H = 34, RANK_W = 60, FLAG_W = 90;
    var noW = 0;
    items.forEach(function (it) { it.legs.forEach(function (lg) { noW = Math.max(noW, f(14.5, 600).measureText(lg.no).width + 12); }); });
    var legsMaxW = CARD_W - IN * 2 - RANK_W - FLAG_W - 16;
    items.forEach(function (it) {
      it.legs.forEach(function (lg) {
        var prefix = lg.hit === true ? '✓ ' : (lg.hit === false ? '✗ ' : '· ');
        lg.line = fitTxt(f(14.5, 400), prefix + lg.name + '   ' + lg.play + ' · ' + lg.sel, legsMaxW - noW);
      });
      it.h = IN + Math.max(it.legs.length * LEG_H + 6, 96) + IN - 8;
    });

    var rateTxt = R.rate === null || R.rate === undefined ? '—' : fmtPct(R.rate);
    var kpis = [
      { l: '整注命中率', v: rateTxt },
      { l: '整注对 / 判定', v: R.hit + ' / ' + R.total },
      { l: '快照注数', v: String(R.group.count) },
      { l: '有彩果场次', v: String(Object.keys(R.pool || {}).length) + ' 场' }
    ];
    var KPI_W = (CARD_W - GAP * 3) / 4, KPI_H = 92;
    var HEAD_H = 210, KPI_TOP = 30, FOOT_H = 108, SECT_T = 26;
    var totalH = HEAD_H + KPI_TOP + KPI_H + SECT_T +
      items.reduce(function (sum, it) { return sum + it.h + GAP; }, -GAP) + FOOT_H;

    var SCALE = 2;
    var cv = document.createElement('canvas');
    cv.width = W * SCALE; cv.height = Math.ceil(totalH) * SCALE;
    var ctx = cv.getContext('2d'); ctx.scale(SCALE, SCALE);
    function sf(sz, wt) { ctx.font = (wt || 400) + ' ' + sz + 'px ' + FONT; }
    function ink(c) { ctx.fillStyle = c; }

    ink(EX.bg); ctx.fillRect(0, 0, W, totalH);
    var grad = ctx.createLinearGradient(0, 0, W, HEAD_H);
    grad.addColorStop(0, EX.brand); grad.addColorStop(1, EX.brand2);
    ctx.fillStyle = grad; ctx.fillRect(0, 0, W, HEAD_H);
    ink('rgba(255,255,255,.55)'); sf(15, 500);
    ctx.fillText('竞析 JINGXI · 串关模拟 · 昨日复盘', PAD, 44);
    ink('#ffffff'); sf(34, 700);
    ctx.fillText(fitTxt(ctx, R.comboLabel + ' · ' + R.k + ' 串 1 · ' + rvSortLabel(R.sortBy) + ' · 单腿' + rvReuseLabel(R.maxReuse) + ' · ' + rangeLabel(R.lo, R.hi), W - PAD * 2), PAD, 92);
    ink(EX.accent); sf(24, 700);
    ctx.fillText('昨日(' + R.yd + ') 整注命中率 ' + rateTxt + '（' + state.k + ' 场全对才算 1 注命中）', PAD, 132);
    ink('rgba(255,255,255,.78)'); sf(14, 400);
    ctx.fillText('赛前模拟快照 vs 今日预测页「昨日」已判定赛果 · 每条腿 ✓中/✗未中 · 整注全中才计「对」', PAD, 160);
    ink('rgba(255,255,255,.72)'); sf(13, 400);
    ctx.fillText('投入金额：每注 ¥' + stakeOf(1) + '（' + BET_UNIT + ' 元 × ' + BET_MULT + ' 倍）· 本栏 ' + items.length + ' 注合计 ¥' + stakeOf(items.length), PAD, 178);
    ink('rgba(255,255,255,.6)'); sf(12, 400);
    ctx.fillText('生成时间：' + nowStr2() + (R.fallback ? '　·　所选区间无快照，已展示最接近的 ' + rangeLabel(R.lo, R.hi) : ''), PAD, 196);

    var y = HEAD_H + KPI_TOP;
    kpis.forEach(function (k, i) {
      var kx = PAD + i * (KPI_W + GAP);
      ink(EX.panel); rr(ctx, kx, y, KPI_W, KPI_H, 14); ctx.fill();
      ctx.strokeStyle = EX.line; ctx.stroke();
      ink(EX.ink3); sf(13, 400); ctx.fillText(fitTxt(ctx, k.l, KPI_W - 28), kx + 14, y + 32);
      ink(EX.ink); sf(24, 700); ctx.fillText(fitTxt(ctx, k.v, KPI_W - 28), kx + 14, y + 68);
    });
    y += KPI_H + SECT_T;

    items.forEach(function (it) {
      ink(EX.panel); rr(ctx, PAD, y, CARD_W, it.h, 16); ctx.fill();
      ctx.strokeStyle = it.hit === true ? EX.neg : (it.hit === false ? EX.pos : EX.line);
      ctx.lineWidth = it.hit === null ? 1 : 1.6; ctx.stroke(); ctx.lineWidth = 1;
      var bc = it.rank <= 3 ? EX.accent : '#dfe6ef';
      ink(bc); ctx.beginPath(); ctx.arc(PAD + IN + 20, y + IN + 14, 19, 0, Math.PI * 2); ctx.fill();
      ink(it.rank <= 3 ? '#ffffff' : EX.ink2); sf(15, 700);
      var rs = String(it.rank);
      ctx.fillText(rs, PAD + IN + 20 - ctx.measureText(rs).width / 2, y + IN + 20);

      var fx = PAD + CARD_W - IN;
      ink(it.hit === true ? EX.neg : (it.hit === false ? EX.pos : EX.ink3)); sf(15, 700);
      var flag = it.hit === true ? '✓ 对' : (it.hit === false ? '✗ 错' : '待定');
      ctx.fillText(flag, fx - ctx.measureText(flag).width, y + IN + 6);
      ink(EX.accent); sf(20, 800);
      var od = fmtOdds(it.odds);
      ctx.fillText(od, fx - ctx.measureText(od).width, y + IN + 34);
      ink(EX.ink3); sf(12, 500);
      var st = '¥' + stakeOf(1);
      ctx.fillText(st, fx - ctx.measureText(st).width, y + IN + 56);

      var lx = PAD + IN + RANK_W, ly = y + IN + 4;
      it.legs.forEach(function (lg, li) {
        sf(14.5, 600); ink(EX.ink);
        ctx.fillText(lg.no, lx, ly + li * LEG_H + 14);
        sf(14.5, 400);
        ink(lg.hit === true ? EX.neg : (lg.hit === false ? EX.pos : EX.ink2));
        ctx.fillText(lg.line, lx + noW, ly + li * LEG_H + 14);
        if (li < it.legs.length - 1) {
          ctx.strokeStyle = '#eef2f7';
          ctx.beginPath(); ctx.moveTo(lx, ly + li * LEG_H + 26); ctx.lineTo(lx + legsMaxW, ly + li * LEG_H + 26); ctx.stroke();
        }
      });
      y += it.h + GAP;
    });
    y = totalH - FOOT_H + 24;

    ink(EX.ink3); sf(12, 400);
    ctx.fillText('每注全腿命中计「对」；任一条腿 ✗ 即整注 ✗；任一腿无官方彩果则标「待定」、不计入判定。', PAD, y);
    ctx.fillText('投入金额：每注 ¥' + stakeOf(1) + '（' + BET_UNIT + ' 元 × ' + BET_MULT + ' 倍），本栏 ' + items.length + ' 注合计 ¥' + stakeOf(items.length) + '。', PAD, y + 24);
    ctx.fillText('本图由赛前模拟快照与赛后赛果自动比对生成，仅供结构复盘参考，不构成投注建议。', PAD, y + 48);
    return cv.toDataURL('image/png');
  }

  function showExportModal(url) {
    var old = document.getElementById('sim-export-mask');
    if (old && old.parentNode) old.parentNode.removeChild(old);
    var mask = document.createElement('div');
    mask.id = 'sim-export-mask';
    var name = fileName();
    mask.innerHTML =
      '<div class="sexp-box">' +
        '<div class="sexp-bar">' +
          '<div class="sexp-t"><b>结果长图已生成</b><span>手机长按图片即可保存 · 电脑可点「下载 PNG」或右键另存为</span></div>' +
          '<div class="sexp-acts"><a class="btn-brand" id="sexp-dl" href="' + url + '" download="' + name + '">下载 PNG</a>' +
          '<button class="btn-ghost" id="sexp-close">关闭</button></div>' +
        '</div>' +
        '<div class="sexp-scroll"><img class="sexp-img" alt="串关模拟结果长图"></div>' +
      '</div>';
    document.body.appendChild(mask);
    mask.querySelector('.sexp-img').src = url;
    function close() { if (mask.parentNode) mask.parentNode.removeChild(mask); }
    mask.querySelector('#sexp-close').addEventListener('click', close);
    mask.addEventListener('click', function (e) { if (e.target === mask) close(); });
    var dl = mask.querySelector('#sexp-dl');
    dl.addEventListener('click', function (e) {
      /* 微信/部分浏览器不支持 download 属性：给出提示，保留长按保存路径 */
      var ua = navigator.userAgent || '';
      if (/MicroMessenger/i.test(ua)) {
        e.preventDefault();
        window.alert('在微信内无法直接下载：请长按上方图片，选择「保存图片」到手机相册。');
      }
    });
  }

  /* ------------------------------------------------------------ 事件绑定 */
  var bound = false;   // 事件委托只挂一次（renderSim 会反复重建 DOM，document 级委托不受影响）
  function bind() {
    if (!bound) {
      bound = true;
      U.on(document, 'click', '[data-sday]', function (e, t) {
        state.day = t.dataset.sday;
        U.$$('[data-sday]').forEach(function (b) { b.classList.toggle('on', b === t); });
        save(); renderSim();
        /* 状态条随「复盘 / 实时」口径切换，避免复盘页仍显示连接官方接口 */
        if (global.JX.renderStatus) global.JX.renderStatus();
      });
      U.on(document, 'click', '[data-scombo]', function (e, t) {
        state.combo = t.dataset.scombo;
        U.$$('[data-scombo]').forEach(function (b) { b.classList.toggle('on', b === t); });
        syncK();                       // 双玩法搭配模式：关数回到「今日预测结果数之和」那一档
        save(); renderSim();
      });
      U.on(document, 'click', '[data-sk]', function (e, t) {
        state.k = +t.dataset.sk;
        U.$$('[data-sk]').forEach(function (b) { b.classList.toggle('on', b === t); });
        save(); renderSim();
      });
      U.on(document, 'click', '[data-ssort]', function (e, t) {
        state.sortBy = t.dataset.ssort === 'ev' ? 'ev' : 'p';
        U.$$('[data-ssort]').forEach(function (b) { b.classList.toggle('on', b === t); });
        save(); renderSim();
      });
      U.on(document, 'click', '[data-sreuse]', function (e, t) {
        state.maxReuse = Math.max(0, +t.dataset.sreuse || 0);
        U.$$('[data-sreuse]').forEach(function (b) { b.classList.toggle('on', b === t); });
        save(); renderSim();
      });
      U.on(document, 'click', '[data-srange]', function (e, t) {
        var parts = t.dataset.srange.split('-');
        state.oddsMin = +parts[0]; state.oddsMax = +parts[1];
        save(); renderSim();
      });
      U.on(document, 'click', '[data-ssrc]', function (e, t) {
        state.src = t.dataset.ssrc === 'shot' ? 'shot' : 'official';
        U.$$('[data-ssrc]').forEach(function (b) { b.classList.toggle('on', b === t); });
        save(); renderSim();
      });
      U.on(document, 'click', '[data-simexport]', function () { exportPNG(); });
      U.on(document, 'click', '[data-rvexport]', function () { exportReviewPNG(); });
      /* ---- 手动混合组合：勾选场次 / 搭配玩法 / 清空 ---- */
      U.on(document, 'click', '[data-smmid]', function (e, t) {
        var mid = t.dataset.smmid;
        if (!state.manual[state.day]) state.manual[state.day] = {};
        if (t.checked) {
          /* 勾选场次：默认把该场全部可用玩法一起加入，用户可再自行增删 */
          if (!state.manual[state.day][mid] || !state.manual[state.day][mid].length) {
            var g = manualPool().filter(function (x) { return x.mid === mid; })[0];
            var plays = g ? Object.keys(g.avail).filter(function (pl) { return g.avail[pl]; }) : [];
            state.manual[state.day][mid] = plays;
          }
        } else {
          delete state.manual[state.day][mid];
        }
        save(); renderSim();
      });
      U.on(document, 'click', '[data-smplay]', function (e, t) {
        var parts = t.dataset.smplay.split('|');
        var mid = parts[0], play = parts.slice(1).join('|');
        if (!state.manual[state.day]) state.manual[state.day] = {};
        var sel = state.manual[state.day][mid] || (state.manual[state.day][mid] = []);
        var i = sel.indexOf(play);
        if (i > -1) sel.splice(i, 1); else sel.push(play);
        if (!sel.length) delete state.manual[state.day][mid];   // 玩法清空＝移除该场
        save(); renderSim();
      });
      U.on(document, 'click', '[data-smclear]', function () {
        state.manual[state.day] = {};
        save(); renderSim();
      });
    }
    var incl = U.byId('sim-incl');   // 该元素随 DOM 重建，需每次重挂
    if (incl) incl.addEventListener('change', function () { state.inclModel = this.checked; save(); renderSim(); });
  }

  JX.renderSim = renderSim;
  /* 供启动器/状态条判断：昨日复盘只读赛前快照 + 官方开奖静态产物，不连官方接口 */
  JX.simIsReview = function () { return state.day === 'review'; };
  JX.simExportPNG = exportPNG;
  /* 供测试/外部调用：直接返回当前结果的 PNG dataURL（无结果时返回 null） */
  JX.simExportDataURL = function () { return lastSim ? drawSimPNG(lastSim) : null; };
  /* 测试/调试用：取最近一次计算结果（tools/sim-compose-test.js 用它精确校验
     腿赔率=最低 SP、腿概率=各结果概率相加 等口径） */
  JX.simLast = function () { return lastSim; };
  /* 异步加载昨日复盘数据（api/sim-review.json）；严格日期门禁在 reviewCard() 里执行 */
  JX.setSimReview = function (doc) {
    simReview = doc || null;
    if (state.day === 'review') renderSim();
  };
  /* 策略对照历史：单独取（30 天 × 每档一行），只用于「近 7/30 日累计」 */
  JX.setCompareHistory = function (doc) {
    compareHist = doc || null;
    if (state.day === 'review') renderSim();
  };
  if (typeof fetch === 'function') {
    fetch((global.JX_BASE || '') + 'api/sim-review.json?t=' + Date.now(), { cache: 'no-store' }).then(function (r) {
      return r.ok ? r.json() : null;
    }).then(function (doc) {
      if (doc && doc.businessDate) { simReview = doc; if (state.day === 'review') renderSim(); }
    }).catch(function () { /* 无复盘数据：昨日复盘保持空态 */ });
    fetch((global.JX_BASE || '') + 'api/sim-compare-history.json?t=' + Date.now(), { cache: 'no-store' }).then(function (r) {
      return r.ok ? r.json() : null;
    }).then(function (doc) {
      if (doc && Array.isArray(doc.rows)) { compareHist = doc; if (state.day === 'review') renderSim(); }
    }).catch(function () { /* 无对照历史：累计块不显示 */ });
  }
})(window);
