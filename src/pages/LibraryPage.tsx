import { useEffect, useMemo, useState } from 'react'
import { App as AntApp, Button, Checkbox, Empty, Input, Segmented, Tooltip } from 'antd'
import {
  DeleteOutlined,
  EditOutlined,
  InboxOutlined,
  PlusOutlined,
  ReloadOutlined,
  SyncOutlined,
  UndoOutlined,
  UploadOutlined,
} from '@ant-design/icons'
import { useAppStore } from '../store/appStore'
import { api, isElectron } from '../lib/bridge'
import { formatBytes, hueOf, relativeTime } from '../lib/format'
import CoverImage from '../components/CoverImage'
import type { LibItem } from '../types'

/** DLC 紧凑行：嵌在本体游戏卡片下方 */
function DlcRow({
  item,
  busy,
  onOpen,
  onToggle,
}: {
  item: LibItem
  busy: boolean
  onOpen: (it: LibItem) => void
  onToggle: (it: LibItem, next: boolean) => void
}) {
  const title = item.name || `AppID ${item.appId}`
  return (
    <div
      className={'sv-dlc-row' + (item.installed ? '' : ' off')}
      onClick={() => onOpen(item)}
      title={title}
    >
      <div className="sv-dlc-row-main">
        <Checkbox
          checked={item.installed}
          disabled={busy}
          onClick={(e) => e.stopPropagation()}
          onChange={(e) => {
            e.stopPropagation()
            onToggle(item, e.target.checked)
          }}
        />
        <span className="sv-dlc-row-name">{title}</span>
      </div>
      <div className="sv-dlc-row-sub">
        <span className="sv-dlc-row-id">{item.appId}</span>
        <span className="sv-dlc-row-tags">
          {item.manifestCount > 0 ? (
            <span className="sv-dlc-row-tag ok">清单 {item.manifestCount}</span>
          ) : (
            <span className="sv-dlc-row-tag warn">无清单</span>
          )}
          <span className="sv-dlc-row-tag">{item.keyCount > 0 ? `密钥 ${item.keyCount}` : '无密钥'}</span>
          {!item.installed ? <span className="sv-dlc-row-tag off">未入库</span> : null}
        </span>
      </div>
    </div>
  )
}

