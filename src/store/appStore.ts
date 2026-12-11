import { create } from 'zustand'
import { api } from '../lib/bridge'
import type { BackupInfo, EnvInfo, LibItem, LogLine, Settings, TomlConfig, View } from '../types'

export type Filter = 'all' | 'installed' | 'removed'

interface State {
  view: View
  env: EnvInfo | null
  items: LibItem[]
  ready: boolean
  busy: boolean
  error: string
  keyword: string
  filter: Filter
  selected: string[]
  addOpen: boolean
  addSeed: string
  detailId: string | null
  logs: LogLine[]
  config: TomlConfig | null
  settings: Settings | null
  backups: BackupInfo[]
  setView: (v: View) => void
  setKeyword: (k: string) => void
  setFilter: (f: Filter) => void
  setSelected: (ids: string[]) => void
  toggleSelect: (id: string) => void
  openAdd: (seed?: string) => void
  closeAdd: () => void
  openDetail: (id: string) => void
  closeDetail: () => void
  init: () => Promise<void>
  refreshEnv: () => Promise<void>
  loadItems: () => Promise<void>
  sync: () => Promise<string[]>
  fillNames: () => Promise<number>
  loadConfig: () => Promise<TomlConfig | null>
  saveConfig: (cfg: TomlConfig) => Promise<void>
  loadBackups: () => Promise<void>
  appendLog: (line: LogLine) => void
  setLogs: (lines: LogLine[]) => void
  clearLogs: () => void
  patchSettings: (p: Partial<Settings>) => Promise<void>
}

export const useAppStore = create<State>((set, get) => ({
  view: 'library',
  env: null,
  items: [],
  ready: false,
  busy: false,
  error: '',
  keyword: '',
  filter: 'all',
  selected: [],
  addOpen: false,
  addSeed: '',
  detailId: null,
  logs: [],
  config: null,
  settings: null,
  backups: [],

  setView: (v) => {
    set({ view: v })
    if (v === 'config' && !get().config) void get().loadConfig()
    if (v === 'toolbox') void get().loadBackups()
  },
  setKeyword: (k) => set({ keyword: k }),
  setFilter: (f) => set({ filter: f }),
  setSelected: (ids) => set({ selected: ids }),
  toggleSelect: (id) => {
    const cur = get().selected
    set({ selected: cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id] })
  },
  openAdd: (seed = '') => set({ addOpen: true, addSeed: seed }),
  closeAdd: () => set({ addOpen: false, addSeed: '' }),
  openDetail: (id) => set({ detailId: id }),
  closeDetail: () => set({ detailId: null }),

  init: async () => {
    if (get().ready || get().busy) return
    set({ busy: true, error: '' })
    try {
      const env = await api.env.detect()
      set({ env, settings: env.settings })
      if (env.exists) {
        let items: LibItem[] = []
        try {
          const r = await api.library.sync()
          items = r.items
        } catch (e: any) {
          // 同步失败（例如索引写入被占用）不该让整个界面空白
          set({ error: '同步 config/lua 失败：' + (e?.message || '') })
          try {
            const l = await api.library.list()
            items = l.items
          } catch (_) {}
        }
        set({ items })
        // 离线名称补全（appinfo.vdf），失败不影响主流程
        try {
          await api.meta.fillLocal()
          const list = await api.library.list()
          set({ items: list.items })
        } catch (_) {}
        // 仍有缺名的条目再尝试商店接口
        const missing = get().items.filter((i) => !i.name).map((i) => i.appId)
        if (missing.length && env.settings.autoMeta) {
          try {
            await api.meta.batch(missing.slice(0, 24))
            const list = await api.library.list()
            set({ items: list.items })
          } catch (_) {}
        }
      } else {
        const list = await api.library.list().catch(() => ({ items: [], steamPath: '' }))
        set({ items: list.items })
      }
      const logs = await api.log.history().catch(() => [])
      set({ logs, ready: true })
    } catch (e: any) {
      set({ error: e?.message || '初始化失败' })
    } finally {
      set({ busy: false, ready: true })
    }
  },

  refreshEnv: async () => {
    const env = await api.env.detect()
    set({ env, settings: env.settings })
  },

  loadItems: async () => {
    const r = await api.library.list()
    set({ items: r.items })
  },

  sync: async () => {
    set({ busy: true })
    try {
      const r = await api.library.sync()
      set({ items: r.items })
      await get().refreshEnv()
      return r.warnings || []
    } finally {
      set({ busy: false })
    }
  },

  fillNames: async () => {
    const r = await api.meta.fillLocal()
    await get().loadItems()
    return r.filled
  },

  loadConfig: async () => {
    try {
      const cfg = await api.config.read()
      set({ config: cfg })
      return cfg
    } catch (_) {
      return null
    }
  },

  saveConfig: async (cfg) => {
    await api.config.write(cfg)
    set({ config: cfg })
  },

  loadBackups: async () => {
    try {
      const list = await api.backup.list()
      set({ backups: list })
    } catch (_) {
      set({ backups: [] })
    }
  },

  appendLog: (line) => {
    const logs = get().logs
    const next = logs.length > 600 ? logs.slice(logs.length - 600) : logs.slice()
    next.push(line)
    set({ logs: next })
  },
  setLogs: (lines) => set({ logs: lines }),
  clearLogs: () => set({ logs: [] }),

  patchSettings: async (p) => {
    const s = await api.settings.patch(p)
    set({ settings: s })
    set({ env: get().env ? { ...get().env!, settings: s } : get().env })
  },
}))
