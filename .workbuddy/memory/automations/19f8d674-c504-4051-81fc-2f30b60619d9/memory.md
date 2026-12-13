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
