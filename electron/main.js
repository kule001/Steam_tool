'use strict'
const path = require('node:path')
const fs = require('node:fs')

/**
 * 启动早期兜底日志：不依赖 electron / util，
 * 用来记录「连 steamvault.log 都没写出来」的加载失败。
 */
function bootLog(msg) {
  try {
    // 尽量写到当前使用的数据目录（默认 D 盘），失败再退回 %APPDATA%
    let dir = path.join(process.env.APPDATA || process.cwd(), 'SteamVault')
    try {
      const { execFileSync } = require('node:child_process')
      const out = execFileSync('reg', ['query', 'HKCU\\Software\\SteamVault', '/v', 'DataDir'], {
        encoding: 'utf8',
        timeout: 4000,
        windowsHide: true,
      })
      const m = /DataDir\s+REG_SZ\s+(.+)/.exec(out)
      if (m && m[1].trim()) dir = m[1].trim()
    } catch (_) {}
    fs.mkdirSync(dir, { recursive: true })
    fs.appendFileSync(path.join(dir, 'boot-error.log'), `[${new Date().toISOString()}] ${msg}\n`, 'utf8')
  } catch (_) {}
}

const { app, BrowserWindow, shell, Menu, dialog } = require('electron')

let registerIpc = null
try {
  ;({ registerIpc } = require('./ipc'))
} catch (e) {
  bootLog('require ./ipc 失败：' + (e && e.stack ? e.stack : e))
  try {
    dialog.showErrorBox('SteamVault 启动失败', '模块加载失败：' + (e && e.message ? e.message : e) + '\n详见 %APPDATA%\\SteamVault\\boot-error.log')
  } catch (_) {}
  process.exit(1)
}

let log, logFile, appendFileLine
try {
  ;({ log, logFile, appendFileLine } = require('./core/util'))
} catch (e) {
  bootLog('require ./core/util 失败：' + (e && e.stack ? e.stack : e))
  process.exit(1)
}

process.on('uncaughtException', (e) => bootLog('uncaughtException：' + (e && e.stack ? e.stack : e)))

// 若被当作纯 Node 进程启动（例如终端里设置了 ELECTRON_RUN_AS_NODE=1），提前给出明确提示
if (!app || typeof app.whenReady !== 'function') {
  // 先尝试自愈：清掉 ELECTRON_RUN_AS_NODE 重新拉起一个真正的 Electron 实例。
  // 终端 / IDE / 某些安全软件会残留这个环境变量，导致双击 exe 也被当成 Node 跑（界面不出现）。
  if (!process.env.SV_RESPAWNED) {
    try {
      const { spawn } = require('node:child_process')
      const env = Object.assign({}, process.env)
      delete env.ELECTRON_RUN_AS_NODE
      env.SV_RESPAWNED = '1'
      // 开发态（electron . 启动）需要带上项目路径；打包态的应用路径是内置的，不能传
      const isDev = /node_modules[\\/]electron/i.test(process.execPath)
      const args = isDev ? process.argv.slice(1) : []
      const child = spawn(process.execPath, args, { env, detached: true, stdio: 'ignore' })
      child.unref()
      process.exit(0)
    } catch (_) {}
  }

  const msg = [
    new Date().toISOString(),
    '[fatal] 当前以 Node 模式运行（ELECTRON_RUN_AS_NODE 被设置），无法创建窗口。',
    '解法：在同一个终端里执行  set ELECTRON_RUN_AS_NODE=  然后再启动；或直接双击 SteamVault.exe / 启动.bat。',
  ].join(' ')
  try {
    appendFileLine(logFile(), msg + '\n')
  } catch (_) {}
  console.error(msg)
  process.exit(1)
}

// 统一 userData 目录名，避免开发态与安装态使用不同文件夹
app.setName('SteamVault')
// 数据目录默认放 D 盘（注册表可改，界面里也能改并迁移文件）
let dataDir = ''
try {
  const paths = require('./core/paths')
  dataDir = paths.resolveDataDir()
  if (app.getPath('userData') !== dataDir) app.setPath('userData', dataDir)
  // 临时文件也放进数据目录，避免占用 C:\Users\...\Temp
  try {
    app.setPath('temp', path.join(dataDir, 'tmp'))
    fs.mkdirSync(path.join(dataDir, 'tmp'), { recursive: true })
  } catch (_) {}
} catch (e) {
  bootLog('解析数据目录失败：' + (e && e.stack ? e.stack : e))
}

