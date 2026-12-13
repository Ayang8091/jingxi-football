# 竞析 JINGXI · 中国竞彩足球数据分析中心

一个零依赖的纯静态站点：**竞彩足球赛事概率预测与价值分析**。所有概率由 Dixon-Coles 修正泊松模型从 λ 参数实时计算，并与竞彩官方 SP 去水后的市场隐含概率对比，只有正期望（EV > 1%）的方向才进入推荐池。

> ⚠️ 本项目是**数据分析与信息展示**工具，不销售彩票、不接受投注、不代购、不返奖、不提供任何投注入口。站内赛事与战绩数据当前为标注清晰的**演示样本（DEMO）**。请通过中国体育彩票实体网点合法购彩，未满 18 周岁禁止购彩。

---

## 在线访问

**国内直连（推荐 · 手机微信可直接打开）：**

```
https://jingxi-football.app.workbuddy.host/
```

**GitHub Pages 镜像：**

```
https://<你的用户名>.github.io/<仓库名>/
```

### 部署到 GitHub Pages（一键脚本）

GitHub 规定必须由账号授权才能创建仓库与推送代码，这是平台侧的硬性要求，任何工具都无法代你完成。因此首次部署需要一个 Personal Access Token，**只需这一次**：

1. 打开 https://github.com/settings/tokens/new
2. Note 填 `jingxi-deploy`，Expiration 选 `7 days`
3. 只勾选 **`repo`** 权限，点 **Generate token**
4. 复制 `ghp_` 开头的字符串，执行：

```bash
GITHUB_TOKEN=ghp_xxxxxxxx bash tools/deploy-github.sh
```

脚本会自动跑完五步：校验 token → 创建仓库 → 推送代码 → 开启 GitHub Pages → 轮询构建状态并输出访问地址。

token 仅在本次运行中使用，不会写入 `.git/config`，也不会进入任何提交记录。用完请到 https://github.com/settings/tokens 删除。

> 若 `github.com` 连接超时（国内网络常见），推送可能失败；此时直接使用上面的国内直连地址即可，站点功能完全一致。

## 页面结构

| 页面 | 文件 | 内容 |
| --- | --- | --- |
| 今日预测 | `index.html` | 赛事列表、日期切换（今日/明日/后天）、玩法与联赛筛选、置信度/EV 排序、当日核心推荐 |
| 单场剖析 | `match.html?id=<赛事ID>` | 八维拆解：基本面 · 交锋史 · 阵容伤停 · 欧亚盘口 · 进球分布 · 比分矩阵 · 结论仓位 · 风险 |
| 串关搭配 | `parlay.html` | 独立工作台（数据与主站联动）：候选腿池勾选、自动选号 2~4 腿、当期赔率/投入可编辑锁定、参考期可清除、倍投/固定投入双模式 |
| 模型与方法 | `model.html` | 预测流水线、Dixon-Coles 公式、全部参数公开、校准曲线、资金管理、模型局限 |
| 战绩公示 | `records.html` | 命中率 / ROI / 最大回撤 / 连红连黑、按玩法与联赛拆分、注单流水、月度复盘 |
| 数据看板 | `dashboard.html` | 联赛特征基准、攻防效率 xG 榜、盘口异动榜、模型健康度 Brier / ECE 趋势 |
| 合规与数据源 | `compliance.html` | 合规边界、理性购彩、数据来源与更新机制、免责声明 |

## 数据更新：真实接口接入

页面顶部状态条右侧的 **「数据更新」按钮** 点击即连接中国体育彩票官方接口刷新数据：

```
https://webapi.sporttery.cn/gateway/jc/football/getMatchCalculatorV1.qry
```

- 返回真实竞彩赛程与胜平负 / 让球 / 总进球 / 比分 / 半全场 SP，浏览器直连（官方接口已开启 CORS）。
- **多通道抓取链**：直连（两次，其中一次补正 Referer）→ 公共 CORS 中继 → 上次成功快照 → 演示数据；
  任一环节失败自动降级，接口不可达时按初版形态安静展示演示数据，不弹错误横幅。
