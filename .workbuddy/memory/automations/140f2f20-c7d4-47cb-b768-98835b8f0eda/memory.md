# 自动化执行记忆

## 2026-12-17 17:00（北京时间）
- 环境时区已为 CST；任务中的 `date -v+8H` 会误推到次日。本轮先按该命令产生了 12-18 锁定/快照与 12-17 空赛果，随后修正为实际北京时间 TODAY=2026-12-17、YESTERDAY=2026-12-16 完成正式核对。
- 今日 12-17 锁定 8 场，无新增；昨日 12-16 官方 7 场 / 已锁 7 场 / 补录 0 / 无法补录 0。
- 昨日准确率 16/61=26.2%；串关复盘 475/5821=8.2%；截图投喂复盘因 linked.json 缺失跳过。
- accuracy.json、sim-review.json、lock-audit.json 及赛程/模拟快照有更新，已发布并验证线上 accuracy businessDate=2026-12-16，与昨日一致。
- 发布链接：https://jingxi-football-72579.app.workbuddy.host/?sharecode=24VCH5LUFC

## 2026-12-18 18:03（北京时间，17:00 轮）
- 环境仍为 CST，`date -v+8H` 误推次日；采用修正日期 TODAY=2026-12-18 / YESTERDAY=2026-12-17。
- 步骤1 快照 37 场；步骤2 快照注集 12-18/19/20 各 1344 组。
- 步骤3 今日锁定 8 场，无新增；步骤4 昨日官方 8 / 已锁 8 / 补录 0 / 无法补录 0（无漏锁）。
- 步骤5 昨日赛果本次新增 1 场（周四002），达 8 场全开奖；步骤6 准确率重写 15/66=22.7%。
- 步骤7 linked.json 缺失跳过；步骤8 串关复盘 610/5687=10.7%（sim-review 重写）。
- 有实质变化（赛果+1、accuracy/sim-review/lock-audit 重写），已发布；线上 accuracy businessDate=2026-12-17 一致，HTTP 200。
- 链接沿用：https://jingxi-football-72579.app.workbuddy.host/?sharecode=24VCH5LUFC

## 2026-12-21 17:00（北京时间，17:00 轮）
- 环境 CST，沿用修正日期 TODAY=2026-12-21 / YESTERDAY=2026-12-20，避免命令 +8H 误推次日。
- 快照 4 场可分析；今日模拟快照 1344 组。今日锁定 5 场，无新增。
- 昨日官方 15 / 已锁 15 / 补录 0 / 无法补录 0；赛果 15 场齐全，无新增。
- 准确率无变化 36/135=26.7%；串关复盘重写 806/8887=9.1%；截图投喂复盘因 linked.json 缺失跳过。
- 实质变化为 sim-review 与 lock-audit 更新；发布成功，线上 accuracy HTTP 200、businessDate=2026-12-20，与昨日一致。
- 链接：https://jingxi-football-72579.app.workbuddy.host/?sharecode=24VCH5LUFC

## 2026-12-19 17:00（北京时间，17:00 轮）
- 系统时区 CST，`date -v+8H` 误推次日；修正 TODAY=2026-12-19 / YESTERDAY=2026-12-18。
- 步骤1 快照 34 场；步骤2 快照注集 12-19/20/21 各 1344 组（后台耗时 5m32s）。
- 步骤3 今日锁定 19 场，无新增；步骤4 昨日官方 8 / 已锁 8 / 补录 0 / 无法补录 0（无漏锁）。
- 步骤5 赛果齐全 8 场无新增；步骤6 准确率无变化 23/72=31.9%（跳过重写）；步骤7 linked.json 缺失跳过；步骤8 串关复盘重写 795/6224=12.8%。
- 实质变化：sim-review 重写 + lock-audit 更新。发布两次均失败（先 SITES_APP_LOOKUP_FAILED 域名查询超时，再 SITES_SANDBOX_UNAVAILABLE 沙箱连接超时），按规则最多重试 1 次后停止。
- 线上 accuracy 经重试 HTTP 200，businessDate=2026-12-18 一致、23/72；但本轮 sim-review/lock-audit 更新未确认同步。链接沿用 https://jingxi-football-72579.app.workbuddy.host/?sharecode=24VCH5LUFC
- 教训：发布沙箱 ap-nanjing.agentos-run.net 出现 Connect Timeout，发布工具报"可能已改动沙箱导致链接异常"，需下一轮关注线上完整性。