function GameCard({
  item,
  mirror,
  selected,
  onOpen,
  onRemove,
  onRestore,
  onPurge,
  onToggle,
  dlcCount = 0,
  dlcOpen = false,
  onToggleDlc,
}: {
  item: LibItem
  mirror: string
  selected: boolean
  onOpen: (it: LibItem) => void
  onRemove: (it: LibItem) => void
  onRestore: (it: LibItem) => void
  onPurge: (it: LibItem) => void
  onToggle: (id: string) => void
  dlcCount?: number
  dlcOpen?: boolean
  onToggleDlc?: () => void
}) {
  const hue = hueOf(item.appId)
  const title = item.name || `AppID ${item.appId}`

  return (
    <div
      className={'sv-card' + (item.installed ? '' : ' off')}
      onClick={() => onOpen(item)}
      style={selected ? { borderColor: 'rgba(92,179,255,.7)', boxShadow: '0 0 0 1px rgba(92,179,255,.35)' } : undefined}
    >
      <div
        className="sv-cover"
        style={{ background: `linear-gradient(140deg, hsl(${hue} 42% 24%), hsl(${(hue + 36) % 360} 38% 13%))` }}
      >
        <CoverImage appId={item.appId} name={title} alt={title} mirror={mirror} />
        <div className="sv-cover-shade" />
        <div className="sv-badges">
          {item.isDlc ? <span className="sv-badge">DLC</span> : null}
          {item.manifestCount > 0 ? (
            <span className="sv-badge ok">清单 {item.manifestCount}</span>
          ) : (
            <span className="sv-badge warn">未绑清单</span>
          )}
          <span className="sv-badge">{item.keyCount > 0 ? `密钥 ${item.keyCount}` : '无密钥'}</span>
          {!item.installed && <span className="sv-badge off">已移除</span>}
        </div>
      </div>

      <div className="sv-card-body">
        <div className="sv-card-title" title={title}>
          {title}
        </div>
        <div className="sv-card-meta">
          <span>{item.appId}</span>
          <span>·</span>
          <span>{item.depotCount} depot</span>
          {item.installed ? (
            <>
              <span>·</span>
              <span>{formatBytes(item.sizeBytes)}</span>
            </>
          ) : null}
        </div>
      </div>

      {dlcCount > 0 ? (
        <div
          className="sv-dlc-bar"
          onClick={(e) => {
            e.stopPropagation()
            onToggleDlc && onToggleDlc()
          }}
          title="展开这个游戏的 DLC"
        >
          <span className={'sv-dlc-bar-arrow' + (dlcOpen ? ' open' : '')}>▶</span>
          <span>DLC</span>
          <span className="sv-dlc-bar-count">×{dlcCount}</span>
          <span style={{ marginLeft: 'auto' }}>{dlcOpen ? '收起' : '展开'}</span>
        </div>
      ) : null}

      <div className="sv-card-actions" onClick={(e) => e.stopPropagation()}>
        <Tooltip title="选择">
          <div
            className="sv-icon-btn"
            onClick={() => onToggle(item.appId)}
            style={selected ? { background: 'rgba(92,179,255,.34)', color: '#fff' } : undefined}
          >
            ✓
          </div>
        </Tooltip>
        <Tooltip title="详情">
          <div className="sv-icon-btn" onClick={() => onOpen(item)}>
            <EditOutlined />
          </div>
        </Tooltip>
        {item.installed ? (
          <Tooltip title="删除 lua">
            <div className="sv-icon-btn danger" onClick={() => onRemove(item)}>
              <DeleteOutlined />
            </div>
          </Tooltip>
        ) : (
          <>
            <Tooltip title="重新写入">
              <div className="sv-icon-btn" onClick={() => onRestore(item)}>
                <UndoOutlined />
              </div>
            </Tooltip>
            <Tooltip title="彻底删除（连同库记录）">
              <div className="sv-icon-btn danger" onClick={() => onPurge(item)}>
                <DeleteOutlined />
              </div>
            </Tooltip>
          </>
        )}
      </div>
    </div>
  )
}