- 接入后自动切换为**实时模式**：λ 由赔率去水后的市场隐含概率反解，全部概率/EV 仍由模型实时计算；缺少 xG / 伤停 / 交锋 / 亚指的字段以占位说明如实降级，不显示假数据。
- 接口不可用时自动回退（优先展示上次成功的实时快照），数据缓存于 localStorage，刷新失败仍可离线浏览。

### 截图投喂数据池（各网站赛果/预测截图）

原端口机制已下线（足彩狗数据不完整、映射端口为同源数学变换）。现由独立入口 `inbox.html` 承接「上传 → OCR 原文存档 → 官方赛程骨架点选复核 → 联动写入 + 快照池 → 各栏目展示 → 次日复盘」全流程。投喂窗独立，但数据联动全站；官方实时入口不受影响。

| 环节 | 实现 | 产物 |
| --- | --- | --- |
| 上传入口 | `inbox.html` + `assets/js/pages-inbox.js`，`POST /api/inbox/upload`（base64） | `api/inbox/uploads/` |
| OCR 存档 | `tools/inbox_ocr.py`（Vision）由 `tools/inbox-ocr.js` 编排，原文逐行存档供核对 | `api/inbox/recognized/<id>.json` |
| 批量联动复核 | 按官方 `subMatchList` 生成 20 行骨架，逐场点选「胜平负/总进球/半全场」；`POST /api/inbox/link` | `api/inbox/linked.json` |
| 快照池 | `tools/inbox-link.js` 每次保存只追加一份不可变批次快照（含原图哈希、OCR 原文、三列预测） | `api/inbox/snapshots/*.json` |
| 栏目联动 | 首页赛事清单按 `matchNumStr` 加「外部 胜/2球/胜胜」角标；导出图页脚标注来源；合规页列三类隔离数据源 | — |
| 次日复盘 | `tools/inbox-review.js` 按比赛编号取官方开奖判三列命中；`POST /api/inbox/review-run` | `api/inbox/review.json` |
| 统计分析 | `tools/inbox-analyze.js`，仅统计归档数据 | `api/inbox/stats.json` |

**隔离边界**：投喂链路**只读**官方 `api/snapshot.json` 的比赛编号/队名/联赛与开奖结果；**绝不写回** `api/snapshot.json`、`api/accuracy.json`、`api/sim-review.json`。官方实时赛程、赔率与昨日复盘独立运行。总账见 `api/inbox/manifest.json`。

**两种运行模式**：

- 本地（全功能）：`node tools/inbox-server.js`，访问 `http://127.0.0.1:8100/inbox.html`。
- 静态托管（只读）：上传/点选/复盘按钮禁用，展示已归档的 `linked.json` / `review.json` / `stats.json`；这些文件随站点发布。

**OCR 口径（重要）**：Vision 对「今日看点」这类艺术字渐变表格的整图/表头/单元格识别均输出乱码（实测不确定行 100%），放大灰度也无收益。因此不承诺全自动识别；改为**以官方赛程为骨架、按场次点选复核**，OCR 原文仅作对照参考。低置信度标记与人工复核能力保留，不构成任何投注建议。

回归验证：上传 → OCR 存档 → 20 场点选联动 → 快照池 → 首页角标/导出署名 → 次日复盘（实测判定 12 项命中 5 项）全链路跑通，测试数据已清理。

### 串关搭配栏目

基于《升级版利润测算表》的**倍投（追投）算法**逐格复刻并与原表校验一致：

```
出票额(n) = (累投(n-1) + 日利润 × n) / (赔率 − 1)    // 向上取偶，与 Excel EVEN 一致
```

- 支持逐期赔率切换与续投变体（起始累投、首期目标 0）。
- 每期命中即覆盖全部累计投入并实现目标利润；未中则进入下一期加倍。
- 风险面板如实量化：全周期不中概率 = q^N、峰值资金占用、期望资金效率、平均全灭周期。
- 串关组合由模型筛选的正 EV 单腿聚合生成，明确标注「历史水位下可能长时间无正 EV 推荐」。

## 技术实现

