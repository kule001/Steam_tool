'use strict'
/**
 * Steam 环境探测 + OpenSteamTool 内核安装/卸载/启动
 */
const fs = require('node:fs')
const path = require('node:path')
const { execFileSync, spawn } = require('node:child_process')
const { log, stamp, isInside } = require('./util')
const { download, rawRequest } = require('./net')

const KERNEL_FILES = [
  { name: 'OpenSteamTool.dll', role: '核心 DLL（Hook 引擎）', required: true },
  { name: 'dwmapi.dll', role: '代理 DLL · 默认注入入口', required: true },
  { name: 'xinput1_4.dll', role: '代理 DLL · 备用注入入口', required: true },
]

const RELEASE_API = 'https://api.github.com/repos/OpenSteam001/OpenSteamTool/releases/latest'

/**
 * GitHub API 的多个访问入口：直连 + 国内代理。
 *
 * 为什么需要：`api.github.com` 的**匿名请求配额只有 60 次/小时**（带 token 是 5000）。
 * 一旦用完，直连全部返回 **403 rate limit exceeded**，于是「一键安装内核」会直接报
 * 「未能从任何上游源取得内核包」。实测 `gh-proxy.com` 代理同一路径能正常返回 200 和正确数据，
 * 所以这里按顺序试多个入口，谁先通用谁。
 */
const GH_API_HOSTS = [
  'https://api.github.com',
  'https://gh-proxy.com/https://api.github.com',
  'https://gh-proxy.net/https://api.github.com',
]

/**
 * 请求 GitHub API，自动在多个入口之间回退。
 * @returns {Promise<{ok:boolean, res?:object, host?:string, error?:string}>}
 */
async function ghApiGet(apiPath, opts = {}) {
  const { rawRequest } = require('./net')
  const headers = Object.assign(
    { Accept: 'application/vnd.github+json', 'User-Agent': 'SteamVault' },
    opts.headers || {}
  )
  let lastErr = '未知错误'
  for (const host of GH_API_HOSTS) {
    try {
      const res = await rawRequest(host + apiPath, {
        timeout: opts.timeout || 20000,
        headers,
      })
      if (res.status === 200) return { ok: true, res, host }
      lastErr = 'HTTP ' + res.status
      // 404 是「确实没有这个资源」，换入口也没用，直接放弃
      if (res.status === 404) break
      // 403/429 是配额或频率问题，继续试下一个入口
      log('warn', `GitHub API ${host} 返回 ${res.status}，换下一个入口`)
    } catch (e) {
      lastErr = e.message
    }
  }
  return { ok: false, error: lastErr }
}

/** 同上，但用于下载 Release 资产（二进制） */
async function ghApiDownload(assetId, dest, opts = {}) {
  const { rawRequest } = require('./net')
  let lastErr = '未知错误'
  for (const host of GH_API_HOSTS) {
    try {
      const res = await rawRequest(
        `${host}/repos/${opts.repo}/releases/assets/${assetId}`,
        {
          timeout: opts.timeout || 300000,
          headers: { Accept: 'application/octet-stream', 'User-Agent': 'SteamVault' },
        }
      )
      if (res.status === 200 && res.buffer && res.buffer.length) {
        fs.writeFileSync(dest, res.buffer)
        return { ok: true, host, size: res.buffer.length }
      }
      lastErr = 'HTTP ' + res.status
      if (res.status === 404) break
    } catch (e) {
      lastErr = e.message
    }
  }
  return { ok: false, error: lastErr }
}

