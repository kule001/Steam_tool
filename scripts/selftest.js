'use strict'
/**
 * 主进程核心自测（不启动 Electron，不修改真实 Steam 目录）
 * 运行：node scripts/selftest.js
 */
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const steam = require('../electron/core/steam')
const library = require('../electron/core/library')
const luaCore = require('../electron/core/lua')
const tomlCore = require('../electron/core/toml')
const appinfo = require('../electron/core/appinfo')
const settings = require('../electron/core/settings')

const results = []
function skip(name, why) {
  results.push(['⏭️', name, why || '已跳过'])
}
function check(name, fn) {
  return Promise.resolve()
    .then(fn)
    .then((msg) => results.push(['✅', name, msg || '']))
    .catch((e) => results.push(['❌', name, e.message]))
}

async function main() {
  const steamPath = steam.detectSteamPath()
  if (steamPath) {
    await check('探测 Steam 目录', () => steamPath)
  } else {
    skip('探测 Steam 目录', '本机未安装 Steam（CI/干净环境自动跳过）')
  }
  if (steamPath) {
    await check('内核状态', () => {
      const st = steam.kernelStatus(steamPath)
      return `DLL ${st.installedCount}/${st.total} · lua ${st.luaCount} · 运行中=${st.running}`
    })
    await check('扫描真实 lua 目录', () => {
      const r = library.syncLibrary(steamPath)
      const named = r.items.filter((i) => i.name).length
      return `条目 ${r.items.length} · 已命名 ${named} · 警告 ${r.warnings.length}`
    })
    await check('本地 appinfo 名称', () => {
      const names = appinfo.getNames(steamPath)
      return `共 ${Object.keys(names).length} 条`
    })
    await check('读取 opensteamtool.toml', () => {
      const vm = tomlCore.readToml(path.join(steamPath, 'opensteamtool.toml'))
      return `provider=${vm.manifestProvider} exists=${vm.exists}`
    })
  }

  // ---- 在临时目录里做写入 / 删除 / 备份测试 ----
  const tmpSteam = path.join(os.tmpdir(), 'steamvault-test-' + Date.now())
  fs.mkdirSync(path.join(tmpSteam, 'config', 'lua'), { recursive: true })
  fs.writeFileSync(path.join(tmpSteam, 'steam.exe'), '')

  await check('写入 lua（含密钥/清单/令牌）', () => {
    const entry = {
      appId: '999001',
      name: '自测游戏',
      depots: [
        { id: '999001', key: '', manifestGid: '', mode: 0 },
        { id: '999002', key: 'a'.repeat(64), manifestGid: '1234567890123456789', mode: 1 },
      ],
      tokens: [{ appId: '999001', token: '12345678901234567' }],
      tickets: [],
      stats: [{ appId: '999001', steamId: '76561197960287930' }],
    }
    const r = library.saveEntry(entry, tmpSteam)
    const text = fs.readFileSync(r.filePath, 'utf8')
    if (!/addappid\(999001\)/.test(text)) throw new Error('缺少主 appid')
    if (!/addappid\(999002, 1, "a{64}"\)/.test(text)) throw new Error('缺少 depot key 行')
    if (!/setManifestid\(999002, "1234567890123456789"\)/.test(text)) throw new Error('缺少 setManifestid')
    if (!/addtoken\(999001, "12345678901234567"\)/.test(text)) throw new Error('缺少 addtoken')
    if (!/setStat\(999001, "76561197960287930"\)/.test(text)) throw new Error('缺少 setStat')
    return `${path.basename(r.filePath)} · ${text.split('\n').length} 行`
  })

  await check('重新解析写入结果', () => {
    const text = fs.readFileSync(path.join(tmpSteam, 'config', 'lua', '999001.lua'), 'utf8')
    const p = luaCore.parseLua(text, '999001.lua')
    if (p.appId !== '999001') throw new Error('appId 解析错误：' + p.appId)
    if (p.counts.key !== 1) throw new Error('密钥数量错误')
    if (p.counts.manifest !== 1) throw new Error('清单数量错误')
    return `depot ${p.counts.all} / key ${p.counts.key} / manifest ${p.counts.manifest}`
  })

  await check('校验拦截非法密钥', () => {
    const checkRes = luaCore.validateEntry({
      appId: '999003',
      depots: [{ id: '999003', key: 'zz', manifestGid: '' }],
    })
    if (!checkRes.errors.length) throw new Error('非法密钥未被拦截')
    return checkRes.errors[0]
  })

  await check('删除 lua（单文件）', () => {
    const r = library.deleteEntry('999001', tmpSteam, { forget: false })
    if (!r.removed.length) throw new Error('没有删除任何文件')
    if (fs.existsSync(path.join(tmpSteam, 'config', 'lua', '999001.lua'))) throw new Error('文件仍存在')
    return r.removed.join(',')
  })

  await check('备份与恢复', () => {
    fs.writeFileSync(path.join(tmpSteam, 'config', 'lua', '999004.lua'), 'addappid(999004)\n')
    const b = require('../electron/core/backup').createBackup(tmpSteam)
    fs.unlinkSync(path.join(tmpSteam, 'config', 'lua', '999004.lua'))
    const r = require('../electron/core/backup').restoreBackup(b.path, tmpSteam)
    if (!fs.existsSync(path.join(tmpSteam, 'config', 'lua', '999004.lua'))) throw new Error('恢复失败')
    return `备份 ${b.humanSize} · 恢复 ${r.count} 个`
  })

  await check('TOML 写入与回读', () => {
    const file = path.join(tmpSteam, 'opensteamtool.toml')
    tomlCore.writeToml(file, {
      logLevel: 'info',
      manifestProvider: 'steamrun',
      timeoutResolve: 5000,
      timeoutConnect: 5000,
      timeoutSend: 10000,
      timeoutRecv: 10000,
      statsEnabled: false,
      luaPaths: ['D:\\my-lua'],
      injectEnabled: false,
      remoteTemplate: '',
      cloudEnabled: false,
    })
    const vm = tomlCore.readToml(file)
    if (vm.manifestProvider !== 'steamrun') throw new Error('provider 回读失败')
    if (vm.statsEnabled !== false) throw new Error('bool 回读失败')
    if (!Array.isArray(vm.luaPaths) || vm.luaPaths[0] !== 'D:\\my-lua') throw new Error('数组回读失败')
    return `provider=${vm.manifestProvider} luaPaths=${JSON.stringify(vm.luaPaths)}`
  })

  await check('清单请求码（wudrm 网络）', async () => {
    const manifest = require('../electron/core/manifest')
    // wudrm 走 Cloudflare，实测会**间歇性** 522 / 超时（同一 gid 隔几分钟又能通），
    // 网络类测试必须允许重试，否则自检结果全看运气。最多试 3 次，全失败才算挂。
    let r = null
    let lastDetail = ''
    for (let attempt = 0; attempt < 3; attempt++) {
      r = await manifest.fetchManifestCode('5656605350306673283', 'wudrm')
      if (r.ok) break
      lastDetail = (r.tried || []).join('；') || ('HTTP ' + r.status)
      if (attempt < 2) await new Promise((res) => setTimeout(res, 800))
    }
    if (!r || !r.ok) throw new Error('重试 3 次仍未取得请求码（' + lastDetail + '）')
    return `code=${r.code} ${r.elapsed}ms ${r.providerLabel}${r.provider !== 'wudrm' ? '（降级）' : ''}`
  })

  await check('应用设置读写', () => {
    const before = settings.read()
    settings.patch({ manifestProvider: 'wudrm' })
    const after = settings.read()
    if (after.manifestProvider !== 'wudrm') throw new Error('设置未生效')
    settings.patch({ manifestProvider: before.manifestProvider })
    return path.basename(settings.file())
  })

  // 清理临时目录（只删本次创建的精确路径）
  try {
    fs.rmSync(tmpSteam, { recursive: true, force: true })
  } catch (_) {}

  console.log('\n===== SteamVault 核心自测 =====')
  for (const [flag, name, msg] of results) {
    console.log(`${flag} ${name}${msg ? ' — ' + msg : ''}`)
  }
  const failed = results.filter((r) => r[0] === '❌').length
  console.log(`\n共 ${results.length} 项，失败 ${failed} 项`)
  process.exit(failed ? 1 : 0)
}

main()
