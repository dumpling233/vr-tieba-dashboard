# vr信吧 VirtuaReal 讨论度 & 活跃吧友热度看板（VR-DHI / VR-UAI）

基于百度贴吧 `vr信` 吧滚动最近 30 天全量公开帖文与回复构建的交互式讨论度看板，覆盖 **主播讨论度（VR-DHI）**、**4,700+ 全量活跃吧友画像与主推偏好（VR-UAI）**、**四象限竞技场**、**双模式斗虫台（1v1 PK & 擂台连胜）**、**全吧爆帖榜（直达原帖）** 与 **纯前端 Canvas 一键导出高清 PNG 战报图**，支持每日自动增量更新。

- **在线看板**：https://dumpling233.github.io/vr-tieba-dashboard/
- **实时数据**：
  - `data.json`（看板首屏轻量动态加载，含主播榜单、每位主播热衷发言吧友 TOP 8、全吧爆帖榜 TOP 69、段位与中位数基准及活跃吧友 TOP 100）
  - `users_all.json`（按需懒加载全量索引，覆盖近 30 天内全部 4,700+ 名活跃吧友的 VR-UAI、30 天活跃轨迹、原帖 `tid` 与主播偏好）
  - `avatars.json`（增量打包的 Top 300+ 核心活跃吧友真实贴吧头像 Base64 缩略图，零跨域支持 Canvas 战报出图）
  - `vr_dhi_rankings.csv`（全员主播 VR-DHI 完整指标表）
  - `vr_uai_users.csv`（全量活跃吧友 VR-UAI 与主播偏好表）

## 自动更新机制
- **GitHub Actions**（`.github/workflows/update.yml`）：每日北京时间 `08:17` 自动触发，亦可在仓库 **Actions → Update VR-DHI Data → Run workflow** 手动立即刷新；
- **零仓库膨胀缓存**：滚动 30 天去噪实体与吧友发言统计缓存（Schema v2，约 1.2 MB）存放在 Release `cache-latest` 中，每次仅增量拉取过去 24–48 小时变动帖文，Git 历史仅保存 `data.json` 与 CSV；
- **本机备用脚本**：如遇云端 IP 受限，可在本地直接执行 `.\scripts\local_update_and_push.ps1` 完成增量同步与推送。
