/** SteamVault 共享类型定义（与主进程返回结构保持一致） */

export type View = 'library' | 'add' | 'kernel' | 'config' | 'toolbox' | 'logs'

export interface LogLine {
  ts: number
  level: string
  msg: string
  extra?: string
}

export interface KernelFile {
  name: string
  role: string
  exists: boolean
  size: number
  mtime: number
  path?: string
}

export interface SteamCmdDepot {
  id: string
  name: string
  size: number
  maxSize: number
  gid: string
  public: boolean
}

export interface SteamCmdInfo {
  appId: string
  name: string
  type: string
  oslist: string
  depots: SteamCmdDepot[]
  totalSize: number
}

export interface DataDirInfo {
  current: string
  default: string
  appData: string
  userData: string
}

export interface MigrationResult {
  from: string
  to: string
  copied: number
  skipped: string[]
  bytes: number
  needRestart: boolean
}

export interface DlcItem {
  appId: string
  name: string
  nameZh: string
  type: string
  depots: number
  size: number
}

export interface DlcListResult {
  appId: string
  name: string
  nameZh: string
  dlcs: DlcItem[]
}

export interface DlcInstallResult {
  appId: string
  total: number
  done: Array<{ appId: string; name: string; nameZh: string; keys: number; manifests: number }>
  failed: Array<{ appId: string; error: string }>
}

export interface UpdateState {
  /** 当前运行版本 */
  version?: string
  /** 线上最新版本（检查到新版本时才有） */
  latest?: string
  checking?: boolean
  available?: boolean
  downloading?: boolean
  downloaded?: boolean
  percent?: number
  transferred?: number
  total?: number
  /** 实时下载速度（字节/秒） */
  speed?: number
  error?: string
  message?: string
  dev?: boolean
}

export interface ProbeResult {
  ok: boolean
  ms?: number
  ip?: string
  error?: string
}

export interface OpenPathResult {
  path: string
  via: 'openPath' | 'explorer.exe' | 'picker' | 'showItemInFolder' | string
  elevated: boolean
}

export interface StorageUsage {
  root: string
  total: number
  target: number
  cacheDirs: string[]
  items: Array<{ name: string; size: number; dir: boolean }>
}

export interface StorageCleanupResult {
  before: number
  after: number
  freed: number
  removed: Array<{ name: string; size: number }>
}

export interface SearchHit {
  appId: string
  name: string
  kind: 'appid' | 'alias' | 'local' | 'name'
  alias: string
}

export interface SearchStatus {
  indexCount: number
  indexTime: string
  aliasCount: number
  indexPath: string
  aliasPath: string
}

export interface KeyDbStatus {
  loaded: boolean
  count: number
  cachePath: string
  cacheTime: string
  age: number
  url: string
}

export interface GreenLumaStatus {
  steamPath: string
  dir: string
  exists: boolean
  installed: boolean
  total: number
  ids: string[]
  ours: string[]
  backupCount: number
}

export interface Settings {  steamPath: string
  coverMirror: string
  luaTemplates: string[]
  zipTemplates: string[]
  hostsAccelIp: string
  manifestProvider: string
  /** DLC 入库脚本模式：separate（分开，各写各的）| share（复用主游戏 depot） */
  dlcScriptMode: 'auto' | 'separate' | 'share'
  autoMeta: boolean
  extraLaunchArgs: string
  confirmDelete: boolean
  firstRun: boolean
}

export interface EnvInfo {
  steamPath: string
  steamExe: string
  exists: boolean
  running: boolean
  files: KernelFile[]
  installed: boolean
  installedCount: number
  total: number
  version: string
  luaDir: string
  luaDirExists: boolean
  luaCount: number
    luaWritable?: boolean
  tomlPath: string
  tomlExists: boolean
  settings: Settings
  elevated: boolean
  dataDir: string
  appVersion: string
  electron: string
  node: string
  chrome: string
}

export interface Depot {
  id: string
  key: string
  manifestGid: string
  mode: number
  manifestSize?: number
}

export interface Token {
  appId: string
  token: string
}

export interface Ticket {
  appId: string
  appTicket: string
  eTicket: string
}

export interface StatEntry {
  appId: string
  steamId: string
}

