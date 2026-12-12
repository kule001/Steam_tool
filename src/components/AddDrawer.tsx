import { useEffect, useMemo, useState } from 'react'
import {
  App as AntApp,
  Alert,
  Button,
  Checkbox,
  Drawer,
  Input,
  InputNumber,
  Select,
  Space,
  Tabs,
  Tag,
} from 'antd'
import { DeleteOutlined, PlusOutlined, SearchOutlined, ThunderboltOutlined, UploadOutlined } from '@ant-design/icons'
import { useAppStore } from '../store/appStore'
import DlcPickerModal, { type DlcPickerData } from './DlcPickerModal'
import { api } from '../lib/bridge'
import { installApp, reportOutcome } from '../lib/install'
import type { Depot, Entry, ParsedLua, SearchHit } from '../types'

const { TextArea } = Input

function parseIds(text: string): string[] {
  return Array.from(
    new Set(
      String(text)
        .split(/[\s,;，；]+/)
        .map((s) => s.trim())
        .filter((s) => /^\d{1,20}$/.test(s))
    )
  )
}

function emptyEntry(appId = ''): Entry {
  return {
    appId,
    name: '',
    depots: appId ? [{ id: appId, key: '', manifestGid: '', mode: 0 }] : [],
    tokens: [],
    tickets: [],
    stats: [],
    source: 'steamvault',
  }
}

