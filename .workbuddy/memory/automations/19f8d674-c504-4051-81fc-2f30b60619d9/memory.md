# JINGXI 每日准确率 + 串关模拟复盘流水线 — 执行记录

## 2026-12-12（北京时间，首次记录）
- 环境：Node 22.23.4（darwin-arm64 指定路径存在），NODE_PATH=/Users/ay/WorkBuddy/.jingxi-testdeps/node_modules
- STEP1 make-snapshot：成功，快照 45 场可分析
- STEP2 snapshot-sim：成功，12-12/12-13/12-14 各 147 组参数；腿池 20/20/5 场
- STEP3 lock-predictions：锁定 12-12 共 20 场（新锁）
- STEP4 fetch-results：结果文件 12-11 已存在但为赛前空数据（matchCount=0，12-11 16:02 抓取）→ 用 `--force` 重抓，得 8 场有结果、0 暂无、0 失败。**经验：每日流水线若结果文件已存在需判断是否为过期空数据，必要时 --force 重抓，否则后续步骤全跳过。**
- STEP5 verify-accuracy：真实准确率 12-11 = 18/72 = 25.0%（胜平负2/8、让球6/8、总进球2/16、半全场4/16、比分4/24）
- STEP6 review-sim：前置条件 PASS（快照存在+8场赛果）→ 模拟复盘 339/2919 = 11.6%
- 产物：api/accuracy.json、api/sim-review.json、api/cache/locked/2026-12-12.json、api/cache/sim-snapshots/{12-12,12-13,12-14}.json
- 全部 6 步成功，无失败项。

## 2026-12-13（北京时间）
- 环境正常：Node 22.23.4，NODE_PATH 已设。TODAY=12-13 / YESTERDAY=12-12。
- STEP1 make-snapshot：成功，25 场可分析（数据时间 11:16:54）。
- STEP2 snapshot-sim：成功，12-13 与 12-14 各 126 组参数（腿池 20/5 场）；12-12 旧快照 147 组仍在。
- STEP3 lock-predictions：12-13 新锁 20 场。
- STEP4 fetch-results：12-12 直接抓得 20 场有结果 / 0 暂无 / 0 失败（本次结果文件新鲜，无需 --force）。
- STEP5 verify-accuracy：12-12 真实准确率 45/180 = 25.0%（胜平负11/20、让球10/20、总进球7/40、半全场12/40、比分5/60）。
- STEP6 review-sim：前置 PASS（12-12 快照 147 组 + 结果 20 场）→ 218/2990 = 7.3%。
- 全部 6 步成功，无失败项。