export interface Entry {
  appId: string
  name: string
  depots: Depot[]
  tokens: Token[]
  tickets: Ticket[]
  stats: StatEntry[]
  source?: string
  note?: string
}

export interface ParsedLua {
  appId: string
  mainAppIds: string[]
  depots: Depot[]
  tokens: Token[]
  tickets: Ticket[]
  stats: StatEntry[]
  fileName: string
  bytes: number
  counts: { all: number; key: number; manifest: number; token: number; ticket: number }
}

export interface LibItem {
  appId: string
  name: string
  installed: boolean
  fileName: string
  filePath: string
  sizeBytes: number
  updatedAt: number
  createdAt: number
  depotCount: number
  keyCount: number
  manifestCount: number
  tokenCount: number
  hasTicket: boolean
  extraAppIds: string[]
  entry: Entry
  note: string
  tags: string[]
  source: string
  type: string
  cover: string
  /** 是否为 DLC 条目 */
  isDlc?: boolean
  /** 所属主游戏 AppID */
  parentAppId?: string
}

export interface TomlConfig {
  logLevel: string
  manifestProvider: string
  dlcScriptMode?: 'auto' | 'separate' | 'share'
  timeoutResolve: number
  timeoutConnect: number
  timeoutSend: number
  timeoutRecv: number
  statsEnabled: boolean
  luaPaths: string[]
  injectEnabled: boolean
  injectX64: string
  injectX86: string
  remoteTemplate: string
  cloudEnabled: boolean
  cloudLibrary: string
  rawText: string
  exists?: boolean
  path?: string
  steamPath?: string
  fallback?: boolean
}

export interface BackupInfo {
  path: string
  fileName: string
  size: number
  humanSize: string
  mtime: number
}

export interface ImportResult {  file: string
  appId?: string
  ok: boolean
  error?: string
  depots?: number
}

/** 一条票据（appTicket / eTicket 都是十六进制串） */
export interface TicketRow {
  appId: string
  appTicket: string
  eTicket: string
}

export interface TicketImportResult {
  done: Array<{ appId: string; name: string; appTicket: number; eTicket: number; file: string }>
  missing: Array<{ appId: string; reason: string }>
  warnings: string[]
}

export interface SaveResult {
  item: LibItem
  filePath: string
  text: string
  warnings: string[]
}

export interface PreviewResult {
  text: string
  check: { errors: string[]; warnings: string[] }
}

export interface ManifestResult {
  ok: boolean
  gid: string
  provider: string
  providerLabel: string
  url: string
  status: number
  code: string
  elapsed: number
  raw: string
}

