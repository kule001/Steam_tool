# 更新日志

## 1.1.0 · 2026-12-11

**数据目录**

- 数据目录默认迁到 `D:\SteamVaultData`（不再占用 C 盘），位置存在注册表 `HKCU\Software\SteamVault\DataDir`
- 界面里可改位置：迁移时把旧目录文件整体复制过去，程序重启后**旧目录被彻底删除**，不留残留
- 数据目录改为单一数据源（注册表优先），修复了 Electron `userData` 与业务目录不一致导致数据写到 exe 旁边的问题

**修复**

- 「清理缓存」在数据目录改名后被安全闸误拦：闸的判据从「目录名要等于 steamvault」改为「必须等于当前数据目录 + 不能是系统目录」
- `manifest.lua`（OpenSteamTool 辅助脚本）不再被当成条目而报「未能识别主 AppID」
- 打开目录不再弹「Windows 无法访问指定设备」：按是否提权分流，管理员身份下改用原生文件对话框
- 管理员身份启动 Steam 时不再报「无法向其安装目录写入数据」：改为「打开文件」/ `runas` 降权启动

**新增**

- 入库时可勾选**同时入库该游戏的全部 DLC**（DLC 列表取自 Steam 公开元数据）
- 条目可「彻底删除」：移除确认框增加「同时从库记录中彻底删除」，已移除卡片增加删除按钮，工具栏增加「清理已移除（N）」
- 清单请求码新增 `20770407` 上游（需填 depot_id），实测可用
- hosts 加速启用前自动探测目标 IP，不通直接拒绝写入，避免商店/社区/登录全部失联
- 工具箱页新增「数据目录」卡片与「本地存储占用」清理
- 新增 `清理残留.bat`：一键清理打包产物目录

**工具**

- `scripts/bump-version.js`：一条命令同步版本号（package.json / package-lock.json / CHANGELOG）
- `scripts/migrate-data.js`、`scripts/purge-removed.js`、`scripts/test-*.js` 等运维与回归脚本

---

## 1.0.0 · 2026-07-11

- 首个可用版本：游戏库扫描与入库、脚本结构化编辑、内核安装/卸载、配置编辑、Lua 目录备份恢复、清单请求码查询、Steam 进程管理、GreenLuma AppList

---

## 1.2.0 · 2026-12-11

**自动更新（GitHub Releases）**

- 接入 `electron-updater`，更新源为 GitHub Release（`kule001/Steam_tool`）
- 工具箱新增「软件更新」面板：检查更新、下载进度条、下载完成后「重启并安装」
- 应用启动后全局监听：任何页面收到新版本都会弹窗确认，不错过更新
- 未签名 exe 已关闭更新包签名校验（否则自更新会被自己的包拒掉）
- 新增 GitHub Actions：`.github/workflows/release.yml`（打 tag 或手动触发 → 校验版本号 → 自检 → 构建 → 打包 → 自动发布 Release + `latest.yml`）、`.github/workflows/ci.yml`（主分支类型检查 / 自检 / 构建）

**工具**

- `scripts/bump-version.js`：版本号 + 锁文件 + CHANGELOG 三处同步
- `scripts/push-to-github.js`：走 api.github.com 的 Git Data API 推送（主站不通时的通道），提交挂在远端尖端，历史保持一条线
- `scripts/rebuild-history.js`：把分支历史压成干净的一条
- `scripts/sched-delete.js`：给被杀软占用的文件安排「重启后删除」
- `scripts/test-updater-e2e.js`：端到端验证更新检查链路

**修复**

- 补回 vite 入口 `index.html`（在干净环境构建必现失败）
- 自检在无 Steam 环境（CI）时自动跳过依赖环境的检查项，不再红
## 1.2.1 · 2026-12-11

- 修复打包漏掉 electron-updater 导致的启动失败（运行时依赖改为按 dependencies 自动收集）
## 1.2.2 · 2026-12-12

- 修复低完整性标签导致无法写入 Steam 目录（EPERM）：打包产物与 electron 发行版的完整性标签自动提升回中等；写入失败改为可读提示；内核页新增「lua 目录不可写」告警


- 修复低完整性标签导致无法写入 Steam 目录（EPERM）：打包产物与 electron 发行版的完整性标签自动提升回中等；写入失败改为可读提示；内核页新增「lua 目录不可写」告警