## 2026-12-20 17:00（北京时间，17:00 轮）
- 环境 CST，`date -v+8H` 误推次日；修正 TODAY=2026-12-20 / YESTERDAY=2026-12-19。
- 步骤1 快照 19 场；步骤2 注集 12-20/12-21 各 1344 组，12-22 无可点场次跳过（耗时 2m41s）。
- 步骤3 今日锁定 15 场无新增；步骤4 昨日官方 19 / 已锁 19 / 补录 0 / 无法补录 0（无漏锁）。
- 步骤5 赛果齐全 19 场无新增；步骤6 准确率无变化 44/171=25.7%（跳过重写）；步骤7 linked.json 缺失跳过；步骤8 串关复盘重写 1370/8587=16.0%。
- 实质变化：sim-review 重写 + lock-audit 更新，已发布成功；线上 accuracy HTTP200 businessDate=2026-12-19 一致、44/171。
- 链接沿用 https://jingxi-football-72579.app.workbuddy.host/?sharecode=24VCH5LUFC

## 2026-12-22 17:00（北京时间）
- 环境 CST，修正 TODAY=2026-12-22 / YESTERDAY=2026-12-21。
- 快照 3 场；今日模拟快照 1344 组；今日锁定 3 场，无新增。
- 昨日官方 5 / 已锁 5 / 补录 0 / 无法补录 0，无漏锁；赛果齐全 5 场，无新增。
- 准确率无变化 10/44=22.7%；串关复盘重写 387/2846=13.6%；linked.json 缺失，截图复盘跳过。
- 实质变化为 sim-review 与 lock-audit 更新；发布成功，线上 accuracy HTTP200、businessDate=2026-12-21 一致。
- 链接沿用 https://jingxi-football-72579.app.workbuddy.host/?sharecode=24VCH5LUFC

## 2026-12-23 23:38（北京时间）
- 环境 CST，修正 TODAY=2026-12-23 / YESTERDAY=2026-12-22。
- 官方赛程刷新失败并保留 12-22 旧快照；模拟快照仅 12-22（1344 组）；今日无可锁定场次，补锁 0。
- 昨日官方 3 / 已锁 3 / 补录 0 / 无法补录 0；赛果齐全无新增。
- 准确率无变化 5/26=19.2%；串关复盘 119/1445=8.2%；linked.json 缺失，截图复盘跳过。
- sim-review 与 lock-audit 更新，发布成功；线上 accuracy HTTP 200、businessDate=2026-12-22 一致。
- 链接沿用：https://jingxi-football-72579.app.workbuddy.host/?sharecode=24VCH5LUFC

## 2026-12-24 18:16（北京时间）
- 环境 CST，修正日期 TODAY=2026-12-24 / YESTERDAY=2026-12-23（避免 date -v+8H 误推次日）。
- 步骤1 快照成功：官方仅挂出 2026-12-26 周六 6 场（remoteUpdate 2026-12-24 09:30:15）；步骤2 模拟快照 12-26 1344 组。
- 12-23/12-24/12-25 无在售/开赛场次：步骤3 今日无可锁定（0 场，补锁 0）；步骤4 昨日官方 0 场 / 已锁 0 / 补录 0 / 无法补录 0（lock-audit.json 写入 no-official-data 记录）。
- 步骤5 缺 locked/2026-12-23.json 跳过；步骤6 同因跳过；步骤7 linked.json 缺失跳过；步骤8 12-23 注集与赛果文件均缺失跳过。
- 按「昨日尚未开奖，明日再验证」跳过发布；线上 accuracy.json HTTP 200、businessDate=2026-12-22，与本地一致（未发布故不等于昨日）。

