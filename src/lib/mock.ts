/**
 * 浏览器预览用的模拟实现（不含真实文件操作）
 * Electron 环境下不会加载到这台逻辑，仅用于纯前端调试 / 截图
 */
import type {
  BackupInfo,
  EnvInfo,
  Entry,
  LibItem,
  LogLine,
  ParsedLua,
  Settings,
  SteamVaultApi,
  TomlConfig,
} from '../types'

const wait = (ms = 160) => new Promise((r) => setTimeout(r, ms))

const settings: Settings = {
  steamPath: 'D:\\Steam',
  coverMirror:
    'https://media.st.dl.eccdnx.com/steam/apps/{appid}/header.jpg',
  luaTemplates: [],
  zipTemplates: [],
  hostsAccelIp: '23.52.12.176',
  manifestProvider: 'wudrm',
  dlcScriptMode: 'auto',
  autoMeta: true,
  extraLaunchArgs: '',
  confirmDelete: true,
  firstRun: false,
}

const seed: Array<[string, string, number, number, number]> = [
  ['1601580', 'Frostpunk 2', 11, 8, 0],
  ['2399830', 'ARK: Survival Ascended', 25, 21, 0],
  ['1086940', "Baldur's Gate 3", 55, 54, 53],
  ['1167630', 'Teardown', 4, 3, 0],
  ['1794680', 'Vampire Survivors', 6, 4, 0],
  ['2060160', 'The Farmer Was Replaced', 2, 1, 0],
  ['1283190', 'Neighbours back From Hell', 2, 1, 0],
  ['1126320', 'Being a DIK', 9, 7, 2],
  ['260750', 'Neighbours from Hell', 3, 2, 0],
  ['1737100', 'Treasure of Nadia', 5, 4, 1],
  ['2213700', 'Sintopia', 3, 2, 0],
  ['1585570', 'Workplace Rhapsody', 2, 1, 0],
]

function hex(seedNum: number) {
  let s = ''
  for (let i = 0; i < 8; i += 1) s += Math.abs(Math.sin(seedNum + i)).toString(16).slice(2, 10)
  return s.padEnd(64, 'a').slice(0, 64)
}

function makeItem(appId: string, name: string, depots: number, keys: number, manifests: number, idx: number): LibItem {
  const depotList = Array.from({ length: depots }, (_, i) => ({
    id: i === 0 ? appId : String(Number(appId) + 1 + i),
    key: i > 0 && i <= keys ? hex(idx * 10 + i) : '',
    manifestGid: i > 0 && i <= manifests ? String(7000000000000000000 + idx * 1000 + i) : '',
    mode: i > 0 && i <= keys ? 1 : 0,
  }))
  const entry: Entry = {
    appId,
    name,
    depots: depotList,
    tokens: [],
    tickets: [],
    stats: [],
  }
  const installed = idx !== 4
  return {
    appId,
    name,
    installed,
    fileName: installed ? `${appId}.lua` : '',
    filePath: installed ? `D:\\Steam\\config\\lua\\${appId}.lua` : '',
    sizeBytes: installed ? 320 + idx * 173 : 0,
    updatedAt: Date.now() - idx * 86400000,
    createdAt: Date.now() - (idx + 3) * 86400000,
    depotCount: depots,
    keyCount: keys,
    manifestCount: manifests,
    tokenCount: 0,
    hasTicket: false,
    extraAppIds: [],
    entry,
    note: '',
    tags: [],
    source: idx % 3 === 0 ? 'steamvault' : 'import',
    type: 'game',
    cover: '',
  }
}

const state: { items: LibItem[]; logs: LogLine[] } = {
  items: seed.map((s, i) => makeItem(s[0], s[1], s[2], s[3], s[4], i)),
  logs: [
    { ts: Date.now() - 120000, level: 'info', msg: 'SteamVault 已启动（浏览器预览模式）' },
    { ts: Date.now() - 90000, level: 'info', msg: '已识别 Steam 目录 D:\\Steam' },
    { ts: Date.now() - 60000, level: 'info', msg: '扫描到 52 个 Lua 入库脚本' },
    { ts: Date.now() - 30000, level: 'warn', msg: 'Steam 商店接口不可达，已改用本地 appinfo.vdf 名称索引' },
    { ts: Date.now() - 10000, level: 'info', msg: '51 / 52 个条目已补全游戏名称' },
  ],
}

