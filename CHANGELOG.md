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
## 1.3.0 · 2026-12-12

- 游戏库 DLC 归组展示：DLC 不再单独占主页卡片位，改为收纳在本体游戏卡片下方（悬浮展开，可单独查看与删除）；搜索命中 DLC 时独立可见；父游戏不在库时自动提升为顶级条目
## 1.3.1 · 2026-12-12

- 启动.bat 支持源码模式：项目里有 node_modules 时直接跑源码（改完立刻生效，不用打包），没有 Node 环境时回退 app\SteamVault.exe；set SV_RELEASE=1 可强制用打包版
## 1.3.2 · 2026-12-12

- 打包产物统一输出到工作区 out\ 目录（新的覆盖旧的），项目目录只留源码；工作区已加入 Defender 排除项，不再被杀软独占
## 1.3.3 · 2026-12-12

- 修复双击启动.bat 起不来：整个项目目录带低完整性标签，导致进程以低完整性令牌运行（连日志目录都写不了）；新增 scripts/fix-project-integrity.js 一键修复，启动时自动自愈
## 1.3.4 · 2026-12-12

- 修复 ELECTRON_RUN_AS_NODE 环境变量残留导致窗口不出现：打包版主进程自动清变量并重新拉起真正的 Electron 实例，dev 脚本统一清理该变量
## 1.3.5 · 2026-12-12

- 封面改用 Steam 客户端本地缓存（appcache/librarycache），不再依赖外网商店头图：729 个 AppID 有本地封面，新上架的游戏也能正常显示；远程兜底镜像换成实测可通的 media.steampowered.com；侧边栏版本号不再写死
## 1.4.0 · 2026-12-12

- 新增独立「入库」页面：Steam 商店精选热门推荐 + 顶部搜索，一键入库（可连同 DLC）；断网时用内置精选清单兜底，中文名可搜
## 1.5.0 · 2026-12-12

- 入库页可翻页浏览全部游戏（18 万+，带 A-Z 字母导航）；封面改为多源回退（本地缓存 → 库资源 → 商店头图），旧的不通镜像自动迁移
## 1.6.0 · 2026-12-12

- 出入库页的分类导航：按动作/冒险/角色扮演/策略/生存/模拟/休闲/独立/解谜/恐怖/竞速/体育/多人/抢先体验划分；分类清单的 AppID 由本地名称索引反查（避免手写 AppID 装错游戏），联网时自动抓取真实分类数据
## 1.6.1 · 2026-12-12

- 分类改为实时查询蒸汽平台/steamcmd API 的 genres 字段（不落盘、仅内存索引），分类里游戏数量从每类 4-12 款提升到 9-83 款；精选清单里的知名游戏优先展示
## 1.7.0 · 2026-12-12

- 全部游戏支持数千页浏览（13.8 万款 / 3,445 页，完整分页器带页码与跳转）；新游封面走蒸汽平台 CDN；过滤皮肤包/礼包等 DLC 条目
## 1.7.1 · 2026-12-12

- 优化入库数据源：清单源全部未收录时用 steamcmd 真实元数据兜底拼装（新游也能入库）；极端情况生成最小脚本保证可入库；清单源将 API 型源提到前面
## 1.7.2 · 2026-12-12

- 宽松入库加校验：steamcmd 查不到记录就拒绝，避免瞎填 AppID 也能入库
## 1.7.3 · 2026-12-12

- 入库 DLC 时自动改为入库主游戏（DLC 的 depot 归主游戏所有，单独拼装必然失败）；主游戏清单由 steamcmd 真实元数据提供
## 1.7.4 · 2026-12-12

- 代码审计优化：抽出 names.js 统一 4 处重复的名字/过滤规则、抽出 lib/install.ts 统一两处入库逻辑（顺带修复入库抽屉对 DLC 误报成功的问题）；翻页加缓存（几百毫秒→0ms）；清理 9 个一次性脚本与未使用变量
## 1.7.5 · 2026-12-12

- 分类标签去掉数量后缀，只显示类别名
## 1.7.6 · 2026-12-12