## 2026-12-25 17:00（北京时间，17:00 轮）
- 环境 CST，沿用修正日期 TODAY=2026-12-25 / YESTERDAY=2026-12-24（避免 date -v+8H 误推次日）。
- 步骤1 快照成功：13 场可分析（数据时间 2026-12-25 15:33:25）；步骤2 模拟快照 12-26/12-27 各 1344 组。
- 步骤3 今日 12-25 无可锁场次，补锁 0；步骤4 昨日 12-24 官方赛果 0 场，跳过核对，无漏锁，lock-audit.json 写入 no-official-data 记录。
- 步骤5 因缺 locked/2026-12-24.json 跳过；步骤6 同因跳过（accuracy.json 仍为 12-22 的 5/26=19.2%）；步骤7 linked.json 缺失跳过；步骤8 12-24 注集与赛果均缺失跳过。
- 按「昨日尚未开奖，明日再验证」跳过发布；线上 accuracy.json HTTP 200、businessDate=2026-12-22，与本地一致。

## 2026-12-26 17:00（北京时间，17:00 轮）
- 环境 CST，沿用修正日期 TODAY=2026-12-26 / YESTERDAY=2026-12-25（避免 date -v+8H 误推次日）。
- 步骤1 快照成功 26 场（数据时间 2026-12-26 16:55:49）；步骤2 模拟快照 12-26/27/28 各 1344 组。
- 步骤3 今日锁定 17 场，无新增；步骤4 昨日官方赛果 0 场，跳过核对，无漏锁，lock-audit.json 更新 no-official-data 记录。
- 步骤5/6 因缺 api/cache/locked/2026-12-25.json 跳过；步骤7 linked.json 缺失跳过；步骤8 12-25 注集与赛果均缺失跳过。
- 按「昨日尚未开奖，明日再验证」跳过发布；线上 accuracy.json 与首页 HTTP 200、businessDate=2026-12-22，与本地一致。

## 2026-12-27 17:00（北京时间，17:00 轮）
- 环境 CST，沿用修正日期 TODAY=2026-12-27 / YESTERDAY=2026-12-26（避免 date -v+8H 误推次日）。
- 步骤1 快照成功 9 场（数据时间 2026-12-27 16:54:58）；步骤2 模拟快照 12-27/12-28 各 1344 组。
- 步骤3 今日锁定 5 场，无新增；步骤4 昨日官方 17 / 已锁 17 / 补录 0 / 无法补录 0（无漏锁）。
- 步骤5 赛果齐全 17 场无新增；步骤6 准确率无变化 37/153=24.2%（跳过重写）；步骤7 linked.json 缺失跳过；步骤8 串关复盘重写 834/8927=9.3%。
- 实质变化：sim-review 重写 + lock-audit 更新；发布成功，线上 accuracy HTTP 200、businessDate=2026-12-26 与昨日一致。
- 链接沿用：https://jingxi-football-72579.app.workbuddy.host/?sharecode=24VCH5LUFC

## 2026-12-29 17:00（北京时间，17:00 轮）
- 环境 CST，沿用修正日期 TODAY=2026-12-29 / YESTERDAY=2026-12-28（避免 date -v+8H 误推次日）。
- 步骤1 快照成功 23 场（数据时间 2026-12-29 16:52:52）；步骤2 模拟快照 12-29/12-30 各 1344 组。
- 步骤3 今日锁定 16 场无新增；步骤4 昨日官方 4 / 已锁 4 / 补录 0 / 无法补录 0（无漏锁）；步骤5 赛果 4 场齐全无新增。
- 步骤6 准确率无变化 12/35=34.3%（跳过重写）；步骤7 linked.json 缺失跳过；步骤8 串关复盘重写 255/1418=18.0%。
- 实质变化：sim-review 重写 + lock-audit 更新；发布成功，线上 accuracy HTTP 200、businessDate=2026-12-28 与昨日一致。
- 链接沿用：https://jingxi-football-72579.app.workbuddy.host/?sharecode=24VCH5LUFC

