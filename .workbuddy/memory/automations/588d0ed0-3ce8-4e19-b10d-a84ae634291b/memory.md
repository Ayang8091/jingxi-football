# 竞析 JINGXI 每日流水线 — 执行记录

## 2026-12-18 21:03 (北京时间；TODAY=2026-12-18, YESTERDAY=2026-12-17)
- 快照刷新成功：可分析 16 场（数据时间 12-17 20:42）。
- sim-snapshot 生成 12-17 / 12-18 各 1344 组参数。
- 今日锁定：8 场，无新增补锁。
- 昨日审计：官方赛果 0 场（尚未开奖），无漏锁，补录 0 / 无法补录 0。
- 昨日抓结果：8 场全部"暂无开奖结果"，新增 0。
- accuracy.json / sim-review.json 均重写为 12-17 的 0/0（rate=null）。
- 截图投喂复盘跳过（api/inbox/linked.json 不存在）。
- **未发布**：昨日官网尚未开奖，按兜底规则跳过。线上 accuracy businessDate 仍为 2026-12-16（16/61=26.23%），curl 校验通过。
- 结论：昨日尚未开奖，明日再验证。

## 2026-12-18 21:00 (北京时间；TODAY=2026-12-19, YESTERDAY=2026-12-18)
- 快照刷新成功：可分析 37 场（数据时间 12-18 20:54）。
- sim-snapshot 生成 12-18/12-19/12-20 各 1344 组参数。
- 今日锁定：12-19 共 18 场（当日首次全量锁定，无补锁）。
- 昨日审计：官方 1 场 / 已锁 1 场 / 补录 0 / 无法补录 0，无漏锁。
- 昨日抓结果：新增 1 场（周五001 已开奖），暂无 7 场。
- 准确率重写：4/9 = 44.44%（胜平负 1/1、让球 0/1、总进球 1/2、半全场 1/2、比分 1/3）。
- 串关复盘 0/0（仅 1 场已开奖，不足以成串）；截图投喂复盘跳过（linked.json 缺失）。
- **已发布**：有实质变化（新增赛果 1 + accuracy/sim-review 重写）。shareLink 沿用既有 app。
- 线上校验：accuracy.businessDate=2026-12-18 = YESTERDAY，PASS。

## 2026-12-19 21:00 (北京时间；TODAY=2026-12-19, YESTERDAY=2026-12-18)
- 时区修正：系统本地已是 CST(+0800)，`date -v+8H` 会多算一天；以上下文权威时间取 TODAY=12-19 / YESTERDAY=12-18。
- 快照刷新成功：可分析 32 场（数据时间 12-19 20:53:53）。sim-snapshot 生成 12-19/12-20/12-21 各 1344 组。
- 今日锁定：12-19 共 19 场，无新增可补锁。
- 昨日审计：官方 8 场 / 已锁 8 场 / 补录 0 / 无法补录 0，无漏锁。
- 昨日抓结果：8 场齐全，无新增。accuracy 跳过重写：23/72=31.94%。
- 串关复盘：795/6224=12.8%（仅 computedAt 刷新）；截图投喂复盘跳过（linked.json 缺失）。
- **未发布**：线上 accuracy 与本地全字段一致、sim-review 除 computedAt 外全字段一致，无实质变化。
- 线上校验：accuracy.businessDate=2026-12-18 = YESTERDAY，PASS。

## 2026-12-20 21:03 (北京时间；TODAY=2026-12-20, YESTERDAY=2026-12-19)
- 时区：系统本地已 CST(+0800)，`date -v+8H` 会多算一天；以本地时间取 TODAY=12-20 / YESTERDAY=12-19。
- 快照刷新成功：可分析 17 场（数据时间 12-20 20:59）。sim-snapshot 生成 12-20/12-21 各 1344 组。
- 今日锁定：12-20 共 15 场，无新增可补锁。
- 昨日审计：官方 19 场 / 已锁 19 场 / 补录 0 / 无法补录 0，无漏锁。
- 昨日抓结果：19 场齐全，无新增。accuracy 跳过重写：44/171=25.73%。
- 串关复盘：1370/8587=16.0%（仅 computedAt 刷新）；截图投喂复盘跳过（linked.json 与 inbox-review.js 均缺失）。
- **未发布**：线上 accuracy/sim-review 与本地除 computedAt 外全字段一致，lock-audit 仅时间戳刷新，无实质变化。
- 线上校验：accuracy.businessDate=2026-12-19 = YESTERDAY，PASS。