function normalizePath(p) {
  if (!p) return ''
  let v = String(p).trim().replace(/^"|"$/g, '')
  v = v.replace(/\//g, path.sep)
  try {
    v = path.normalize(v)
  } catch (_) {}
  return v
}

function regQuery(key, value) {
  try {
    const out = execFileSync('reg', ['query', key, '/v', value], {
      encoding: 'utf8',
      timeout: 4000,
      windowsHide: true,
    })
    const re = new RegExp(value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\s+REG_SZ\\s+(.+)')
    const m = out.match(re)
    return m ? m[1].trim() : ''
  } catch (_) {
    return ''
  }
}

function isSteamDir(dir) {
  try {
    return !!dir && fs.existsSync(path.join(dir, 'steam.exe'))
  } catch (_) {
    return false
  }
}

function detectSteamPath(override) {
  const candidates = []
  if (override) candidates.push(normalizePath(override))

  const reg = regQuery('HKCU\\Software\\Valve\\Steam', 'SteamPath')
  if (reg) candidates.push(normalizePath(reg))

  const regExe = regQuery('HKCU\\Software\\Valve\\Steam', 'SteamExe')
  if (regExe) candidates.push(normalizePath(path.dirname(regExe)))

  const pf86 = process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)'
  const pf = process.env['ProgramFiles'] || 'C:\\Program Files'
  candidates.push(
    path.join(pf86, 'Steam'),
    path.join(pf, 'Steam'),
    'D:\\Steam',
    'D:\\Program Files (x86)\\Steam',
    'E:\\Steam'
  )

  for (const c of candidates) {
    if (isSteamDir(c)) return path.resolve(c)
  }
  return ''
}

function isSteamRunning() {
  try {
    const out = execFileSync('tasklist', ['/nh', '/fi', 'IMAGENAME eq steam.exe'], {
      encoding: 'utf8',
      timeout: 5000,
      windowsHide: true,
    })
    return /steam\.exe/i.test(out)
  } catch (_) {
    return false
  }
}

function fileVersion(file) {
  try {
    const escaped = file.replace(/'/g, "''")
    const out = execFileSync(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-Command', `(Get-Item -LiteralPath '${escaped}').VersionInfo.FileVersion`],
      { encoding: 'utf8', timeout: 6000, windowsHide: true }
    )
    const v = String(out || '').trim()
    return v && v.length < 40 ? v : ''
  } catch (_) {
    return ''
  }
}

function readKernelVersion(steamPath) {
  const core = path.join(steamPath, 'OpenSteamTool.dll')
  if (!fs.existsSync(core)) return ''
  const fromPe = fileVersion(core)
  if (fromPe) return fromPe
  try {
    const buf = fs.readFileSync(core).subarray(0, 3 * 1024 * 1024)
    const utf16 = buf.toString('utf16le')
    const m = utf16.match(/(\d+\.\d+\.\d+\.\d+)/)
    if (m) return m[1]
  } catch (_) {}
  return ''
}

function kernelStatus(steamPath) {
  const files = KERNEL_FILES.map((k) => {
    const full = path.join(steamPath, k.name)
    let exists = false
    let size = 0
    let mtime = 0
    try {
      const st = fs.statSync(full)
      exists = st.isFile()
      size = st.size
      mtime = st.mtimeMs
    } catch (_) {}
    return { name: k.name, role: k.role, exists, size, mtime, path: full }
  })

  const installedCount = files.filter((f) => f.exists).length
  const luaDir = path.join(steamPath, 'config', 'lua')
  let luaCount = 0
  try {
    luaCount = fs.readdirSync(luaDir).filter((f) => /\.(lua|st)$/i.test(f)).length
  } catch (_) {}

  const tomlPath = path.join(steamPath, 'opensteamtool.toml')

  // 能不能往 lua 目录里写脚本：进程完整性级别太低时会出现「读得到、写不了」
  let luaWritable = false
  try {
    fs.mkdirSync(luaDir, { recursive: true })
    const probe = path.join(luaDir, `.sv-probe-${process.pid}`)
    fs.writeFileSync(probe, 'ok')
    fs.unlinkSync(probe)
    luaWritable = true
  } catch (_) {
    luaWritable = false
  }

  return {
    steamPath,
    steamExe: path.join(steamPath, 'steam.exe'),
    exists: isSteamDir(steamPath),
    running: isSteamRunning(),
    files,
    installed: installedCount === KERNEL_FILES.length,
    installedCount,
    total: KERNEL_FILES.length,
    version: installedCount ? readKernelVersion(steamPath) : '',
    luaDir,
    luaDirExists: fs.existsSync(luaDir),
    luaCount,
    luaWritable,
    tomlPath,
    tomlExists: fs.existsSync(tomlPath),
  }
}

/**
 * 从 zip 安装内核：只解出三个 DLL，覆盖前先备份旧文件
 */
function installKernelFromZip(steamPath, zipPath) {
  const AdmZip = require('adm-zip')
  if (!isSteamDir(steamPath)) throw new Error('Steam 目录无效：' + steamPath)
  if (!fs.existsSync(zipPath)) throw new Error('压缩包不存在：' + zipPath)

  // 刚下载的 zip 会被 Defender 实时扫描独占，AdmZip 打开会抛
  // "UNKNOWN: unknown error, open ..."，等一会儿再试几次就能过。
  let zip = null
  let lastErr = null
  for (let i = 0; i < 5; i += 1) {
    try {
      zip = new AdmZip(zipPath)
      break
    } catch (e) {
      lastErr = e
      const t = Date.now() + 900
      while (Date.now() < t) {
        // 同步等待：这个函数在 IPC 里是同步路径，用忙等代价可接受（最多 900ms）
      }
    }
  }
  if (!zip) {
    throw new Error(
      `压缩包读取失败（可能被杀软正在扫描）：${lastErr ? lastErr.message : '未知'}。稍等几秒重试，或用「从 zip 安装」手动选文件`
    )
  }
  const entries = zip.getEntries().filter((e) => {
    if (e.isDirectory) return false
    const base = path.basename(e.entryName)
    return KERNEL_FILES.some((k) => k.name.toLowerCase() === base.toLowerCase())
  })
  if (!entries.length) throw new Error('压缩包内未找到 OpenSteamTool.dll / dwmapi.dll / xinput1_4.dll')

  const backupDir = path.join(steamPath, 'ost-backup', 'install-' + stamp())
  const installed = []

  // ① 先写 3 个 DLL（必须平铺在 Steam 根目录）
  for (const e of entries) {
    const base = path.basename(e.entryName)
    const target = path.join(steamPath, base)
    if (!isInside(steamPath, target)) throw new Error('非法解压路径：' + base)
    if (fs.existsSync(target)) {
      fs.mkdirSync(backupDir, { recursive: true })
      fs.copyFileSync(target, path.join(backupDir, base))
    }
    const data = e.getData()
    fs.writeFileSync(target, data)
    installed.push({ name: base, size: data.length })
    log('info', `写入内核文件 ${base}（${data.length} 字节）`)
  }

  // ② 再写完整包里的配置与签名目录：`opensteamtool.toml` 和 `opensteamtool/**`
  //
  // 为什么必须一起装：GitHub 官方的 Release.zip 只有 3 个 DLL，不带这些 toml，
  // 只装 DLL 的话 Steam 启动会连弹三个窗（IPC spec missing / signature file not found
  // for steamclient64.dll / steamui.dll），hook 全部失效。
  let extra = 0
  for (const e of zip.getEntries()) {
    if (e.isDirectory) continue
    const rel = String(e.entryName).replace(/\\/g, '/')
    const isCfg = /^opensteamtool\.toml$/i.test(rel)
    const isUnderDir = /^opensteamtool\/.+/i.test(rel)
    // 只接受 toml 文件，避免把日志/可执行文件带进来
    if (!(isCfg || isUnderDir)) continue
    if (!/\.toml$/i.test(rel)) continue
    const target = path.join(steamPath, ...rel.split('/'))
    if (!isInside(steamPath, target)) continue
    fs.mkdirSync(path.dirname(target), { recursive: true })
    fs.writeFileSync(target, e.getData())
    extra += 1
  }
  if (extra) log('info', `同步签名/IPC 配置 ${extra} 个`)

  return { installed, extraFiles: extra, backupDir: fs.existsSync(backupDir) ? backupDir : '' }
}

function installKernelFromDir(steamPath, srcDir) {
  if (!isSteamDir(steamPath)) throw new Error('Steam 目录无效：' + steamPath)
  if (!fs.existsSync(srcDir)) throw new Error('源目录不存在：' + srcDir)
  const backupDir = path.join(steamPath, 'ost-backup', 'install-' + stamp())
  const installed = []
  for (const k of KERNEL_FILES) {
    const src = path.join(srcDir, k.name)
    if (!fs.existsSync(src)) continue
    const target = path.join(steamPath, k.name)
    if (fs.existsSync(target)) {
      fs.mkdirSync(backupDir, { recursive: true })
      fs.copyFileSync(target, path.join(backupDir, k.name))
    }
    fs.copyFileSync(src, target)
    installed.push({ name: k.name, size: fs.statSync(target).size })
  }
  if (!installed.length) throw new Error('源目录中没有找到任何内核 DLL')
  return { installed, backupDir: fs.existsSync(backupDir) ? backupDir : '' }
}

/**
 * 从 GitHub Release 下载最新内核到临时目录后安装
 */
async function installKernelFromRelease(steamPath, mirrorBase) {
  const tmpDir = path.join(steamPath, '.ost-tmp')
  try {
    fs.mkdirSync(tmpDir, { recursive: true })
  } catch (_) {}

  // 降级保护：记下当前内核版本，装完如果发现装的是更旧的版本（降级），
  // 立刻用备份恢复原文件并报错。
  //
  // 为什么必须有：GitHub 上 OpenSteamTool 的 latest 是 1.4.8，比很多用户正在用的 1.5.6 还旧。
  // 盲目装 latest = 降级，旧内核和当前 Steam 不兼容 → **Steam 直接起不来**
  // （实测：OpenSteamTool.dll 从 2,850,816 字节被换成 1,446,400 字节的 1.4.8，
  //  内核日志在卸载 lua 那一刻就断了，Steam 启动时内核根本没起来，pipe 写入失败）。
  const currentDll = path.join(steamPath, 'OpenSteamTool.dll')
  const currentVer = readDllVersion(currentDll)
  if (currentVer) log('info', `当前内核版本 ${currentVer}（装完若发现降级会自动回滚）`)

  const guardDowngrade = () => {
    if (!currentVer) return false
    const newVer = readDllVersion(currentDll)
    if (!newVer) return false
    if (cmpVersion(newVer, currentVer) >= 0) return false
    log('warn', `装到的是 ${newVer}，比你原来的 ${currentVer} 还旧 —— 这是降级，会让 Steam 起不来`)
    const bk = findUsableBackup(steamPath)
    if (bk) {
      try {
        for (const f of KERNEL_FILES) {
          const src = path.join(bk, f.name)
          if (fs.existsSync(src)) fs.copyFileSync(src, path.join(steamPath, f.name))
        }
        log('info', `已用备份恢复内核 ${currentVer}`)
      } catch (e) {
        log('warn', '自动恢复失败：' + e.message)
      }
    }
    return true
  }

  // ① 从我们自己的 Release 下载**完整内核包**（含 opensteamtool.toml + 签名/IPC 配置）
  //    这是「一键装好」的正确来源：官方 Release.zip 只有 3 个 DLL，缺配置会弹三个窗
  //    用户要求：只从网上取正确的内核，不再从本地备份还原
  log('info', '查询完整内核包…')
  try {
    const bundled = await downloadBundledKernel(tmpDir)
    if (bundled) {
      const result = installKernelFromZip(steamPath, bundled.path)
      if (guardDowngrade()) {
        throw new Error(`内核被降级到 ${readDllVersion(currentDll)}（你原来的 ${currentVer} 更高），已回滚，请手动升级内核`)
      }
      return Object.assign({ tag: bundled.tag || '', asset: bundled.name, zip: bundled.path, source: 'bundled' }, result)
    }
    log('warn', '没找到完整内核包，回退到 OpenSteamTool 官方 Release')
  } catch (e) {
    if (/降级/.test(e.message || '')) throw e
    log('warn', '完整内核包安装失败：' + e.message)
  }

  // ② 备选：上游维护方的 Release（只有 DLL，会缺 toml 配置）
  //    源顺序很重要：huanyuejue（1.5.x，真正的维护方）优先，OpenSteam001（1.4.8）最后兜底。
  //    之前固定用 OpenSteam001，等于每次失败都装 1.4.8 → 降级 → Steam 起不来。
  log('info', '查询上游内核 Release…')
  const up = await downloadUpstreamKernel(tmpDir)
  if (!up) throw new Error('未能从任何上游源取得内核包，请手动下载')
  const tmpZip = up.path
  const asset = { id: null, name: up.name }
  log('info', `使用上游内核 ${up.name}（${up.tag}，来自 ${up.source}）`)
  // 确认落盘（Defender 可能会短暂占用，给个存在性校验）
  if (!fs.existsSync(tmpZip)) throw new Error('内核包没有落盘：' + tmpZip)
  const result = installKernelFromZip(steamPath, tmpZip)
  if (guardDowngrade()) {
    throw new Error(`内核被降级到 ${readDllVersion(currentDll)}（你原来的 ${currentVer} 更高），已回滚，请手动升级内核`)
  }
  return Object.assign({ tag: up.tag || '', asset: asset.name, zip: tmpZip, source: up.source }, result)
}

/**
 * 读 DLL 里的产品版本号（PE 资源里的 FileVersion/ProductVersion 都是明文）
 * 从 latin1 视图里扫 x.y.z，取最后一个 —— 实测 OpenSteamTool.dll 扫出来是
 * "1.0.0,5.5.0,1.4.8"，最后那个才是真正的产品版本。
 */
function readDllVersion(file) {
  try {
    const text = fs.readFileSync(file).toString('latin1')
    const all = text.match(/\d+\.\d+\.\d+/g) || []
    return all.length ? all[all.length - 1] : ''
  } catch (_) {
    return ''
  }
}

/** 版本号比较：1.5.6 > 1.4.8 */
function cmpVersion(a, b) {
  const pa = String(a).split('.').map((n) => parseInt(n, 10) || 0)
  const pb = String(b).split('.').map((n) => parseInt(n, 10) || 0)
  for (let i = 0; i < Math.max(pa.length, pb.length); i += 1) {
    const d = (pa[i] || 0) - (pb[i] || 0)
    if (d) return d
  }
  return 0
}

/**
 * 下载我们自己在 Steam_tool Release 里放好的**完整内核包**（`OpenSteamTool-<ver>-full.zip`）。
 *
 * 为什么要自己放一份：GitHub 官方的 `OpenSteamTool-x.y.z-Release.zip` **只有 3 个 DLL**，
 * 不含 `opensteamtool.toml` 和 `opensteamtool/{ipc,pattern}/**` 这些签名与 IPC 配置，
 * 只装 DLL 的话 Steam 启动会连弹三个窗（IPC spec missing、steamclient64/steamui 签名缺失），
 * 所有 hook 都失效。我们这份是从**能正常工作的机器**上原样打包的，一次装全。
 *
 * 走 api.github.com 的 asset 端点（直链 github.com 被墙），实测 1.3MB 十几秒。
 */
async function downloadBundledKernel(tmpDir) {
  const REPO = 'kule001/Steam_tool'
  let list = []
  try {
    const r = await ghApiGet(`/repos/${REPO}/releases?per_page=8`)
    if (!r.ok) {
      log('warn', '查询内核包失败：' + r.error)
      return null
    }
    list = JSON.parse(r.res.buffer.toString('utf8'))
  } catch (e) {
    log('warn', '查询内核包失败：' + e.message)
    return null
  }
  if (!Array.isArray(list)) return null

  // 收集所有带 full.zip 的候选，**按版本号从高到低排序**。
  // 不能直接拿第一个：Release 的 assets 顺序不稳定，而且我们可能同时挂着 1.5.6 / 1.5.8 两个版本，
  // 拿到旧的就等于又给用户降级了。
  const cands = []
  for (const rel of list) {
    for (const a of rel.assets || []) {
      if (!/OpenSteamTool-.+-full\.zip$/i.test(a.name)) continue
      const vm = a.name.match(/OpenSteamTool-(.+)-full\.zip$/i)
      cands.push({ asset: a, tag: rel.tag_name, ver: vm ? vm[1] : '' })
    }
  }
  if (!cands.length) return null
  cands.sort((a, b) => cmpVersion(b.ver, a.ver))
  log('info', `找到内核完整包候选：${cands.map((c) => c.ver + '(' + c.tag + ')').join(', ')}`)

  for (const c of cands) {
    const dest = path.join(tmpDir, c.asset.name)
    const dl = await ghApiDownload(c.asset.id, dest, { repo: REPO })
    if (!dl.ok) {
      log('warn', `内核包 ${c.asset.name} 下载失败：${dl.error}`)
      continue
    }
    log('info', `已下载完整内核包 ${c.asset.name}（${(dl.size / 1024).toFixed(0)} KB，来源 ${dl.host}）`)
    return { path: dest, name: c.asset.name, tag: c.tag, ver: c.ver }
  }
  return null
}

/**
 * 从上游维护方的 Release 下载内核 DLL（不含 toml 配置，仅作备选）。
 *
 * 源的重要性：`OpenSteam001/OpenSteamTool` 不是维护方，它停在 1.4.8；
 * 真正的维护方是 **huanyuejue/OpenSteamTool**（1.5.x），用户手上能跑的那套就是它出的。
 * 所以备选源的顺序必须是 huanyuejue → OpenSteam001，
 * 否则 full.zip 下载失败时就会装上 1.4.8，直接把用户的 Steam 弄崩。
 */
const KERNEL_UPSTREAMS = [
  { repo: 'huanyuejue/OpenSteamTool', label: 'huanyuejue（维护方，1.5.x）' },
  { repo: 'OpenSteam001/OpenSteamTool', label: 'OpenSteam001（旧，1.4.8）' },
]

/** 从上游拿最新的 Release.zip（只有 3 个 DLL） */
async function downloadUpstreamKernel(tmpDir) {
  const { rawRequest } = require('./net')
  for (const up of KERNEL_UPSTREAMS) {
    try {
      const r = await ghApiGet(`/repos/${up.repo}/releases/latest`)
      if (!r.ok) {
        log('warn', `${up.label} 查询失败：${r.error}`)
        continue
      }
      const info = JSON.parse(r.res.buffer.toString('utf8'))
      const asset =
        (info.assets || []).find((a) => /Release\.zip$/i.test(a.name)) ||
        (info.assets || []).find((a) => /win64.*\.zip$/i.test(a.name)) ||
        (info.assets || []).find((a) => /\.zip$/i.test(a.name))
      if (!asset) {
        log('warn', `${up.label} 的 Release 里没有 zip 资产`)
        continue
      }
      const dest = path.join(tmpDir, asset.name)
      const dl = await ghApiDownload(asset.id, dest, { repo: up.repo })
      if (!dl.ok) {
        log('warn', `${up.label} 下载失败：${dl.error}`)
        continue
      }
      log('info', `已从 ${up.label} 下载内核 ${info.tag_name}（${asset.name}，来源 ${dl.host}）`)
      return { path: dest, name: asset.name, tag: info.tag_name, source: up.repo }
    } catch (e) {
      log('warn', `${up.label} 下载失败：${e.message}`)
    }
  }
  return null
}

/**
 * 从 ost-backup 里找一份可用的旧内核（含全部 3 个 DLL 的目录），**取版本号最高的那份**。
 *
 * 为什么要这个：GitHub 上最新的 1.4.8 比某些用户正在用的 1.5.6 还旧，
 * 盲目装 latest 会**降级**，而旧版内核和当前 Steam 不一定兼容 → 启动直接闪退。
 * 所以先看用户自己那套能跑的文件，按版本号挑最高的恢复，不要拿网上的覆盖。
 */function findUsableBackup(steamPath) {
  const root = path.join(steamPath, 'ost-backup')
  if (!fs.existsSync(root)) return null
  let dirs = []
  try {
    dirs = fs
      .readdirSync(root, { withFileTypes: true })
      .filter((d) => d.isDirectory())
      .map((d) => d.name)
  } catch (_) {
    return null
  }
  const usable = []
  for (const name of dirs) {
    const dir = path.join(root, name)
    const ok = KERNEL_FILES.every((k) => {
      try {
        return fs.statSync(path.join(dir, k.name)).size > 0
      } catch (_) {
        return false
      }
    })
    if (!ok) continue
    const ver = readDllVersion(path.join(dir, 'OpenSteamTool.dll'))
    usable.push({ dir, name, ver })
  }
  if (!usable.length) return null
  // 版本号高的优先；读不出或同版本时按目录名（时间）新的优先
  usable.sort((a, b) => {
    const d = cmpVersion(b.ver, a.ver)
    if (d) return d
    return b.name.localeCompare(a.name)
  })
  return usable[0].dir
}

/**
 * 从本地备份恢复内核（不动 pattern 目录）
 */
function restoreKernelFromBackup(steamPath) {
  const dir = findUsableBackup(steamPath)
  if (!dir) throw new Error('没有可用的内核备份')
  const installed = []
  for (const k of KERNEL_FILES) {
    const src = path.join(dir, k.name)
    const dst = path.join(steamPath, k.name)
    fs.copyFileSync(src, dst)
    installed.push(k.name)
  }
  log('info', `内核已从备份恢复：${path.basename(dir)}（${installed.join(', ')}）`)
  return { installed, source: 'backup', backupDir: dir }
}

function uninstallKernel(steamPath) {
  if (!isSteamDir(steamPath)) throw new Error('Steam 目录无效')
  // 用户要求：卸载 = 彻底删除，不再留备份副本
  const removed = []
  const failed = []
  for (const k of KERNEL_FILES) {
    const f = path.join(steamPath, k.name)
    if (!fs.existsSync(f)) continue
    try {
      fs.unlinkSync(f)
      removed.push(k.name)
    } catch (e) {
      failed.push(k.name)
    }
  }
  // 顺手清掉历史备份目录（里面也是内核文件）
  let backupRemoved = 0
  const backupRoot = path.join(steamPath, 'ost-backup')
  try {
    if (fs.existsSync(backupRoot)) {
      for (const name of fs.readdirSync(backupRoot)) {
        const d = path.join(backupRoot, name)
        try {
          fs.rmSync(d, { recursive: true, force: true })
          backupRemoved += 1
        } catch (_) {}
      }
      try {
        fs.rmdirSync(backupRoot)
      } catch (_) {}
    }
  } catch (_) {}

  log('info', `内核已卸载：删除 ${removed.length} 个文件，清理备份目录 ${backupRemoved} 个`)
  return { removed, failed, backupRemoved, backupDir: '' }
}

/* --------------------------- 权限与进程 --------------------------- */

let elevatedCache = null

/**
 * 当前进程是否以管理员身份运行。
 * 提权状态下 spawn 出去的 steam.exe 会继承高完整性级别，Steam 启动时
 * 会对安装目录做写探测，直接报「Steam 无法向其安装目录写入数据」。
 */
function isElevated() {
  if (elevatedCache !== null) return elevatedCache
  try {
    execFileSync('net', ['session'], { stdio: 'ignore', timeout: 4000, windowsHide: true })
    elevatedCache = true
  } catch (_) {
    elevatedCache = false
  }
  return elevatedCache
}

function processRunning(name) {
  try {
    const out = execFileSync('tasklist', ['/fi', `imagename eq ${name}`, '/nh'], {
      encoding: 'utf8',
      timeout: 6000,
      windowsHide: true,
    })
    return new RegExp(name.replace(/\./g, '\\.'), 'i').test(out)
  } catch (_) {
    return false
  }
}

function pause(ms) {
  try {
    execFileSync('cmd', ['/c', 'ping', '-n', String(Math.max(2, Math.ceil(ms / 1000) + 1)), '127.0.0.1'], {
      stdio: 'ignore',
      windowsHide: true,
      timeout: ms + 4000,
    })
  } catch (_) {}
}

function waitForExit(names, timeoutMs) {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    if (!names.some((n) => processRunning(n))) return true
    pause(900)
  }
  return !names.some((n) => processRunning(n))
}

function waitForStart(name, timeoutMs) {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    if (processRunning(name)) return true
    pause(900)
  }
  return processRunning(name)
}