export interface SteamVaultApi {
  env: {
    detect(): Promise<EnvInfo>
    setSteamPath(p: string): Promise<EnvInfo>
    pickSteamDir(): Promise<EnvInfo | null>
  }
  library: {
    list(): Promise<{ items: LibItem[]; steamPath: string }>
    sync(): Promise<{ items: LibItem[]; warnings: string[]; steamPath: string }>
    save(entry: Entry, fileName?: string): Promise<SaveResult>
    remove(appId: string, forget?: boolean): Promise<{ removed: string[] }>
    update(appId: string, patch: Partial<LibItem>): Promise<LibItem>
    importFiles(paths: string[]): Promise<{ results: ImportResult[] }>
    importText(text: string, fileName: string): Promise<{ appId: string; item: LibItem; filePath: string }>
    pickAndImport(): Promise<{ results: ImportResult[] }>
  }
  /** D 加密 / SteamStub 票据（appTicket / eTicket） */
  tickets: {
    parse(text: string): Promise<{ list: TicketRow[]; warnings: string[] }>
    import(text?: string, list?: TicketRow[]): Promise<TicketImportResult>
    importFile(filePath: string): Promise<TicketImportResult & { file: string }>
    pick(): Promise<{ canceled: boolean; filePath: string }>
    export(appIds?: string[]): Promise<{ text: string; count: number }>
    saveExport(appIds?: string[]): Promise<{ canceled: boolean; filePath?: string; count?: number }>
  }
  genres: {
    /** 分类列表（动作 / 冒险 / 角色扮演 …） */
    list(): Promise<Array<{ id: string; name: string; count: number }>>
    /** 按分类分页浏览 */
    browse(genre: string, offset?: number, limit?: number): Promise<{
      items: Array<{ appId: string; name: string }>
      total: number
      offset: number
      limit: number
      hasMore: boolean
    }>
  }
  browse: {
    /** 翻页浏览全部游戏（本地名称索引，按名称排序） */
    list(offset?: number, limit?: number, letter?: string): Promise<{
      items: Array<{ appId: string; name: string }>
      total: number
      offset: number
      limit: number
      hasMore: boolean
      letters?: { offsets: Record<string, number>; total: number }
    }>
  }
  popular: {
    /** Steam 商店精选（热门推荐），断网时用内置清单兜底 */
    list(limit?: number): Promise<Array<{ appId: string; name: string }>>
  }
  covers: {
    /** 把封面下载到本地临时缓存（退出软件时清空），成功后用 svcover://<appId> 读 */
    ensure(appId: string, urls: string[]): Promise<{ ok: boolean; appId: string; cached?: boolean }>
    /** 批量预取（不阻塞） */
    prefetch(pairs: Array<{ appId: string; urls: string[] }>): Promise<{ started: number }>
    cacheStats(): Promise<{ count: number; bytes: number; dir: string }>
    cacheClear(): Promise<{ removed: number }>
    /** 本地封面（Steam 客户端缓存），返回 data URL；没有则返回空串 */
    local(appId: string): Promise<{ dataUrl: string; path: string }>
  }
  lua: {
    parseText(text: string, fileName?: string): Promise<{ parsed: ParsedLua; entry: Entry }>
    preview(entry: Entry): Promise<PreviewResult>
  }
  config: {
    read(): Promise<TomlConfig>
    write(config: TomlConfig): Promise<{ path: string; text: string }>
  }
  kernel: {
    /** OpenSteamTool 签名（pattern）诊断 */
    patternStatus(): Promise<PatternStatus>
    /** 一键修复失效的 rva 偏移（会先备份 TOML） */
    patternRepair(): Promise<PatternRepairResult>
    /** 从上游同步当前 Steam 版本对应的签名（按 dll 的 SHA256 去上游取） */
    patternSync(): Promise<PatternSyncResult[]>
    installZip(): Promise<any>
    installPath(zipPath: string): Promise<any>
    installRelease(): Promise<any>
    uninstall(): Promise<any>
  }
  steam: {
    launch(onlineFix?: boolean): Promise<any>
    restart(onlineFix?: boolean): Promise<any>
    kill(): Promise<any>
  }
  meta: {
    app(appId: string): Promise<{ data: any; cached: boolean }>
    batch(appIds: string[]): Promise<Record<string, any>>
    fillLocal(): Promise<{ filled: number; total: number }>
  }
  online: {
    manifestCode(gid: string, provider?: string, depotId?: string): Promise<ManifestResult>
    fetchLua(appId: string): Promise<{
      text: string
      url: string
      parsed: ParsedLua
      provider?: string
      synthesized?: boolean
      /** 只生成了最小脚本（没有任何清单/密钥，仅完成入库，可能下载不了内容） */
      minimal?: boolean
      /** 入的是 DLC：实际写的是主游戏的脚本，DLC 随主游戏自动解锁 */
      viaDlc?: { dlcAppId: string; dlcName: string; parentAppId: string }
      keys?: number
      note?: string
    }>
    installZip(appId: string): Promise<{
      appId: string
      ok: boolean
      source: string
      depots: number
      keys: number
      mergedKeys: number
      manifests: number
      luaBytes: number
      filePath: string
    }>
  }
  steamcmd: {
    info(appId: string): Promise<SteamCmdInfo>
    ping(): Promise<{ ok: boolean; ms: number; status: number }>
  }
  paths: {
    dataDir(): Promise<DataDirInfo>
    pick(): Promise<{ canceled: boolean; path: string }>
    migrate(target: string): Promise<MigrationResult>
  }
  app: {
    relaunch(): Promise<{ ok: boolean }>
  }
  dlc: {
    list(appId: string): Promise<DlcListResult>
    install(appId: string, ids?: string[]): Promise<DlcInstallResult>
  }
  storage: {
    usage(): Promise<StorageUsage>
    cleanup(opts?: { keepBackups?: number; keepLogs?: number }): Promise<StorageCleanupResult>
  }
  keydb: {
    status(): Promise<KeyDbStatus>
    refresh(): Promise<{ count: number; from: string }>
  }
  search: {
    apps(term: string, limit?: number): Promise<SearchHit[]>
    setAlias(appId: string, name: string): Promise<{ appId: string; name: string; total: number }>
    removeAlias(appId: string): Promise<{ appId: string; removed: boolean }>
    status(): Promise<SearchStatus>
    refreshIndex(): Promise<SearchStatus>
  }
  manifest: {
    record(appId: string): Promise<number>
    list(appId?: string): Promise<Record<string, string[]> | string[]>
    cleanup(appId: string): Promise<{ removed: number; files: string[] }>
  }
  greenluma: {
    status(): Promise<GreenLumaStatus>
    add(ids?: string[], appId?: string): Promise<{ added: string[]; skipped: string[]; total: number }>
    clear(): Promise<{ removed: number }>
    restore(): Promise<{ restored: number }>
  }
  update: {
    check(silent?: boolean): Promise<UpdateState>
    download(): Promise<{ ok: boolean; error?: string }>
    /** 取消正在进行的下载 */
    cancel(): Promise<{ ok: boolean }>
    install(): Promise<{ ok: boolean; error?: string }>
    /** 用浏览器打开更新包下载地址（软件内下载慢时的备选） */
    openBrowser(): Promise<{ ok: boolean; url?: string }>
    state(): Promise<UpdateState>
    onStatus(cb: (s: UpdateState) => void): () => void
  }
  hosts: {
    status(): Promise<{ enabled: boolean; ip: string; path: string; domains: number; writable: boolean }>
    enable(ip?: string): Promise<{ enabled: boolean; ip: string; domains: number; probe: ProbeResult }>
    disable(): Promise<{ enabled: boolean }>
    probe(ip?: string): Promise<ProbeResult>
  }
  backup: {
    create(): Promise<{ path: string; fileName: string; count: number; humanSize: string }>
    list(): Promise<BackupInfo[]>
    restore(zipPath: string): Promise<{ count: number; tomlRestored: boolean }>
    pickRestore(): Promise<{ count: number; tomlRestored: boolean } | null>
  }
  settings: {
    read(): Promise<Settings>
    patch(patch: Partial<Settings>): Promise<Settings>
    defaults(): Promise<Settings>
  }
  /** 在线清单源连通性测试 */
  sources: {
    probe(templates: string[] | string, apps?: string[]): Promise<SourceProbeResult>
    /** 恢复内置推荐源并落盘 */
    restore(): Promise<{ luaTemplates: string[]; count: number }>
  }
  shell: {
    openPath(target: 'steam' | 'lua' | 'toml' | 'data' | 'backup'): Promise<OpenPathResult>
    reveal(filePath: string): Promise<boolean>
    openUrl(url: string): Promise<boolean>
  }
  log: {
    history(): Promise<LogLine[]>
    onLine(cb: (line: LogLine) => void): () => void
  }
  files: {
    pathFor(file: File): string
  }
  isElectron: boolean
}

