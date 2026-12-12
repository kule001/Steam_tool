import { useEffect, useState } from 'react'
import { App as AntApp, Alert, Button, Drawer, Input, InputNumber, Space, Tabs, Tag } from 'antd'
import { CopyOutlined, DeleteOutlined, FolderOpenOutlined, PlusOutlined, SaveOutlined } from '@ant-design/icons'
import { useAppStore } from '../store/appStore'
import { api } from '../lib/bridge'
import { coverUrl, formatBytes, formatDateTime, hueOf } from '../lib/format'
import type { LibItem } from '../types'
import type { Depot, Entry } from '../types'

export default function EntryDrawer() {
  const { message, modal } = AntApp.useApp()
  const detailId = useAppStore((s) => s.detailId)
  const closeDetail = useAppStore((s) => s.closeDetail)
  const items = useAppStore((s) => s.items)
  const loadItems = useAppStore((s) => s.loadItems)
  const refreshEnv = useAppStore((s) => s.refreshEnv)
  const settings = useAppStore((s) => s.settings)

  const item = items.find((i) => i.appId === detailId) || null

  const [entry, setEntry] = useState<Entry | null>(null)
  const [preview, setPreview] = useState('')
  const [check, setCheck] = useState<{ errors: string[]; warnings: string[] }>({ errors: [], warnings: [] })
  const [note, setNote] = useState('')
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    if (!item) {
      setEntry(null)
      return
    }
    setEntry(JSON.parse(JSON.stringify(item.entry)))
    setNote(item.note || '')
  }, [item?.appId, item?.updatedAt])

  useEffect(() => {
    if (!entry) return undefined
    let alive = true
    const timer = setTimeout(async () => {
      try {
        const r = await api.lua.preview(entry)
        if (alive) {
          setPreview(r.text)
          setCheck(r.check)
        }
      } catch (_) {}
    }, 300)
    return () => {
      alive = false
      clearTimeout(timer)
    }
  }, [entry])

  if (!item || !entry) {
    return <Drawer open={false} onClose={closeDetail} />
  }

  const mirror = settings?.coverMirror || ''
  const url = coverUrl(item.appId, mirror)
  const hue = hueOf(item.appId)

  const setDepot = (index: number, patch: Partial<Depot>) => {
    setEntry((prev) => {
      if (!prev) return prev
      const depots = prev.depots.slice()
      depots[index] = { ...depots[index], ...patch }
      return { ...prev, depots }
    })
  }

  const save = async () => {
    if (!entry) return
    setSaving(true)
    try {
      await api.library.save(entry)
      if (note !== (item.note || '')) {
        await api.library.update(item.appId, { note })
      }
      await loadItems()
      await refreshEnv()
      message.success('已保存，Steam 会自动热重载')
    } catch (e: any) {
      message.error(e?.message || '保存失败')
    } finally {
      setSaving(false)
    }
  }

  const remove = async () => {
    // 取消本体入库时连带移除它下面的 DLC（DLC 依附本体，本体没了留着也没意义）
    let linked: LibItem[] = []
    try {
      const r = await api.library.list()
      linked = (r.items || []).filter(
        (x) => x.isDlc && String(x.parentAppId || '') === String(item.appId)
      )
    } catch (_) {}

    modal.confirm({
      title: `删除「${item.name || 'AppID ' + item.appId}」的 lua？`,
      content: (
        <div>
          <div>文件 {item.fileName || item.appId + '.lua'} 将被删除，索引保留可恢复。</div>
          {linked.length ? (
            <div style={{ marginTop: 6, color: 'var(--warn, #d9a441)' }}>
              同时会移除它下面的 {linked.length} 个 DLC：
              {linked
                .slice(0, 3)
                .map((d) => d.name || d.appId)
                .join('、')}
              {linked.length > 3 ? ' 等' : ''}
            </div>
          ) : null}
        </div>
      ),
      okText: '删除',
      okButtonProps: { danger: true },
      cancelText: '取消',
      onOk: async () => {
        try {
          await api.library.remove(item.appId, false)
          for (const d of linked) {
            try {
              await api.library.remove(d.appId, false)
            } catch (_) {}
          }
          await loadItems()
          await refreshEnv()
          closeDetail()
          message.success(linked.length ? `已删除，连带移除 ${linked.length} 个 DLC` : '已删除')
        } catch (e: any) {
          message.error(e?.message || '删除失败')
        }
      },
    })
  }

  const copyLua = async () => {
    try {
      const r = await api.lua.preview(entry)
      await navigator.clipboard.writeText(r.text)
      message.success('Lua 内容已复制到剪贴板')
    } catch (e: any) {
      message.error('复制失败：' + (e?.message || ''))
    }
  }

  return (
    <Drawer
      open
      onClose={closeDetail}
      width={780}
      title={
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <div
            style={{
              width: 74,
              height: 35,
              borderRadius: 6,
              overflow: 'hidden',
              background: `linear-gradient(140deg, hsl(${hue} 42% 26%), hsl(${(hue + 36) % 360} 38% 14%))`,
              display: 'grid',
              placeItems: 'center',
              flex: '0 0 74px',
            }}
          >
            {url ? (
              <img src={url} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} referrerPolicy="no-referrer" />
            ) : (
              <span className="sv-mono" style={{ fontSize: 10, color: 'rgba(255,255,255,.7)' }}>
                {item.appId}
              </span>
            )}
          </div>
          <div style={{ minWidth: 0 }}>
            <div style={{ fontSize: 14, fontWeight: 600, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
              {item.name || `AppID ${item.appId}`}
            </div>
            <div className="sv-hint">
              AppID {item.appId} · {item.installed ? '已入库' : '已移除'}
            </div>
          </div>
        </div>
      }
      footer={
        <div style={{ display: 'flex', gap: 8, justifyContent: 'space-between' }}>
          <Space>
            <Button danger icon={<DeleteOutlined />} onClick={remove} disabled={!item.installed}>
              删除文件
            </Button>
            <Button icon={<FolderOpenOutlined />} disabled={!item.filePath} onClick={() => api.shell.reveal(item.filePath)}>
              打开位置
            </Button>
          </Space>
          <Space>
            <Button icon={<CopyOutlined />} onClick={copyLua}>
              复制 Lua
            </Button>
            <Button type="primary" icon={<SaveOutlined />} loading={saving} onClick={save}>
              保存
            </Button>
          </Space>
        </div>
      }
    >
      <Tabs
        items={[
          {
            key: 'overview',
            label: '概览',
            children: (
              <div>
                <div style={{ display: 'flex', gap: 10, marginBottom: 14, flexWrap: 'wrap' }}>
                  <Tag color={item.manifestCount ? 'green' : 'orange'}>
                    {item.manifestCount ? `已绑定 ${item.manifestCount} 个清单` : '未绑定清单'}
                  </Tag>
                  <Tag color={item.keyCount ? 'blue' : 'red'}>{item.keyCount} 个 depot 密钥</Tag>
                  <Tag>{item.depotCount} 个 depot</Tag>
                  {item.tokenCount > 0 && <Tag color="purple">{item.tokenCount} 个令牌</Tag>}
                  {item.hasTicket && <Tag color="gold">含票据</Tag>}
                </div>

                <dl className="sv-kv" style={{ marginBottom: 14 }}>
                  <dt>文件名</dt>
                  <dd className="sv-mono">{item.fileName || '—'}</dd>
                  <dt>完整路径</dt>
                  <dd className="sv-mono">{item.filePath || '—'}</dd>
                  <dt>文件大小</dt>
                  <dd>{item.sizeBytes ? formatBytes(item.sizeBytes) : '—'}</dd>
                  <dt>更新时间</dt>
                  <dd>{formatDateTime(item.updatedAt)}</dd>
                  <dt>来源</dt>
                  <dd>{item.source === 'import' ? '文件导入' : item.source === 'local' ? '本地扫描' : 'SteamVault 写入'}</dd>
                </dl>

                <div className="sv-hint" style={{ marginBottom: 6 }}>名称（本地显示用，可随时改）</div>
                <Input
                  value={entry.name}
                  onChange={(e) => setEntry({ ...entry, name: e.target.value })}
                  placeholder={item.name || '未命名'}
                />

                {check.warnings.length > 0 && (
                  <Alert
                    style={{ marginTop: 14 }}
                    type="warning"
                    showIcon
                    message="提示"
                    description={
                      <ul style={{ margin: 0, paddingLeft: 16, fontSize: 12 }}>
                        {check.warnings.map((w, i) => (
                          <li key={i}>{w}</li>
                        ))}
                      </ul>
                    }
                  />
                )}
                {check.errors.length > 0 && (
                  <Alert
                    style={{ marginTop: 10 }}
                    type="error"
                    showIcon
                    message="存在问题，保存会被拒绝"
                    description={
                      <ul style={{ margin: 0, paddingLeft: 16, fontSize: 12 }}>
                        {check.errors.map((w, i) => (
                          <li key={i}>{w}</li>
                        ))}
                      </ul>
                    }
                  />
                )}
              </div>
            ),
          },
          {
            key: 'depots',
            label: `Depot (${entry.depots.length})`,
            children: (
              <div>
                <div className="sv-hint" style={{ marginBottom: 10 }}>
                  密钥必须是 64 位十六进制；清单 GID 是纯数字。保存后会重新生成整个 lua 文件（原注释会丢失）。
                </div>
                <div className="depot-head">
                  <span>Depot ID</span>
                  <span>depot key</span>
                  <span>清单 GID</span>
                  <span>mode</span>
                  <span />
                </div>
                {entry.depots.map((d, i) => (
                  <div className="depot-row" key={i}>
                    <Input
                      value={d.id}
                      onChange={(e) => setDepot(i, { id: e.target.value.replace(/[^\d]/g, '') })}
                      className="sv-mono"
                      size="small"
                    />
                    <Input
                      value={d.key}
                      onChange={(e) => setDepot(i, { key: e.target.value.trim() })}
                      placeholder="可空"
                      className="sv-mono"
                      size="small"
                    />
                    <Input
                      value={d.manifestGid}
                      onChange={(e) => setDepot(i, { manifestGid: e.target.value.replace(/[^\d]/g, '') })}
                      placeholder="可空"
                      className="sv-mono"
                      size="small"
                    />
                    <InputNumber
                      value={d.mode}
                      min={0}
                      max={1}
                      size="small"
                      style={{ width: '100%' }}
                      onChange={(v) => setDepot(i, { mode: Number(v) || 0 })}
                    />
                    <Button
                      size="small"
                      type="text"
                      danger
                      icon={<DeleteOutlined />}
                      onClick={() =>
                        setEntry((prev) =>
                          prev ? { ...prev, depots: prev.depots.filter((_, idx) => idx !== i) } : prev
                        )
                      }
                    />
                  </div>
                ))}
                <Button
                  size="small"
                  icon={<PlusOutlined />}
                  style={{ marginTop: 4 }}
                  onClick={() =>
                    setEntry((prev) =>
                      prev
                        ? { ...prev, depots: [...prev.depots, { id: '', key: '', manifestGid: '', mode: 0 }] }
                        : prev
                    )
                  }
                >
                  添加 Depot
                </Button>
              </div>
            ),
          },
          {
            key: 'lua',
            label: 'Lua 预览',
            children: <pre className="sv-code">{preview || '—'}</pre>,
          },
          {
            key: 'note',
            label: '备注',
            children: (
              <div>
                <div className="sv-hint" style={{ marginBottom: 8 }}>仅保存在本地索引，不写入 lua。</div>
                <Input.TextArea rows={6} value={note} onChange={(e) => setNote(e.target.value)} placeholder="例如：DLC 已补全 / 清单版本 2026-10" />
              </div>
            ),
          },
        ]}
      />
    </Drawer>
  )
}