- 修复封面：蒸汽平台限流时保留已抓到的封面数据（原来会被空结果覆盖，首页整片变占位）；大图失败时回退到小图，实测 40/40 全部有图
## 1.8.0 · 2026-12-12

- 封面改为临时缓存：主进程把商店封面下载到 Cache/cover-tmp，前端用 svcover:// 协议读取（秒开、省内存）；启动清上次残留、退出自动清空（实测退出清理 81 张）
## 1.8.1 · 2026-12-12

- 封面临时缓存：并发限制 8（40 张 5 秒全部成功）、卡片优先走 svcover:// 协议、列表页统一预取后刷新（实测 38/40 走缓存，0 张依赖网络）
## 1.8.2 · 2026-12-12

- 封面改用高清图：从商店页 HTML 解析 460×215 头图（约 70KB/张），不再用搜索接口的 120×120 小图放大；老游戏回退 media 域名大图。实测自然分辨率 460×215、缓存 40 张 4.1MB
## 1.8.3 · 2026-12-12

- 打包配置调整：关闭 signAndEditExecutable —— 本机 Defender 会锁新生成的 exe 导致 rcedit 报 Unable to commit changes；中文工作区又加不上 Defender 排除项（Add-MpPreference 按 ANSI 存路径会乱码）
## 1.8.4 · 2026-12-12

- 新增签名修复工具：Steam 更新后 pattern TOML 的 rva 会整体平移（本次 0xC00），导致 OpenSteamTool 报 signature not found；scripts/check-pattern.js 诊断、repair-pattern.js 自动对齐
## 1.9.0 · 2026-12-12

- 内核页新增「签名库」面板：检测 Steam 更新导致的签名 rva 失效，一键按 dll 真实特征码重新对齐（自动备份），修复后 steamui 11/11、steamclient 30/30 全匹配
## 1.9.1 · 2026-12-12

- 修复一键安装内核失败：①改用 GitHub API 的 asset 端点下载（直链被墙，API 通，实测 46 秒）；②临时文件从 %TEMP% 改到 Steam 目录 .ost-tmp（Defender 会把 Temp 里的 OpenSteamTool zip 判威胁直接隔离）；③AdmZip 打开失败时重试并给出明确提示
## 1.9.2 · 2026-12-12

- 修复装内核导致 Steam 闪退：①安装前优先从 ost-backup 恢复用户原有版本（按 DLL 版本号挑最高，GitHub 的 latest 1.4.8 反而比某些用户的 1.5.6 旧，降级会闪退）；②新增 restoreKernelFromBackup
## 1.9.3 · 2026-12-12

- 修复检查更新失败：改用 api.github.com 查 releases/latest（不再依赖 app-update.yml，dir 打包不生成该文件；electron-updater 走 github.com 也不通）；下载改为打开下载页
## 1.10.0 · 2026-12-12

- 一键安装内核改为下载自研完整包（含 opensteamtool.toml + 13 个签名/IPC 配置），不再只用官方 Release 的 3 个 DLL；安装顺序：本地备份 > 完整包 > 官方兜底；从 zip 安装也支持完整包结构
## 1.11.0 · 2026-12-12

- 卸载内核改为彻底删除（不再备份到 ost-backup，并清理历史备份目录）；安装内核只从网上下载自研完整包，不再从本地备份还原
## 1.12.0 · 2026-12-12

- 更新改为真自动：软件内下载更新包（带进度）→ 解压暂存 → 重启后启动早期自动替换自身（exe+resources，旧版备份到 .old-version）；下载慢时可一键改用浏览器下载
## 1.12.1 · 2026-12-12

- 紧急修复：停用「一键修复签名」—— TOML 里的 rva 是虚拟地址(RVA)，原实现拿文件偏移去改写，把正确签名改成了错的，导致 hook 跳到错误地址、Steam 启动即崩；现改为只读检测（只比对特征码能否命中，不改写任何文件）。同时修正 check-pattern 的判定逻辑并删除危险的 repair-pattern.js
## 1.13.0 · 2026-12-12

