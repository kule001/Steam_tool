# SteamVault · 入库管家

基于 **OpenSteamTool** 的 Windows 桌面库管理工具。它不重写内核，只把内核真正需要的东西（三个 DLL、`opensteamtool.toml`、`config/lua/*.lua`）用图形界面管起来：扫描、入库、改 depot、绑清单、备份、查请求码、装内核、控制 Steam 进程。

技术栈：Electron 33 + React 18 + TypeScript + Ant Design 5 + Tailwind CSS + Zustand。

当前版本：**1.5.0**（变更明细见 [CHANGELOG.md](./CHANGELOG.md)）

---

## ✅ 版本号与发布流程

**约定：每次改完代码重新打包前，先更新版本号，别让版本停在原地。**

```bash
node scripts/bump-version.js patch "修复了xxx"   # 1.1.0 -> 1.1.1
node scripts/bump-version.js minor "新增了xxx"   # 1.1.0 -> 1.2.0
node scripts/bump-version.js major "重构了xxx"   # 1.1.0 -> 2.0.0
node scripts/bump-version.js --show             # 只看当前版本
```

脚本会同步 `package.json`、`package-lock.json`，并自动往 `CHANGELOG.md` 追加一条带日期的记录。
版本号只有一个来源（`package.json`），打包产物名 `SteamVault-${version}-Setup.exe` 引用它，
界面「关于」显示的也是它，不会出现三处不一致。

**产物位置**：所有打包产物统一输出到**工作区 `out\`**（`D:\工作区\<会话>\out\`），新的直接覆盖旧的，不再在项目里堆 `out*` 一堆残留。
成品是 `out\app\SteamVault.exe`，可双击运行；项目目录里只留源码和必要文件。

标准发布步骤：

```bash
node scripts/bump-version.js minor "本次改动说明"
npm run build
npx electron-builder --win dir -c.directories.output=../out   # 产物落在工作区 out，覆盖式的
```

---

## ✅ 自动更新（GitHub Releases）

更新源：[github.com/kule001/Steam_tool/releases](https://github.com/kule001/Steam_tool/releases)

- **用户端**：工具箱页 →「软件更新」面板 →「检查更新」；有新版本会弹窗确认，下载完成后点「重启并安装」即可
- **发布端**（两条路都行）：

```bash
# 方式一：打 tag 触发（推荐）
node scripts/bump-version.js minor "说明"
git tag v1.2.0 && git push origin v1.2.0

# 方式二：手动触发 workflow
gh workflow run release.yml -f version=1.2.0
```

流水线会依次做：**校验 tag 与 package.json 版本一致 → 自检 → 构建 → NSIS 打包 → 自动发布 Release**，
Release 里带 `SteamVault-x.y.z-Setup.exe`、`latest.yml`（更新清单）、`.blockmap`（差分更新）。

> 未签名 exe：已关闭更新包签名校验，所以自更新不会被自己的包拒掉；但 Windows SmartScreen 仍可能对未签名程序提示"未知发布者"，点"更多信息 → 仍要运行"即可。
>
> 私有仓库需要在客户端注入只读令牌（`STEAMVAULT_UPDATE_TOKEN`）；本仓库为公开仓库，客户端零配置。

---

## ✅ 功能清单

| 模块 | 能力 |
| --- | --- |
| 游戏库 | 扫描 `<Steam>/config/lua`，把每个 `.lua` / `.st` 解析成卡片：封面、名称、depot 数、密钥数、清单数、文件大小、更新时间；搜索、筛选、批量选择、批量移除 |
| 入库 | ① AppID 快速入库 ② 粘贴脚本解析后原样导入 ③ 手动构建（Depot 表格 + 实时 Lua 预览）④ 拖入 `.lua` / `.st` / `.zip` 批量导入；可勾选**同时入库该游戏的全部 DLC**（DLC 列表取自 Steam 公开元数据，每个 DLC 单独生成脚本并入库；入库后 DLC 收纳在本体游戏卡片下方，不单独占位） |
| 脚本编辑 | 结构化编辑 depot：ID / depot key / manifest GID / mode；保存时重新生成规范 Lua；改动前自动备份旧文件 |
| 内核管理 | 检测三个 DLL 是否齐全、显示大小与时间、一键从 GitHub Release 安装、从本地 zip 安装、卸载（移到 `ost-backup`，不删）、打开目录 |
| 配置 | `opensteamtool.toml` 图形化编辑：清单上游、超时、统计、附加 Lua 目录、注入、云存档、镜像模板；保留未识别的自定义段落 |
| 工具 | Lua 目录一键备份/恢复（zip）、清单请求码在线查询、重建索引、离线补全名称、打开各目录 |
| 进程 | 启动 Steam / 带 `-onlinefix` 启动 / 重启 / 结束进程 |
| 元数据 | 名称来源三级回退：本地 `appcache/appinfo.vdf` → Steam 商店 API → 缓存；封面走 CDN 镜像可配置 |

---

## ✅ 快速开始

```bash
# 1. 安装依赖（国内建议先设置镜像，已默认使用 npmmirror）
npm install