## 2026-12-21 21:30 (北京时间；TODAY=2026-12-21, YESTERDAY=2026-12-20)
- 时区：本地 CST(+0800)，`date -v+8H` 会多算一天（得 12-22）；以本地时间取 TODAY=12-21 / YESTERDAY=12-20。
- 快照刷新成功：可分析 4 场（数据时间 12-21 21:27:40）。sim-snapshot 生成 12-21 共 1344 组 / 4 场腿池。
- 今日锁定：12-21 共 5 场，无新增可补锁。
- 昨日审计：官方 15 场 / 已锁 15 场 / 补录 0 / 无法补录 0，无漏锁。
- 昨日抓结果：15 场齐全，无新增。accuracy 跳过重写：36/135=26.67%。
- 串关复盘：806/8887=9.1%（仅 computedAt 刷新，核心数据线上一致）；截图投喂复盘跳过（linked.json 与 inbox-review.js 均缺失）。
- **未发布**：线上 accuracy 全字段一致、sim-review 除 computedAt 外全字段一致、lock-audit 仅时间戳刷新，无实质变化。
- 线上校验：accuracy.businessDate=2026-12-20 = YESTERDAY，PASS。

## 2026-12-21 21:32 (重复触发，距上轮 1 分钟；TODAY=12-21, YESTERDAY=12-20)
- 增量重跑，结果与 21:30 轮完全一致：锁定 5 场（补锁 0）、审计 15/15/0/0、赛果 15 场齐全无新增、accuracy 36/135=26.67% 跳过重写、串关 806/8887=9.1%、截图复盘跳过。
- 无实质变化，未发布；线上 accuracy.businessDate=2026-12-20 = YESTERDAY，PASS。

## 2026-12-22 21:00 (北京时间；TODAY=12-22, YESTERDAY=12-21)
- 时区：本地 CST(+0800)，`date -v+8H` 会多算一天（得 12-23）；以本地时间取 TODAY=12-22 / YESTERDAY=12-21。
- 快照刷新成功：可分析 3 场（数据时间 12-22 20:57:42）。sim-snapshot 生成 12-22 共 1344 组 / 3 场腿池。
- 今日锁定：12-22 共 3 场，无新增可补锁。
- 昨日审计：官方 5 场 / 已锁 5 场 / 补录 0 / 无法补录 0，无漏锁。
- 昨日抓结果：5 场齐全，无新增。accuracy 跳过重写：10/44=22.73%。
- 串关复盘：387/2846=13.6%（仅 computedAt 刷新，核心数据线上一致）；截图投喂复盘跳过（linked.json 与 inbox-review.js 均缺失）。
- **未发布**：线上 accuracy 全字段一致（含 computedAt）、sim-review 仅 computedAt 不同、lock-audit 核心一致，无实质变化。
- 线上校验：accuracy.businessDate=2026-12-21 = YESTERDAY，PASS。

## 2026-12-23 23:40 (北京时间；TODAY=12-23, YESTERDAY=12-22)
- 时区：本地 CST(+0800)，按本地时间取 TODAY=12-23 / YESTERDAY=12-22。
- 快照刷新失败（官方接口未返回可分析赛事），保留旧快照（数据时间 12-22 20:57:42，3 场）。sim-snapshot 仅生成 12-22 1344 组。
- 今日锁定：12-23 共 0 场，补锁 0（旧快照无 12-23 场次）。
- 昨日审计：官方 3 场 / 已锁 3 场 / 补录 0 / 无法补录 0，无漏锁。赛果 3 场齐全无新增。
- accuracy 跳过重写：5/26=19.23%；串关复盘 119/1445=8.2%（仅 computedAt 刷新）；截图投喂复盘跳过（linked.json 缺失）。
- **未发布**：线上 accuracy 全字段一致、sim-review 与 lock-audit 核心字段一致，无实质变化。
- 线上校验：accuracy.businessDate=2026-12-22 = YESTERDAY，PASS（线上首页 HTTP 200）。

## 2026-12-24 21:13 (北京时间；TODAY=12-24, YESTERDAY=12-23)
- 时区：本地 CST(+0800)，按本地时间取 TODAY=12-24 / YESTERDAY=12-23（`date -v+8H` 会多算一天）。
- 快照刷新成功：6 场，但官方仅挂出 2026-12-26（remoteUpdate 12-24 20:57:26）；sim-snapshot 生成 12-26 共 1344 组。
- 今日锁定 12-24：0 场（快照无今日场次，脚本提示无可锁定场次，exit 1）。
- 昨日审计：官方 0 场，跳过；lock-audit 新增 12-23 条目 status=no-official-data（补录 0 / 无法补录 0）。
- 昨日 fetch-results / verify-accuracy：因 12-23 锁定文件不存在均 exit 1，未重写 accuracy.json；串关复盘与截图复盘前置条件不满足均跳过。
- **未发布**：昨日官网无开奖（无赛事），按兜底规则跳过；线上 accuracy.businessDate=2026-12-22 ≠ 12-23，属于昨日未开奖而非发布失效。
- 结论：昨日尚未开奖，明日再验证。