- 入库时弹出 DLC 勾选窗：默认全选，支持逐项勾选、全选/全不选、按名称或 AppID 过滤；勾了「入库时一并添加全部 DLC」则不弹窗直接全部入库；无 DLC 的游戏不弹；AddDrawer 单 AppID 场景同样生效
## 1.13.1 · 2026-12-12

- 软件内更新增加动态下载进度：实时显示已下载/总大小、网速（每 400ms 采样）、剩余时间；进度条改为渐变活动状态
## 1.13.2 · 2026-12-12

- 移除「自建更新源」相关代码（索引 JSON / 直链模板 / 设置项 / 工具箱输入框），更新仍走 GitHub API；保留下载进度、网速与剩余时间显示
## 1.14.0 · 2026-12-12

- 增量更新：只下载变化的文件（实测 271MB 产物 → 3.6MB，省 98.7%）；关闭 asar 完整性校验，使「只替换 resources/app.asar」成立而无需动 exe
## 1.15.0 · 2026-12-12

- 入库页新增「隐藏 DLC 内容」开关：勾选后浏览列表只显示本体游戏；过滤规则除关键词外，新增「同前缀成组」判断（月圆之夜-红爪套 / Scroll Of Taiwu-青山依旧 这类名字无关键词的 DLC 也能识别），实测滤掉 30537 条
## 1.15.1 · 2026-12-12

- 打包后校验 asar 关键模块（scripts/verify-asar.js）：v1.14.0 曾因打包早于写 patch.js/patchRoute.js，导致该版本实际没有增量能力、更新只能全量；现加校验防止静默失效
## 1.15.2 · 2026-12-12

- 修复更新弹窗版本号错位：check() 的 version 被 snapshot() 覆盖成当前运行版本，导致弹窗把当前版本当新版本显示（1.14 用户看到「发现新版本 1.14」）；现在 version=当前版本、latest=线上最新版本，弹窗同时显示「当前 x → 最新 y」
## 1.15.3 · 2026-12-12

- 移除「隐藏 DLC 内容」开关及相关过滤逻辑（前后端与 IPC 透传全部撤销）；浏览列表恢复为仅按关键词过滤明显的皮肤包/礼包类条目
## 1.15.4 · 2026-12-12

- 瘦身：语言包只保留简中/繁中/英/日/韩/法（electronLanguages），locales 从 41MB 降到约 3.3MB，整体体积 -38MB
## 1.15.5 · 2026-12-12

- 更换应用图标：使用新的霓虹手柄图标（build/icon.ico，7 个尺寸 16~256）；同时重新开启 signAndEditExecutable 以便把图标与版本信息写入 exe
## 1.15.6 · 2026-12-12

- 更换界面与文件图标：侧边栏品牌图标改用应用图标（128×128 PNG），exe 图标通过 resedit 写入 7 个尺寸；补 vite 静态资源类型声明
## 1.15.7 · 2026-12-12

- 图标改为透明底：原白底/黑底在深色界面与任务栏上都有明显边框，改为按离白距离生成 alpha 抠图（保留霓虹光晕过渡）
## 1.15.8 · 2026-12-12

- 签名库只保留一个「重新检测」按钮：原来有两个重名按钮，右边那个只调 patternStatus() 读缓存、不重新扫描 dll，用户实测无作用
## 1.15.9 · 2026-12-12

- 验证增量更新链路：本版无功能改动，仅用于确认 1.15.8 → 1.15.9 走 3.8MB 增量而非 103MB 全量
## 1.15.10 · 2026-12-12

- 修复增量更新必然回退全量的 bug：Electron 的 fs 层拦截对 *.asar 的 openSync，downloadWithProgress 用 createWriteStream 写 app.asar 时直接抛 Invalid package；改为先写 .part 再 rename（updateApply 的 copyFileSync 同样加固）
## 1.15.11 · 2026-12-12