export default function LibraryPage() {
  const { message, modal } = AntApp.useApp()
  const items = useAppStore((s) => s.items)
  const env = useAppStore((s) => s.env)
  const settings = useAppStore((s) => s.settings)
  const busy = useAppStore((s) => s.busy)
  const keyword = useAppStore((s) => s.keyword)
  const filter = useAppStore((s) => s.filter)
  const selected = useAppStore((s) => s.selected)
  const setKeyword = useAppStore((s) => s.setKeyword)
  const setFilter = useAppStore((s) => s.setFilter)
  const toggleSelect = useAppStore((s) => s.toggleSelect)
  const setSelected = useAppStore((s) => s.setSelected)
  const loadItems = useAppStore((s) => s.loadItems)
  const sync = useAppStore((s) => s.sync)
  const openAdd = useAppStore((s) => s.openAdd)
  const openDetail = useAppStore((s) => s.openDetail)
  const [dragging, setDragging] = useState(false)
  /** 正在入库/移除中的 DLC（按 appId 记，用于勾选框禁用） */
  const [dlcBusy, setDlcBusy] = useState<Set<string>>(new Set())
  /** 展开了 DLC 列表的本体游戏 AppID */
  const [openDlc, setOpenDlc] = useState<Record<string, boolean>>({})

  const mirror = settings?.coverMirror || env?.settings.coverMirror || ''
  const installedCount = items.filter((i) => i.installed).length
  const manifestCount = items.filter((i) => i.manifestCount > 0).length

  /** 单个条目是否命中当前筛选与关键词 */
  const matchItem = (it: LibItem, kw: string) => {
    if (filter === 'installed' && !it.installed) return false
    if (filter === 'removed' && it.installed) return false
    if (!kw) return true
    return (
      it.appId.includes(kw) ||
      (it.name || '').toLowerCase().includes(kw) ||
      (it.note || '').toLowerCase().includes(kw)
    )
  }

  /**
   * DLC 归组：DLC 不再单独占主页卡片位，而是挂到本体游戏下面。
   *
   * 规则：
   *   · 有 parentAppId 且父条目仍在库里 → 归到父下面
   *   · 父条目不在库里（孤儿 DLC）→ 提升为顶级条目，避免内容凭空消失
   *   · 搜索命中 DLC 但没命中本体 → 该 DLC 独立显示（不会因为藏在父下面就搜不到）
   *   · 筛选（已安装 / 已移除）仍然逐条目判断，不会因为归组而丢失条目
   */
  const groups = useMemo(() => {
    const kw = keyword.trim().toLowerCase()
    const idSet = new Set(items.map((i) => i.appId))

    // DLC 按父分组
    const childrenOf = new Map<string, LibItem[]>()
    for (const it of items) {
      if (it.isDlc && it.parentAppId && idSet.has(it.parentAppId)) {
        const arr = childrenOf.get(it.parentAppId) || []
        arr.push(it)
        childrenOf.set(it.parentAppId, arr)
      }
    }

    const out: { root: LibItem; dlcs: LibItem[]; autoOpen: boolean }[] = []
    for (const it of items) {
      const isChild = it.isDlc && it.parentAppId && idSet.has(it.parentAppId)
      if (isChild) continue

      const kids = childrenOf.get(it.appId) || []
      const rootHit = matchItem(it, kw)
      const hitKids = kids.filter((k) => matchItem(k, kw))

      if (!rootHit) {
        // 本体没命中，但命中的 DLC 独立展示，避免搜索不到
        for (const k of hitKids) out.push({ root: k, dlcs: [], autoOpen: false })
        continue
      }
      out.push({
        root: it,
        dlcs: hitKids,
        autoOpen: !!kw && hitKids.length > 0 && !matchItem(it, kw),
      })
    }
    return out
  }, [items, keyword, filter])

  const list = groups.map((g) => g.root)
  const dlcTotal = items.filter((i) => i.isDlc && i.parentAppId).length

  const toggleDlc = (appId: string) =>
    setOpenDlc((old) => ({ ...old, [appId]: !old[appId] }))

  const doSync = async () => {
    try {
      const warnings = await sync()
      if (warnings.length) message.warning(warnings.slice(0, 3).join('；'))
      else message.success('已同步 config/lua 目录')
    } catch (e: any) {
      message.error(e?.message || '同步失败')
    }
  }

  const doImport = async () => {
    try {
      const r = await api.library.pickAndImport()
      if (!r || !r.results.length) return
      const ok = r.results.filter((x) => x.ok).length
      const bad = r.results.filter((x) => !x.ok)
      await loadItems()
      await useAppStore.getState().refreshEnv()
      if (ok) message.success(`成功导入 ${ok} 个入库脚本`)
      if (bad.length) message.warning(`${bad.length} 个失败：${bad.slice(0, 2).map((x) => `${x.file} ${x.error || ''}`).join('；')}`)
    } catch (e: any) {
      message.error(e?.message || '导入失败')
    }
  }

  const removeItem = (item: LibItem, opts?: { withDlcs?: boolean }) => {
    let purge = false
    // 取消本体入库时，连带把它下面的 DLC 一起移除（DLC 依附于本体，
    // 本体没了 DLC 的 lua 留着也没意义，还会在库里留一堆孤儿条目）。
    const linkedDlcs =
      opts && opts.withDlcs
        ? items.filter((x) => x.isDlc && String(x.parentAppId || '') === String(item.appId))
        : []
    modal.confirm({
      title: `从库中移除「${item.name || 'AppID ' + item.appId}」？`,
      content: (
        <div>
          <div>将删除 {item.fileName || item.appId + '.lua'}。</div>
          {linkedDlcs.length ? (
            <div style={{ marginTop: 6, color: 'var(--warn, #d9a441)' }}>
              同时会移除它下面的 {linkedDlcs.length} 个 DLC：
              {linkedDlcs
                .slice(0, 3)
                .map((d) => d.name || d.appId)
                .join('、')}
              {linkedDlcs.length > 3 ? ' 等' : ''}
            </div>
          ) : null}
          <Checkbox
            style={{ marginTop: 8 }}
            onChange={(e) => {
              purge = e.target.checked
            }}
          >
            同时从库记录中彻底删除（条目不再出现在列表里）
          </Checkbox>
        </div>
      ),
      okText: '移除',
      okButtonProps: { danger: true },
      cancelText: '取消',
      onOk: async () => {
        try {
          await api.library.remove(item.appId, purge)
          for (const d of linkedDlcs) {
            try {
              await api.library.remove(d.appId, purge)
            } catch (_) {
              /* 单个 DLC 删不掉不影响本体移除 */
            }
          }
          await loadItems()
          await useAppStore.getState().refreshEnv()
          const extra = linkedDlcs.length ? `，连带移除 ${linkedDlcs.length} 个 DLC` : ''
          message.success(purge ? `已彻底删除${extra}` : `已移除${extra}，Steam 会自动热重载`)
        } catch (e: any) {
          message.error(e?.message || '删除失败')
        }
      },
    })
  }

  /** 彻底删除某条（连同库记录一起清掉） */
  const purgeItem = (item: LibItem) => {
    modal.confirm({
      title: `彻底删除「${item.name || 'AppID ' + item.appId}」？`,
      content: '会删除 lua 文件与库记录，该条目将不再出现在列表中。',
      okText: '彻底删除',
      okButtonProps: { danger: true },
      cancelText: '取消',
      onOk: async () => {
        try {
          await api.library.remove(item.appId, true)
          await loadItems()
          await useAppStore.getState().refreshEnv()
          message.success('已彻底删除')
        } catch (e: any) {
          message.error(e?.message || '删除失败')
        }
      },
    })
  }

  /** 清理所有「已移除」条目的库记录 */
  const purgeRemoved = () => {
    const removed = items.filter((i) => !i.installed)
    if (!removed.length) {
      message.info('没有已移除的条目')
      return
    }
    modal.confirm({
      title: `清理 ${removed.length} 个已移除条目的库记录？`,
      content: '这些条目的 lua 文件已经不在了，这里只是把列表里的残留记录清掉。',
      okText: '全部清理',
      okButtonProps: { danger: true },
      cancelText: '取消',
      onOk: async () => {
        for (const it of removed) {
          try {
            await api.library.remove(it.appId, true)
          } catch (_) {}
        }
        await loadItems()
        await useAppStore.getState().refreshEnv()
        message.success(`已清理 ${removed.length} 条记录`)
      },
    })
  }

  const restoreItem = async (item: LibItem) => {
    try {
      await api.library.save(item.entry)
      await loadItems()
      await useAppStore.getState().refreshEnv()
      message.success('已重新写入 lua')
    } catch (e: any) {
      message.error(e?.message || '写入失败')
    }
  }

  /**
   * 勾选/取消某个 DLC 的入库状态。
   * 勾上 → 用本体作基准调 dlc.install（DLC 的 depot 归本体，必须带 parentAppId）；
   * 取消 → 删掉这个 DLC 自己的 lua。
   */
  const toggleDlcInstalled = async (rootAppId: string, dlc: LibItem, next: boolean) => {
    if (dlcBusy.has(dlc.appId)) return
    setDlcBusy((s) => new Set(s).add(dlc.appId))
    try {
      if (next) {
        const r = await api.dlc.install(rootAppId, [dlc.appId])
        if (r?.done?.length) {
          message.success(`已入库 DLC「${dlc.name || dlc.appId}」`)
        } else {
          const why = r?.failed?.[0]?.error || '未能生成脚本'
          message.warning(`DLC 入库失败：${why}`)
        }
      } else {
        await api.library.remove(dlc.appId)
        message.success(`已移除 DLC「${dlc.name || dlc.appId}」`)
      }
      await loadItems()
      await useAppStore.getState().refreshEnv()
    } catch (e: any) {
      message.error(e?.message || (next ? 'DLC 入库失败' : 'DLC 移除失败'))
    } finally {
      setDlcBusy((s) => {
        const n = new Set(s)
        n.delete(dlc.appId)
        return n
      })
    }
  }

  const batchRemove = () => {
    if (!selected.length) return
    let purge = false
    // 选中的本体，其连带 DLC 也一并移除
    const selectedSet = new Set(selected.map(String))
    const linkedDlcs = items.filter(
      (x) => x.isDlc && String(x.parentAppId || '') !== '' && selectedSet.has(String(x.parentAppId))
    )
    const extraCount = linkedDlcs.filter((d) => !selectedSet.has(String(d.appId))).length
    modal.confirm({
      title: `批量移除 ${selected.length} 个条目？`,
      content: (
        <div>
          <div>只删除对应的 lua 文件，索引记录保留（可在卡片上「重新写入」恢复）。</div>
          {extraCount ? (
            <div style={{ marginTop: 6, color: 'var(--warn, #d9a441)' }}>
              其中包含本体条目，会连带移除 {extraCount} 个 DLC。
            </div>
          ) : null}
          <Checkbox
            style={{ marginTop: 8 }}
            onChange={(e) => {
              purge = e.target.checked
            }}
          >
            同时彻底删除库记录（条目不再出现在列表里）
          </Checkbox>
        </div>
      ),
      okText: '全部删除',
      okButtonProps: { danger: true },
      cancelText: '取消',
      onOk: async () => {
        for (const id of selected) {
          try {
            await api.library.remove(id, purge)
          } catch (_) {}
        }
        for (const d of linkedDlcs) {
          if (selectedSet.has(String(d.appId))) continue
          try {
            await api.library.remove(d.appId, purge)
          } catch (_) {}
        }
        setSelected([])
        await loadItems()
        await useAppStore.getState().refreshEnv()
        const extra = extraCount ? `，连带移除 ${extraCount} 个 DLC` : ''
        message.success(purge ? `已批量彻底删除${extra}` : `已批量移除${extra}`)
      },
    })
  }

  const onDrop = async (e: React.DragEvent) => {
    e.preventDefault()
    setDragging(false)
    if (!isElectron) {
      message.warning('浏览器预览模式不支持拖拽，请在桌面端使用')
      return
    }
    const files = Array.from(e.dataTransfer.files || [])
    const paths = files.map((f) => api.files.pathFor(f)).filter(Boolean)
    if (!paths.length) {
      message.warning('未能读取文件路径，请改用「导入」按钮')
      return
    }
    try {
      const r = await api.library.importFiles(paths)
      const ok = r.results.filter((x) => x.ok).length
      await loadItems()
      await useAppStore.getState().refreshEnv()
      message.success(`导入完成：成功 ${ok} / ${r.results.length}`)
    } catch (err: any) {
      message.error(err?.message || '导入失败')
    }
  }

  return (
    <div
      onDragOver={(e) => {
        e.preventDefault()
        setDragging(true)
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target) setDragging(false)
      }}
      onDrop={onDrop}
    >
      <div className="page-head">
        <div>
          <h1 className="page-title">
            游戏库
            <span className="sv-badge" style={{ fontSize: 11 }}>
              {installedCount} / {items.length}
            </span>
          </h1>
          <div className="page-sub">
            <span>{env?.luaDir || '未定位 Steam 目录'}</span>
            <span>·</span>
            <span>已绑定清单 {manifestCount} 个</span>
            {dlcTotal > 0 ? (
              <>
                <span>·</span>
                <span>DLC 已收纳 {dlcTotal} 个</span>
              </>
            ) : null}
            <span>·</span>
            <span>内核 {env?.installed ? env.version || '已安装' : '未安装'}</span>
          </div>
        </div>
        <div className="page-actions">
          <Button icon={<UploadOutlined />} onClick={doImport}>
            导入文件
          </Button>
          <Button icon={<SyncOutlined />} loading={busy} onClick={doSync}>
            同步
          </Button>
          <Button type="primary" icon={<PlusOutlined />} onClick={() => openAdd()}>
            入库
          </Button>
        </div>
      </div>

      <div className="sv-toolbar">
        <div className="grow">
          <Input
            allowClear
            placeholder="搜索游戏名 / AppID / 备注"
            value={keyword}
            onChange={(e) => setKeyword(e.target.value)}
            prefix={<span style={{ color: 'var(--muted)' }}>⌕</span>}
          />
        </div>
        <Segmented
          value={filter}
          onChange={(v) => setFilter(v as any)}
          options={[
            { label: `全部 ${list.length}`, value: 'all' },
            { label: `已入库 ${installedCount}`, value: 'installed' },
            { label: `已移除 ${items.length - installedCount}`, value: 'removed' },
          ]}
        />
        <Tooltip title="重新扫描 config/lua">
          <Button icon={<ReloadOutlined />} onClick={doSync} />
        </Tooltip>
        {items.length - installedCount > 0 && (
          <Tooltip title="把已移除条目的库记录一并清掉，列表里就不再显示">
            <Button icon={<DeleteOutlined />} onClick={purgeRemoved}>
              清理已移除（{items.length - installedCount}）
            </Button>
          </Tooltip>
        )}
      </div>

      {selected.length > 0 && (
        <div
          className="sv-panel"
          style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '9px 14px', marginBottom: 14 }}
        >
          <span style={{ fontSize: 12.5 }}>已选择 {selected.length} 项</span>
          <Button size="small" type="text" onClick={() => setSelected([])}>
            取消选择
          </Button>
          <div style={{ flex: 1 }} />
          <Button size="small" danger icon={<DeleteOutlined />} onClick={batchRemove}>
            批量移除
          </Button>
        </div>
      )}

      {list.length === 0 ? (
        <div className="sv-empty">
          <Empty
            image={Empty.PRESENTED_IMAGE_SIMPLE}
            description={
              items.length === 0
                ? '库里还没有任何条目，点右上角「入库」或直接拖入 .lua / .zip 文件'
                : '没有匹配的条目'
            }
          />
        </div>
      ) : (
        <div className="sv-grid">
          {groups.map((g) => {
            const expanded = openDlc[g.root.appId] ?? g.autoOpen
            return (
              <div className={'sv-group' + (expanded && g.dlcs.length ? ' open' : '')} key={g.root.appId}>
                <GameCard
                  item={g.root}
                  mirror={mirror}
                  selected={selected.includes(g.root.appId)}
                  onOpen={(it) => openDetail(it.appId)}
                  onRemove={(it) => removeItem(it, { withDlcs: true })}
                  onRestore={restoreItem}
                  onPurge={purgeItem}
                  onToggle={toggleSelect}
                  dlcCount={g.dlcs.length}
                  dlcOpen={expanded}
                  onToggleDlc={() => toggleDlc(g.root.appId)}
                />
                {g.dlcs.length > 0 && expanded ? (
                  <div className="sv-dlc-list">
                    {g.dlcs.map((d) => (
                      <DlcRow
                        key={d.appId}
                        item={d}
                        busy={dlcBusy.has(d.appId)}
                        onOpen={(it) => openDetail(it.appId)}
                        onToggle={(it, next) => toggleDlcInstalled(g.root.appId, it, next)}
                      />
                    ))}
                  </div>
                ) : null}
              </div>
            )
          })}
        </div>
      )}

      {dragging && (
        <div className="sv-drop">
          <div className="sv-drop-inner">
            <InboxOutlined style={{ fontSize: 42, color: '#5cb3ff' }} />
            <div style={{ marginTop: 12, fontSize: 15, fontWeight: 600 }}>松手即可导入</div>
            <div style={{ marginTop: 6, color: '#8ea0b3', fontSize: 12 }}>
              支持 .lua / .st / .zip（压缩包会自动解出所有入库脚本）
            </div>
          </div>
        </div>
      )}

      <div className="sv-hint" style={{ marginTop: 18 }}>
        提示：条目来自 {env?.luaDir || '<Steam>/config/lua'}，删除只影响本地 Lua 文件；Steam 运行中修改会自动热重载。
      </div>
    </div>
  )
}
