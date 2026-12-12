'use strict'
/**
 * 打包 OpenSteamTool 完整内核包（*-full.zip）。
 *
 * 为什么需要这个资产：SteamVault 的「一键安装内核」会先扫自己的 Release，
 * 找名字匹配 OpenSteamTool-*+full.zip 的完整包；找不到才会回退到官方仓库，
 * 而官方 latest 是 1.4.8 —— 比很多用户正在用的 1.5.6 还旧，装上去就是降级，
 * 旧内核和当前 Steam 不兼容 → Steam 直接起不来。
 *
 * 内容（与 electron/core/steam.js 的 installKernelFromZip 期望一致）：
 *   OpenSteamTool.dll / dwmapi.dll / xinput1_4.dll   ← Steam 根目录平铺
 *   opensteamtool.toml                               ← 顶层配置
 *   opensteamtool/ 目录下的全部 toml                  ← 签名 + IPC 元数据
 *
 * 签名来自 OpenSteam001/steam-monitor 的 pattern 分支，经 fastly.jsdelivr.net 取
 * （cdn.jsdelivr.net 在国内不通，fastly 节点可通）。
 */
const fs = require('node:fs')
const path = require('node:path')
const AdmZip = require('adm-zip')

const STEAM_DIR = 'D:/steam'
const OUT_DIR = path.join(__dirname, '..', '..', 'out')
const MIRROR = 'https://fastly.jsdelivr.net/gh/huanyuejue/steam-monitor@main/'
const LIST_API = 'https://api.github.com/repos/huanyuejue/steam-monitor/git/trees/main?recursive=1'

;(async () => {
  // ① 列签名文件
  let r = null
  let lastErr = null
  // 匿名 API 配额只有 60 次/小时，用完会 403 → 自动切代理
  for (const host of ['https://api.github.com', 'https://gh-proxy.com/https://api.github.com']) {
    try {
      const u = host + '/repos/huanyuejue/steam-monitor/git/trees/main?recursive=1'
      const rr = await fetch(u, { headers: { 'User-Agent': 'SteamVault' } })
      if (rr.status === 200) { r = rr; break }
      lastErr = 'HTTP ' + rr.status
    } catch (e) { lastErr = e.message }
  }
  if (!r) { console.log('列签名清单失败：' + lastErr); return }
  const j = await r.json()
  // GitHub trees API：一次拿到整个仓库的文件清单（jsDelivr 的 data API 会截断大仓库）
  const files = (j.tree || []).filter((x) => x.type === 'blob').map((x) => x.path)
  const tomls = files.filter((f) => /\.toml$/i.test(f))
  console.log('线上签名文件:', tomls.length, '个')

  // ② 组包
  const z = new AdmZip()
  for (const n of ['OpenSteamTool.dll', 'dwmapi.dll', 'xinput1_4.dll', 'version.dll.disabled']) {
    const p = path.join(STEAM_DIR, n)
    if (fs.existsSync(p)) {
      z.addLocalFile(p, '', n)
      console.log('  + ' + n + '  ' + fs.statSync(p).size + ' 字节')
    }
  }
  const tomlPath = path.join(STEAM_DIR, 'opensteamtool.toml')
  if (fs.existsSync(tomlPath)) {
    z.addLocalFile(tomlPath, '', 'opensteamtool.toml')
    console.log('  + opensteamtool.toml')
  }

  let ok = 0
  for (const t of tomls) {
    try {
      const rr = await fetch(MIRROR + t, { headers: { 'User-Agent': 'SteamVault' } })
      if (rr.status !== 200) continue
      z.addFile('opensteamtool/' + t, Buffer.from(await rr.arrayBuffer()))
      ok += 1
    } catch (e) {
      /* 单个失败不影响整体 */
    }
  }
  console.log('  + opensteamtool/ 下 ' + ok + ' 个签名 toml')

  // ③ 定版本号（从 dll 里读）
  let ver = 'unknown'
  try {
    const b = fs.readFileSync(path.join(STEAM_DIR, 'OpenSteamTool.dll'))
    const m = b.toString('latin1').match(/\d+\.\d+\.\d+/g) || []
    if (m.length) ver = m[m.length - 1]
  } catch (e) {}

  fs.mkdirSync(OUT_DIR, { recursive: true })
  const outPath = path.join(OUT_DIR, 'OpenSteamTool-' + ver + '-full.zip')
  z.writeZip(outPath)
  console.log('生成: ' + path.basename(outPath) + '  ' + (fs.statSync(outPath).size / 1048576).toFixed(2) + 'MB')
})()