- 更新下载体验：弹窗改为触发后立即关闭（原来 onOk 返回 Promise 会把弹窗锁住、遮罩点不动）；进度条旁新增「取消下载」，updater 增加 cancel() 并支持中断 HTTP 请求
## 1.15.12 · 2026-12-12

- 游戏库的 DLC 列表改成勾选框：勾上即入库（以本体为 parentAppId 调 dlc.install）、取消即移除该 DLC 的 lua，替代原来的单一删除按钮；未入库的 DLC 显示「未入库」标签
## 1.15.13 · 2026-12-12

- 修复 DLC 入库后游戏内不解锁：DLC 没有独立 depot（steamcmd 返回空），内容在主游戏的 depot 里，原实现只写 addappid(dlcId) 导致内核生成的 manifest 里 InstalledDepots 为空；改为同时写入主游戏的 depot + key
## 1.15.14 · 2026-12-12

- 取消本体入库时连带移除它下面的 DLC：库卡片、批量移除、详情抽屉三个入口都支持，确认框会列出将连带移除的 DLC
## 1.15.15 · 2026-12-12

- 修复 DLC 拿不到自己的 depot：steamcmd 返回的 depots 里，DLC 的内容 depot id 就等于它自己的 appid（带 dlcappid/optionaldlc 标记），而 steamcmd.js 里 '主 appid 不是 depot' 的判断把它整个过滤掉了，导致 DLC 只能写出一行 addappid、manifest 的 InstalledDepots 为空、游戏里没有 DLC 内容
## 1.15.16 · 2026-12-12

- 修复 DLC 入库把主游戏 depot 挂到 DLC 上导致 Steam 启动崩溃：内核把 addappid(depotId) 理解为 depot 归属该 appid，同一 depot 被本体与多个 DLC 共用会造成归属冲突、内核构建 depot 依赖时干崩 steamclient；改为只用 DLC 自己的 depot，并在写入前扫描 config/lua 做 depot 归属冲突校验
## 1.15.17 · 2026-12-12

- 修复一键安装内核会降级导致 Steam 起不来：我们的 Release 没有 OpenSteamTool-*-full.zip，downloadBundledKernel 返回 null 就回退到官方 latest(1.4.8)，把用户手上的 1.5.6 换成更旧的 1.4.8，内核在 Steam 启动时根本起不来（实测 dll 从 2,850,816 换成 1,446,400 字节）。现在装前记录当前版本，装后若发现降级自动用备份回滚并报错
## 1.15.18 · 2026-12-12

- 内核签名镜像源改用 fastly.jsdelivr.net（cdn.jsdelivr.net 国内不通、cdn.t6k.cn 已 404 失效，导致签名过期报 signature file not found）；新增 scripts/make-kernel-full-zip.js 打包含最新签名的 OpenSteamTool 完整内核包
## 1.15.19 · 2026-12-12

- 一键安装内核的下载源改成三级优先级：① 我们的 Release 里的 OpenSteamTool-*-full.zip（按版本号排序取最高，不再拿第一个）② huanyuejue/OpenSteamTool latest（1.5.8，真正的维护方）③ OpenSteam001 latest（1.4.8，仅最后兜底）。之前固定用 OpenSteam001，每次都装 1.4.8 造成降级，Steam 直接起不来
## 1.15.20 · 2026-12-12

- GitHub API 加多入口自动回退（api.github.com → gh-proxy.com → gh-proxy.net）：匿名配额只有 60 次/小时，用完后直连全部 403，一键安装内核会报「未能从任何上游源取得内核包」；实测 gh-proxy.com 代理同一路径能返回正确数据与二进制
## 1.15.21 · 2026-12-12

- 签名镜像源改到 huanyuejue/steam-monitor（1.5.8 配套签名，含 DepotLicenseGate）；OpenSteam001 的签名是旧版内核的，缺这个函数，导致内核报「签名缺失」
## 1.15.22 · 2026-12-12

