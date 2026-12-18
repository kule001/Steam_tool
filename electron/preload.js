'use strict'
const { contextBridge, ipcRenderer, webUtils } = require('electron')

/** 统一包装：主进程返回 { ok, data, error } */
async function call(channel, payload) {
  const res = await ipcRenderer.invoke(channel, payload)
  if (!res || res.ok !== true) {
    throw new Error((res && res.error) || '调用失败：' + channel)
  }
  return res.data
}

const api = {
  env: {
    detect: () => call('env:detect'),
    setSteamPath: (steamPath) => call('env:set-steam-path', { steamPath }),
    pickSteamDir: () => call('env:pick-steam-dir'),
  },
  library: {
    list: () => call('library:list'),
    sync: () => call('library:sync'),
    save: (entry, fileName) => call('library:save', { entry, fileName }),
    remove: (appId, forget) => call('library:delete', { appId, forget }),
    update: (appId, patch) => call('library:update', { appId, patch }),
    importFiles: (paths) => call('library:import-files', { paths }),
    importText: (text, fileName) => call('library:import-text', { text, fileName }),
    pickAndImport: () => call('library:pick-and-import'),
  },
  // D 加密 / SteamStub 票据（appTicket / eTicket）
  tickets: {
    parse: (text) => call('tickets:parse', { text }),
    import: (text, list) => call('tickets:import', { text, list }),
    importFile: (filePath) => call('tickets:import-file', { filePath }),
    pick: () => call('tickets:pick'),
    export: (appIds) => call('tickets:export', { appIds }),
    saveExport: (appIds) => call('tickets:save-export', { appIds }),
  },
  genres: {
    list: () => call('genres:list'),
    browse: (genre, offset, limit) => call('genres:browse', { genre, offset, limit }),
  },
  browse: {
    list: (offset, limit, letter) => call('browse:list', { offset, limit, letter }),
  },
  popular: {
    list: (limit) => call('popular:list', { limit }),
  },
  covers: {
    ensure: (appId, urls) => call('cover:ensure', { appId, urls }),
    prefetch: (pairs) => call('cover:prefetch', { pairs }),
    cacheStats: () => call('cover:cache-stats'),
    cacheClear: () => call('cover:cache-clear'),
    local: (appId) => call('cover:local', { appId }),
  },
  lua: {
    parseText: (text, fileName) => call('lua:parse-text', { text, fileName }),
    parseFile: (filePath) => call('lua:parse-file', { filePath }),
    preview: (entry) => call('lua:preview', { entry }),
  },
  config: {
    read: () => call('config:read'),
    write: (config) => call('config:write', { config }),
  },
  kernel: {
    installZip: () => call('kernel:install-zip'),
    installPath: (zipPath) => call('kernel:install-path', { zipPath }),
    installRelease: () => call('kernel:install-release'),
    uninstall: () => call('kernel:uninstall'),
    patternStatus: () => call('kernel:pattern-status'),
    patternRepair: () => call('kernel:pattern-repair'),
    patternSync: () => call('kernel:pattern-sync'),  },
  steam: {
    launch: (onlineFix) => call('steam:launch', { onlineFix }),
    restart: (onlineFix) => call('steam:restart', { onlineFix }),
    kill: () => call('steam:kill'),
  },
  meta: {
    app: (appId) => call('meta:app', { appId }),
    batch: (appIds) => call('meta:batch', { appIds }),
    fillLocal: () => call('meta:fill-local'),
  },
  online: {
    manifestCode: (gid, provider, depotId) => call('online:manifest-code', { gid, provider, depotId }),
    fetchLua: (appId) => call('online:fetch-lua', { appId }),
    installZip: (appId) => call('repo:zip-install', { appId }),
  },
  steamcmd: {
    info: (appId) => call('steamcmd:info', { appId }),
    ping: () => call('steamcmd:ping'),
  },
  update: {
    check: (silent) => call('update:check', { silent }),
    download: () => call('update:download'),
    cancel: () => call('update:cancel'),
    install: () => call('update:install'),
    openBrowser: () => call('update:open-browser'),
    state: () => call('update:state'),
    /** 订阅更新状态（主进程推送），返回取消订阅函数 */
    onStatus: (cb) => {
      const listener = (_e, state) => {
        try {
          cb(state)
        } catch (_) {}
      }
      ipcRenderer.on('update:status', listener)
      return () => ipcRenderer.removeListener('update:status', listener)
    },
  },
  paths: {
    dataDir: () => call('paths:data-dir'),
    pick: () => call('paths:pick'),
    migrate: (target) => call('paths:migrate', { target }),
  },
  app: {
    relaunch: () => call('app:relaunch'),
  },
  dlc: {
    list: (appId) => call('dlc:list', { appId }),
    install: (appId, ids) => call('dlc:install', { appId, ids }),
  },
  storage: {
    usage: () => call('storage:usage'),
    cleanup: (opts) => call('storage:cleanup', opts),
  },
  keydb: {
    status: () => call('keydb:status'),
    refresh: () => call('keydb:refresh'),
  },
  search: {
    apps: (term, limit) => call('search:apps', { term, limit }),
    setAlias: (appId, name) => call('search:alias', { appId, name }),
    removeAlias: (appId) => call('search:alias-remove', { appId }),
    status: () => call('search:status'),
    refreshIndex: () => call('search:refresh-index'),
  },
  manifest: {
    record: (appId) => call('manifest:record', { appId }),
    list: (appId) => call('manifest:list', { appId }),
    cleanup: (appId) => call('manifest:cleanup', { appId }),
  },
  greenluma: {
    status: () => call('greenluma:status'),
    add: (ids, appId) => call('greenluma:add', { ids, appId }),
    clear: () => call('greenluma:clear'),
    restore: () => call('greenluma:restore'),
  },
  hosts: {
    status: () => call('hosts:status'),
    enable: (ip) => call('hosts:enable', { ip }),
    disable: () => call('hosts:disable'),
    probe: (ip) => call('hosts:probe', { ip }),
  },
  backup: {
    create: () => call('backup:create'),
    list: () => call('backup:list'),
    restore: (zipPath) => call('backup:restore', { zipPath }),
    pickRestore: () => call('backup:pick-restore'),
  },
  settings: {
    read: () => call('settings:read'),
    patch: (patch) => call('settings:patch', { patch }),
    defaults: () => call('settings:defaults'),
  },
  sources: {
    // 测当前文本框里的源（不必先保存）
    probe: (templates, apps) => call('sources:probe', { templates, apps }),
    restore: () => call('sources:restore'),
  },
  shell: {
    openPath: (target) => call('shell:open-path', { target }),
    reveal: (filePath) => call('shell:reveal', { filePath }),
    openUrl: (url) => call('shell:open-url', { url }),
  },
  log: {
    history: () => call('log:history'),
    onLine: (cb) => {
      const handler = (_e, line) => cb(line)
      ipcRenderer.on('log:line', handler)
      return () => ipcRenderer.off('log:line', handler)
    },
  },
  files: {
    // Electron 32+ 取消了 File.path，改用 webUtils 取真实路径（拖拽导入用）
    pathFor: (file) => {
      try {
        return webUtils.getPathForFile(file)
      } catch (_) {
        return ''
      }
    },
  },
  isElectron: true,
}

contextBridge.exposeInMainWorld('steamvault', api)