// 默认关闭 Chromium 沙箱 + 关闭硬件加速，保证在本地环境直接起得来：
//   - 沙箱：未签名 exe 在部分安全软件/组策略下会被拒绝创建受限令牌，导致进程起来了但窗口不出现
//   - 硬件加速：纯 2D 界面不需要 GPU，虚拟显示器（ToDesk 等）环境下 GPU 进程常初始化失败
// 这是本地单机工具，文件操作都在自己账户下进行，沙箱带来的隔离价值有限。
app.commandLine.appendSwitch('no-sandbox')
// 限制 Chromium 磁盘缓存（默认无上限会涨到几百 MB），32 MB 足够
app.commandLine.appendSwitch('disk-cache-size', '33554432')
app.disableHardwareAcceleration()
if (process.env.STEAMVAULT_GPU === '1') {
  // 想恢复硬件加速：set STEAMVAULT_GPU=1
  app.commandLine.appendSwitch('ignore-gpu-blocklist')
}

log('info', '========== 启动 ==========')
log('info', `版本 ${app.getVersion()} · Electron ${process.versions.electron} · ${process.platform}-${process.arch}`)
log('info', `沙箱=关闭 · 硬件加速=${process.env.STEAMVAULT_GPU === '1' ? '开启' : '关闭'}`)
try {
  const { isElevated } = require('./core/steam')
  log('info', '管理员权限=' + (isElevated() ? '是（启动 Steam 会被降权拉起）' : '否'))
} catch (_) {}
log('info', `打包态=${app.isPackaged} · 资源目录=${process.resourcesPath}`)
try {
  log('info', 'userData=' + app.getPath('userData'))
} catch (_) {}

// 注意：这里**不使用** requestSingleInstanceLock。
// 原因：上一次进程如果没能把窗口显示出来（GPU/渲染异常、被最小化到托盘外），
// 它会一直持有单实例锁，之后每次双击都会静默 app.quit()，
// 用户看到的就是「点了完全没反应、连日志都没有」。
// 多开只会带来重复写 library.json 的问题，而写入是 tmp + rename 的原子操作，
// 同步逻辑也是幂等的，所以宁可允许重复启动，也不能拒绝启动。
log('info', '单实例锁已禁用（避免残留进程导致无法启动）')

