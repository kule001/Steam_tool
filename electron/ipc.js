'use strict'
/**
 * 主进程 IPC 注册表：所有与文件系统 / Steam 的交互都收敛在这里
 */
const fs = require('node:fs')
const path = require('node:path')
const { ipcMain, dialog, shell, app } = require('electron')
const AdmZip = require('adm-zip')

const { log, onLog, logHistory, dataDir, humanSize } = require('./core/util')
const settings = require('./core/settings')
const steam = require('./core/steam')
const covers = require('./core/covers')
const coverCache = require('./core/coverCache')
const popular = require('./core/popular')
const browse = require('./core/browse')
const genres = require('./core/genres')
const luaCore = require('./core/lua')
const stfile = require('./core/stfile')
const zipRepo = require('./core/zipRepo')
const steamcmd = require('./core/steamcmd')
const manifestRec = require('./core/manifestRec')
const greenluma = require('./core/greenluma')
const hosts = require('./core/hosts')
const synthLua = require('./core/synthLua')
const patternRepair = require('./core/patternRepair')
const keyDb = require('./core/keyDb')
const appSearch = require('./core/appSearch')
const storage = require('./core/storage')
const dlc = require('./core/dlc')
const shellOpen = require('./core/shellOpen')
const updater = require('./core/updater')
const ticketsCore = require('./core/tickets')
const sourceProbe = require('./core/sourceProbe')
const paths = require('./core/paths')

/** 重启自身：迁移数据目录后必须重启才能生效 */
function relaunch() {
  try {
    const { spawn } = require('node:child_process')
    const child = spawn(process.execPath, [], { detached: true, stdio: 'ignore', cwd: path.dirname(process.execPath) })
    child.unref()
  } catch (e) {
    log('warn', '重启失败：' + e.message)
  }
  setTimeout(() => app.quit(), 400)
}
const library = require('./core/library')
const tomlCore = require('./core/toml')
const meta = require('./core/meta')
const appinfo = require('./core/appinfo')
const manifest = require('./core/manifest')
const backup = require('./core/backup')

const runtime = { steamPath: '' }

function resolveSteamPath() {
  const s = settings.read()
  const p = steam.detectSteamPath(s.steamPath || runtime.steamPath)
  if (p) runtime.steamPath = p
  return p
}

function requireSteamPath() {
  const p = resolveSteamPath()
  if (!p) throw new Error('未找到 Steam 安装目录，请在「内核」页手动指定路径')
  return p
}

function handle(channel, fn) {
  ipcMain.handle(channel, async (event, payload) => {
    try {
      const data = await fn(payload || {}, event)
      return { ok: true, data }
    } catch (e) {
      const msg = e && e.message ? e.message : String(e)
      log('error', `${channel}：${msg}`)
      return { ok: false, error: msg }
    }
  })
}

function buildEnvInfo() {
  const steamPath = resolveSteamPath()
  const s = settings.read()
  const info = steamPath
    ? steam.kernelStatus(steamPath)
    : {
        steamPath: '',
        steamExe: '',
        exists: false,
        running: false,
        files: steam.KERNEL_FILES.map((k) => ({ name: k.name, role: k.role, exists: false, size: 0, mtime: 0 })),
        installed: false,
        installedCount: 0,
        total: steam.KERNEL_FILES.length,
        version: '',
        luaDir: '',
        luaDirExists: false,
        luaCount: 0,
        tomlPath: '',
        tomlExists: false,
      }
  return Object.assign(info, {
    settings: s,
    elevated: steam.isElevated(),
    dataDir: dataDir(),
    appVersion: app.getVersion(),
    electron: process.versions.electron,
    node: process.versions.node,
    chrome: process.versions.chrome,
  })
}

function importOneText(text, fileName, steamPath) {
  const parsed = luaCore.parseLua(text, fileName)
  if (!parsed.appId) throw new Error('未能识别主 AppID')
  // ★ 文件名里的 appId 与内容里声明的 appId 不一致 → 这是「DLC 复用主游戏脚本」的情况：
  //   内容里第一行是 addappid(<主游戏>)，所以内核把 depot 归属主游戏（不会冲突），DLC 随本体解锁；
  //   但这条库记录要挂在 **DLC** 名下，否则库里只会多出/覆盖本体条目，游戏库看不到这个 DLC。
  const nameId = String(fileName || '').replace(/\.lua$/i, '')
  const isDlcReuse = /^\d+$/.test(nameId) && nameId !== String(parsed.appId)
  const res = library.importLuaText(text, fileName, steamPath, isDlcReuse
    ? {
        targetName: `${nameId}.lua`,
        entryAppId: nameId,
        extra: { isDlc: true, parentAppId: String(parsed.appId) },
      }
    : null)
  return {
    file: fileName,
    appId: parsed.appId,
    entryAppId: isDlcReuse ? nameId : String(parsed.appId),
    isDlc: isDlcReuse,
    ok: true,
    depots: parsed.counts.all,
    res,
  }
}