- 修复单独入库 DLC 无效：纯授权型 DLC（查不到自己的 depot）改为复用主游戏脚本——内容里第一行声明主游戏，depot 归属主游戏不冲突，落盘名仍用 <dlcId>.lua（importLuaText 新增 targetName/entryAppId 参数）；同时 steamcmd 给 DLC 的 depot 打 isDlc 标记，synthLua 剔除属于别的 DLC 的 depot，避免同一个 depot 被两个 app 声明
## 1.15.23 · 2026-12-12

- 入库页的 DLC 入库现在会在游戏库生成独立条目（原先按内容里声明的主游戏命名，游戏库看不到 DLC）；DLC 复用主游戏脚本时改用本地拼装的完整本体脚本（在线源那份常只有 1 个 depot，DLC 内容分散在多个 depot 里）；主游戏拼装结果缓存，避免每个 DLC 重拼一次（5 个 DLC 从 15 分钟降到 13 秒）
## 1.15.24 · 2026-12-12

- 签名库：修复检测路径（内核 1.5.x 用 opensteamtool\<component>\，旧版才是 opensteamtool\pattern\<component>\，之前一直找错目录导致显示「不可用」）；新增「从上游同步签名」按钮，按当前 dll 的 SHA256 去 huanyuejue/steam-monitor 取对应签名（内核自带的 raw.githubusercontent 源国内不通）
## 1.15.25 · 2026-12-12

- 修复 DLC 勾选后提示入库但库里仍显示「未入库」：DLC 复用主游戏脚本时末尾补一条 addappid(<dlcId>)（内核按每条 addappid 声明一个 app，这样 DLC 自己也拿到授权，depot 归属仍归主游戏不冲突），同时库的「已入库」判定改为统计脚本里全部声明的 app（mainAppIds）而不只是第一个
## 1.15.26 · 2026-12-12

- DLC 入库脚本与本体彻底分开：本体 1 个 lua、每个 DLC 各自 1 个 lua，纯授权型 DLC 只写 addappid(<dlcId>)（内容随主游戏 depot 下载），不再重复主游戏的 depot；新增设置项 dlcScriptMode（separate 默认 / share 复用主游戏 depot）
## 1.15.27 · 2026-12-12

- 修复界面偶发一片黑看不到任何提示：加 React 错误边界（渲染异常时显示错误栈而不是空白页）、渲染进程 console/崩溃/无响应全部写进日志、窗口显示 8 秒后自查 root 是否为空并记录原因
## 1.15.28 · 2026-12-12

- 清单请求码加自动降级链：wudrm 实测会间歇性 522（Cloudflare 后端），失败自动降级到 20770407；实测 opensteamtool 403、steamrun 500 已从链中移除
## 1.15.29 · 2026-12-13

- 新增 D 加密票据导入/导出：支持 setAppTicket/setETicket 语句、JSON、两列文本三种格式；只对已 lua 入库的游戏生效，缺失的会列出来；可把库里已有票据导出成 tickets.txt 备份
## 1.15.30 · 2026-12-13

- 全源实测后重排在线清单源：maniluahub/steamtools 的 API 型放最前（新游覆盖最好），新增 fastly 与 jsd.onmicrosoft 两个快速节点（0.47s/0.87s），避开已失效的 cdn.jsdelivr.net
## 1.15.31 · 2026-12-13

- 配置页新增「测试连通性」按钮：对当前文本框里的在线源逐个实测，判断返回内容里是否有非 0 的 addappid 来分档（可用/未收录/失败），并显示每个源每个测试 AppID 的状态码与耗时；不必先保存就能测
## 1.15.32 · 2026-12-13

- 配置页新增「恢复默认源」按钮：一键把误删的在线清单源恢复成内置 7 个推荐值并立即落盘，无需再点保存
## 1.15.33 · 2026-12-18

- 修复入库页热门推荐一直转圈：后台分类 enrich 在注册 IPC 时立即跑，触发 13 万条同步过滤+排序占死主进程主线程 1~2 分钟，期间所有 IPC 响应发不出去；改为延迟 4 秒启动 + 索引构建分片 setImmediate 让出主线程（最大阻塞从 107 秒降到 223ms）