# 2. 构建渲染进程并启动
npm start

# 3. 开发模式（HMR）
npm run dev          # 终端 A：vite
npm run dev:app      # 终端 B：electron 连到 5173

# 4. 打包 Windows 安装包（NSIS）
npm run dist
```

Windows 上也可以直接双击：

- `启动便携版.bat` —— **推荐**：清掉干扰变量 → 正常启动 → 失败自动切兼容模式（`--no-sandbox --disable-gpu`）→ 仍失败打印日志尾部
- `启动.bat` —— 开发模式：自动装依赖、构建、启动
- `诊断.bat` —— 生成 `诊断报告.txt`（环境 / 文件 / 进程 / 日志 / 试启动抓 Chromium 日志）
- `打包安装包.bat` —— 打包免安装版到 `app\`
- `清理残留.bat` —— 清理打包产物目录（`out*` / `portable` / `release`…）；被杀软占用的文件会自动安排「重启后删除」

免安装版产物：工作区 `out\app\SteamVault.exe`（每次打包覆盖旧的）

> 需要 Node.js 18+；已装 Steam 的话程序会自动从注册表 `HKCU\Software\Valve\Steam\SteamPath` 读取安装目录，读不到可在「内核」页手动指定。
>
> 打包产物目录（`out*` 等）只用于构建，`app\` 里是最终成品；用完请跑一次 `清理残留.bat`。

---

## ✅ 典型使用流程

1. **内核** → 检查三个 DLL 是否齐全；缺失时「一键安装 / 更新内核」（网络不通就用「从 zip 安装」手动选 `OpenSteamTool-x.x.x-Release.zip`）。
2. **配置** → 清单上游选 `wudrm`（国内成功率最高），按需填写镜像模板，保存。
3. **入库** →
   - 已有脚本：把 `.lua` / `.zip` 拖进「游戏库」，或点「导入文件」。
   - 只有 AppID：点「入库 → 快速入库」，填 `2399830` 这样的数字，会生成 `addappid(2399830)`，游戏即出现在库里；要能下载还需 depot 密钥与清单，可改用「在线源」或粘贴完整脚本。
4. **游戏库** → 点卡片进详情，在 Depot 表格里补/改 key 与清单 GID，保存。
5. Steam 运行中修改会自动热重载；否则启动 Steam 即可。

---

## ✅ 支持的 Lua 语法

解析与生成都覆盖 OpenSteamTool 官方语法，以及 SteamTools 旧写法：

```lua
addappid(2399830)                                   -- 主 App / DLC
addappid(228989, 0, "<64 位十六进制 depot key>")     -- 带密钥
addappid(1601581, 1, "2271835946225538630")         -- 旧版：第三参数是清单 GID
setManifestid(1601581, "2271835946225538630")       -- 绑定清单版本
setManifestid(1601581, "2271835946225538630", 123)  -- 带 size
addtoken(1361510, "2764735786934684318")            -- 受保护内容需要
setAppTicket(1361510, "<hex>")                      -- Denuvo / SteamStub
setETicket(1361510, "<hex>")
setStat(1361510, "76561197960287930")               -- 成就数据来源
```

主 AppID 判定顺序：文件名 `<AppID>.lua` → 第一个无密钥无清单的 `addappid` → 第一个 `addappid`。

---

## ✅ 目录与数据

| 位置 | 内容 |
| --- | --- |
| `<Steam>/` | `OpenSteamTool.dll`、`dwmapi.dll`、`xinput1_4.dll`、`opensteamtool.toml` |
| `<Steam>/config/lua/` | 所有入库脚本（本工具的唯一真实数据源） |
| `<Steam>/ost-backup/` | 安装/卸载前的 DLL 备份 |
| `D:\SteamVaultData/`（可改） | 本工具的全部本地数据：库索引、密钥库、名称索引、备份、日志、Chromium 缓存、临时文件 |
| `HKCU\Software\SteamVault\DataDir` | 数据目录设置（界面里可改，改完自动迁移旧文件并删干净原目录） |

**数据目录**：默认落在程序所在磁盘的根目录（`D:\SteamVaultData`），不占 C 盘；在「工具箱 → 数据目录」可以换位置，
换的时候会把现有文件整体复制过去，程序重启后**旧目录会被彻底删除**，不留残留。
在「工具箱 → 本地存储占用」可以看各项占用并一键清理（Chromium 缓存、旧日志、多余备份）。

删库只删除 `<Steam>/config/lua/<AppID>.lua`；索引里保留 depot 快照，卡片变灰后点 ↺ 可一键恢复。
在删除确认框里勾「同时彻底删除库记录」则条目直接从列表消失。

---

## ✅ 自测

```bash
npm test
```

- `scripts/selftest.js`：真实环境探测、Lua 解析/生成、校验拦截、备份恢复、TOML 读写、清单请求码网络查询（13 项）
- `scripts/selftest-ipc.js`：用假 electron 模块加载主进程，校验 preload 通道与 IPC 处理器完全对齐，并逐项调用非破坏性通道（14 项）

本次实测结果：13/13 与 14/14 全部通过（Steam 目录 `d:\steam`、内核 3/3、lua 52 个、appinfo 名称库 1099 条、wudrm 请求码正常返回）。

---

## ✅ 常见问题

**商店接口超时、卡片只有 AppID**
国内直连 `store.steampowered.com` 经常超时。程序会先用本地 `appcache/appinfo.vdf` 补全名称（实测覆盖 51/52），剩下的可在详情页手动改名，或挂代理后再点「重建索引 / 补全名称」。

**Steam 启动后弹「Steam 无法向其安装目录写入数据」**
Steam 客户端**不允许以管理员身份运行**：管理员令牌下它对安装目录的写探测会失败，于是抛这个致命错误。
程序已内置处理——检测到自己以管理员运行时，会用 `runas /trustlevel:0x20000`（基本用户信任级别）
经临时 bat 包装器把 Steam 降权启动，参数（如 `-onlinefix`）会原样带上。
若仍遇到，先结束 `steam.exe` 与 `steamwebhelper.exe` 再启动（两个实例抢安装目录锁也会触发同样的报错）。


**入库报 EPERM（operation not permitted）**
electron 的 npm 发行包继承了下载标记，exe 会被打上「低完整性」标签；Windows 规定从低完整性文件启动的进程一定是低完整性令牌，
于是**能读不能写** Steam 目录（目录 ACL 看起来完全正常）。程序已内置修复：启动与打包时自动把完整性标签提升回「中等」。
若仍遇到，先结束 `steam.exe` 与 `steamwebhelper.exe`，再用「右键 → 以管理员身份运行」启动本程序。

**覆盖 DLL 失败 / 提示文件占用**
Steam 正在运行会锁住已加载的 DLL。先「结束进程」→ 安装 → 再启动。

**游戏在库里但下载不动**
说明只有 `addappid`，缺 depot key 或 manifest。补 key（64 位 hex）与清单 GID，或换完整脚本。

**清单请求码查不到**
换上游（`wudrm` / `steamrun` / `opensteamtool`）再试；上游没收录这个 GID 时会返回空。也可以在 `[manifest] url` 处填自定义上游。

**Denuvo 游戏启动报 88500005**
票据有 30 分钟窗口，需要重新写入有效的 `setAppTicket` / `setETicket`。

**内核版本不匹配、部分功能失效**
OpenSteamTool 依赖 Steam 客户端 build 的 pattern；Steam 更新后需要等上游发布新签名。`[remote] url_template` 可指向自己的镜像。

---

## ✅ 启动失败排查

按下面的顺序看，基本一步就能定位：

**1. 双击 / 命令行都没反应，日志文件也没生成**
说明 exe 根本没被加载：杀软拦截（未签名 exe 常见，金山毒霸/Defender 都可能静默隔离）或被 SmartScreen 拦下。做法：把 `app` 目录加入白名单；右键 exe → 属性 → 勾选「解除锁定」；或用 `启动便携版.bat` 看提示。

**2. 日志里有 `ELECTRON_RUN_AS_NODE`**
终端（尤其 IDE 内置终端）预置了这个变量，Electron 会退化成纯 Node 跑，直接崩。已内置检测并写日志，解法：

```bat
set ELECTRON_RUN_AS_NODE=
npx electron .
```

`启动.bat` / `启动便携版.bat` 已经在开头清掉了它。

**3. 双击完全没反应、连日志都没有**
这条已修：v1.0 早期版本用了 `requestSingleInstanceLock`，上一次进程如果没能把窗口显示出来，会一直占着锁，之后每次双击都静默退出。现在锁已移除，并加了 6 秒强制显示兜底。若仍无反应，按下面第 5 条查环境。

**4. 日志里有「页面加载失败」**
渲染进程加载不到 `dist/index.html`；打包产物缺文件时会出现。重新打包（`npx electron-builder --win dir -c.directories.output=../out`）或直接跑 `npm start`。

**5. exe 一点就消失、没有任何日志**
说明进程在 Chromium 初始化前就退了，典型是杀软拦截（本机 `app.asar` 曾长期被占用，连目录都改不了名）。做法：把 `app` 目录加入白名单、右键 exe → 属性 → 勾「解除锁定」、装 VC++ 2015-2022 x64 运行库；再用 `诊断.bat` 的第 5 节看结果。

**6. 进程在跑但看不到窗口**
已内置 6 秒兜底：`ready-to-show` 不触发也会强制 `show()`。若仍白屏/黑屏，多半是显卡驱动问题，用安全模式启动：

```bat
set STEAMVAULT_SAFE=1
app\SteamVault.exe
```

日志位置：`%APPDATA%\SteamVault\steamvault.log`（每次启动都会追加版本、Electron 版本、userData、页面加载结果）。

---

## 说明

本工具只做本地文件与配置管理，不包含任何 depot key、ticket、access token 或清单数据；这些内容需要你自己按合法渠道准备。修改客户端本地状态可能违反 Steam 服务条款，请自行评估风险，仅在你有权使用的环境里操作。