export interface PatternItem {
  key: string
  label: string
  status: 'ok' | 'stale' | 'missing' | 'no-dll' | 'no-pattern-dir'
  message: string
  total: number
  matched: number
  rvaOk: number
  delta?: number
  deltaVotes?: number
  sha?: string
  tomlPath?: string | null
  outliers?: string[]
}

export interface PatternStatus {
  okAll: boolean
  fixable: number
  patternDir: string
  items: PatternItem[]
  summary: string
}

export interface PatternSyncResult {
  key: string
  label: string
  ok: boolean
  sha?: string
  source?: string
  message: string
  tried?: string[]
}

export interface PatternRepairResult {
  okAll: boolean
  before: PatternStatus
  after: PatternStatus
  results: Array<{ key: string; ok: boolean; changed?: number; message?: string }>
}

/** 在线源连通性测试结果 */
export interface SourceProbeResult {
  items: Array<{
    template: string
    level: 'ok' | 'empty' | 'miss' | 'fail'
    detail: string
    results: Array<{
      appId: string
      url: string
      status: number
      ms: number
      level: 'ok' | 'empty' | 'miss' | 'fail'
      detail: string
      bytes?: number
    }>
  }>
  summary: string
  ok: number
  empty: number
  fail: number
  probeApps: string[]
}