## 2026-12-25 23:01 (北京时间；TODAY=12-25, YESTERDAY=12-24)
- 时区：本地 CST(+0800)，按本地时间取 TODAY=12-25 / YESTERDAY=12-24。
- 快照刷新成功：13 场（数据时间 12-25 21:45:01）；sim-snapshot 生成 12-26 / 12-27 各 1344 组。
- 今日锁定 12-25：0 场，补锁 0（快照仅挂出 12-26/12-27，脚本 exit 1）。
- 昨日审计：官方 0 场（尚未开奖），跳过；lock-audit 新增 12-24 条目 status=no-official-data（0/0/0）。
- 昨日 fetch-results / verify-accuracy：因 12-24 锁定文件不存在均 exit 1，未重写 accuracy.json；串关复盘与截图复盘前置条件不满足均跳过。
- **未发布**：昨日官网尚未开奖，按兜底规则跳过；线上 accuracy.businessDate=2026-12-22 ≠ 12-24 属未开奖而非发布失效（线上首页与 accuracy.json HTTP 200）。
- 结论：昨日尚未开奖，明日再验证。

## 2026-12-26 21:03 (北京时间；TODAY=12-26, YESTERDAY=12-25)
- 时区：本地 CST(+0800)，按本地时间取 TODAY=12-26 / YESTERDAY=12-25。
- 快照刷新成功：23 场（数据时间 12-26 20:58:53）；sim-snapshot 生成 12-26/12-27/12-28 各 1344 组。
- 今日锁定 12-26：17 场，无新增可补锁。
- 昨日审计：官方 0 场，跳过；lock-audit 新增 12-25 条目 status=no-official-data（0/0/0）。
- 昨日 fetch-results / verify-accuracy：因 12-25 锁定文件不存在均 exit 1，未重写 accuracy.json；串关复盘与截图投喂复盘前置条件不满足均跳过。
- **未发布**：昨日官网无赛事/无开奖，按兜底规则跳过；线上 accuracy.businessDate=2026-12-22 ≠ 12-25 属未开奖而非发布失效（线上首页与 accuracy.json HTTP 200）。
- 结论：昨日尚未开奖，明日再验证。

## 2026-12-27 21:08 (北京时间；TODAY=12-27, YESTERDAY=12-26)
- 时区：本地 CST(+0800)，按本地时间取 TODAY=12-27 / YESTERDAY=12-26。
- 快照刷新成功：8 场（数据时间 12-27 21:05:09）；sim-snapshot 生成 12-27/12-28 各 1344 组 / 4 场腿池。
- 今日锁定 12-27：5 场，无新增可补锁。
- 昨日审计：官方 17 场 / 已锁 17 场 / 补录 0 / 无法补录 0，无漏锁；赛果 17 场齐全无新增。
- accuracy 跳过重写：37/153=24.18%；串关复盘 834/8927=9.3%（仅 computedAt 刷新）；截图投喂复盘跳过（linked.json 缺失）。
- **未发布**：今日 17:00 轮已完成实质同步，本轮线上 accuracy 全字段一致、sim-review 与 lock-audit 仅时间戳不同，无实质变化。
- 线上校验：accuracy.businessDate=2026-12-26 = YESTERDAY，PASS。

## 2026-12-28 23:20 (北京时间；TODAY=12-28, YESTERDAY=12-27)
- 时区：本地 CST(+0800)，按本地时间取 TODAY=12-28 / YESTERDAY=12-27。
- 快照刷新成功：4 场（数据时间 12-28 21:56:32）；sim-snapshot 生成 12-28/12-29 各 1344 组。
- 今日锁定 12-28：4 场，无新增可补锁。
- 昨日审计：官方 6 场 / 已锁 6 场 / 补录 0 / 无法补录 0，无漏锁；赛果 6 场齐全无新增。
- accuracy 跳过重写：14/54=25.93%；串关复盘 176/3070=5.7%（仅 computedAt 刷新）；截图投喂复盘跳过（linked.json 缺失）。
- **未发布**：线上 accuracy 全字段一致、sim-review 仅 computedAt 不同；本地 lock-audit 的 12-27 条目因重跑覆盖丢失了 14:26 轮的 backfilled=1 记录（线上仍保留），发布反而会退化线上数据，故跳过。
- 线上校验：accuracy.businessDate=2026-12-27 = YESTERDAY，PASS（线上首页 HTTP 200）。