function importFiles(paths, steamPath) {
  const results = []
  for (const p of paths) {
    const base = path.basename(p)
    try {
      const ext = path.extname(p).toLowerCase()
      if (ext === '.lua' || ext === '.st') {
        // .st 是 XOR+zlib 二进制，必须解码后再解析
        const raw = fs.readFileSync(p)
        const text = ext === '.st' ? stfile.decode(raw).text : raw.toString('utf8')
        results.push(importOneText(text, base, steamPath))
      } else if (ext === '.zip') {
        const zip = new AdmZip(p)
        const entries = zip
          .getEntries()
          .filter((e) => !e.isDirectory && /\.(lua|st)$/i.test(e.entryName))
        if (!entries.length) throw new Error('压缩包内没有 .lua / .st 文件')
        for (const e of entries) {
          const name = path.basename(e.entryName)
          try {
            const data = e.getData()
            const text = /\.st$/i.test(name) ? stfile.decode(data).text : data.toString('utf8')
            results.push(importOneText(text, name, steamPath))
          } catch (err) {
            results.push({ file: name, ok: false, error: err.message })
          }
        }
      } else {
        throw new Error('不支持的文件类型，仅支持 .lua / .st / .zip')
      }
    } catch (e) {
      results.push({ file: base, ok: false, error: e.message })
    }
  }
  return results
}