## 2026-12-14（北京时间）
- 环境正常：Node 22.23.4，NODE_PATH 已设。TODAY=12-14 / YESTERDAY=12-13。
- STEP1 make-snapshot：成功，5 场可分析（数据时间 10:41:48，今日赛程少）。
- STEP2 snapshot-sim：成功，12-14 共 1344 组参数 / 5 场腿池（仅生成当日快照）。
- STEP3 lock-predictions：12-14 新锁 5 场。
- STEP4 fetch-results：12-13 抓得 20 场有结果 / 0 暂无 / 0 失败（结果新鲜，无需 --force）。
- STEP5 verify-accuracy：12-13 真实准确率 38/180 = 21.1%（胜平负4/20、让球15/20、总进球9/40、半全场6/40、比分4/60）。
- STEP6 inbox-review：跳过（api/inbox/linked.json 缺失，无截图投喂数据）。
- STEP7 review-sim：前置 PASS（12-13 快照 2.5MB + 结果 20 场）→ 956/9990 = 9.6%。
- STEP8 发布：workbuddy_sites_deploy 成功，沿用既有 app，shareLink 不变（jingxi-football-72579...?sharecode=24VCH5LUFC）。
- STEP9 验证：**线上 api/*.json 必须带 ?sharecode=24VCH5LUFC 参数，否则 403「链接不完整」**；带参 HTTP=200，accuracy businessDate=2026-12-13=YESTERDAY → PASS。sim-review.json 约 2.4MB+，curl 30s 超时但 HTTP 200 且已下载完整主体（本地已确认 businessDate=12-13, 956/9990）。
- 昨日已开奖，正常发布；无失败项。

## 2026-12-15（北京时间）
- 环境正常，TODAY=12-15 / YESTERDAY=12-14；赛程快照仅 1 场可分析。
- 今日模拟快照 1344 组参数 / 1 场腿池；今日新锁 1 场。
- 昨日 5 场赛果齐全；真实准确率 9/45 = 20.0%。
- 截图投喂复盘跳过（linked.json 缺失）；串关复盘 391/4369 = 8.9%。
- 发布成功，沿用既有 shareLink；线上 accuracy.json businessDate=2026-12-14，与昨日一致。全部关键步骤成功。

## 2026-12-16（北京时间）
- 环境正常，TODAY=12-16 / YESTERDAY=12-15；快照仅 5 场可分析。
- STEP1 快照 5 场；STEP2 今日模拟快照 1344 组/5 场腿池；STEP3 新锁 5 场。
- STEP4 昨日赛果：1 场有结果/0 暂无/0 失败。
- STEP5 真实准确率 12-15 = 2/9 = 22.2%（胜平负0/1、让球1/1、总进球0/2、半全场1/2、比分0/3）。
- STEP6 inbox-review 跳过（linked.json 缺失）。
- STEP7 review-sim 输出 0/0：因 12-15 历史快照 legPool 为空（参数组1344但腿池0场），无法与1场赛果构成注集 → 数据缺陷非工具失败。根因待办：snapshot-sim 早期版本对单场/空腿池日仍生成参数组，review-sim 无腿池时 total=0。
- STEP8 发布成功，沿用既有 shareLink（jingxi-football-72579...?sharecode=24VCH5LUFC）。
- STEP9 线上 accuracy.json（带 sharecode）HTTP=200，businessDate=2026-12-15=YESTERDAY → PASS。
- 昨日已开奖，正常发布；无工具失败项。

## 2026-12-17（北京时间）
- 环境正常，TODAY=12-17 / YESTERDAY=12-16。
- STEP1 官方快照刷新失败（fetch failed），保留 12-16 旧快照（7 场）；STEP2 因此仅重生成 12-16 模拟快照（1344 组/7 场腿池）；STEP3 今日可锁 0 场。
- STEP4 昨日赛果首次 3 成功/2 失败，使用 --force 重抓后 5 场齐全、0 失败。
- STEP5 真实准确率 12-16 = 11/45 = 24.4%。
- STEP6 inbox-review 跳过（linked.json 缺失）；STEP7 review-sim = 379/5188 = 7.3%。
- STEP8 发布失败：SITES_SANDBOX_UNAVAILABLE（发布环境连接超时，retryable=true），按规则未自动重试；线上链接可能不完整。
- STEP9 发布后 curl 既有 accuracy.json（带 sharecode）HTTP=200，businessDate=2026-12-16=YESTERDAY → PASS。
- 待办：下次运行先检查快照日期是否覆盖 TODAY；发布失败时向观林总报告并可提供一次重试。

## 2026-12-18（北京时间）
- 环境正常，TODAY=12-18 / YESTERDAY=12-17。
- STEP1 快照成功 38 场（数据时间 12:18:23，覆盖今日，无沿用旧快照）；STEP2 12-18/12-19/12-20 各 1344 组，腿池 8/18/12 场。
- STEP3 今日已锁 8 场，无新增可补锁（补锁 0）。
- STEP4 无漏锁：官方 8 / 已锁 8 / 补录 0 / 无法补录 0。
- STEP5 昨日赛果：周四002（2043498）官方接口连续 3 次"请求错误"异常，其余 7 场齐全。--force 全量重抓仍失败该场，保留 7 场结果（备份兜底未触发恢复）。根因：官方该场次接口异常，非工具问题。
- STEP5 相比昨日结果文件为新增 7 场（matchCount 0→7）= 实质变化。
- STEP6 真实准确率 12-17 = 14/58 = 24.1%（胜平负2/4、让球3/7、总进球4/14、半全场3/12、比分2/21）。
- STEP7 inbox-review 跳过（linked.json 缺失）；STEP8 review-sim 594/5291 = 11.2%。
- STEP9 有实质变化（新增7场赛果+重写 accuracy/sim-review）→ 发布成功，沿用既有 shareLink。
- STEP10 线上 accuracy.json（带 sharecode）HTTP=200，businessDate=2026-12-17=YESTERDAY → PASS。
- 待办：周四002 官方接口异常若持续，明日核对是否影响补录；关注 lock-audit。

## 2026-12-19（北京时间）
- 环境正常，TODAY=12-19 / YESTERDAY=12-18。
- STEP1 快照成功 39 场（数据时间 11:10:14，覆盖今日）。
- STEP2 snapshot-sim 耗时约 6 分钟（非卡死）：12-19/12-20/12-21 各 1344 组，腿池 19/15/5 场。
- STEP3 今日补锁 +1 场（周六007 2043567），共 19 场 → 实质变化。
- STEP4 无漏锁：官方 8 / 已锁 8 / 补录 0 / 无法补录 0（周四002 异常已消失，昨日 8 场锁定齐全）。
- STEP5 昨日赛果：新增 6 场（7 场有结果 / 周五008 暂无 / 0 失败）→ 实质变化。
- STEP6 真实准确率 12-18 = 20/63 = 31.8%（胜平负6/7、让球2/7、总进球3/14、半全场6/14、比分3/21）。
- STEP7 inbox-review 跳过（linked.json 缺失）。
- STEP8 review-sim 前置 PASS → 569/5574 = 10.2%。
- STEP9 发布失败×2：均 SITES_UPLOAD_FAILED（第一次 CONNECT_TIMEOUT、第二次 HEADERS_TIMEOUT，retryable=true）。按规则重试 1 次后停止，未发布。
- STEP10 线上 accuracy.json（带 sharecode）第二次 curl HTTP=200 但为 12-18 晚间旧版本（computedAt=2026-12-18T13:08Z、matchCount=1、hit4/9）；本地本轮 matchCount=7、computedAt=2026-12-19T03:21Z。businessDate 字符串同为 12-18 属巧合，发布未生效。
- 待办：发布通道网络异常持续（12-17、12-19 均失败），下次运行需确认是否恢复；线上数据停留在 12-18 21:00 版本，本轮结果未同步。

## 2026-12-20（北京时间）
- 环境正常，TODAY=12-20 / YESTERDAY=12-19；官方快照成功，20 场可分析。
- 今日模拟快照：12-20 1344 组/15 场腿池；12-21 1344 组/5 场腿池。今日锁定总 15 场，本次补锁 0。
- 昨日核对无漏锁：官方 19 / 已锁 19 / 补录 0 / 无法补录 0。
- 昨日赛果新增 19 场（19 有结果 / 0 暂无 / 0 失败）；真实准确率 44/171 = 25.7%；串关复盘 1370/8587 = 16.0%；截图投喂因 linked.json 缺失跳过。
- 有实质新增（19 场赛果、accuracy/sim-review/审计记录更新），发布成功，沿用既有 shareLink。
- 线上 accuracy.json HTTP 200，businessDate=2026-12-19，computedAt 与本地完全一致（44/171，19 场）→ 验证 PASS；发布通道已恢复。

## 2026-12-21（北京时间）
- 环境正常，TODAY=12-21 / YESTERDAY=12-20；官方快照成功 5 场（数据时间 12:29:38）。
- STEP2 今日模拟快照 12-21 1344 组 / 5 场腿池。
- STEP3 今日新锁 5 场（首次锁定，补锁 0）。
- STEP4 无漏锁：官方 15 / 已锁 15 / 补录 0 / 无法补录 0。
- STEP5 昨日赛果新增 15 场（15 有结果 / 0 暂无 / 0 失败）→ 实质变化。
- STEP6 真实准确率 12-20 = 36/135 = 26.7%（胜平负9/15、让球6/15、总进球6/30、半全场9/30、比分6/45）。
- STEP7 inbox-review 跳过（linked.json 缺失）。
- STEP8 review-sim 前置 PASS → 806/8887 = 9.1%。
- STEP9 有实质变化（新增15场赛果 + accuracy/sim-review 重写 + lock-audit 更新）→ 发布成功，沿用既有 shareLink。
- STEP10 线上 accuracy.json（带 sharecode）HTTP 200，businessDate=2026-12-20，computedAt 与本地完全一致（15场/36/135）→ 验证 PASS。
- 全部关键步骤成功，无失败项。

## 2026-12-22（北京时间）
- 环境正常，TODAY=12-22 / YESTERDAY=12-21；官方快照成功 3 场（数据时间 14:18:57，覆盖今日）。
- STEP2 今日模拟快照仅生成 12-22（1344 组 / 3 场腿池）。
- STEP3 今日新锁 3 场（首次锁定，补锁 0）。
- STEP4 无漏锁：官方 5 / 已锁 5 / 补录 0 / 无法补录 0。
- STEP5 昨日赛果新增 5 场（5 有结果 / 0 暂无 / 0 失败）→ 实质变化。
- STEP6 真实准确率 12-21 = 10/44 = 22.7%（胜平负2/4、让球3/5、总进球2/10、半全场2/10、比分1/15）。
- STEP7 inbox-review 跳过（linked.json 缺失）；STEP8 review-sim 前置 PASS → 387/2846 = 13.6%。
- STEP9 有实质变化（新增5场赛果 + accuracy/sim-review 重写 + lock-audit 更新）→ 发布成功，沿用既有 shareLink。
- STEP10 线上 accuracy.json（带 sharecode）HTTP 200，businessDate=2026-12-21，computedAt 与本地完全一致（5场/10/44）→ 验证 PASS。
- 全部关键步骤成功，无失败项。

## 2026-12-23（北京时间，20:02 执行）
- TODAY=12-23 / YESTERDAY=12-22。STEP1 官方快照抓取失败（接口未返回可分析赛事，重试2次后保留 12-22 旧快照 3 场）。
- STEP2 仅重生成 12-22 模拟快照（1344组/3场腿池）；STEP3 12-23 无可锁定场次（旧快照不含今日）。
- STEP4 无漏锁：官方 3 / 已锁 3 / 补录 0 / 无法补录 0。
- STEP5 昨日赛果新增 3 场（3 有结果 / 0 暂无 / 0 失败）→ 实质变化。
- STEP6 真实准确率 12-22 = 5/26 = 19.2%；STEP7 inbox-review 跳过（linked.json 缺失）；STEP8 review-sim 119/1445 = 8.2%。
- STEP9 发布成功，沿用既有 shareLink；STEP10 线上 accuracy.json（带 sharecode）HTTP 200，businessDate=12-22、computedAt 与本地一致 → PASS。
- 待办：官方赛程接口连续返回"接口未返回可分析赛事"，若持续需排查是否赛程接口变更或当日无赛事。

## 2026-12-24（北京时间，18:13 执行）
- **重要时区修正**：本机 TZ=CST（已是 UTC+8），`date -v+8H` 会多偏 8 小时得到 12-25；按北京时间实际取 TODAY=2026-12-24 / YESTERDAY=2026-12-23（与历史执行记录一致）。后续运行应先 `date` 判断本机时区再决定是否需要 +8H。
- STEP1 快照成功 6 场（数据时间 12-24 09:30:15，businessDate=12-26，存档 .snapshots/2026-12-24/181348.json）。
- STEP2 仅生成 12-26 模拟快照（1344 组 / 6 场腿池）。
- STEP3 lock-predictions --date 12-24 无可锁定场次（快照不含 12-24/12-25），补锁 0。
- STEP4 audit-backfill --date 12-23：官方赛果 0 场（按编号星期归属业务日，周二001~003 已归属 12-22；只读核查官方按日赛果接口 12-23 total=0、12-24 total=0、12-25 total=0），无漏锁；lock-audit.json 新增 12-23 no-official-data 记录（updatedAt 更新）。
- STEP5 fetch-results / STEP6 verify-accuracy 因 locked/2026-12-23.json 缺失而退出（昨日无赛事，非故障）；accuracy.json 保持 12-22（5/26=19.2%）。
- STEP7 inbox-review 跳过（linked.json 缺失）；STEP8 review-sim 跳过（12-23 快照与结果文件均不存在）。
- STEP9 因 lock-audit.json 更新（且刷新了赛程快照/12-26 模拟注集）执行发布，成功，沿用既有 shareLink。
- STEP10 线上 accuracy.json HTTP 200，businessDate=2026-12-22 ≠ YESTERDAY=12-23；但 lock-audit.json updatedAt、snapshot.json fetchedAt 均与本地一致，证明发布已生效，差异原因是 12-23 按项目业务日口径无赛事、accuracy.json 未重写（非发布失效）。
- 待办：12-26 周六 6 场已有赛前快照与模拟注集，12-25 那轮应正常锁定/复盘。

## 2026-12-25（北京时间，16:18 执行）
- 时区检查：本机 CST=UTC+8，`date +%Y-%m-%d`=2026-12-25，不用 `-v+8H`；TODAY=2026-12-25 / YESTERDAY=2026-12-24。
- STEP1 快照成功 13 场（remoteUpdate 2026-12-25 15:33:25，matchDateList 仅 12-26/12-27）。
- STEP2 模拟快照生成 12-26（1344 组/7 场腿池）、12-27（1344 组/6 场腿池）；12-25 无赛事故未生成。
- STEP3 lock-predictions --date 12-25：无可锁定场次（补锁 0，exit 1）。
- STEP4 audit-backfill --date 12-24：官方赛果 0 场，无漏锁；新增 12-24 `no-official-data` 到 lock-audit.json（updatedAt=2026-12-25T08:19:03.846Z）。
- STEP5/6 因 locked/2026-12-24.json 缺失退出（昨日无赛事，非故障）；STEP7 跳过（linked.json 缺失）；STEP8 跳过（12-24 快照与结果均不存在）。
- STEP9 因 lock-audit.json 更新执行发布，成功，shareLink 沿用既有链接；STEP10 线上 accuracy.json（带 sharecode）HTTP 200 但 businessDate=2026-12-22 ≠ 12-24；线上 lock-audit.json updatedAt 与本地一致且含 12-24 记录，证明发布已生效，差异因昨日无赛事未重写 accuracy.json。分享链接 HTTP 200。
- 待办：12-26/12-27 周末赛程已有赛前快照与模拟注集；12-26 那轮应正常锁定，12-27 那轮复盘 12-26。

## 2026-12-26（北京时间，16:15 执行）
- 时区：本机 CST=UTC+8，`date +%Y-%m-%d`=2026-12-26；TODAY=2026-12-26 / YESTERDAY=2026-12-25（不用 -v+8H）。
- STEP1 快照成功 27 场（数据时间 12-26 16:10:49）；STEP2 生成 12-26/27/28 各 1344 组，腿池 17/6/4 场。
- STEP3 lock-predictions --date 12-26：首次锁定 17 场（补锁 0）。
- STEP4 audit-backfill --date 12-25：官方赛果 0 场，无漏锁；lock-audit.json 新增 12-25 `no-official-data`（updatedAt=2026-12-26T08:20:06.566Z）。
- STEP5/6 因 locked/2026-12-25.json 缺失退出（昨日无赛事）；STEP7 linked.json 缺失跳过；STEP8 12-25 模拟快照与结果文件均不存在跳过。
- 按「昨日尚未开奖则跳过发布」规则未调用发布；线上 accuracy.json（带 sharecode）仍为 businessDate=2026-12-22（≠12-25），第二次连通性探测超时（网络波动）。
- 待办：12-26 已锁 17 场并有模拟注集，下一轮复盘 12-26；本轮 lock-audit.json 增量尚未同步线上。

## 2026-12-27（北京时间，16:54 执行）
- 时区：本机 CST=UTC+8，TODAY=2026-12-27 / YESTERDAY=2026-12-26（不用 -v+8H）。
- STEP1 快照成功 9 场（数据时间 12-27 16:49:45）；STEP2 生成 12-27/12-28 各 1344 组，腿池 5/4 场。
- STEP3 lock-predictions --date 12-27：首次锁定 5 场（非补锁，补锁 0）。
- STEP4 audit-backfill --date 12-26：无漏锁，官方 17 / 已锁 17 / 补录 0 / 无法补录 0。
- STEP5 fetch-results --date 12-26：首轮 15 新增 / 2 场官方接口异常（周六005、周六015）；增量重试补回 2 场 → 17/17 齐全、0 失败（无需 --force）。
- STEP6 verify-accuracy：12-26 = 37/153 = 24.2%（胜平负6/17、让球9/17、总进球9/34、半全场6/34、比分7/51）。
- STEP7 inbox-review 跳过（linked.json 缺失）；STEP8 review-sim 834/8927 = 9.3%。
- STEP9 有实质变化（17 场赛果 + accuracy/sim-review 重写 + 今日新锁/模拟快照）→ 发布成功，沿用既有 shareLink。
- STEP10 线上 accuracy.json（带 sharecode）HTTP 200，businessDate=2026-12-26=YESTERDAY 且 computedAt/hit 与本地一致 → PASS。

## 2026-12-28（北京时间，14:26 执行）
- 时区：本机 CST=UTC+8，14:26+8H 仍为同日 → TODAY=2026-12-28 / YESTERDAY=2026-12-27（`-v+8H` 无跨日问题）。
- STEP1 快照成功 5 场（数据时间 14:21:08）；STEP2 生成 12-28/12-29 各 1344 组，腿池 4/1 场。
- STEP3 首次锁定今日 4 场（补锁 0）。
- STEP4 audit-backfill --date 12-27：官方 6 / 原已锁 5 / 缺失 1 → 从 12-26 21:00:37 赛前存档补录周日001（2043698）1 场，无法补录 0；并自动补抓 6 场赛果、重算准确率。
- STEP5 结果已齐全（6 场，无新增）；STEP6 准确率无变化跳过重写。
- STEP6 结果：12-27 真实准确率 14/54 = 25.9%（胜平负5/6、让球0/6、总进球4/12、半全场5/12、比分0/18）。
- STEP7 inbox-review 跳过（linked.json 缺失，无 review.json）；STEP8 review-sim 前置 PASS → 176/3070 = 5.7%。
- STEP9 有实质变化（补录1场+6场赛果+accuracy/sim-review/lock-audit 更新）→ 发布成功，沿用既有 shareLink。
- STEP10 线上 accuracy.json（带 sharecode）HTTP 200，businessDate=2026-12-27=YESTERDAY，computedAt=2026-12-28T06:26:20.540Z 与本地完全一致 → PASS。

## 2026-12-29（北京时间，14:08 执行）
- 时区：本机 CST=UTC+8，`date -v+8H` 得 2026-12-29（未跨日）；TODAY=2026-12-29 / YESTERDAY=2026-12-28。
- STEP1 快照成功 24 场（数据时间 14:07:10）；STEP2 生成 12-29/12-30 各 1344 组，腿池 16/8 场（耗时 3m34s）。
- STEP3 首次锁定今日 16 场（补锁 0）。
- STEP4 audit-backfill --date 12-28：无漏锁，官方 4 / 已锁 4 / 补录 0 / 无法补录 0。
- STEP5 昨日赛果新增 4 场（4 有结果 / 0 暂无 / 0 失败）；STEP6 准确率 12-28 = 12/35 = 34.3%（胜平负1/3、让球2/4、总进球4/8、半全场2/8、比分3/12）。
- STEP7 inbox-review 跳过（linked.json 缺失）；STEP8 review-sim 255/1418 = 18.0%。
- STEP9 有实质变化（4 场赛果 + accuracy/sim-review/lock-audit 更新）→ 发布成功，沿用既有 shareLink。
- STEP10 线上 accuracy.json（带 sharecode）HTTP 200，businessDate=2026-12-28=YESTERDAY，computedAt=2026-12-29T06:08:53.469Z 与本地完全一致 → PASS。

## 2026-12-30（北京时间，15:16 执行）
- 时区：本机 CST=UTC+8，`date -v+8H` 未跨日；TODAY=2026-12-30 / YESTERDAY=2026-12-29。
- STEP1 快照成功 10 场（数据时间 15:15:28）；STEP2 生成 12-30（1344 组/9 场腿池）、12-31（1344 组/1 场腿池），耗时 96s。
- STEP3 12-30 首次锁定 9 场（补锁 0）。
- STEP4 audit-backfill --date 12-29：无漏锁，官方 16 / 已锁 16 / 补录 0 / 无法补录 0（lock-audit.json updatedAt 仍刷新）。
- STEP5 fetch-results --date 12-29：首轮新增 13 场、3 场官方接口「请求错误」（周二005/007/013）；增量重试 1 次仍失败同 3 场，保留 13/16 结果、0 暂无、3 失败。
- STEP6 真实准确率 12-29 = 20/117 = 17.1%（胜平负6/13、让球6/13、总进球3/26、半全场4/26、比分1/39）。
- STEP7 inbox-review 跳过（linked.json 缺失）；STEP8 review-sim 246/9098 = 2.7%。
- STEP9 有实质变化（13 场赛果 + 今日锁 9 场 + accuracy/sim-review/lock-audit 更新）→ 发布成功，shareLink 沿用既有链接。
- STEP10 线上 accuracy.json（带 sharecode）HTTP 200，businessDate=2026-12-29=YESTERDAY，computedAt=2026-12-30T07:18:56.182Z、hit 20/117、matchCount 13 与本地完全一致 → PASS；shareLink HTTP 200。
- 待办：周二005/007/013 官方开奖接口持续「请求错误」，下轮继续增量补抓，补回后准确率需重算发布。

## 2026-12-31（北京时间，12:49 执行）
- 时区：本机 CST=UTC+8，`date -v+8H` 未跨日；TODAY=2026-12-31 / YESTERDAY=2026-12-30。
- STEP1 快照成功 3 场（数据时间 12-31 12:28:33）；STEP2 生成 12-31（1344 组/1 场腿池）、2027-01-01（1344 组/2 场腿池）。
- STEP3 12-31 首次锁定 1 场（补锁 0）。
- STEP4 audit-backfill --date 12-30：无漏锁，官方 9 / 已锁 9 / 补录 0 / 无法补录 0（lock-audit.json updatedAt 刷新）。
- STEP5 fetch-results --date 12-30：新增 9 场（9 有结果 / 0 暂无 / 0 失败）。
- STEP6 真实准确率 12-30 = 21/81 = 25.9%（胜平负5/9、让球5/9、总进球4/18、半全场5/18、比分2/27）。
- STEP7 inbox-review 跳过（linked.json 缺失）；STEP8 review-sim 773/7234 = 10.7%。
- STEP9 有实质变化（9 场赛果 + accuracy/sim-review/lock-audit 更新）→ 发布成功，shareLink 沿用既有链接。
- STEP10 线上 accuracy.json（带 sharecode）首次 curl 连接超时，重试 HTTP 200；businessDate=2026-12-30=YESTERDAY、computedAt 与本地一致（21/81、9场）→ PASS。
- 备注：跨年，2027-01-01 已有赛前模拟快照；下轮复盘时按业务日口径核对日期。

## 2027-01-01（北京时间，13:36 执行）
- 时区：本机 CST=UTC+8，`date -v+8H` 未跨日；TODAY=2027-01-01 / YESTERDAY=2026-12-31。
- STEP1 快照成功 41 场（数据时间 13:30:50）；STEP2 生成 01-01（1344 组/9 场腿池）、01-02（1344 组/16 场）、01-03（1344 组/16 场），耗时 7m。
- STEP3 今日已锁 9 场，无新增可补锁（补锁 0）。
- STEP4 audit-backfill --date 12-31：官方 1 / 已锁 1 / 补录 0 / 无法补录 0；lock-audit.json updatedAt 刷新（实质变化）。
- STEP5 昨日赛果已齐全（1 场，有结果，无新增）；STEP6 准确率 12-31 = 2/9 = 22.2%，无变化跳过重写。
- STEP7 inbox-review 跳过（linked.json 缺失）；STEP8 review-sim 前置 PASS，输出 0/0（12-31 legPool 仅 1 场，无法构成串关注集），但重写 sim-review.json（computedAt 更新 = 实质变化）。
- STEP9 有实质变化（lock-audit/sim-review 更新 + 新模拟快照）→ 发布成功，shareLink 沿用既有链接。
- STEP10 线上 accuracy.json（带 sharecode）HTTP 200，businessDate=2026-12-31=YESTERDAY、computedAt 与本地一致 → PASS；shareLink HTTP 200。


## 2027-01-02（北京时间，13:38 执行）
- 时区：本机 CST=UTC+8，`date -v+8H` 未跨日；TODAY=2027-01-02 / YESTERDAY=2027-01-01。
- STEP1 快照成功 45 场（数据时间 13:31:58）；STEP2 生成 01-02（1344组/22场腿池）、01-03（1344组/18场）、01-04（1344组/5场），耗时 445s。
- STEP3 01-02 首次锁定 22 场（补锁 0）。
- STEP4 audit-backfill --date 01-01：无漏锁，官方 9 / 已锁 9 / 补录 0 / 无法补录 0；lock-audit.json updatedAt 刷新。
- STEP5 fetch-results --date 01-01：首轮新增 8 场，周五002（2043827）官方接口「请求错误」3次；增量重试 1 次补回 → 9 场齐全、0 失败（新增 9 场）。
- STEP6 真实准确率 01-01 = 20/81 = 24.7%（胜平负5/9、让球4/9、总进球5/18、半全场3/18、比分3/27）。
- STEP7 inbox-review 跳过（linked.json 缺失）；STEP8 review-sim 前置 PASS → 690/6003 = 11.5%。
- STEP9 有实质变化（新增9场赛果 + accuracy/sim-review/lock-audit 重写 + 今日新锁22场）→ 发布成功，shareLink 沿用既有链接。
- STEP10 线上 accuracy.json（带 sharecode）HTTP 200，businessDate=2027-01-01=YESTERDAY 且 computedAt/hit/matchCount 与本地完全一致 → PASS。