let mainWindow = null
let appReady = false

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1360,
    height: 860,
    minWidth: 1120,
    minHeight: 700,
    backgroundColor: '#0a0e13',
    title: 'SteamVault · 入库管家',
    // 窗口与任务栏图标（exe 文件本身的图标由构建时嵌入，见 build/icon.ico）
    icon: path.join(__dirname, 'assets/icon.ico'),
    show: false,
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      spellcheck: false,
    },
  })

  mainWindow.once('ready-to-show', () => {
    if (mainWindow && !mainWindow.isDestroyed()) mainWindow.show()
  })

  // 兜底：如果 6 秒内都没有 ready-to-show（GPU / 渲染异常），强制把窗口显示出来，
  // 避免出现「进程在跑但看不到窗口」这种情况
  const forceShow = setTimeout(() => {
    if (mainWindow && !mainWindow.isDestroyed() && !mainWindow.isVisible()) {
      log('warn', 'ready-to-show 超时，强制显示窗口')
      mainWindow.show()
    }
  }, 6000)
  mainWindow.on('closed', () => clearTimeout(forceShow))

  const devUrl = process.env.VITE_DEV_SERVER_URL
  if (devUrl) {
    log('info', '加载开发服务器 ' + devUrl)
    mainWindow.loadURL(devUrl)
    mainWindow.webContents.openDevTools({ mode: 'detach' })
  } else {
    const indexHtml = path.join(__dirname, '..', 'dist', 'index.html')
    if (!fs.existsSync(indexHtml)) {
      log('error', '未找到 dist/index.html：' + indexHtml)
      mainWindow.loadURL(
        'data:text/html;charset=utf-8,' +
          encodeURIComponent('<h2 style="font-family:sans-serif">未找到 dist/index.html，请先执行 npm run build</h2>')
      )
    } else {
      log('info', '加载页面 ' + indexHtml)
      mainWindow.loadFile(indexHtml)
    }
  }

  mainWindow.webContents.on('did-fail-load', (_e, code, desc, url) => {
    log('error', `页面加载失败 ${code} ${desc} ${url}`)
    // 加载失败也要让用户看到原因，而不是一个不出现的窗口
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.show()
      mainWindow.loadURL(
        'data:text/html;charset=utf-8,' +
          encodeURIComponent(
            `<body style="background:#0a0e13;color:#e6edf5;font-family:sans-serif;padding:40px">
             <h2>界面加载失败</h2><p>错误码 ${code}：${desc}</p><p style="color:#8ea0b3">${url || ''}</p>
             <p>请查看日志：%APPDATA%\\SteamVault\\steamvault.log</p></body>`
          )
      )
    }
  })
  mainWindow.webContents.on('preload-error', (_e, preloadPath, error) => {
    log('error', `preload 报错 ${preloadPath}：${error && error.message}`)
  })

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) shell.openExternal(url)
    return { action: 'deny' }
  })

  mainWindow.on('closed', () => {
    mainWindow = null
  })

  mainWindow.webContents.on('render-process-gone', (_e, d) =>
    log('error', '渲染进程退出：' + JSON.stringify(d))
  )
  // 渲染进程的 console/error 一律写进日志文件。
  // 为什么：React 渲染异常时整棵树被卸载，页面只剩窗口底色（一片黑），
  // 用户看不到任何提示，只有日志里有线索。没有这段就只能靠猜。
  mainWindow.webContents.on('console-message', (_e, level, message, line, sourceId) => {
    if (level >= 2) {
      log('error', `渲染进程[${level}] ${message}（${sourceId}:${line}）`)
    }
  })
  mainWindow.webContents.on('unresponsive', () => log('warn', '渲染进程无响应（UI 卡住了）'))
  mainWindow.webContents.on('responsive', () => log('info', '渲染进程恢复响应'))

  // 「一片黑」的自查：渲染进程活着但没画出任何东西时，光看进程是发现不了的。
  // 这里在窗口显示后 8 秒检查一次渲染进程的 DOM 里有没有内容，
  // 没有就往日志里写明「界面是空的」+ 常见的两个原因，避免只能靠猜。
  const emptyCheck = setTimeout(() => {
    if (!mainWindow || mainWindow.isDestroyed()) return
    try {
      mainWindow.webContents
        .executeJavaScript(
          "(()=>{const r=document.getElementById('root');return JSON.stringify({len:r?r.innerHTML.length:0,ready:document.readyState})})()",
          true
        )
        .then((res) => {
          let info = null
          try {
            info = JSON.parse(String(res))
          } catch (_) {}
          if (info && !info.len) {
            log('warn', `界面是空的（root 内容 0 字节，readyState=${info.ready}）。` +
              '常见原因：① 打包的 dist 与 asar 不匹配（改完前端要重新 npm run build 再打包）；' +
              '② 同时跑了 vite build / 大量文件写入把渲染进程拖住；③ 渲染进程异常（看上面的 console 日志）')
          }
        })
        .catch(() => {})
    } catch (_) {}
  }, 8000)
  mainWindow.on('closed', () => clearTimeout(emptyCheck))

  if (process.env.STEAMVAULT_DEBUG) {
    mainWindow.webContents.on('did-finish-load', () => log('info', '渲染进程加载完成'))
  }
  return mainWindow
}