/**
 * 生成降权启动用的临时批处理。
 *
 * 为什么用 bat 包装：runas /trustlevel 只接受「一个程序路径」，
 * 直接跟参数会被 runas 吞掉（实测 `runas /trustlevel:0x20000 "steam.exe" -onlinefix`
 * 根本不会启动）。写成 bat 之后由 cmd 执行，参数与工作目录都能正确带上。
 */
function writeLauncherBat(steamPath, args = [], extra = []) {
  let dir
  try {
    dir = path.join(require('./util').dataDir(), 'tmp')
  } catch (_) {
    dir = path.join(require('node:os').tmpdir(), 'SteamVault')
  }
  fs.mkdirSync(dir, { recursive: true })
  const bat = path.join(dir, 'launch-steam.bat')
  const exe = path.join(steamPath, 'steam.exe')
  const all = [exe, ...extra, ...args.filter(Boolean)]
  const line = all.map((a) => (/[\s"]/.test(a) ? '"' + a + '"' : a)).join(' ')
  const content = ['@echo off', 'cd /d "' + steamPath + '"', line, ''].join('\r\n')
  fs.writeFileSync(bat, content, 'latin1')
  return bat
}

/**
 * 启动 Steam。
 *
 * 关键约束：Steam 客户端**不允许以管理员身份运行**，管理员令牌下它对安装目录的
 * 写探测会失败，直接抛致命错误「Steam 无法向其安装目录写入数据」。
 *
 * 所以按「当前进程是否提权」分两条路：
 *   · 普通权限 → 直接 spawn steam.exe（最直接）
 *   · 管理员身份 → 改用「打开文件」的方式发起（ShellExecute 由桌面 shell 执行，
 *     Steam 因此以普通权限运行）：
 *       - 不带参数 → 直接打开 steam.exe
 *       - 带参数   → 打开临时 bat 包装器（cmd 负责 cd + 传参）
 *     两条都失败时，再退回 runas /trustlevel:0x20000 降权启动。
 */
async function launchSteam(steamPath, args = []) {
  const exe = path.join(steamPath, 'steam.exe')
  if (!fs.existsSync(exe)) throw new Error('steam.exe 不存在：' + exe)

  // 已有实例时绝不能再拉起第二个：两个实例会同时抢安装目录的锁文件，
  // 后启动的那个会直接崩在「Steam 无法向其安装目录写入数据」上。
  if (isSteamRunning()) {
    log('info', 'Steam 已在运行，跳过重复启动')
    return { pid: 0, args: [], alreadyRunning: true }
  }

  const list = args.filter(Boolean)

  // 非管理员：直接启动即可
  if (!isElevated()) {
    const child = spawn(exe, list, { cwd: steamPath, detached: true, stdio: 'ignore' })
    child.unref()
    log('info', `启动 Steam，参数：${list.join(' ') || '（无）'} · cwd=${steamPath}`)
    return { pid: child.pid, args: list, deElevated: false }
  }

  // 管理员身份：优先「打开文件」方式（由桌面 shell 执行 → Steam 为普通权限）
  // 只在不带参数时用：带参数时 openPath 打开 bat 实测不会真正执行 Steam，
  // 直接走下面的 runas 兜底更稳。
  if (!list.length) {
    try {
      const { shell } = require('electron')
      if (shell && typeof shell.openPath === 'function') {
        const err = await shell.openPath(exe)
        if (!err) {
          log('info', '以「打开文件」方式启动 Steam（当前程序为管理员身份，Steam 以普通权限运行）')
          return { pid: 0, args: list, deElevated: true, via: 'openPath' }
        }
        log('warn', '打开方式启动失败：' + err)
      }
    } catch (e) {
      log('warn', '打开方式启动异常：' + e.message)
    }
  }

  // 兜底：runas 降到「基本用户」信任级别启动
  try {
    const bat = writeLauncherBat(steamPath, list)
    const child = spawn('runas.exe', ['/trustlevel:0x20000', bat], { detached: true, stdio: 'ignore' })
    child.unref()
    log('info', `以普通权限启动 Steam（runas 降权）· 参数：${list.join(' ') || '（无）'}`)
    return { pid: 0, args: list, deElevated: true, via: 'runas' }
  } catch (e) {
    log('warn', '降权启动失败，回退为普通启动：' + e.message)
  }

  const child = spawn(exe, list, { cwd: steamPath, detached: true, stdio: 'ignore' })
  child.unref()
  log('info', `启动 Steam，参数：${list.join(' ') || '（无）'} · cwd=${steamPath}`)
  return { pid: child.pid, args: list, deElevated: false, via: 'spawn' }
}

/**
 * 关闭 Steam：先礼貌 shutdown → 普通结束 → 最后才强杀，并等待进程真正退出。
 * 直接 taskkill /F 会让 Steam 留下半写入的配置，下次启动容易报写入错误。
 */
function killSteam() {
  const msgs = []
  if (!processRunning('steam.exe') && !processRunning('steamwebhelper.exe')) {
    log('info', 'Steam 未在运行，无需结束')
    return { messages: ['Steam 未在运行'] }
  }

  const dir = detectSteamPath()
  const exe = dir ? path.join(dir, 'steam.exe') : ''
  if (exe && fs.existsSync(exe)) {
    try {
      if (isElevated()) {
        // Steam 是以普通权限运行的，用同样方式发 shutdown，避免权限不一致
        const bat = writeLauncherBat(dir, [], ['-shutdown'])
        const child = spawn('runas.exe', ['/trustlevel:0x20000', bat], { detached: true, stdio: 'ignore' })
        child.unref()
      } else {
        const child = spawn(exe, ['-shutdown'], { cwd: dir, detached: true, stdio: 'ignore' })
        child.unref()
      }
      msgs.push('已发送 shutdown 请求')
      if (waitForExit(['steam.exe', 'steamwebhelper.exe'], 8000)) {
        log('info', 'Steam 已正常退出')
        return { messages: msgs }
      }
    } catch (_) {}
  }

  for (const name of ['steam.exe', 'steamwebhelper.exe']) {
    try {
      execFileSync('taskkill', ['/IM', name], { encoding: 'utf8', timeout: 8000, windowsHide: true })
      msgs.push(name + ' 已结束')
    } catch (_) {}
  }
  if (waitForExit(['steam.exe', 'steamwebhelper.exe'], 3000)) {
    log('info', 'Steam 已退出')
    return { messages: msgs }
  }

  for (const name of ['steam.exe', 'steamwebhelper.exe']) {
    try {
      execFileSync('taskkill', ['/F', '/IM', name], { encoding: 'utf8', timeout: 8000, windowsHide: true })
      msgs.push(name + ' 已强制结束')
    } catch (_) {}
  }
  waitForExit(['steam.exe', 'steamwebhelper.exe'], 4000)
  log('warn', '已强制结束 Steam 进程')
  return { messages: msgs }
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms))
}

async function restartSteam(steamPath, args = []) {
  killSteam()
  // 等 steam.exe 与 steamwebhelper 都彻底退出，否则第二个实例会抢安装目录的锁
  const gone = waitForExit(['steam.exe', 'steamwebhelper.exe'], 8000)
  if (!gone) log('warn', 'Steam 进程未完全退出，仍继续启动（可能与旧实例冲突）')
  await sleep(800)
  const r = await launchSteam(steamPath, args)
  if (r.alreadyRunning) return Object.assign({ started: true }, r)
  const started = waitForStart('steam.exe', 12000)
  // 起来后又立刻消失 → 多半是撞上了旧实例或安装目录被占用
  const alive = isSteamRunning()
  log(
    alive ? 'info' : 'warn',
    alive ? 'Steam 进程已启动' : 'Steam 启动后立即退出，请检查是否有其它实例占用安装目录'
  )
  return Object.assign({ started, alive }, r)
}

module.exports = {
  downloadBundledKernel,
  findUsableBackup,
  restoreKernelFromBackup,
  KERNEL_FILES,
  detectSteamPath,
  isSteamDir,
  isSteamRunning,
  isElevated,
  kernelStatus,
  installKernelFromZip,
  installKernelFromDir,
  installKernelFromRelease,
  uninstallKernel,
  launchSteam,
  killSteam,
  restartSteam,
}
