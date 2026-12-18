import { useEffect, useState } from 'react'
import { App as AntApp, Button, Input, Progress, Select, Space, Table, Tag } from 'antd'
import {
  CloudDownloadOutlined,
  CopyOutlined,
  DatabaseOutlined,
  ExportOutlined,
  FolderOpenOutlined,
  ImportOutlined,
  KeyOutlined,
  LinkOutlined,
  ReloadOutlined,
  SearchOutlined,
  UndoOutlined,
} from '@ant-design/icons'
import { useAppStore } from '../store/appStore'
import { api, isElectron } from '../lib/bridge'
import { formatBytes, formatDateTime, formatEta, formatSpeed } from '../lib/format'
import type { ManifestResult, StorageUsage, DataDirInfo, UpdateState, TicketImportResult } from '../types'

type KeyDbStatus = {
  loaded: boolean
  count: number
  cachePath: string
  cacheTime: string
  age: number
  url: string
}

const PROVIDERS = [
  { value: 'wudrm', label: 'WUDRM（国内推荐）' },
  { value: 'steamrun', label: 'SteamRun' },
  { value: 'opensteamtool', label: 'OpenSteamTool 官方' },
  { value: 'x20770407', label: '20770407（需 depot_id）' },
]

export default function ToolboxPage() {
  const { message, modal } = AntApp.useApp()
  const env = useAppStore((s) => s.env)
  const backups = useAppStore((s) => s.backups)
  const loadBackups = useAppStore((s) => s.loadBackups)
  const settings = useAppStore((s) => s.settings)
  const loadItems = useAppStore((s) => s.loadItems)
  const [keyStatus, setKeyStatus] = useState<KeyDbStatus | null>(null)
  const [keyBusy, setKeyBusy] = useState(false)
  const [storage, setStorage] = useState<StorageUsage | null>(null)
  const [storageBusy, setStorageBusy] = useState(false)
  const [dataDirInfo, setDataDirInfo] = useState<DataDirInfo | null>(null)
  const [migrating, setMigrating] = useState(false)
  const [upd, setUpd] = useState<UpdateState>({})

  // D 加密票据
  const [ticketText, setTicketText] = useState('')
  const [ticketBusy, setTicketBusy] = useState<'' | 'import' | 'file' | 'export'>('')
  const [ticketResult, setTicketResult] = useState<TicketImportResult | null>(null)

  /** 订阅主进程推送的更新状态 */
  useEffect(() => {
    if (!isElectron) return
    const off = api.update.onStatus((st: UpdateState) => setUpd(st))
    return () => off()
  }, [])

  /** 导入票据：粘贴的文本 */
  const doImportTickets = async () => {
    if (!ticketText.trim()) return
    setTicketBusy('import')
    try {
      const r = await api.tickets.import(ticketText)
      setTicketResult(r)
      await loadItems()
      if (r.done.length) {
        message.success(
          `已导入 ${r.done.length} 个游戏的票据` +
            (r.missing.length ? `，${r.missing.length} 个跳过（库里没有）` : '')
        )
      } else if (r.missing.length) {
        message.warning(`票据解析成功，但库里没有对应游戏：${r.missing.map((m) => m.appId).join(', ')}`)
      } else {
        message.warning(r.warnings.join('；') || '没有解析出有效票据')
      }
    } catch (e: any) {
      message.error('导入失败：' + (e?.message || '未知错误'))
    } finally {
      setTicketBusy('')
    }
  }

  /** 导入票据：从文件 */
  const doImportTicketFile = async () => {
    setTicketBusy('file')
    try {
      const picked = await api.tickets.pick()
      if (picked.canceled || !picked.filePath) return
      const r = await api.tickets.importFile(picked.filePath)
      setTicketResult({ done: r.done, missing: r.missing, warnings: r.warnings })
      await loadItems()
      if (r.done.length) message.success(`${r.file}：已导入 ${r.done.length} 个游戏的票据`)
      else message.warning(`${r.file}：${r.missing.length ? '库里没有对应游戏' : r.warnings.join('；')}`)
    } catch (e: any) {
      message.error('导入失败：' + (e?.message || '未知错误'))
    } finally {
      setTicketBusy('')
    }
  }

  /** 把库里已有的票据导出成 tickets.txt（换机前备份用） */
  const doExportTickets = async () => {
    setTicketBusy('export')
    try {
      const r = await api.tickets.saveExport()
      if (r.canceled) return
      message.success(`已导出 ${r.count} 条票据 → ${r.filePath}`)
    } catch (e: any) {
      message.warning(e?.message || '导出失败')
    } finally {
      setTicketBusy('')
    }
  }

  /** 手动检查更新 */
  const checkUpdate = async (silent = false) => {
    try {
      const r = await api.update.check(silent)
      setUpd((old) => ({ ...old, ...r }))
      if (r?.dev) {
        message.info('开发模式下不检查更新')
      } else if (r?.available) {
        modal.confirm({
          title: `发现新版本 ${r.latest || r.version || ''}`,
          content:
            `当前 ${r.version || '—'} → 最新 ${r.latest || '—'}\n\n` +
            '两种方式任选：\n· 在软件内下载 —— 自动下载并解压，重启后自动替换（国内带宽较慢，约 25KB/s）\n· 用浏览器下载 —— 更快，下载完解压覆盖程序目录即可',
          okText: '在软件内下载',
          cancelText: '用浏览器下载',
          // 关键：onOk 不能返回 Promise。
          // antd 的 modal.confirm 会把返回 Promise 的按钮置为 loading 并锁住整个弹窗
          // （遮罩点不动、ESC 没用、按钮卡住），必须等 Promise 结束才恢复。
          // 下载动辄几分钟，所以这里只「触发」下载、立即返回，进度交给页面上的进度条。
          onOk: () => {
            api.update.download().catch((e: any) => {
              message.error(e?.message || '下载失败')
            })
          },
          onCancel: async () => {
            try {
              await api.update.openBrowser()
            } catch (_) {}
          },
        })
      } else if (!silent && r?.message) {
        message.success(r.message)
      }
    } catch (e: any) {
      message.error(e?.message || '检查更新失败')
    }
  }

  /** 下载完成后重启安装 */
  const installUpdate = async () => {
    try {
      await api.update.install()
    } catch (e: any) {
      message.error(e?.message || '重启安装失败')
    }
  }

  /** 打开目录：管理员身份下会自动改用原生文件对话框，并给出说明 */
  const openDir = async (target: 'steam' | 'lua' | 'toml' | 'data' | 'backup') => {
    try {
      const r = await api.shell.openPath(target)
      if (r?.via === 'picker') {
        message.info(
          '当前程序以管理员身份运行，无法直接唤起资源管理器窗口，已改用文件对话框展示该目录'
        )
      }
    } catch (e: any) {
      message.error(e?.message || '打开目录失败')
    }
  }
  const loadDataDir = async () => {
    try {
      setDataDirInfo(await api.paths.dataDir())
    } catch (_) {}
  }

  const doMigrate = async (target: string) => {
    setMigrating(true)
    try {
      const r = await api.paths.migrate(target)
      message.success(`已复制 ${r.copied} 个文件到 ${r.to}，程序即将重启；重启后旧目录会被彻底删除`)
    } catch (e: any) {
      message.error(e?.message || '迁移失败')
    } finally {
      setMigrating(false)
    }
  }

  const changeDataDir = async () => {
    const p = await api.paths.pick()
    if (p.canceled || !p.path) return
    modal.confirm({
      title: '迁移数据目录',
      content: `把现有数据从「${dataDirInfo?.current}」迁移到「${p.path}」？迁移后程序会重启，旧目录会被彻底删除。`,
      okText: '开始迁移',
      cancelText: '取消',
      onOk: () => doMigrate(p.path),
    })
  }

  const useDefaultDir = async () => {
    const info = await api.paths.dataDir()
    if (info.current.toLowerCase() === info.default.toLowerCase()) {
      message.info('已经在使用默认目录')
      return
    }
    modal.confirm({
      title: '恢复到默认目录',
      content: `把数据迁回默认位置「${info.default}」？`,
      okText: '开始迁移',
      cancelText: '取消',
      onOk: () => doMigrate(info.default),
    })
  }

  const loadStorage = async () => {
    try {
      setStorage(await api.storage.usage())
    } catch (_) {}
  }

  const doCleanup = async () => {
    setStorageBusy(true)
    try {
      const r = await api.storage.cleanup({ keepBackups: 3 })
      message.success(`清理完成，释放 ${formatBytes(r.freed)}`)
      await loadStorage()
    } catch (e: any) {
      message.error(e?.message || '清理失败')
    } finally {
      setStorageBusy(false)
    }
  }

  useEffect(() => {
    void loadKeyStatus()
    void loadStorage()
    void loadDataDir()
  }, [])

  const loadKeyStatus = async () => {
    try {
      setKeyStatus(await api.keydb.status())
    } catch (_) {}
  }

  const refreshKeyDb = async () => {
    setKeyBusy(true)
    try {
      const r = await api.keydb.refresh()
      message.success(`密钥库已更新：${r.count.toLocaleString()} 条`)
      await loadKeyStatus()
    } catch (e: any) {
      message.error(e?.message || '密钥库更新失败')
    } finally {
      setKeyBusy(false)
    }
  }

  useEffect(() => {
    void loadKeyStatus()
  }, [])
  const fillNames = useAppStore((s) => s.fillNames)
  const sync = useAppStore((s) => s.sync)
  const [busy, setBusy] = useState('')
  const [gid, setGid] = useState('')
  const [depotId, setDepotId] = useState('')
  const [provider, setProvider] = useState(settings?.manifestProvider || 'wudrm')
  const [result, setResult] = useState<ManifestResult | null>(null)

  const createBackup = async () => {
    setBusy('backup')
    try {
      const r = await api.backup.create()
      await loadBackups()
      message.success(`已备份 ${r.count} 个 Lua 文件（${r.humanSize}）`)
    } catch (e: any) {
      message.error(e?.message || '备份失败')
    } finally {
      setBusy('')
    }
  }

  const restore = () => {
    modal.confirm({
      title: '从备份恢复？',
      content: '会用备份中的同名文件覆盖现有的 lua 与 opensteamtool.toml，不会删除其它文件。建议先做一次新备份。',
      okText: '选择备份文件',
      cancelText: '取消',
      onOk: async () => {
        try {
          const r = await api.backup.pickRestore()
          if (!r) return
          await loadItems()
          await loadBackups()
          message.success(`恢复完成：${r.count} 个 Lua 文件${r.tomlRestored ? ' + 配置' : ''}`)
        } catch (e: any) {
          message.error(e?.message || '恢复失败')
        }
      },
    })
  }

  const queryManifest = async () => {
    if (!/^\d{1,20}$/.test(gid.trim())) {
      message.warning('请输入 manifest GID（纯数字）')
      return
    }
    setBusy('manifest')
    try {
      const r = await api.online.manifestCode(gid.trim(), provider, depotId.trim() || undefined)
      setResult(r)
      if (!r.ok) message.warning(`未取得请求码（HTTP ${r.status}）`)
    } catch (e: any) {
      message.error(e?.message || '查询失败')
    } finally {
      setBusy('')
    }
  }

  const copy = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text)
      message.success('已复制')
    } catch (_) {
      message.warning('复制失败，请手动选择文本')
    }
  }

  const doSync = async () => {
    try {
      const w = await sync()
      message.success(w.length ? `已重建索引，${w.length} 条提示` : '索引已重建')
    } catch (e: any) {
      message.error(e?.message || '重建失败')
    }
  }

  const doFill = async () => {
    try {
      const n = await fillNames()
      message.success(n ? `已从本地 appinfo 补全 ${n} 个名称` : '没有需要补全的条目')
    } catch (e: any) {
      message.error(e?.message || '补全失败')
    }
  }

  return (
    <div>
      <div className="page-head">
        <div>
          <h1 className="page-title">工具</h1>
          <div className="page-sub">备份恢复 · 清单请求码查询 · 索引维护</div>
        </div>
      </div>

      <div className="sv-panel" style={{ marginBottom: 16 }}>
        <div className="sv-panel-title">
          <DatabaseOutlined /> 备份与恢复
        </div>
        <Space wrap style={{ marginBottom: 12 }}>
          <Button type="primary" icon={<CloudDownloadOutlined />} loading={busy === 'backup'} onClick={createBackup}>
            立即备份 Lua 目录
          </Button>
          <Button icon={<UndoOutlined />} onClick={restore}>
            从备份恢复
          </Button>
          <Button icon={<FolderOpenOutlined />} onClick={() => openDir('backup')}>
            打开备份目录
          </Button>
          <Button icon={<ReloadOutlined />} onClick={() => loadBackups()}>
            刷新列表
          </Button>
        </Space>

        <Table
          size="small"
          rowKey="path"
          pagination={{ pageSize: 5, hideOnSinglePage: true }}
          dataSource={backups}
          locale={{ emptyText: '还没有备份，建议在批量改库前先备份一次' }}
          columns={[
            { title: '文件', dataIndex: 'fileName', ellipsis: true },
            { title: '大小', dataIndex: 'humanSize', width: 100 },
            {
              title: '时间',
              dataIndex: 'mtime',
              width: 150,
              render: (v: number) => formatDateTime(v),
            },
            {
              title: '操作',
              width: 150,
              render: (_: any, r: any) => (
                <Space size={4}>
                  <Button
                    size="small"
                    type="link"
                    onClick={async () => {
                      try {
                        const res = await api.backup.restore(r.path)
                        await loadItems()
                        message.success(`已恢复 ${res.count} 个文件`)
                      } catch (e: any) {
                        message.error(e?.message || '恢复失败')
                      }
                    }}
                  >
                    恢复
                  </Button>
                  <Button size="small" type="link" onClick={() => api.shell.reveal(r.path)}>
                    定位
                  </Button>
                </Space>
              ),
            },
          ]}
        />
      </div>

      <div className="sv-panel" style={{ marginBottom: 16 }}>
        <div className="sv-panel-title">
          <SearchOutlined /> 清单请求码查询
        </div>
        <div className="sv-hint" style={{ marginBottom: 10 }}>
          OpenSteamTool 下载受保护的 manifest 时需要 request code。填入 manifest GID 可验证上游是否已收录该版本。
        </div>
        <Space wrap>
          <Input
            value={gid}
            onChange={(e) => setGid(e.target.value.replace(/[^\d]/g, ''))}
            placeholder="manifest GID，例如 2271835946225538630"
            style={{ width: 340 }}
            className="sv-mono"
            onPressEnter={queryManifest}
          />
          <Select value={provider} onChange={setProvider} options={PROVIDERS} style={{ width: 200 }} />
          {provider === 'x20770407' && (
            <Input
              value={depotId}
              onChange={(e) => setDepotId(e.target.value.replace(/[^\d]/g, ''))}
              placeholder="depot_id"
              style={{ width: 150 }}
              className="sv-mono"
            />
          )}
          <Button type="primary" icon={<LinkOutlined />} loading={busy === 'manifest'} onClick={queryManifest}>
            查询
          </Button>
        </Space>

        {result && (
          <div style={{ marginTop: 14 }}>
            <div className="sv-hint" style={{ marginBottom: 6 }}>
              {result.providerLabel} · HTTP {result.status} · {result.elapsed}ms ·{' '}
              <span className="sv-mono">{result.url}</span>
            </div>
            {result.ok ? (
              <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
                <Tag color="green">已取得请求码</Tag>
                <span className="sv-mono" style={{ fontSize: 13, wordBreak: 'break-all' }}>
                  {result.code}
                </span>
                <Button size="small" icon={<CopyOutlined />} onClick={() => copy(result.code)}>
                  复制
                </Button>
              </div>
            ) : (
              <div>
                <Tag color="orange">未取得请求码</Tag>
                <pre className="sv-code" style={{ marginTop: 8 }}>{result.raw || '(空响应)'}</pre>
              </div>
            )}
          </div>
        )}
      </div>

      <div className="sv-panel" style={{ marginBottom: 16 }}>
        <div className="sv-panel-title">
          <KeyOutlined /> depot 密钥库
        </div>
        <Space wrap>
          <Button icon={<ReloadOutlined />} loading={keyBusy} onClick={refreshKeyDb}>
            更新密钥库
          </Button>
          <Button icon={<DatabaseOutlined />} onClick={loadKeyStatus}>
            刷新状态
          </Button>
        </Space>
        <div className="sv-hint" style={{ marginTop: 10 }}>
          {keyStatus ? (
            <>
              <Tag color={keyStatus.count ? 'green' : 'orange'}>
                {keyStatus.count ? `${keyStatus.count.toLocaleString()} 条密钥` : '未下载'}
              </Tag>
              {keyStatus.cacheTime ? (
                <span>缓存时间 {formatDateTime(new Date(keyStatus.cacheTime).getTime())}</span>
              ) : null}
              <div className="sv-mono" style={{ marginTop: 4, fontSize: 11 }}>
                {keyStatus.cachePath}
              </div>
            </>
          ) : (
            '读取中…'
          )}
        </div>
        <div className="sv-hint" style={{ marginTop: 6 }}>
          清单仓库还没收录的新游时，程序会用「Steam 公开元数据（depot + 清单 GID）」加这里的密钥自己拼出完整入库脚本。
          首次更新需下载约 18 MB，之后本地缓存 24 小时。
        </div>
      </div>


      <div className="sv-panel" style={{ marginBottom: 16 }}>
        <div className="sv-panel-title">
          <CloudDownloadOutlined /> 软件更新
        </div>
        <Space wrap>
          <Button type="primary" icon={<CloudDownloadOutlined />} loading={upd.checking} onClick={() => checkUpdate(false)}>
            检查更新
          </Button>
          {upd.downloaded && (
            <Button type="primary" danger onClick={installUpdate}>
              重启并安装
            </Button>
          )}
          <span className="sv-hint">当前版本 {upd.version || '—'}</span>
        </Space>
        {upd.downloading && (
          <div style={{ marginTop: 10 }}>
            <Progress
              percent={upd.percent || 0}
              size="small"
              status="active"
              strokeColor={{ from: '#3b82f6', to: '#22d3ee' }}
            />
            <div
              style={{
                display: 'flex',
                gap: 14,
                flexWrap: 'wrap',
                marginTop: 6,
                fontSize: 12.5,
                color: 'var(--dim)',
              }}
            >
              <span>
                {formatBytes(upd.transferred || 0)} / {formatBytes(upd.total || 0)}
              </span>
              <span style={{ color: 'var(--accent, #5cb3ff)' }}>
                {upd.speed ? formatSpeed(upd.speed) : '—'}
              </span>
              {upd.speed && upd.total && upd.transferred != null && upd.total > upd.transferred ? (
                <span>剩余 {formatEta(upd.total - upd.transferred, upd.speed)}</span>
              ) : null}
              <Button
                size="small"
                danger
                type="link"
                style={{ padding: 0, height: 'auto', fontSize: 12.5 }}
                onClick={async () => {
                  try {
                    await api.update.cancel()
                    message.info('已取消下载')
                  } catch (e: any) {
                    message.error(e?.message || '取消失败')
                  }
                }}
              >
                取消下载
              </Button>
            </div>
          </div>
        )}
        <div className="sv-hint" style={{ marginTop: 8 }}>
          {upd.message || '更新包来自 GitHub Releases（kule001/Steam_tool）。下载完成后重启程序生效。'}
        </div>
      </div>
      <div className="sv-panel" style={{ marginBottom: 16 }}>
        <div className="sv-panel-title">
          <FolderOpenOutlined /> 数据目录
        </div>
        <Space wrap>
          <Button icon={<FolderOpenOutlined />} onClick={loadDataDir}>
            刷新
          </Button>
          <Button type="primary" loading={migrating} onClick={changeDataDir}>
            更改数据目录并迁移
          </Button>
          <Button onClick={useDefaultDir}>用默认目录</Button>
        </Space>
        {dataDirInfo ? (
          <div style={{ marginTop: 10 }}>
            <div className="sv-mono" style={{ fontSize: 12 }}>
              当前：{dataDirInfo.current}
            </div>
            <div className="sv-hint" style={{ marginTop: 4 }}>
              默认位置：<span className="sv-mono">{dataDirInfo.default}</span>
              {dataDirInfo.current.toLowerCase().startsWith('c:') ? (
                <Tag color="orange" style={{ marginLeft: 8 }}>
                  仍在 C 盘
                </Tag>
              ) : (
                <Tag color="green" style={{ marginLeft: 8 }}>
                  已迁出 C 盘
                </Tag>
              )}
            </div>
            <div className="sv-hint" style={{ marginTop: 6 }}>
              更改时会把现有文件（含密钥库、名称索引、日志、备份）整体复制到新目录，程序重启后**旧目录会被彻底删除**，不留残留文件。
            </div>
          </div>
        ) : (
          <div className="sv-hint" style={{ marginTop: 10 }}>读取中…</div>
        )}
      </div>

      <div className="sv-panel" style={{ marginBottom: 16 }}>
        <div className="sv-panel-title">
          <DatabaseOutlined /> 本地存储占用
        </div>
        <Space wrap>
          <Button icon={<ReloadOutlined />} onClick={loadStorage}>
            刷新占用
          </Button>
          <Button type="primary" danger loading={storageBusy} onClick={doCleanup}>
            清理缓存与旧文件
          </Button>
        </Space>
        {storage ? (
          <div style={{ marginTop: 10 }}>
            <Tag color={storage.total > storage.target ? 'orange' : 'green'}>
              共 {formatBytes(storage.total)}
            </Tag>
            <span className="sv-hint">超过 {formatBytes(storage.target)} 时程序会在启动时自动清理</span>
            <div style={{ marginTop: 8 }}>
              {storage.items.slice(0, 6).map((it) => (
                <div key={it.name} className="sv-hint" style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span className="sv-mono">{it.name}</span>
                  <span>{formatBytes(it.size)}</span>
                </div>
              ))}
            </div>
            <div className="sv-hint" style={{ marginTop: 8 }}>
              大文件（密钥库 / 名称索引）已改为 gzip 存储；Chromium 缓存上限 32 MB；日志按大小轮转；备份只保留最近 3 份。
            </div>
          </div>
        ) : (
          <div className="sv-hint" style={{ marginTop: 10 }}>读取中…</div>
        )}
      </div>

      <div className="sv-panel" style={{ marginBottom: 16 }}>
        <div className="sv-panel-title">D 加密票据（appTicket / eTicket）</div>

        <div className="sv-hint" style={{ marginBottom: 10 }}>
          带 Denuvo 的游戏启动时会向 Steam 取一张短期票据（约 30 分钟），缺票会报 <span className="sv-mono">e0</span>。
          把别的软件导出的 <span className="sv-mono">tickets.txt</span> 粘进来或选文件，会合并进库里对应游戏的 lua。
          <br />
          <span style={{ color: 'var(--warn)' }}>
            只处理 Steam 那一层的票；Denuvo 自己的服务器校验绕不过，强在线校验的新游戏导入后仍可能报 e0。
          </span>
        </div>

        <Input.TextArea
          value={ticketText}
          onChange={(e) => setTicketText(e.target.value)}
          placeholder={'setAppTicket(12345, "14000000aabbcc…")\nsetETicket(12345, "14000000112233…")'}
          autoSize={{ minRows: 4, maxRows: 10 }}
          className="sv-mono"
          style={{ fontSize: 12 }}
        />

        <Space wrap style={{ marginTop: 10 }}>
          <Button
            type="primary"
            icon={<ImportOutlined />}
            loading={ticketBusy === 'import'}
            onClick={() => doImportTickets()}
            disabled={!ticketText.trim()}
          >
            导入票据
          </Button>
          <Button
            icon={<FolderOpenOutlined />}
            loading={ticketBusy === 'file'}
            onClick={doImportTicketFile}
          >
            选择 tickets.txt
          </Button>
          <Button
            icon={<ExportOutlined />}
            loading={ticketBusy === 'export'}
            onClick={doExportTickets}
          >
            导出库里的票据
          </Button>
          <Button onClick={() => setTicketText('')} disabled={!ticketText}>清空</Button>
        </Space>

        {ticketResult ? (
          <div style={{ marginTop: 12 }}>
            {ticketResult.done.length ? (
              <div style={{ marginBottom: 6 }}>
                <Tag color="green">已导入 {ticketResult.done.length} 个</Tag>
                <span className="sv-hint">
                  {ticketResult.done
                    .map((d) => `${d.appId}${d.name ? ' ' + d.name : ''}（app ${d.appTicket} / e ${d.eTicket} 字符）`)
                    .join('；')}
                </span>
              </div>
            ) : null}
            {ticketResult.missing.length ? (
              <div style={{ marginBottom: 6 }}>
                <Tag color="orange">跳过 {ticketResult.missing.length} 个</Tag>
                <span className="sv-hint">
                  {ticketResult.missing.map((m) => `${m.appId}：${m.reason}`).join('；')}
                </span>
              </div>
            ) : null}
            {ticketResult.warnings.length ? (
              <div className="sv-hint" style={{ color: 'var(--warn)' }}>
                {ticketResult.warnings.join('；')}
              </div>
            ) : null}
          </div>
        ) : null}

        <div className="sv-hint" style={{ marginTop: 10 }}>
          票据只对**已经 lua 入库**的游戏生效（内核要先有 <span className="sv-mono">addappid</span> 才会去读票）。
          导完记得完全退出 Steam（退托盘）再启动，且尽快进游戏——票有时效。
        </div>
      </div>

      <div className="sv-panel">
        <div className="sv-panel-title">维护</div>
        <Space wrap>
          <Button icon={<ReloadOutlined />} onClick={doSync}>
            重建库索引
          </Button>
          <Button icon={<DatabaseOutlined />} onClick={doFill}>
            从 appinfo 补全名称
          </Button>
          <Button icon={<FolderOpenOutlined />} onClick={() => openDir('lua')}>
            Lua 目录
          </Button>
          <Button icon={<FolderOpenOutlined />} onClick={() => openDir('data')}>
            数据目录
          </Button>
        </Space>

        <div className="sv-split" />
        <dl className="sv-kv">
          <dt>Steam 目录</dt>
          <dd className="sv-mono">{env?.steamPath || '—'}</dd>
          <dt>Lua 目录</dt>
          <dd className="sv-mono">{env?.luaDir || '—'}</dd>
          <dt>数据目录</dt>
          <dd className="sv-mono">{env?.dataDir || '—'}</dd>
          <dt>版本</dt>
          <dd className="sv-mono">
            App {env?.appVersion} · Electron {env?.electron} · Node {env?.node}
          </dd>
        </dl>
        <div className="sv-hint" style={{ marginTop: 10 }}>
          「重建库索引」会重新解析 config/lua 下所有脚本；「从 appinfo 补全名称」读取 Steam 本地
          <span className="sv-mono"> appcache/appinfo.vdf</span>，离线也能给条目命名。
        </div>
      </div>
    </div>
  )
}