// 演示用 DLC：挂在本体游戏下面，展示「DLC 归组」效果
const dlcDemo: Array<[string, string, string]> = [
  ['1086941', "Baldur's Gate 3 - Digital Deluxe", '1086940'],
  ['1086942', "Baldur's Gate 3 - Early Access Pack", '1086940'],
  ['1086943', "Baldur's Gate 3 - Armor of Resistance", '1086940'],
  ['2399831', 'ARK: Survival Ascended - Founder Pack', '2399830'],
  ['2399832', 'ARK: Survival Ascended - Season Pass', '2399830'],
]
for (const [appId, name, parentAppId] of dlcDemo) {
  const item = makeItem(appId, name, 1, 1, 0, state.items.length)
  item.isDlc = true
  item.parentAppId = parentAppId
  state.items.push(item)
}

const env: EnvInfo = {
  steamPath: 'D:\\Steam',
  steamExe: 'D:\\Steam\\steam.exe',
  exists: true,
  running: true,
  files: [
    { name: 'OpenSteamTool.dll', role: '核心 DLL（Hook 引擎）', exists: true, size: 2850816, mtime: Date.now() - 86400000 * 15 },
    { name: 'dwmapi.dll', role: '代理 DLL · 默认注入入口', exists: true, size: 112128, mtime: Date.now() - 86400000 * 15 },
    { name: 'xinput1_4.dll', role: '代理 DLL · 备用注入入口', exists: true, size: 98720, mtime: Date.now() - 86400000 * 15 },
  ],
  installed: true,
  installedCount: 3,
  total: 3,
  version: '1.4.8',
  luaDir: 'D:\\Steam\\config\\lua',
  luaDirExists: true,
  luaCount: 52,
  tomlPath: 'D:\\Steam\\opensteamtool.toml',
  tomlExists: true,
  settings,
  elevated: false,
  dataDir: 'C:\\Users\\Kou\\AppData\\Roaming\\SteamVault',
  appVersion: '1.0.0',
  electron: '33.3.1',
  node: '20.18.1',
  chrome: '130.0.6723.152',
}

const toml: TomlConfig = {
  logLevel: 'info',
  manifestProvider: 'wudrm',
  timeoutResolve: 5000,
  timeoutConnect: 5000,
  timeoutSend: 10000,
  timeoutRecv: 10000,
  statsEnabled: true,
  luaPaths: [],
  injectEnabled: false,
  injectX64: '',
  injectX86: '',
  remoteTemplate: 'https://fastly.jsdelivr.net/gh/huanyuejue/steam-monitor@main/{channel}/{component}/{sha256}.toml',
  cloudEnabled: false,
  cloudLibrary: '',
  rawText: '[manifest]\nurl = "wudrm"\n',
  exists: true,
  path: 'D:\\Steam\\opensteamtool.toml',
  steamPath: 'D:\\Steam',
}

function parseFake(text: string): ParsedLua {
  const appId = (text.match(/addappid\s*\(\s*(\d+)\s*\)/) || [])[1] || ''
  const depots = Array.from(text.matchAll(/addappid\s*\(\s*(\d+)\s*(?:,\s*\d+\s*,\s*"([0-9a-fA-F]{64})"\s*)?\)/g)).map((m) => ({
    id: m[1],
    key: m[2] || '',
    manifestGid: '',
    mode: 0,
  }))
  return {
    appId,
    mainAppIds: depots.filter((d) => !d.key).map((d) => d.id),
    depots,
    tokens: [],
    tickets: [],
    stats: [],
    fileName: '',
    bytes: text.length,
    counts: { all: depots.length, key: depots.filter((d) => d.key).length, manifest: 0, token: 0, ticket: 0 },
  }
}