```
jingxi/
├── index.html / match.html / model.html / records.html / dashboard.html / compliance.html
├── assets/
│   ├── css/main.css          # 设计系统（CSS 变量 + 数据密集型排版）
│   └── js/
│       ├── data.js           # 数据层：内置演示快照（实时模式下仅作回退）
│       ├── datasource.js     # 数据源：官方接口接入 + 规范化 + λ 反解 + demo/live 状态机
│       ├── parlay.js         # 串关引擎：倍投计划 + 组合构建 + 风险测算
│       ├── core.js           # 引擎：模型计算 + SVG 图表 + 页面骨架
│       ├── app.js            # 首页赛事列表 + 状态条 / 数据更新按钮
│       ├── pages-parlay.js   # 串关搭配页
│       ├── pages-match.js    # 单场剖析页（含真实数据降级块）
│       ├── pages-model.js    # 模型方法论页
│       ├── pages-data.js     # 战绩公示 + 数据看板
│       ├── pages-law.js      # 合规页
│       └── boot.js           # 启动路由（订阅数据源变化重渲染）
└── tools/
    ├── calibrate-demo-data.js  # 演示数据校准脚本
    ├── data.backup.js          # 校准前的数据备份
    ├── deploy-github.sh        # GitHub Pages 一键部署
    ├── fixtures/               # 官方接口真实响应快照（测试夹具）
    └── render-test.js          # jsdom 渲染冒烟测试（7 页面 × demo/live 双模式）
```

**零外部依赖**：不使用任何前端框架、CDN 或第三方资源，全部 CSS 与 SVG 自绘。离线可用、加载快、无脚本注入风险，总体积约 284KB。

### 核心设计：数据与视图解耦

`data.js` 只保存**原始输入**（λ、竞彩 SP、盘口、历史战绩）。公平赔率、去水边际、价值 EV、凯利分数、建议仓位等**派生指标全部由 `core.js` 在渲染时实时计算**——从根本上杜绝"表里的数字和公式对不上"。

接入真实数据源时，只需把 `data.js` 的静态对象替换为异步 fetch 逻辑，六个页面零改动。

### 模型自洽性验证

页面上的概率不是写死的。同一场比赛中：

- 胜 + 平 + 负 概率之和 ≡ 1
- 总进球分布概率之和 ≡ 1
- 比分矩阵所有格子概率之和 ≡ 1

```
$ node -e 'global.window=global; require("./assets/js/data.js"); require("./assets/js/core.js");
  const D=global.JX_DATA; let bad=0;
  for(const m of D.matches){const r=global.JX.model(m);
    if(Math.abs(r.w+r.d+r.l-1)>1e-9) bad++;}
  console.log("概率异常:", bad);'
概率异常: 0
```

## 本地运行

站点是纯静态文件，任意静态服务器均可：

```bash
# 方式一：Python
python3 -m http.server 8787

# 方式二：Node
npx serve .

# 然后浏览器打开 http://127.0.0.1:8787/index.html
```

直接双击 `index.html` 也能运行（无任何跨域请求）。

## 开发工具

```bash
# 渲染冒烟测试（需先安装 jsdom）
npm install jsdom
node tools/render-test.js

# 演示数据校准：按各玩法真实返奖率反解市场隐含概率，保证 SP 与模型概率自洽
node tools/calibrate-demo-data.js

# 昨日验证测试（演示数据判定 + 真实准确率链路）
node tools/verify-yesterday-test.js
node tools/verify-accuracy-test.js
```

### 真实准确率流水线（赛前锁定 → 赛后开奖 → 判定）

首页「昨日」视图优先读取 `api/accuracy.json`（真实），无数据时回退到演示样本。生成真实数据分三步：

```bash
# ① 赛前：从官方快照锁定当日推荐快照（含 matchId），按业务日存档
node tools/lock-predictions.js --date 2026-12-11

# ② 赛后：按锁定的 matchId 逐个查中国体彩网官方开奖接口，存档彩果
node tools/fetch-results.js --date 2026-12-11

# ③ 判定：赛前推荐 vs 官方彩果逐条比对，输出 api/accuracy.json 供前端展示
node tools/verify-accuracy.js --date 2026-12-11
```

### 串关模拟「昨日复盘」流水线（赛前快照 → 赛后复盘）