## 2026-12-29 23:26 (北京时间；TODAY=12-29, YESTERDAY=12-28)
- 时区：本地 CST(+0800)，按本地时间取 TODAY=12-29 / YESTERDAY=12-28。
- 快照刷新成功：23 场（数据时间 12-29 21:55:35）；sim-snapshot 生成 12-29 1344 组/15 场腿池、12-30 1344 组/8 场腿池。
- 今日锁定 12-29：16 场，无新增可补锁。
- 昨日审计：官方 4 场 / 已锁 4 场 / 补录 0 / 无法补录 0，无漏锁；赛果 4 场齐全无新增。
- accuracy 跳过重写：12/35=34.29%；串关复盘 255/1418=18.0%（仅 computedAt 刷新）；截图投喂复盘跳过（linked.json 与 inbox-review.js 缺失）。
- **未发布**：线上 accuracy 全字段一致、sim-review 与 lock-audit 仅时间戳不同，无实质变化（今日早轮已同步）。
- 线上校验：accuracy.businessDate=2026-12-28 = YESTERDAY，PASS。

## 2026-12-30 23:53 (北京时间；TODAY=12-30, YESTERDAY=12-29)
- 时区：本地 CST(+0800)，按本地时间取 TODAY=12-30 / YESTERDAY=12-29。
- 快照刷新成功：9 场（数据时间 12-30 21:57:11）；sim-snapshot 生成 12-30 1344 组/8 场腿池、12-31 1344 组/1 场腿池。
- 今日锁定 12-30：9 场，无新增可补锁。
- 昨日审计：官方 16 / 已锁 16 / 补录 0 / 无法补录 0，无漏锁；赛果 16 场齐全无新增。
- accuracy 跳过重写：25/144=17.36%；串关复盘 447/9632=4.6%（仅 computedAt 刷新）；截图投喂复盘跳过（linked.json 缺失）。
- **未发布**：线上 accuracy 全字段一致、sim-review 与 lock-audit 仅时间戳不同，无实质变化（今日 16:23 轮已同步）。
- 线上校验：线上路径为 /api/accuracy.json?sharecode=24VCH5LUFC（根路径 accuracy.json 为 404），businessDate=2026-12-29 = YESTERDAY，PASS。

## 2027-01-01 01:20 (北京时间；TODAY=2027-01-01, YESTERDAY=2026-12-31)
- 时区：本地 CST(+0800)，按本地时间取 TODAY=2027-01-01 / YESTERDAY=2026-12-31（`date -v+8H` 会多算一天）。
- 快照刷新成功：9 场（数据时间 2026-12-31 21:32:40）；sim-snapshot 生成 2027-01-01 1344 组 / 9 场腿池。
- 今日锁定 2027-01-01：9 场，无新增可补锁。
- 昨日审计：官方 1 / 原已锁 1 / 补录 0 / 无法补录 0，无漏锁；赛果 1 场齐全无新增。
- accuracy 跳过重写：2/9=22.22%；串关复盘 0/0=—（仅 computedAt 刷新）；截图投喂复盘跳过（linked.json 缺失）。
- **未发布**：线上 accuracy 全字段一致、sim-review 除 computedAt 外全字段一致、lock-audit 核心一致，无实质变化（01:16 轮已同步）。
- 线上校验：/api/accuracy.json?sharecode=24VCH5LUFC businessDate=2026-12-31 = YESTERDAY，PASS。

## 2027-01-01 21:00 (北京时间；TODAY=2027-01-01, YESTERDAY=2026-12-31)
- 时区：本地 CST(+0800)，按本地时间取 TODAY=2027-01-01 / YESTERDAY=2026-12-31（`date -v+8H` 会多算一天）。
- 快照刷新成功：39 场（数据时间 2027-01-01 20:49:25）；sim-snapshot 生成 01-01/01-02/01-03 各 1344 组（耗时约 9 分钟）。
- 今日锁定 2027-01-01：9 场，无新增可补锁。
- 昨日审计：官方 1 / 原已锁 1 / 补录 0 / 无法补录 0，无漏锁；赛果 1 场齐全无新增。
- accuracy 跳过重写：2/9=22.22%；串关复盘 0/0=—（仅 computedAt 刷新）；截图投喂复盘跳过（linked.json 与 inbox-review.js 缺失）。
- **未发布**：线上 accuracy 全字段一致、sim-review 除 computedAt 外全字段一致、lock-audit 核心一致，无实质变化（01:16/01:20 轮已同步）。
- 线上校验：index.html HTTP 200；/api/accuracy.json?sharecode=24VCH5LUFC businessDate=2026-12-31 = YESTERDAY，PASS。
