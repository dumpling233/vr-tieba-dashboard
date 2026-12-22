# vr信吧 VirtuaReal 主播讨论度热度看板（VR-DHI）

基于百度贴吧 `vr信` 吧滚动最近 30 天全量公开帖文与回复构建的交互式讨论度看板，支持自动增量更新。

- **在线看板**：https://dumpling233.github.io/vr-tieba-dashboard/
- **实时数据**：`data.json`（看板前端动态加载）与 `vr_dhi_rankings.csv`（全员完整指标表）

## 自动更新机制
- **GitHub Actions**（`.github/workflows/update.yml`）：每日北京时间 `08:17` 自动触发，亦可在仓库 **Actions → Update VR-DHI Data → Run workflow** 手动立即刷新；
- **零仓库膨胀缓存**：滚动 30 天去噪实体缓存（约 0.9 MB）存放在 Release `cache-latest` 中，每次仅增量拉取过去 24–48 小时变动帖文，Git 历史仅保存 `data.json` 与 CSV；
- **本机备用脚本**：如遇云端 IP 受限，可在本地直接执行 `.\scripts\local_update_and_push.ps1` 完成增量同步与推送。