/** 部分清单源对未收录的 AppID 会返回「全 0 密钥」的占位脚本，必须识别出来 */
function isPlaceholderLua(text) {
  const keys = []
  for (const m of String(text).matchAll(/addappid\s*\(\s*\d{1,20}\s*,\s*[^,()"']*\s*,\s*"([0-9a-fA-F]{64})"\s*\)/gi)) {
    keys.push(m[1].toLowerCase())
  }
  if (!keys.length) return false
  return keys.every((k) => /^0{64}$/.test(k))
}

/** 上一次成功过的镜像域名，下次优先用它（借鉴 Fluent-Install 的镜像记忆） */
let preferredMirrorHost = ''

function hostOf(url) {
  try {
    return new URL(url).host
  } catch (_) {
    return ''
  }
}

/**
 * 把 jsDelivr 的 gh 地址展开成「原始 GitHub + 国内代理」的候选列表。
 * jsDelivr 对刚新增的分支有缓存，经常返回 404，而 raw 是通的，所以需要这层兜底。
 */
function expandUrlCandidates(url) {
  const list = [url]
  const m = String(url).match(
    /^https:\/\/(?:gcore|testingcf|cdn|fastly)\.jsdelivr\.net\/gh\/([^/@]+\/[^/@]+)@([^/]+)\/(.+)$/
  )
  const raw = m ? `https://raw.githubusercontent.com/${m[1]}/${m[2]}/${m[3]}` : ''
  if (raw) {
    list.push('https://gh-proxy.org/' + raw)
    list.push('https://cdn.gh-proxy.org/' + raw)
    list.push('https://edgeone.gh-proxy.org/' + raw)
    list.push('https://gh.llkk.cc/' + raw)
    list.push('https://raw.githubusercontent.com/' + raw.replace('https://raw.githubusercontent.com/', ''))
  } else if (/^https:\/\/raw\.githubusercontent\.com\//i.test(url)) {
    list.push('https://gh-proxy.org/' + url)
    list.push('https://cdn.gh-proxy.org/' + url)
    list.push('https://gh.llkk.cc/' + url)
  }
  return list
}

function preferMirror(cands) {
  if (!preferredMirrorHost) return cands
  const hit = cands.filter((u) => hostOf(u) === preferredMirrorHost)
  if (!hit.length) return cands
  return hit.concat(cands.filter((u) => hostOf(u) !== preferredMirrorHost))
}

async function fetchLuaOnline(appId, templates) {
  const id = String(appId || '').trim()
  if (!/^\d{1,20}$/.test(id)) throw new Error('AppID 必须是纯数字')
  const list = (templates || []).filter(Boolean)
  if (!list.length) throw new Error('尚未配置在线清单源，请先在「配置 → 在线源」添加模板')

  const { getText } = require('./core/net')
  const tried = []
  const deadline = Date.now() + 30000

  // ---- DLC 特殊处理：DLC 的 depot 归主游戏所有，单独拼装必然拼不出清单 ----
  // 正确做法是入库它的 parent（主游戏），DLC 会随主游戏自动解锁。
  try {
    const meta = await require('./core/steamcmd').appInfo(id)
    if (meta.type === 'DLC' && meta.parent && meta.parent !== id) {
      log('info', `${id} 是 DLC（${meta.name || ''}），改为入库主游戏 ${meta.parent}`)
      const parentRes = await fetchLuaOnline(meta.parent, templates)
      return {
        ...parentRes,
        viaDlc: {
          dlcAppId: id,
          dlcName: meta.name || '',
          parentAppId: meta.parent,
        },
        // 脚本内容、解析结果都是主游戏的，但要让前端知道是为了哪个 DLC 入库的
        text: parentRes.text,
        note:
          `${id} 是 DLC，已改为入库主游戏 ${meta.parent}` +
          (parentRes.note ? `（${parentRes.note}）` : ''),
      }
    }
  } catch (e) {
    // 查不到元数据就按普通游戏继续走
    if (!/steamcmd|404|结构化/.test(e.message)) throw e
  }

  for (const tpl of list) {
    const base = String(tpl).replace(/\{appid\}/gi, id).replace(/\{APPID\}/g, id)
    const cands = preferMirror(expandUrlCandidates(base))
    for (const url of cands) {
      if (Date.now() > deadline) {
        tried.push('总耗时超过 30 秒，提前结束')
        break
      }
      try {
        const res = await getText(url, { timeout: 8000 })
        if (res.status === 404) throw new Error('该源没有这个 AppID（404）')
        if (res.status === 429) throw new Error('请求过于频繁（429）')
        if (res.status !== 200) throw new Error('HTTP ' + res.status)
        const text = res.text || ''
        if (!/addappid\s*\(/i.test(text)) throw new Error('返回内容不是有效的 Lua 脚本')
        if (isPlaceholderLua(text)) throw new Error('该源没有收录此 AppID（返回了全 0 占位脚本）')
        const parsed = luaCore.parseLua(text, `${id}.lua`)
        if (!parsed.appId) throw new Error('脚本内未识别到 AppID')
        if (parsed.appId !== id) throw new Error(`脚本 AppID 不匹配（返回 ${parsed.appId}）`)
        preferredMirrorHost = hostOf(url)
        return { text, url, parsed, provider: url }
      } catch (e) {
        tried.push(`${hostOf(url) || url} → ${e.message}`)
        // 同一份内容的不同镜像，404/未收录就没必要再挨个试
        if (/404|未收录/.test(e.message)) break
      }
    }
  }
  // 区分「源没有收录」和「网络/其他失败」：前者用本地拼装兜底
  const definitive = tried.some((t) => /404|未收录|占位脚本/.test(t))
  const allTransport = tried.length > 0 && tried.every((t) => /超时|timeout|ECONN|ETIMEDOUT|getaddrinfo|socket hang|HTTP 5\d\d/.test(t))
  if (definitive || allTransport) {
    // 兜底：不依赖任何仓库，直接用 steamcmd 的公开 depot/清单 GID 拼一个
    try {
      // 先按完整模式拼（要求有清单或密钥），失败再宽松拼（只保证能入库）
      let synth = null
      let lenient = false
      try {
        synth = await synthLua.build(id)
      } catch (_) {
        synth = await synthLua.build(id, { lenient: true })
        lenient = true
      }
      const parsed = luaCore.parseLua(synth.text, `${id}.lua`)
      log(
        lenient ? 'warn' : 'info',
        lenient
          ? `在线源均未收录 ${id}，已生成最小脚本（仅入库，可能下载不了内容）`
          : `在线源均未收录 ${id}，已用 steamcmd 元数据本地拼装`
      )
      return {
        text: synth.text,
        url: `steamcmd://info/${id}`,
        parsed,
        provider: 'steamcmd',
        synthesized: true,
        minimal: lenient,
        keys: synth.withKeys,
        note: lenient
          ? 'Steam 侧还没有清单数据，已按最小脚本入库存档（库里能看到游戏，但可能下载不了内容）'
          : synth.withKeys
            ? `已用 Steam 公开元数据 + 密钥库拼装（${synth.withKeys} 个密钥）`
            : '脚本由 Steam 公开元数据生成，不含 depot 解密密钥',
      }
    } catch (e) {
      tried.push('本地拼装 → ' + e.message)
    }
    const err = new Error(
      `所有清单源都还没有收录 ${id}，本地拼装也失败（新游一般要等仓库索引更新，通常 1-3 天）\n` +
        `已尝试 ${tried.length} 个地址：\n` +
        tried.slice(0, 6).join('\n')
    )
    err.code = 'NOT_INDEXED'
    throw err
  }
  throw new Error('全部在线源均失败：\n' + tried.slice(0, 8).join('\n'))
}

function registerIpc(getWindow) {
  onLog((line) => {
    const win = getWindow()
    if (win && !win.isDestroyed()) win.webContents.send('log:line', line)
  })

  // 后台补全分类索引（联网时抓一次，之后离线可用）
  //
  // ⚠️ 不要在注册 IPC 时立即跑：它内部会拉 18.5 万条名称索引 + 对 13.3 万条做同步
  //    map/filter/sort，主进程主线程被占 1~2 分钟，期间**所有 IPC 响应都发不出去**，
  //    表现就是前端「热门推荐」一直转圈（实测 15:27:11 算出结果，15:29:01 才发出去）。
  // 延迟到首屏稳定后再启动，且让索引构建自己分片让出主线程。
  setTimeout(() => {
    try {
      genres.startBackgroundEnrich()
    } catch (_) {}
  }, 4000)

  handle('env:detect', () => buildEnvInfo())

  // 本地封面（Steam 客户端缓存里的图），比外网商店头图可靠得多
  // 热门游戏推荐（Steam 商店精选接口 + 离线兜底）
  // 游戏分类：按 Steam tag 分组浏览
  handle('genres:list', () => genres.list())
  handle('genres:browse', async ({ genre, offset, limit } = {}) => genres.browse({ genre, offset, limit }))

  // 翻页浏览：本地名称索引按名称排序后分页
  handle('browse:list', async ({ offset, limit, letter } = {}) => {
    return browse.browse({ offset, limit, letter })
  })

  handle('popular:list', async ({ limit } = {}) => {
    const steamPath = resolveSteamPath()
    const idx = library.readIndex()
    const extra = Object.keys(idx.items || {})
    return popular.popular({ steamPath, limit: limit || 40, extraAppIds: extra })
  })

  handle('cover:local', ({ appId }) => {
    const steamPath = resolveSteamPath()
    return {
      dataUrl: covers.localCoverDataUrl(steamPath, appId),
      path: covers.localCoverPath(steamPath, appId),
    }
  })

  // 封面临时缓存：下载到本地（退出时清空），前端用 svcover://<appid> 读
  handle('cover:ensure', async ({ appId, urls } = {}) => {
    const r = await coverCache.ensure(appId, urls)
    return r ? { ok: true, appId: String(appId), cached: !!r.cached } : { ok: false, appId: String(appId) }
  })
  handle('cover:prefetch', async ({ pairs } = {}) => {
    coverCache.prefetch(pairs || [])
    return { started: (pairs || []).length }
  })
  handle('cover:cache-stats', () => coverCache.stats())
  handle('cover:cache-clear', () => coverCache.clear(true))

  handle('env:set-steam-path', ({ steamPath }) => {
    const p = steam.detectSteamPath(steamPath)
    if (!p) throw new Error('该目录下没有 steam.exe')
    runtime.steamPath = p
    settings.patch({ steamPath: p })
    log('info', 'Steam 目录已设置为 ' + p)
    return buildEnvInfo()
  })

  handle('env:pick-steam-dir', async () => {
    const r = await dialog.showOpenDialog(getWindow(), {
      title: '选择 Steam 安装目录（含 steam.exe）',
      properties: ['openDirectory'],
    })
    if (r.canceled || !r.filePaths.length) return null
    const p = steam.detectSteamPath(r.filePaths[0])
    if (!p) throw new Error('该目录下没有 steam.exe')
    runtime.steamPath = p
    settings.patch({ steamPath: p })
    return buildEnvInfo()
  })

  handle('library:list', () => {
    const steamPath = resolveSteamPath()
    const idx = library.readIndex()
    return { items: library.listItems(idx), steamPath }
  })

  handle('library:sync', () => {
    const steamPath = requireSteamPath()
    const r = library.syncLibrary(steamPath)
    return Object.assign({ steamPath }, r)
  })

  handle('library:save', ({ entry, fileName }) => {
    const steamPath = requireSteamPath()
    return library.saveEntry(entry, steamPath, { fileName })
  })

  handle('library:delete', ({ appId, forget }) => {
    const steamPath = requireSteamPath()
    const r = library.deleteEntry(appId, steamPath, { forget: !!forget })
    library.syncLibrary(steamPath)
    return r
  })

  handle('library:update', ({ appId, patch }) => library.updateItem(appId, patch || {}))

  // ---------- D 加密 / SteamStub 票据 ----------
  // 只处理 Steam 那一层的 appTicket/eTicket；Denuvo 自己的服务器校验绕不过，别夸大作用
  handle('tickets:parse', ({ text }) => ticketsCore.parseTicketsText(text))

  handle('tickets:import', ({ text, list }) => {
    const steamPath = requireSteamPath()
    const r = ticketsCore.importTickets({ text, list }, steamPath)
    library.syncLibrary(steamPath)
    log(
      'info',
      `票据导入：成功 ${r.done.length} 个` +
        (r.missing.length ? `，跳过 ${r.missing.length} 个` : '')
    )
    return r
  })

  handle('tickets:import-file', ({ filePath }) => {
    const steamPath = requireSteamPath()
    const p = String(filePath || '').trim()
    if (!p || !fs.existsSync(p)) throw new Error('文件不存在：' + p)
    const stat = fs.statSync(p)
    if (stat.size > 8 * 1024 * 1024) throw new Error('文件过大（超过 8MB），这不是票据文件')
    const raw = fs.readFileSync(p)
    // FluentInstall 的 .cw 是加密容器，纯文本读不出来；这里只接受明文 tickets.txt
    const text = raw.toString('utf8')
    if (text.includes('\uFFFD') && !/[\x20-\x7E\r\n]/.test(text.slice(0, 200))) {
      throw new Error('这个文件不是纯文本（可能是 .cw 加密容器），请先在原软件里解密成 tickets.txt 再导入')
    }
    const r = ticketsCore.importTickets({ text }, steamPath)
    library.syncLibrary(steamPath)
    log('info', `票据文件导入 ${path.basename(p)}：成功 ${r.done.length} 个`)
    return Object.assign({ file: path.basename(p) }, r)
  })

  handle('tickets:export', ({ appIds }) => ticketsCore.exportTickets(appIds))

  /** 选一个 tickets.txt（只选文件，不解析） */
  handle('tickets:pick', async () => {
    const r = await dialog.showOpenDialog(getWindow(), {
      title: '选择票据文件',
      properties: ['openFile'],
      filters: [
        { name: '票据文本', extensions: ['txt'] },
        { name: '全部文件', extensions: ['*'] },
      ],
    })
    if (r.canceled || !r.filePaths.length) return { canceled: true, filePath: '' }
    return { canceled: false, filePath: r.filePaths[0] }
  })

  handle('tickets:save-export', async ({ appIds }) => {
    const r = ticketsCore.exportTickets(appIds)
    if (!r.count) throw new Error('库里没有任何票据可导出')
    const { canceled, filePath } = await dialog.showSaveDialog(getWindow(), {
      title: '导出票据',
      defaultPath: path.join(app.getPath('documents'), 'tickets.txt'),
      filters: [{ name: '文本', extensions: ['txt'] }],
    })
    if (canceled || !filePath) return { canceled: true }
    fs.writeFileSync(filePath, r.text, 'utf8')
    log('info', `已导出 ${r.count} 条票据 → ${filePath}`)
    return { canceled: false, filePath, count: r.count }
  })

  // ---------- ZIP 清单库 ----------
  handle('repo:zip-install', async ({ appId }) => {
    const steamPath = requireSteamPath()
    const s = settings.read()
    const r = await zipRepo.install(appId, steamPath, s.zipTemplates)
    library.syncLibrary(steamPath)
    return r
  })

  // ---------- 游戏搜索（中文名 / 英文名 / AppID） ----------
  handle('search:apps', async ({ term, limit }) => {
    const steamPath = resolveSteamPath() || ''
    return appSearch.search(term, { limit, steamPath })
  })
  handle('search:alias', ({ appId, name }) => appSearch.setAlias(appId, name))
  handle('search:alias-remove', ({ appId }) => appSearch.removeAlias(appId))
  handle('search:status', () => appSearch.status())
  handle('search:refresh-index', async () => {
    await appSearch.ensureIndex({ force: true })
    return appSearch.status()
  })

  // ---------- 自动更新（GitHub Releases） ----------
  // 更新状态变化时推给渲染进程
  updater.onChange((state) => {
    const win = getWindow()
    if (win && !win.isDestroyed()) {
      try {
        win.webContents.send('update:status', state)
      } catch (_) {}
    }
  })

  handle('update:check', async ({ silent }) => updater.check({ silent: !!silent }))
  handle('update:download', () => updater.download())
  handle('update:cancel', () => updater.cancel())
  handle('update:install', () => updater.quitAndInstall())
  handle('update:open-browser', () => updater.openBrowser())
  handle('update:state', () => updater.snapshot())

  // ---------- 数据目录（默认 D 盘，可改并迁移文件） ----------
  handle('paths:data-dir', () => ({
    current: paths.currentDataDir(),
    default: paths.defaultDataDir(),
    appData: app.getPath('appData'),
    userData: app.getPath('userData'),
  }))
  handle('paths:pick', async () => {
    const r = await dialog.showOpenDialog({
      title: '选择数据目录',
      defaultPath: paths.defaultDataDir(),
      properties: ['openDirectory', 'createDirectory'],
    })
    if (r.canceled || !r.filePaths.length) return { canceled: true, path: '' }
    return { canceled: false, path: r.filePaths[0] }
  })
  handle('paths:migrate', async ({ target }) => {
    const r = paths.migrate(target)
    log('info', `数据目录已切换到 ${r.to}，正在重启程序…`)
    // 复制完就重启：重启后旧目录会被彻底删除，不留残留
    setTimeout(() => relaunch(), 800)
    return r
  })
  handle('app:relaunch', () => {
    setTimeout(() => relaunch(), 200)
    return { ok: true }
  })

  // ---------- DLC ----------
  handle('dlc:list', ({ appId }) => dlc.list(appId))
  handle('dlc:install', async ({ appId, ids }) => {
    const steamPath = requireSteamPath()
    const r = await dlc.install(appId, { steamPath, ids })
    library.syncLibrary(steamPath)
    return r
  })

  // ---------- 存储治理 ----------
  handle('storage:usage', () => storage.usage())
  handle('storage:cleanup', (opts) => storage.cleanup(opts || {}))

  // ---------- depot 密钥库 ----------
  handle('keydb:status', () => keyDb.status())
  handle('keydb:refresh', async () => {
    const r = await keyDb.load({ force: true })
    return { count: r.count, from: r.from }
  })

  // ---------- steamcmd.net depot 数据 ----------
  handle('steamcmd:info', ({ appId }) => steamcmd.appInfo(appId))
  handle('steamcmd:ping', () => steamcmd.ping())

  // ---------- manifest 跟踪 ----------
  handle('manifest:record', ({ appId }) => manifestRec.record(String(appId), requireSteamPath()))
  handle('manifest:list', ({ appId }) => manifestRec.list(appId))
  handle('manifest:cleanup', ({ appId }) => manifestRec.cleanup(String(appId), requireSteamPath()))

  // ---------- GreenLuma ----------
  handle('greenluma:status', () => {
    const steamPath = requireSteamPath()
    return greenluma.status(steamPath)
  })
  handle('greenluma:add', ({ ids, appId }) => {
    const steamPath = requireSteamPath()
    let list = Array.isArray(ids) ? ids.map(String) : []
    if (!list.length && appId) {
      // 未显式给 ID 时，把该 AppID 的 depot 全部写入
      const idx = library.readIndex()
      const item = idx.items[String(appId)]
      const parsed = item && item.fileName ? library.readEntryParsed(String(appId), steamPath) : null
      if (parsed) list = [String(appId)].concat((parsed.depots || []).map((d) => String(d.id)))
      else list = [String(appId)]
    }
    return greenluma.add(steamPath, list)
  })
  handle('greenluma:clear', () => greenluma.clearOurs(requireSteamPath()))
  handle('greenluma:restore', () => greenluma.restoreBackup(requireSteamPath()))

  // ---------- hosts 加速 ----------
  handle('hosts:status', () => hosts.status())
  handle('hosts:enable', ({ ip }) => hosts.enable(ip || settings.read().hostsAccelIp))
  handle('hosts:disable', () => hosts.disable())
  handle('hosts:probe', ({ ip }) => hosts.probe(ip || settings.read().hostsAccelIp || hosts.DEFAULT_IP))

  handle('library:import-files', ({ paths }) => {
    const steamPath = requireSteamPath()
    const list = Array.isArray(paths) && paths.length ? paths : []
    if (!list.length) throw new Error('没有选择文件')
    const results = importFiles(list, steamPath)
    library.syncLibrary(steamPath)
    return { results }
  })

  handle('library:import-text', ({ text, fileName }) => {
    const steamPath = requireSteamPath()
    if (!text || !/addappid\s*\(/i.test(text)) throw new Error('内容不是有效的 Lua 脚本（未找到 addappid）')
    const r = library.importLuaText(String(text), String(fileName || 'imported.lua'), steamPath)
    library.syncLibrary(steamPath)
    return r
  })

  handle('library:pick-and-import', async () => {
    const steamPath = requireSteamPath()
    const r = await dialog.showOpenDialog(getWindow(), {
      title: '选择 Lua / 清单压缩包',
      properties: ['openFile', 'multiSelections'],
      filters: [
        { name: '入库脚本', extensions: ['lua', 'st', 'zip'] },
        { name: '全部文件', extensions: ['*'] },
      ],
    })
    if (r.canceled || !r.filePaths.length) return { results: [] }
    const results = importFiles(r.filePaths, steamPath)
    library.syncLibrary(steamPath)
    return { results }
  })

  handle('lua:parse-text', ({ text, fileName }) => {
    const parsed = luaCore.parseLua(text, fileName || '')
    return { parsed, entry: luaCore.toEntry(parsed) }
  })

  handle('lua:parse-file', ({ filePath }) => {
    const text = fs.readFileSync(filePath, 'utf8')
    const parsed = luaCore.parseLua(text, path.basename(filePath))
    return { parsed, entry: luaCore.toEntry(parsed), text }
  })

  handle('lua:preview', ({ entry }) => {
    const check = luaCore.validateEntry(entry)
    return { text: luaCore.generateLua(entry), check }
  })

  handle('config:read', () => {
    const steamPath = resolveSteamPath()
    if (!steamPath) {
      const vm = tomlCore.readToml(path.join(dataDir(), 'opensteamtool.toml'))
      return Object.assign(vm, { steamPath: '', path: '', fallback: true })
    }
    const p = path.join(steamPath, 'opensteamtool.toml')
    const vm = tomlCore.readToml(p)
    return Object.assign(vm, { steamPath, path: p })
  })

  handle('config:write', ({ config }) => {
    const steamPath = requireSteamPath()
    const p = path.join(steamPath, 'opensteamtool.toml')
    const text = tomlCore.writeToml(p, config || {})
    settings.patch({ manifestProvider: (config && config.manifestProvider) || 'wudrm' })
    return { path: p, text }
  })

  handle('kernel:install-zip', async () => {
    const steamPath = requireSteamPath()
    const r = await dialog.showOpenDialog(getWindow(), {
      title: '选择 OpenSteamTool 发布包（zip）',
      properties: ['openFile'],
      filters: [{ name: '压缩包', extensions: ['zip'] }],
    })
    if (r.canceled || !r.filePaths.length) return null
    const result = steam.installKernelFromZip(steamPath, r.filePaths[0])
    return Object.assign({ env: buildEnvInfo() }, result)
  })

  handle('kernel:install-path', ({ zipPath }) => {
    const steamPath = requireSteamPath()
    const result = steam.installKernelFromZip(steamPath, zipPath)
    return Object.assign({ env: buildEnvInfo() }, result)
  })

  handle('kernel:install-release', async () => {
    const steamPath = requireSteamPath()
    const result = await steam.installKernelFromRelease(steamPath)
    return Object.assign({ env: buildEnvInfo() }, result)
  })

  handle('kernel:uninstall', () => {
    const steamPath = requireSteamPath()
    const result = steam.uninstallKernel(steamPath)
    return Object.assign({ env: buildEnvInfo() }, result)
  })

  // OpenSteamTool 签名（pattern）诊断与修复
  // Steam 每次更新会让 dll 段整体平移，TOML 里的 rva 全部失效 → 启动弹「signature not found」
  handle('kernel:pattern-status', () => {
    const steamPath = requireSteamPath()
    return patternRepair.diagnose(steamPath)
  })
  handle('kernel:pattern-sync', async () => {
    const steamPath = requireSteamPath()
    const results = await patternRepair.syncFromUpstream(steamPath)
    log('info', '签名同步：' + results.map((x) => x.key + '(' + (x.ok ? x.message : '失败') + ')').join('，'))
    return results
  })
  handle('kernel:pattern-repair', () => {
    const steamPath = requireSteamPath()
    const r = patternRepair.repair(steamPath)
    log(
      'info',
      `签名修复：${r.results.map((x) => `${x.key}(${x.ok ? '修正 ' + x.changed + ' 条' : x.message})`).join('，')}`
    )
    return r
  })

  handle('steam:launch', ({ onlineFix }) => {
    const steamPath = requireSteamPath()
    const args = []
    if (onlineFix) args.push('-onlinefix')
    const extra = String(settings.read().extraLaunchArgs || '').trim()
    if (extra) args.push(...extra.split(/\s+/))
    return steam.launchSteam(steamPath, args)
  })

  handle('steam:restart', async ({ onlineFix }) => {
    const steamPath = requireSteamPath()
    const args = []
    if (onlineFix) args.push('-onlinefix')
    const extra = String(settings.read().extraLaunchArgs || '').trim()
    if (extra) args.push(...extra.split(/\s+/))
    const r = await steam.restartSteam(steamPath, args)
    return Object.assign({ env: buildEnvInfo() }, r)
  })

  handle('steam:kill', () => {
    const r = steam.killSteam()
    return Object.assign({ env: buildEnvInfo() }, r)
  })

  handle('meta:app', async ({ appId }) => {
    const r = await meta.fetchApp(appId)
    if (r.data && r.data.name) {
      try {
        library.updateItem(appId, { name: r.data.name, cover: r.data.headerImage, type: r.data.type })
      } catch (_) {}
    }
    return r
  })

  handle('meta:batch', async ({ appIds }) => {
    const ids = Array.from(new Set((appIds || []).map(String)))
    let data = {}
    try {
      data = await meta.fetchBatch(ids)
    } catch (e) {
      log('warn', '商店元数据批量获取失败：' + e.message)
    }
    // 商店不可达时用本地 appinfo.vdf 兜底
    const localNames = appinfo.getNames(resolveSteamPath() || '')
    const idx = library.readIndex()
    let changed = false
    for (const id of ids) {
      const d = data[id]
      const localName = localNames[id]
      const item = idx.items[id]
      if (!item) continue
      if (d && d.name && item.name !== d.name) {
        idx.items[id] = Object.assign({}, item, { name: d.name, cover: d.headerImage, type: d.type })
        changed = true
      } else if (!item.name && localName) {
        idx.items[id] = Object.assign({}, item, { name: localName })
        changed = true
      }
    }
    if (changed) library.writeIndex(idx)
    return data
  })

  handle('meta:fill-local', () => {
    const steamPath = requireSteamPath()
    const names = appinfo.getNames(steamPath)
    const idx = library.readIndex()
    let filled = 0
    for (const [id, item] of Object.entries(idx.items)) {
      if (!item.name && names[id]) {
        idx.items[id] = Object.assign({}, item, { name: names[id] })
        filled += 1
      }
    }
    if (filled) library.writeIndex(idx)
    return { filled, total: Object.keys(names).length }
  })

  handle('online:manifest-code', ({ gid, provider, depotId }) => manifest.fetchManifestCode(gid, provider || settings.read().manifestProvider, { depotId }))

  handle('online:fetch-lua', ({ appId }) => fetchLuaOnline(appId, settings.read().luaTemplates))

  handle('backup:create', () => backup.createBackup(requireSteamPath()))
  handle('backup:list', () => backup.listBackups())
  handle('backup:restore', ({ zipPath }) => {
    const steamPath = requireSteamPath()
    const r = backup.restoreBackup(zipPath, steamPath)
    library.syncLibrary(steamPath)
    return r
  })
  handle('backup:pick-restore', async () => {
    const steamPath = requireSteamPath()
    const r = await dialog.showOpenDialog(getWindow(), {
      title: '选择备份文件',
      defaultPath: backup.backupDir(),
      properties: ['openFile'],
      filters: [{ name: '备份', extensions: ['zip'] }],
    })
    if (r.canceled || !r.filePaths.length) return null
    const result = backup.restoreBackup(r.filePaths[0], steamPath)
    library.syncLibrary(steamPath)
    return result
  })

  handle('settings:read', () => settings.read())
  handle('settings:patch', ({ patch }) => settings.patch(patch || {}))
  /**
   * 一键恢复在线清单源为内置推荐值。
   *
   * 为什么单独做这个接口：前端只需要 `settings.defaults()` 也能拿到默认值，
   * 但「填入推荐源」只改文本框、不落盘，用户误删后往往忘记点保存，
   * 下次启动又变回去。这个接口直接 patch 到 settings.json 并返回最新值。
   */
  handle('sources:restore', () => {
    const list = Array.isArray(settings.DEFAULTS.luaTemplates)
      ? settings.DEFAULTS.luaTemplates.slice()
      : []
    const next = settings.patch({ luaTemplates: list })
    log('info', `已恢复在线清单源（${list.length} 个）`)
    return { luaTemplates: next.luaTemplates || list, count: list.length }
  })

  handle('settings:defaults', () => settings.DEFAULTS)
  /**
   * 测试在线源连通性（配置页按钮用）。
   * templates 由**前端传当前文本框内容**，这样改了没保存也能先测。
   * 不测 ZIP 源：archive 包大、代理普遍超时，测了也是误报。
   */
  handle('sources:probe', async ({ templates, apps }) => {
    const list = Array.isArray(templates)
      ? templates
      : String(templates || '')
          .split(/\r?\n/)
          .map((s) => s.trim())
          .filter(Boolean)
    if (!list.length) throw new Error('没有可测试的在线源')
    if (list.length > 30) throw new Error('源太多了（最多 30 个）')
    log('info', `测试在线源连通性：${list.length} 个模板 × ${(apps || []).length || 2} 个 AppID`)
    const r = await sourceProbe.probeTemplates(list, apps)
    log('info', '源连通性结果：' + r.summary)
    return r
  })

  handle('shell:open-path', async ({ target }) => {
    const map = {
      steam: () => resolveSteamPath(),
      lua: () => path.join(requireSteamPath(), 'config', 'lua'),
      toml: () => path.dirname(path.join(requireSteamPath(), 'opensteamtool.toml')),
      data: () => dataDir(),
      backup: () => backup.backupDir(),
    }
    const fn = map[target]
    if (!fn) throw new Error('未知目录：' + target)
    const p = fn()
    if (!p || !fs.existsSync(p)) throw new Error('目录不存在：' + p)

    // 按是否提权走不同方式，避免出现「Windows 无法访问指定设备」的弹窗
    const r = await shellOpen.openSmart(p, { parent: getWindow() })
    if (!r.ok) throw new Error('无法打开目录：' + p)
    return { path: p, via: r.via, elevated: !!r.elevated }
  })

  handle('shell:reveal', async ({ filePath }) => {
    if (!filePath || !fs.existsSync(filePath)) throw new Error('文件不存在')
    const r = await shellOpen.revealSmart(filePath, { parent: getWindow() })
    if (!r.ok) throw new Error('无法定位文件：' + filePath)
    return { path: filePath, via: r.via }
  })

  handle('shell:open-url', async ({ url }) => {
    if (!/^https?:\/\//i.test(String(url || ''))) throw new Error('只支持 http/https 链接')
    await shell.openExternal(url)
    return true
  })

  handle('log:history', () => logHistory())
  // 渲染层主动写日志（ErrorBoundary 用）：出错时用户界面能看到提示，日志里也有栈
  handle('log:write', ({ level, message }) => {
    log(level === 'error' ? 'error' : 'info', `[渲染] ${String(message || '')}`)
    return true
  })
  handle('util:human-size', ({ bytes }) => humanSize(bytes))
}

module.exports = { registerIpc, resolveSteamPath, buildEnvInfo }