## 2026-12-30 17:00（北京时间，17:00 轮）
- 环境 CST，沿用修正日期 TODAY=2026-12-30 / YESTERDAY=2026-12-29（避免 date -v+8H 误推次日）。
- 步骤1 快照成功 9 场（数据时间 2026-12-30 16:58:38）；步骤2 模拟快照 12-30/12-31 各 1344 组（约 1m09s）。
- 步骤3 今日锁定 9 场，无新增；步骤4 昨日官方 16 / 已锁 16 / 补录 0 / 无法补录 0（无漏锁）；步骤5 赛果 16 场齐全无新增。
- 步骤6 准确率无变化 25/144=17.4%（跳过重写）；步骤7 linked.json 缺失跳过；步骤8 串关复盘重写 447/9632=4.6%。
- 实质变化：sim-review 重写 + lock-audit 更新；发布成功，线上 accuracy HTTP 200、businessDate=2026-12-29 与昨日一致。
- 链接沿用：https://jingxi-football-72579.app.workbuddy.host/?sharecode=24VCH5LUFC

## 2027-01-01 01:16（北京时间）
- 环境 CST，沿用修正日期 TODAY=2027-01-01 / YESTERDAY=2026-12-31（避免 date -v+8H 误推次日）。
- 步骤1 快照成功 9 场（数据时间 2026-12-31 21:32:40）；步骤2 模拟快照 2027-01-01 1344 组。
- 步骤3 新建当日锁定 9 场（补锁 9）；步骤4 昨日官方 1 / 原已锁 1 / 补录 0 / 无法补录 0，无漏锁。
- 步骤5 昨日赛果 1 场齐全无新增；步骤6 准确率无变化 2/9=22.2%（跳过重写）；步骤7 linked.json 缺失跳过；步骤8 串关复盘重写 0/0（注集与已判定腿无交集，显示 —）。
- 实质变化：今日锁定新建 + sim-review 重写 + lock-audit 更新；发布成功，线上 /api/accuracy.json HTTP 200、businessDate=2026-12-31 与昨日一致（根目录 /accuracy.json 为 404，正确路径为 /api/accuracy.json）。
- 链接沿用：https://jingxi-football-72579.app.workbuddy.host/?sharecode=24VCH5LUFC

## 2027-01-01 17:00（北京时间，17:00 轮）
- 环境 CST，沿用修正日期 TODAY=2027-01-01 / YESTERDAY=2026-12-31（避免 date -v+8H 误推次日）。
- 步骤1 快照成功 40 场（数据时间 2027-01-01 16:59:15）；步骤2 模拟快照 01-01/01-02/01-03 各 1344 组（耗时 8m58s）。
- 步骤3 今日锁定 9 场无新增；步骤4 昨日官方 1 / 已锁 1 / 补录 0 / 无法补录 0（无漏锁）；步骤5 赛果 1 场齐全无新增。
- 步骤6 准确率无变化 2/9=22.2%（跳过重写）；步骤7 linked.json 缺失跳过；步骤8 串关复盘重写 0/0（注集与已判定腿无交集）。
- 实质变化：sim-review 重写 + lock-audit 更新 + 新模拟快照；发布成功，线上 /api/accuracy.json HTTP 200、businessDate=2026-12-31 与昨日一致。
- 链接沿用：https://jingxi-football-72579.app.workbuddy.host/?sharecode=24VCH5LUFC