串关模拟页日期栏最左侧「昨日复盘」读取 `api/sim-review.json`，按北京时间昨日门禁展示。生成分两步：

```bash
# ① 赛前：遍历所有可点参数组合（业务日 × 8 模式 × 关数 2/3/4 × 7 赔率区间），
#    读取页面引擎的注集（概率优先 + 单腿复用上限），并同时保存旧/新两套对照注集，
#    按业务日快照到 api/cache/sim-snapshots/<date>.json；review-sim.js 次日并排判定，
#    写入 api/sim-review.json 的 compare 与 api/sim-compare-history.json（近 7 日累计）
node tools/snapshot-sim.js --date 2026-12-11

# ② 赛后：快照注集 vs 官方彩果逐腿判定，输出 api/sim-review.json 供前端展示
node tools/review-sim.js --date 2026-12-11
```

- 判定口径：一条腿 = 一场 + 玩法 + 若干选项（复式覆盖），任一选项命中即该腿中；整注全腿命中计「对」，任一腿无官方彩果则该注不计入。
- 汇总维度：总体 / 按搭配模式 / 按关数 / 按赔率区间 的命中数、判定数、命中率，另附命中与未中样例各 20 条。
- 中间产物 `api/cache/sim-snapshots/`（本地 .gitignore，不入库）；最终 `api/sim-review.json` 随站点发布。
- **日期门禁**：仅当 `api/sim-review.json` 的 `businessDate` **严格等于昨日**才展示复盘统计；历史批次或无数据均显示空态，绝不冒充昨日。
- 测试：`node tools/sim-review-test.js`（判定口径单测 + 全链路产物 + 前端门禁渲染）。

- 开奖接口：`webapi.sporttery.cn/gateway/uniform/football/getFixedBonusV1.qry?clientCode=3001&matchId=X`（返回 `matchResultList`：HAD/HHAD/TTG/CRS/HAFU）。原 `getMatchResultV1` 被目标站 WAF 拦截，故改用此接口。
- `lock-predictions` / `fetch-results` 的中间产物在 `api/cache/`（本地.gitignore，不入库）；最终 `api/accuracy.json` 会随站点发布。
- 判定口径：胜平负 / 让球 / 总进球 / 半全场 / 比分五玩法逐条判定；彩果 code 映射 H/D/A、比分 `2:1`、半全场 `A:H`。
- **日期门禁**：首页「昨日」按北京时间动态计算昨日日期，只有当 `api/accuracy.json` 的 `businessDate` **严格等于昨日**时才展示真实验证；旧批次（如历史归档 `accuracy-history-*.json`）或无数据均显示「暂无真实验证数据」空态，绝不把历史结果冒充昨日。官方接口只提供当前在售赛程、不回溯历史赛前数据，因此昨日验证必须**当日赛前锁定**（`lock-predictions`），次日开奖后跑 `fetch-results` + `verify-accuracy` 生成。

## 数据来源说明

| 数据源 | 提供内容 | 更新频率 |
| --- | --- | --- |
| 中国体育彩票官方接口 | 竞彩赛程、SP 赔率、开奖结果 | 实时直连 |
| 各网站预测截图（人工投喂） | 官方赛程骨架 + 点选复核的三列预测，写入 `linked.json` 并联动首页/导出图；次日按官方开奖出 `review.json` | 按需上传，只读官方数据，不写回 |

实时赛程与赔率仅来自官方接口；截图数据池为人工归档的补充研究数据，经复核后方可统计。中国体育彩票竞彩足球由国家体育总局体育彩票管理中心统一管理，请通过官方渠道购彩；本站内容为统计分析与概率研究，不构成投注建议。

## 免责声明

1. 本项目所有内容均基于公开数据的技术性分析与研究，仅供体育爱好者参考交流，**不构成任何投注建议、投资建议或收益承诺**。
2. 足球比赛受众多不可量化因素影响，模型输出为概率分布而非确定结论。历史表现不代表未来结果。
3. 使用者据此作出的任何决策及其后果由使用者自行承担。
4. 本项目与任何博彩公司、彩票代销平台均无隶属、代理或合作关系。

## 许可

本项目仅供学习与研究使用。
