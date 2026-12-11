'use strict'
/**
 * IPC 契约自测：用假的 electron 模块加载主进程 ipc，逐个验证非破坏性通道
 * 运行：node scripts/selftest-ipc.js
 */
const fs = require('node:fs')
const path = require('node:path')
const Module = require('node:module')

const handlers = new Map()
const fakeElectron = {
  ipcMain: { handle: (ch, fn) => handlers.set(ch, fn) },
  dialog: {
    showOpenDialog: async () => ({ canceled: true, filePaths: [] }),
    showMessageBox: async () => ({ response: 0 }),
  },
  shell: {
    openPath: async (p) => p,
    showItemInFolder: () => true,
    openExternal: async () => true,
  },
  app: {
    getPath: (name) => path.join(process.env.APPDATA || process.cwd(), 'SteamVault'),
    getVersion: () => '1.0.0',
    setName: () => true,
  },
}

const originalLoad = Module._load
Module._load = function (request, parent, isMain) {
  if (request === 'electron') return fakeElectron
  return originalLoad.call(this, request, parent, isMain)
}

const { registerIpc } = require('../electron/ipc')
registerIpc(() => null)

async function invoke(channel, payload = {}) {
  const fn = handlers.get(channel)
  if (!fn) throw new Error('未注册的通道：' + channel)
  const res = await fn({}, payload)
  if (!res || res.ok !== true) throw new Error((res && res.error) || '返回异常')
  return res.data
}

const results = []
/** 依赖本机环境（Steam 等）的检查项，在 CI / 干净机器上自动跳过 */
function skip(name, why) {
  results.push(['⏭️', name, why || '已跳过'])
}
async function check(name, fn) {
  try {
    const msg = await fn()
    results.push(['✅', name, msg || ''])
  } catch (e) {
    results.push(['❌', name, e.message])
  }
}

async function main() {
  // 是否存在可用的 Steam 环境（CI 上没有 Steam，相关项自动跳过）
  let hasSteam = false
  try {
    const env = await invoke('env:detect')
    hasSteam = !!env.steamPath
  } catch (_) {}

  // 1) preload 里声明的通道必须全部在 ipc 中注册
  await check('preload 与 ipc 通道一致', () => {
    const preload = fs.readFileSync(path.join(__dirname, '..', 'electron', 'preload.js'), 'utf8')
    const used = Array.from(preload.matchAll(/call\('([\w:-]+)'/g)).map((m) => m[1])
    const missing = used.filter((c) => !handlers.has(c))
    if (missing.length) throw new Error('缺少通道：' + missing.join(', '))
    return `已注册 ${handlers.size} 个通道，preload 引用 ${new Set(used).size} 个`
  })

  if (hasSteam) {
    await check('env:detect', async () => {
    const d = await invoke('env:detect')
    if (!d.steamPath) throw new Error('未返回 steamPath')
    return `${d.steamPath} · 内核 ${d.installedCount}/${d.total} · lua ${d.luaCount}`
    })
  } else {
    skip('env:detect', '本机未安装 Steam（CI/干净环境自动跳过）')
  }

  await check('library:list', async () => {
    const d = await invoke('library:list')
    return `条目 ${d.items.length}`
  })

  if (hasSteam) {
    await check('library:sync', async () => {
    const d = await invoke('library:sync')
    return `条目 ${d.items.length} · 警告 ${d.warnings.length}`
    })
  } else {
    skip('library:sync', '需要 Steam 环境')
  }

  await check('lua:parse-text', async () => {
    const d = await invoke('lua:parse-text', {
      text: 'addappid(999888)\naddappid(999889,0,"' + 'b'.repeat(64) + '")\nsetManifestid(999889,"123")',
      fileName: '999888.lua',
    })
    if (d.parsed.appId !== '999888') throw new Error('主 AppID 解析错误')
    return `appId=${d.parsed.appId} depot=${d.parsed.counts.all} key=${d.parsed.counts.key}`
  })

  await check('lua:preview', async () => {
    const d = await invoke('lua:preview', {
      entry: {
        appId: '999888',
        name: '预览测试',
        depots: [{ id: '999888', key: '', manifestGid: '' }],
        tokens: [],
        tickets: [],
        stats: [],
      },
    })
    if (!/addappid\(999888\)/.test(d.text)) throw new Error('生成内容异常')
    return d.text.split('\n')[0]
  })

  await check('config:read', async () => {
    const d = await invoke('config:read')
    return `provider=${d.manifestProvider} path=${d.path || '(未定位)'}`
  })

  if (hasSteam) {
    await check('meta:fill-local', async () => {
    const d = await invoke('meta:fill-local')
    return `补全 ${d.filled} 条，名称库 ${d.total} 条`
    })
  } else {
    skip('meta:fill-local', '需要 Steam 环境')
  }

  await check('online:manifest-code', async () => {
    const d = await invoke('online:manifest-code', { gid: '5656605350306673283', provider: 'wudrm' })
    if (!d.ok) throw new Error('HTTP ' + d.status)
    return `code=${d.code} ${d.elapsed}ms`
  })

  await check('backup:list', async () => {
    const d = await invoke('backup:list')
    return `备份 ${d.length} 个`
  })

  await check('log:history', async () => {
    const d = await invoke('log:history')
    return `日志 ${d.length} 条`
  })

  await check('settings:read', async () => {
    const d = await invoke('settings:read')
    return `provider=${d.manifestProvider} coverMirror=${d.coverMirror.slice(0, 40)}…`
  })

  if (hasSteam) {
    await check('shell:open-path(lua)', async () => {
      const d = await invoke('shell:open-path', { target: 'lua' })
      return d
    })
  } else {
    skip('shell:open-path(lua)', '需要 Steam 环境')
  }

  await check('未注册通道会报错', async () => {
    try {
      await invoke('not:exists')
      throw new Error('应当抛错')
    } catch (e) {
      if (!/未注册/.test(e.message)) throw e
      return 'ok'
    }
  })

  console.log('\n===== IPC 契约自测 =====')
  for (const [flag, name, msg] of results) console.log(`${flag} ${name}${msg ? ' — ' + msg : ''}`)
  const failed = results.filter((r) => r[0] === '❌').length
  const skipped = results.filter((r) => r[0] === '⏭️').length
  console.log(`\n共 ${results.length} 项，失败 ${failed} 项`)
  process.exit(failed ? 1 : 0)
}

main()