export const mockApi: SteamVaultApi = {
  isElectron: false,
  env: {
    detect: async () => (await wait(), JSON.parse(JSON.stringify(env))),
    setSteamPath: async () => (await wait(), JSON.parse(JSON.stringify(env))),
    pickSteamDir: async () => (await wait(), JSON.parse(JSON.stringify(env))),
  },
  genres: {
    list: async () => (await wait(), [{ id: 'all', name: '全部', count: 0 }]),
    browse: async (genre = 'all', offset = 0, limit = 40) =>
      (
        await wait(),
        {
          items: state.items.slice(offset, offset + limit).map((x) => ({ appId: x.appId, name: x.name })),
          total: state.items.length,
          offset,
          limit,
          hasMore: offset + limit < state.items.length,
        }
      ),
  },
  browse: {
    list: async (offset = 0, limit = 40) =>
      (
        await wait(),
        {
          items: state.items.slice(offset, offset + limit).map((x) => ({ appId: x.appId, name: x.name })),
          total: state.items.length,
          offset,
          limit,
          hasMore: offset + limit < state.items.length,
        }
      ),
  },
  popular: {
    list: async () =>
      (await wait(), state.items.slice(0, 12).map((x) => ({ appId: x.appId, name: x.name }))),
  },
  covers: {
    ensure: async (appId: string) => (await wait(), { ok: false, appId }),
    prefetch: async () => (await wait(), { started: 0 }),
    cacheStats: async () => (await wait(), { count: 0, bytes: 0, dir: '' }),
    cacheClear: async () => (await wait(), { removed: 0 }),
    local: async () => (await wait(), { dataUrl: '', path: '' }),
  },
  library: {
    list: async () => (await wait(), { items: state.items.slice(), steamPath: env.steamPath }),
    sync: async () => (await wait(), { items: state.items.slice(), warnings: [], steamPath: env.steamPath }),
    save: async (entry) => {
      await wait()
      const item = makeItem(entry.appId, entry.name || '', entry.depots.length, entry.depots.filter((d) => d.key).length, 0, 1)
      item.entry = entry
      const idx = state.items.findIndex((x) => x.appId === entry.appId)
      if (idx >= 0) state.items[idx] = item
      else state.items.unshift(item)
      return { item, filePath: item.filePath, text: `addappid(${entry.appId})\n`, warnings: [] }
    },
    remove: async (appId) => {
      await wait()
      state.items = state.items.filter((x) => x.appId !== appId)
      return { removed: [`${appId}.lua`] }
    },
    update: async (appId, patch) => {
      await wait()
      const item = state.items.find((x) => x.appId === appId)
      if (!item) throw new Error('不存在')
      Object.assign(item, patch)
      return item
    },
    importFiles: async () => (await wait(), { results: [] }),
    importText: async (text, fileName) => {
      await wait()
      const parsed = parseFake(text)
      const item = makeItem(parsed.appId, '', parsed.counts.all, parsed.counts.key, 0, 2)
      return { appId: parsed.appId, item, filePath: item.filePath }
    },
    pickAndImport: async () => (await wait(), { results: [] }),
  },
  tickets: {
    parse: async (text: string) => (await wait(), { list: [], warnings: text ? [] : ['(mock)'] }),
    import: async () => (await wait(), { done: [], missing: [], warnings: [] }),
    importFile: async () => (await wait(), { file: 'mock.txt', done: [], missing: [], warnings: [] }),
    pick: async () => (await wait(), { canceled: true, filePath: '' }),
    export: async () => (await wait(), { text: '# mock\n', count: 0 }),
    saveExport: async () => (await wait(), { canceled: true }),
  },
  lua: {
    parseText: async (text) => {
      await wait(60)
      const parsed = parseFake(text)
      return {
        parsed,
        entry: { appId: parsed.appId, name: '', depots: parsed.depots, tokens: [], tickets: [], stats: [] },
      }
    },
    preview: async (entry) => {
      await wait(60)
      const lines = [`# 预览：AppID ${entry.appId}`, `addappid(${entry.appId})`]
      entry.depots.forEach((d) => lines.push(d.key ? `addappid(${d.id}, ${d.mode}, "${d.key}")` : `addappid(${d.id})`))
      return { text: lines.join('\n'), check: { errors: [], warnings: [] } }
    },
  },
  config: {
    read: async () => (await wait(), Object.assign({}, toml)),
    write: async (config) => (await wait(), { path: toml.path || '', text: JSON.stringify(config, null, 2) }),
  },
  kernel: {
    patternStatus: async () => (await wait(), {
      okAll: true, fixable: 0, patternDir: '', summary: '签名库正常', items: [],
    }),
    patternSync: async () => (await wait(), [
      { key: 'steamui', label: 'steamui.dll（界面库）', ok: true, sha: 'mock', source: 'mock', message: '已从 mock 同步' },
      { key: 'steamclient', label: 'steamclient64.dll（入库核心）', ok: true, sha: 'mock', source: 'mock', message: '已从 mock 同步' },
    ]),
    patternRepair: async () => (await wait(), {
      okAll: true, results: [], before: { okAll: true, fixable: 0, patternDir: '', items: [], summary: '' },
      after: { okAll: true, fixable: 0, patternDir: '', items: [], summary: '' },
    }),
    installZip: async () => (await wait(400), { installed: [], backupDir: '' }),
    installPath: async () => (await wait(400), { installed: [], backupDir: '' }),
    installRelease: async () => (await wait(400), { tag: 'v1.4.8', installed: [], backupDir: '' }),
    uninstall: async () => (await wait(300), { moved: [], backupDir: '' }),
  },
  steam: {
    launch: async () => (await wait(), { pid: 1234 }),
    restart: async () => (await wait(600), { pid: 1234 }),
    kill: async () => (await wait(300), { messages: [] }),
  },
  meta: {
    app: async () => (await wait(), { data: null, cached: false }),
    batch: async () => (await wait(), {}),
    fillLocal: async () => (await wait(), { filled: 0, total: 0 }),
  },
  paths: {
    dataDir: async () => {
      await wait(100)
      return { current: 'D:\\SteamVaultData', default: 'D:\\SteamVaultData', appData: 'C:\\Users\\Kou\\AppData\\Roaming', userData: 'D:\\SteamVaultData' }
    },
    pick: async () => (await wait(200), { canceled: false, path: 'D:\\SteamVaultData' }),
    migrate: async (target) =>
      (await wait(600), { from: 'C:\\Users\\Kou\\AppData\\Roaming\\SteamVault', to: target, copied: 12, skipped: [], bytes: 1024, needRestart: true }),
  },
  app: {
    relaunch: async () => (await wait(200), { ok: true }),
  },
  dlc: {
    list: async (appId) => {
      await wait(300)
      return {
        appId,
        name: 'Cyberpunk 2077',
        nameZh: '赛博朋克 2077',
        dlcs: [
          { appId: '2060310', name: 'Phantom Liberty', nameZh: '往日之影', type: 'DLC', depots: 2, size: 42e9 },
          { appId: '2138330', name: 'Digital Deluxe Edition', nameZh: '数字豪华版', type: 'DLC', depots: 1, size: 1e9 },
        ],
      }
    },
    install: async (appId) => {
      await wait(500)
      return { appId, total: 2, done: [], failed: [] }
    },
  },
  storage: {
    usage: async () => {
      await wait(120)
      return {
        root: 'C:\\Users\\Kou\\AppData\\Roaming\\SteamVault',
        total: 33 * 1024 * 1024,
        target: 150 * 1024 * 1024,
        cacheDirs: ['Cache', 'GPUCache'],
        items: [
          { name: 'depotkeys.json.gz', size: 9 * 1024 * 1024, dir: false },
          { name: 'appnames-index.json.gz', size: 2.5 * 1024 * 1024, dir: false },
          { name: 'Cache', size: 7 * 1024 * 1024, dir: true },
        ],
      }
    },
    cleanup: async () => {
      await wait(300)
      return { before: 33 * 1024 * 1024, after: 18 * 1024 * 1024, freed: 15 * 1024 * 1024, removed: [] }
    },
  },
  search: {
    apps: async (term) => {
      await wait(200)
      const t = String(term || '').toLowerCase()
      return [
        { appId: '2358720', name: 'Black Myth: Wukong', kind: 'name' as const, alias: '黑神话：悟空' },
        { appId: '1245620', name: 'ELDEN RING', kind: 'name' as const, alias: '' },
        { appId: '413150', name: 'Stardew Valley', kind: 'name' as const, alias: '星露谷物语' },
      ].filter((x) => x.name.toLowerCase().includes(t) || x.alias.includes(t))
    },
    setAlias: async (appId, name) => (await wait(150), { appId, name, total: 1 }),
    removeAlias: async (appId) => (await wait(150), { appId, removed: true }),
    status: async () => {
      await wait(100)
      return { indexCount: 185479, indexTime: new Date().toISOString(), aliasCount: 0, indexPath: '', aliasPath: '' }
    },
    refreshIndex: async () => {
      await wait(600)
      return { indexCount: 185479, indexTime: new Date().toISOString(), aliasCount: 0, indexPath: '', aliasPath: '' }
    },
  },
  keydb: {
    status: async () => {
      await wait(120)
      return { loaded: true, count: 242948, cachePath: 'C:\\Users\\Kou\\AppData\\Roaming\\SteamVault\\depotkeys.json', cacheTime: new Date().toISOString(), age: 3600, url: 'https://api.993499094.xyz/depotkeys.json' }
    },
    refresh: async () => (await wait(800), { count: 242948, from: 'network' }),
  },
  steamcmd: {
    info: async (appId) => {
      await wait(300)
      return {
        appId,
        name: '示例游戏',
        type: 'game',
        oslist: 'windows',
        depots: [
          { id: `${appId}1`, name: '', size: 32_000_000_000, maxSize: 34_000_000_000, gid: '1234567890', public: true },
          { id: `${appId}2`, name: '简体中文', size: 1_200_000_000, maxSize: 1_300_000_000, gid: '2234567890', public: true },
        ],
        totalSize: 33_200_000_000,
      }
    },
    ping: async () => (await wait(200), { ok: true, ms: 180, status: 200 }),
  },
  manifest: {
    record: async () => (await wait(80), 2),
    list: async () => (await wait(80), {}),
    cleanup: async () => (await wait(80), { removed: 2, files: [] }),
  },
  greenluma: {
    status: async () => {
      await wait(120)
      return {
        steamPath: settings.steamPath,
        dir: 'D:\\Steam\\AppList',
        exists: false,
        installed: false,
        total: 0,
        ids: [],
        ours: [],
        backupCount: 0,
      }
    },
    add: async (ids) => (await wait(200), { added: ids || [], skipped: [], total: (ids || []).length }),
    clear: async () => (await wait(200), { removed: 0 }),
    restore: async () => (await wait(200), { restored: 0 }),
  },
  update: {
    check: async () => (await wait(200), { version: '1.1.0', available: false, message: '当前已是最新版本' }),
    download: async () => (await wait(300), { ok: true }),
    cancel: async () => (await wait(50), { ok: true }),
    install: async () => (await wait(100), { ok: true }),
    openBrowser: async () => (await wait(100), { ok: true }),
    state: async () => (await wait(50), { version: '1.1.0' }),
    onStatus: () => () => {},
  },
  hosts: {
    status: async () => {
      await wait(100)
      return { enabled: false, ip: '', path: 'C:\\Windows\\System32\\drivers\\etc\\hosts', domains: 11, writable: true }
    },
    enable: async (ip) =>
      (await wait(200), {
        enabled: true,
        ip: ip || '23.52.12.176',
        domains: 11,
        probe: { ok: true, ms: 42, ip: ip || '23.52.12.176' },
      }),
    disable: async () => (await wait(200), { enabled: false }),
    probe: async (ip) => (await wait(300), { ok: true, ms: 42, ip: ip || '23.52.12.176' }),
  },
  online: {
    installZip: async (appId) => {
      await wait(600)
      return { appId, ok: true, source: 'mock://zip', depots: 4, keys: 3, mergedKeys: 1, manifests: 2, luaBytes: 260, filePath: '' }
    },
    manifestCode: async (gid) => {
      await wait(500)
      return {
        ok: true,
        gid,
        provider: 'wudrm',
        providerLabel: 'WUDRM（国内推荐）',
        url: `http://gmrc.wudrm.com/manifest/${gid}`,
        status: 200,
        code: '12713941688337896338',
        elapsed: 486,
        raw: '12713941688337896338',
      }
    },
    fetchLua: async () => {
      await wait()
      throw new Error('浏览器预览模式不支持在线入库')
    },
  },
  backup: {
    create: async () => (await wait(500), { path: 'C:\\bak.zip', fileName: 'lua-20261211-164000.zip', count: 52, humanSize: '1.2 MB' }),
    list: async () =>
      (await wait(),
      [
        {
          path: 'C:\\Users\\Kou\\AppData\\Roaming\\SteamVault\\backups\\lua-20261211-164000.zip',
          fileName: 'lua-20261211-164000.zip',
          size: 1260000,
          humanSize: '1.2 MB',
          mtime: Date.now() - 3600000,
        } as BackupInfo,
      ]),
    restore: async () => (await wait(400), { count: 52, tomlRestored: true }),
    pickRestore: async () => (await wait(400), { count: 52, tomlRestored: true }),
  },
  settings: {
    read: async () => (await wait(60), Object.assign({}, settings)),
    patch: async (patch) => (await wait(60), Object.assign(settings, patch)),
    defaults: async () => (await wait(60), Object.assign({}, settings)),
  },
  sources: {
    probe: async () => (await wait(), { items: [], summary: '(mock)', ok: 0, empty: 0, fail: 0, probeApps: [] }),
    restore: async () => (await wait(), { luaTemplates: [], count: 0 }),
  },
  shell: {
    openPath: async (t) => (await wait(80), { path: t, via: 'openPath', elevated: false }),
    reveal: async () => (await wait(80), true),
    openUrl: async () => (await wait(80), true),
  },
  log: {
    history: async () => state.logs.slice(),
    onLine: () => () => {},
  },
  files: {
    pathFor: () => '',
  },
}