export default function AddDrawer() {
  const { message, modal } = AntApp.useApp()
  const open = useAppStore((s) => s.addOpen)
  const seed = useAppStore((s) => s.addSeed)
  const closeAdd = useAppStore((s) => s.closeAdd)
  const loadItems = useAppStore((s) => s.loadItems)
  const refreshEnv = useAppStore((s) => s.refreshEnv)
  const settings = useAppStore((s) => s.settings)

  const [tab, setTab] = useState('quick')
  const [idsText, setIdsText] = useState('')
  const [autoName, setAutoName] = useState(true)
  const [useOnline, setUseOnline] = useState(false)
  const [rawText, setRawText] = useState('')
  const [parsed, setParsed] = useState<ParsedLua | null>(null)
  const [entry, setEntry] = useState<Entry>(emptyEntry())
  const [preview, setPreview] = useState('')
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    if (!open) return
    setIdsText(seed || '')
    setTab('quick')
    setParsed(null)
    setRawText('')
    setEntry(emptyEntry(seed || ''))
    setPreview('')
  }, [open, seed])

  // 手动构建模式：实时生成预览
  useEffect(() => {
    let alive = true
    const timer = setTimeout(async () => {
      try {
        const r = await api.lua.preview(entry)
        if (alive) setPreview(r.text)
      } catch (_) {}
    }, 260)
    return () => {
      alive = false
      clearTimeout(timer)
    }
  }, [entry])

  const onlineReady = (settings?.luaTemplates || []).filter(Boolean).length > 0
  const zipReady = (settings?.zipTemplates || []).filter(Boolean).length > 0
  const [q, setQ] = useState('')
  const [hits, setHits] = useState<SearchHit[]>([])
  const [searching, setSearching] = useState(false)
  const [adding, setAdding] = useState('')
  const [withDlc, setWithDlc] = useState(false)
  const [dlcPick, setDlcPick] = useState<{ data: DlcPickerData | null; loading: boolean } | null>(null)

  // 名称搜索（防抖）
  useEffect(() => {
    if (tab !== 'search') return
    const term = q.trim()
    if (!term) {
      setHits([])
      return
    }
    const timer = setTimeout(async () => {
      setSearching(true)
      try {
        setHits(await api.search.apps(term, 30))
      } catch (e: any) {
        message.error(e?.message || '搜索失败')
      } finally {
        setSearching(false)
      }
    }, 350)
    return () => clearTimeout(timer)
  }, [q, tab])

  /** 一键入库：抓脚本 → 写入库（可选连同 DLC 一起入库） */
  const quickInstall = async (appId: string, includeDlc = false) => {
    setAdding(appId)
    try {
      // 共用逻辑：内部已处理 DLC 转主游戏、最小脚本、清单刷新
      const outcome = await installApp(appId, includeDlc)
      reportOutcome(outcome, message)
    } finally {
      setAdding('')
    }
  }

  /** 记中文别名，之后就能用中文名搜到 */
  const aliasFor = (appId: string, currentName = '') => {
    let inputValue = currentName
    modal.confirm({
      title: `给 ${appId} 记一个中文名`,
      content: (
        <Input
          placeholder="例如：黑神话：悟空"
          defaultValue={currentName}
          onChange={(e) => {
            inputValue = e.target.value
          }}
        />
      ),
      okText: '保存',
      cancelText: '取消',
      onOk: async () => {
        try {
          await api.search.setAlias(appId, inputValue.trim())
          message.success('已记下，下次就能搜到')
          setHits(await api.search.apps(q.trim(), 30))
        } catch (e: any) {
          message.error(e?.message || '保存失败')
        }
      },
    })
  }

  const submitQuick = async () => {
    const ids = parseIds(idsText)
    if (!ids.length) {
      message.warning('请输入至少一个 AppID')
      return
    }
    // 单个 AppID 且没勾「全部 DLC」→ 先弹窗让用户挑要一并入库哪些 DLC
    if (!withDlc && ids.length === 1) {
      const one = ids[0]
      setDlcPick({ data: null, loading: true })
      try {
        const dl = await api.dlc.list(one)
        if (dl.dlcs?.length) {
          setDlcPick({
            data: { appId: dl.appId, name: dl.name, nameZh: dl.nameZh, dlcs: dl.dlcs },
            loading: false,
          })
          return
        }
      } catch (_) {
        // 查不到就照常入库本体
      }
      setDlcPick(null)
    }

    setSaving(true)
    let ok = 0
    const errors: string[] = []
    const noKeyIds: string[] = []
    const synthIds: string[] = []
    let dlcTotal = 0
    let dlcFailed = 0
    for (const id of ids) {
      try {
        if (useOnline) {
          try {
            const r = await api.online.fetchLua(id)
            await api.library.importText(r.text, `${id}.lua`)
            if (r.synthesized) synthIds.push(id)
            if (withDlc) {
              try {
                const d = await api.dlc.install(id)
                dlcTotal += d.done.length
                dlcFailed += d.failed.length
              } catch (e: any) {
                dlcFailed += 1
              }
            }
          } catch (onlineErr: any) {
            // 在线源都没有时，退回 ZIP 清单库（含 manifest 与 key.vdf）
            if (zipReady) {
              await api.online.installZip(id)
            } else if (/还没有收录|未收录|404/.test(String(onlineErr?.message || ''))) {
              // 源还没收录：先建条目，界面可见，等源更新后再补密钥
              const e = emptyEntry(id)
              await api.library.save(e)
              noKeyIds.push(id)
            } else {
              throw onlineErr
            }
          }
        } else {
          const e = emptyEntry(id)
          await api.library.save(e)
        }
        ok += 1
        if (autoName) {
          try {
            await api.meta.app(id)
          } catch (_) {}
        }
      } catch (e: any) {
        errors.push(`${id} → ${e?.message || '失败'}`)
      }
    }
    setSaving(false)
    await loadItems()
    await refreshEnv()
    if (ok) message.success(`已入库 ${ok} 个 AppID${dlcTotal ? `，另入库 ${dlcTotal} 个 DLC` : ''}`)
    if (synthIds.length) {
      message.warning(
        `${synthIds.join('、')} 未被清单源收录，已用 Steam 公开元数据 + depot 密钥库本地拼装（含 depot、清单 GID 与密钥）：脚本完整可用`,
        8
      )
    }
    if (noKeyIds.length) {
      message.warning(
        `${noKeyIds.join('、')} 还没被任何清单源收录，已先建成条目：库里能看到，但下载与解锁要等源更新后再补一次密钥`,
        6
      )
    }
    if (errors.length) message.warning(errors.slice(0, 3).join('；'))
    if (!errors.length) closeAdd()
  }

  /** 勾完 DLC：入本体 + 入选中的 DLC */
  const confirmDlcPick = async (dlcIds: string[]) => {
    const picked = dlcPick?.data
    setDlcPick(null)
    if (!picked) return
    setSaving(true)
    try {
      const r = await api.online.fetchLua(picked.appId)
      await api.library.importText(r.text, `${picked.appId}.lua`)
      if (dlcIds.length) {
        const d = await api.dlc.install(picked.appId, dlcIds)
        message.success(
          `${picked.appId} 已入库，另入库 ${d.done.length} 个 DLC${d.failed.length ? `（${d.failed.length} 个失败）` : ''}`,
          6
        )
      } else {
        message.success(`${picked.appId} 已入库`)
      }
      await useAppStore.getState().loadItems()
    } catch (e: any) {
      message.error(e?.message || '入库失败')
    } finally {
      setSaving(false)
    }
  }

  const parseRaw = async () => {
    if (!rawText.trim()) {
      message.warning('请先粘贴 Lua 内容')
      return
    }    try {
      const r = await api.lua.parseText(rawText, '')
      setParsed(r.parsed)
      if (!r.parsed.appId) message.warning('未识别到主 AppID，请检查脚本')
    } catch (e: any) {
      message.error(e?.message || '解析失败')
    }
  }

  const submitRaw = async () => {
    if (!rawText.trim()) return
    setSaving(true)
    try {
      const p = parsed || (await api.lua.parseText(rawText, '')).parsed
      if (!p.appId) throw new Error('未识别到主 AppID，无法确定文件名')
      await api.library.importText(rawText, `${p.appId}.lua`)
      await loadItems()
      await refreshEnv()
      message.success(`已导入 AppID ${p.appId}`)
      closeAdd()
    } catch (e: any) {
      message.error(e?.message || '导入失败')
    } finally {
      setSaving(false)
    }
  }

  const submitManual = async () => {
    setSaving(true)
    try {
      await api.library.save(entry)
      await loadItems()
      await refreshEnv()
      message.success('已写入 lua')
      closeAdd()
    } catch (e: any) {
      message.error(e?.message || '保存失败')
    } finally {
      setSaving(false)
    }
  }

  const importFiles = async () => {
    try {
      const r = await api.library.pickAndImport()
      if (!r?.results?.length) return
      const ok = r.results.filter((x) => x.ok).length
      await loadItems()
      await refreshEnv()
      message.success(`导入 ${ok} / ${r.results.length} 个脚本`)
      if (ok === r.results.length) closeAdd()
    } catch (e: any) {
      message.error(e?.message || '导入失败')
    }
  }

  const depotRows = useMemo(() => entry.depots, [entry.depots])

  const setDepot = (index: number, patch: Partial<Depot>) => {
    setEntry((prev) => {
      const depots = prev.depots.slice()
      depots[index] = { ...depots[index], ...patch }
      return { ...prev, depots }
    })
  }

  return (
    <>
    <Drawer
      title="入库"
      open={open}
      onClose={closeAdd}
      width={760}
      destroyOnClose
      footer={
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
          <Button onClick={closeAdd}>取消</Button>
          {tab === 'quick' && (
            <Button type="primary" loading={saving} onClick={submitQuick}>
              写入 {parseIds(idsText).length || ''} 个 AppID
            </Button>
          )}
          {tab === 'raw' && (
            <Button type="primary" loading={saving} onClick={submitRaw}>
              保存为 Lua
            </Button>
          )}
          {tab === 'manual' && (
            <Button type="primary" loading={saving} onClick={submitManual}>
              保存并写入
            </Button>
          )}
        </div>
      }
    >
      <Tabs
        activeKey={tab}
        onChange={setTab}
        items={[
          { key: 'search', label: '搜索入库' },
          { key: 'quick', label: '快速入库' },
          { key: 'raw', label: '脚本导入' },
          { key: 'manual', label: '手动构建' },
        ]}
      />

      {tab === 'search' && (
        <div>
          <Input
            allowClear
            size="large"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="输入游戏名（中文 / 英文）或 AppID，例如：黑神话、elden、2358720"
            prefix={<SearchOutlined />}
          />
          <div className="sv-hint" style={{ marginTop: 8 }}>
            名称来自全量 Steam 名册（约 18.5 万条）、本机 appinfo 与你自己记的中文别名。
            点「入库」会直接抓取清单脚本并写入库；仓库没收录的游戏会自动用公开元数据 + 密钥库本地拼装。
          </div>

          {searching && <div className="sv-hint" style={{ marginTop: 12 }}>搜索中…</div>}

          {!searching && q.trim() && !hits.length && (
            <div className="sv-hint" style={{ marginTop: 12 }}>
              没有匹配结果。可以用 AppID 直接入库，或把中文名记为别名（下次就能搜到）：
              <Button size="small" style={{ marginLeft: 8 }} onClick={() => aliasFor(q.trim())}>
                记为别名
              </Button>
            </div>
          )}

          {hits.length > 0 && (
            <div style={{ marginTop: 12 }}>
              {hits.map((h) => (
                <div
                  key={h.appId}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 10,
                    padding: '8px 4px',
                    borderBottom: '1px solid rgba(127,127,127,.15)',
                  }}
                >
                  <img
                    src={`https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/${h.appId}/header.jpg`}
                    alt=""
                    style={{ width: 92, height: 32, objectFit: 'cover', borderRadius: 4, background: '#00000022' }}
                    onError={(e) => {
                      ;(e.target as HTMLImageElement).style.visibility = 'hidden'
                    }}
                  />
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontSize: 13, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                      {h.name || '（名称未知）'}
                    </div>
                    <div className="sv-hint sv-mono" style={{ fontSize: 11 }}>
                      {h.appId}
                      {h.alias ? ` · 别名：${h.alias}` : ''}
                    </div>
                  </div>
                  <Button size="small" onClick={() => aliasFor(h.appId, h.name)}>
                    记别名
                  </Button>
                  <Button size="small" loading={adding === h.appId} onClick={() => quickInstall(h.appId, true)}>
                    入库+DLC
                  </Button>
                  <Button
                    size="small"
                    type="primary"
                    loading={adding === h.appId}
                    onClick={() => quickInstall(h.appId, false)}
                  >
                    入库
                  </Button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {tab === 'quick' && (
        <div>
          <div className="sv-hint" style={{ marginBottom: 10 }}>
            输入一个或多个 AppID（逗号 / 空格 / 换行分隔）。默认只生成 <span className="sv-mono">addappid(id)</span>，
            让游戏出现在库中；要能下载内容还需要 depot 密钥与清单，可用「在线源补全」或「脚本导入」。
          </div>
          <TextArea
            rows={5}
            value={idsText}
            onChange={(e) => setIdsText(e.target.value)}
            placeholder={'2399830\n1601580\n1167630'}
            className="sv-mono"
          />
          <Space direction="vertical" size={8} style={{ marginTop: 14, width: '100%' }}>
            <Checkbox checked={autoName} onChange={(e) => setAutoName(e.target.checked)}>
              入库后自动补全名称与封面（商店接口不可达时使用本地 appinfo）
            </Checkbox>
            <Checkbox
              checked={useOnline}
              disabled={!onlineReady}
              onChange={(e) => setUseOnline(e.target.checked)}
            >
              从在线清单源获取完整脚本
              {!onlineReady && <span className="sv-hint">（请先在「配置 → 在线源」添加模板）</span>}
            </Checkbox>
            <Checkbox checked={withDlc} onChange={(e) => setWithDlc(e.target.checked)}>
              同时入库该游戏的全部 DLC（ DLC 列表取自 Steam 公开元数据，每个 DLC 单独生成脚本）
            </Checkbox>
          </Space>

          {parseIds(idsText).length > 0 && (
            <div style={{ marginTop: 14 }}>
              {parseIds(idsText).map((id) => (
                <Tag key={id} style={{ marginBottom: 6 }}>
                  {id}
                </Tag>
              ))}
            </div>
          )}

          <div className="sv-split" />
          <Button icon={<UploadOutlined />} onClick={importFiles} block>
            从本地文件 / 压缩包导入完整脚本
          </Button>
        </div>
      )}

      {tab === 'raw' && (
        <div>
          <div className="sv-hint" style={{ marginBottom: 10 }}>
            粘贴现成的入库脚本（OpenSteamTool / SteamTools 格式均可），会原样写入{' '}
            <span className="sv-mono">&lt;Steam&gt;/config/lua/&lt;AppID&gt;.lua</span>。
          </div>
          <TextArea
            rows={12}
            value={rawText}
            onChange={(e) => {
              setRawText(e.target.value)
              setParsed(null)
            }}
            placeholder={'addappid(2399830)\naddappid(228989,0,"<64 位 depot key>")'}
            className="sv-mono"
            style={{ fontSize: 12 }}
          />
          <Space style={{ marginTop: 12 }}>
            <Button icon={<ThunderboltOutlined />} onClick={parseRaw}>
              解析预览
            </Button>
            <Button icon={<UploadOutlined />} onClick={importFiles}>
              从文件导入
            </Button>
          </Space>

          {parsed && (
            <div style={{ marginTop: 14 }}>
              <Alert
                type={parsed.appId ? 'success' : 'warning'}
                showIcon
                message={
                  parsed.appId
                    ? `识别到 AppID ${parsed.appId}`
                    : '未能识别主 AppID（请确认脚本里存在 addappid(id)）'
                }
                description={
                  <div style={{ fontSize: 12 }}>
                    depot {parsed.counts.all} 个 · 含密钥 {parsed.counts.key} 个 · 绑定清单{' '}
                    {parsed.counts.manifest} 个 · 令牌 {parsed.counts.token} 个
                  </div>
                }
              />
            </div>
          )}
        </div>
      )}

      {tab === 'manual' && (
        <div>
          <Space style={{ marginBottom: 12 }} wrap>
            <div>
              <div className="sv-hint">主 AppID</div>
              <Input
                value={entry.appId}
                onChange={(e) => setEntry({ ...entry, appId: e.target.value.replace(/[^\d]/g, '') })}
                placeholder="2399830"
                style={{ width: 160 }}
                className="sv-mono"
              />
            </div>
            <div style={{ flex: 1, minWidth: 220 }}>
              <div className="sv-hint">名称（仅本地展示）</div>
              <Input
                value={entry.name}
                onChange={(e) => setEntry({ ...entry, name: e.target.value })}
                placeholder="可留空"
              />
            </div>
          </Space>

          <div className="depot-head">
            <span>Depot ID</span>
            <span>depot key（64 位 hex，可空）</span>
            <span>清单 GID（可空）</span>
            <span>mode</span>
            <span />
          </div>

          {depotRows.map((d, i) => (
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
                placeholder="64 位十六进制"
                className="sv-mono"
                size="small"
              />
              <Input
                value={d.manifestGid}
                onChange={(e) => setDepot(i, { manifestGid: e.target.value.replace(/[^\d]/g, '') })}
                placeholder="纯数字"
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
                danger
                type="text"
                icon={<DeleteOutlined />}
                onClick={() =>
                  setEntry((prev) => ({ ...prev, depots: prev.depots.filter((_, idx) => idx !== i) }))
                }
              />
            </div>
          ))}

          <Button
            size="small"
            icon={<PlusOutlined />}
            onClick={() =>
              setEntry((prev) => ({
                ...prev,
                depots: [...prev.depots, { id: '', key: '', manifestGid: '', mode: 0 }],
              }))
            }
            style={{ marginTop: 4 }}
          >
            添加 Depot
          </Button>

          <div className="sv-split" />
          <div className="sv-hint" style={{ marginBottom: 6 }}>生成结果预览</div>
          <pre className="sv-code" style={{ maxHeight: 240 }}>{preview || '—'}</pre>
        </div>
      )}
    </Drawer>

    <DlcPickerModal
      open={!!dlcPick}
      loading={saving || !!dlcPick?.loading}
      data={dlcPick?.data || null}
      onCancel={() => {
        setDlcPick(null)
      }}
      onOk={confirmDlcPick}
    />
    </>
  )
}
