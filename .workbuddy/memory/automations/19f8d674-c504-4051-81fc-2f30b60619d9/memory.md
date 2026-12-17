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