app.whenReady().then(() => {
  appReady = true
  app.setAppUserModelId('com.kou.steamvault')
  Menu.setApplicationMenu(null)

  // 上次退出前下载好的更新：此时上一个进程已退出、exe 不再被锁，可以安全替换自身
  try {
    const updater = require('./core/updater')
    const r = updater.applyPendingUpdate()
    if (r && r.applied) {
      log('info', `已应用下载好的更新 ${r.version}（替换 ${r.replaced} 个文件）`)
    }
  } catch (e) {
    log('warn', '应用待安装更新失败：' + e.message)
  }

  // 上次迁移留下的旧目录：此时旧进程已退出，直接删干净，不留残留
  try {
    const paths = require('./core/paths')
    const r = paths.cleanupPending()
    if (r.path) log('info', r.removed ? `旧数据目录已清空：${r.path}` : `旧数据目录待清理：${r.path}`)
  } catch (e) {
    log('warn', '清理旧数据目录失败：' + e.message)
  }

  // 封面临时缓存：清掉上次异常退出留下的残留（正常退出时会清）
  try {
    const coverCache = require('./core/coverCache')
    const r = coverCache.clear(true)
    if (r.removed) log('info', `已清理上次的封面临时缓存：${r.removed} 张`)
  } catch (e) {
    log('warn', '清理封面临时缓存失败：' + e.message)
  }

  // 自定义协议：前端用 svcover://<appid> 读本地缓存（比 data URL 省内存，还能用浏览器缓存）
  try {
    const { protocol } = require('electron')
    const coverCache = require('./core/coverCache')
    protocol.registerFileProtocol('svcover', (request, callback) => {
      const appId = String(request.url || '').replace(/^svcover:\/\//i, '').replace(/\D/g, '')
      const p = appId ? coverCache.pathOf(appId) : ''
      if (p) callback({ path: p })
      else callback({ error: -6 }) // FILE_NOT_FOUND → 前端 onError 触发下载
    })
    log('info', '封面协议已注册：svcover://')
  } catch (e) {
    log('warn', '注册封面协议失败：' + e.message)
  }

  // 启动即清理：Chromium 缓存、旧日志、多余备份，避免 C 盘越占越多
  try {
    const storage = require('./core/storage')
    const u = storage.usage()
    log('info', `本地数据占用 ${Math.round(u.total / 1048576)} MB`)
    if (storage.needCleanup()) {
      const r = storage.cleanup()
      log('info', `自动清理释放 ${Math.round(r.freed / 1048576)} MB`)
    }
  } catch (e) {
    log('warn', '启动清理失败：' + e.message)
  }

  createWindow()
  registerIpc(() => mainWindow)
  log('info', 'SteamVault 已启动')
  try {
    const { isElevated } = require('./core/shellOpen')
    log('info', '管理员身份：' + (isElevated() ? '是（打开目录将使用原生文件对话框）' : '否（打开目录直接唤起资源管理器）'))
  } catch (_) {}

  // 后台预取 depot 密钥库（约 18 MB）与全量名称索引（约 7 MB），不阻塞界面
  setTimeout(() => {
    try {
      const keyDb = require('./core/keyDb')
      keyDb
        .load()
        .then((r) => log('info', `密钥库就绪（${r.from}，${r.count} 条）`))
        .catch((e) => log('warn', '密钥库预取失败：' + e.message))
    } catch (_) {}
    try {
      const appSearch = require('./core/appSearch')
      appSearch
        .ensureIndex()
        .then((m) => log('info', `名称索引就绪（${Object.keys(m).length} 条）`))
        .catch((e) => log('warn', '名称索引预取失败：' + e.message))
    } catch (_) {}
  }, 5000)

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

// 用户要求：退出软件时清空封面临时缓存
app.on('before-quit', () => {
  try {
    const coverCache = require('./core/coverCache')
    const r = coverCache.clear(true)
    if (r.removed) log('info', `退出清理封面临时缓存：${r.removed} 张`)
  } catch (_) {}
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})

process.on('uncaughtException', (e) => {
  const detail = e && e.stack ? e.stack : String(e)
  log('error', '主进程异常：' + detail)
  if (!appReady) {
    // 启动阶段出错就明确报出来，避免"双击没反应"
    try {
      appendFileLine(logFile(), `[${new Date().toISOString()}] [fatal] ${detail}\n`)
    } catch (_) {}
    try {
      app.exit(1)
    } catch (_) {}
    return
  }
  try {
    dialog.showErrorBox('SteamVault 出错了', String(e && e.message ? e.message : e))
  } catch (_) {}
})

process.on('unhandledRejection', (reason) => {
  log('error', '未处理的 Promise 拒绝：' + (reason && reason.stack ? reason.stack : String(reason)))
})
