import { useEffect, useMemo, useState } from 'react'
import { App as AntApp, Button, Checkbox, Empty, Input, Segmented, Spin, Tooltip } from 'antd'
import {
  CloudDownloadOutlined,
  LeftOutlined,
  PlusOutlined,
  RightOutlined,
  SearchOutlined,
} from '@ant-design/icons'
import { useAppStore } from '../store/appStore'
import DlcPickerModal, { type DlcPickerData } from '../components/DlcPickerModal'
import { api } from '../lib/bridge'
import { installApp, reportOutcome } from '../lib/install'
import { hueOf } from '../lib/format'
import CoverImage, { prefetchCovers } from '../components/CoverImage'

interface GameItem {
  appId: string
  name: string
  cover?: string
  coverSmall?: string
}

const PAGE_SIZE = 40

export default function AddPage() {
  const { message } = AntApp.useApp()
  const openAdd = useAppStore((s) => s.openAdd)
  const installed = useAppStore((s) => s.items)

  const [q, setQ] = useState('')
  const [mode, setMode] = useState<'hot' | 'all'>('hot')
  const [hits, setHits] = useState<GameItem[] | null>(null)
  const [searching, setSearching] = useState(false)
  const [hot, setHot] = useState<GameItem[]>([])
  const [loadingHot, setLoadingHot] = useState(true)
  const [page, setPage] = useState(0)
  const [letter, setLetter] = useState('全部')
  const [letters, setLetters] = useState<string[]>([])
  const [genre, setGenre] = useState('all')
  const [genreList, setGenreList] = useState<Array<{ id: string; name: string; count: number }>>([])
  const [browse, setBrowse] = useState<{ items: GameItem[]; total: number; hasMore: boolean }>({
    items: [],
    total: 0,
    hasMore: false,
  })
  const [loadingPage, setLoadingPage] = useState(false)
  const [adding, setAdding] = useState('')
  const [withDlc, setWithDlc] = useState(false)
  const [dlcPick, setDlcPick] = useState<{ data: DlcPickerData | null; loading: boolean } | null>(null)
  const [dlcBusy, setDlcBusy] = useState(false)
  const [jumpText, setJumpText] = useState('')
  /** 封面缓存版本号：预取完成后 +1，触发卡片重渲染去命中 svcover:// */
  const [cacheTick, setCacheTick] = useState(0)

  /** 已入库的 AppID 集合（卡片上标「已入库」） */
  const installedIds = useMemo(() => new Set(installed.map((i) => i.appId)), [installed])

  // 热门推荐
  useEffect(() => {
    let alive = true
    setLoadingHot(true)
    api.popular
      .list(52)
      .then((list) => {
        if (alive) setHot(list as GameItem[])
      })
      .catch((e: any) => {
        if (alive) message.warning('热门推荐加载失败：' + (e?.message || '未知错误'))
      })
      .finally(() => {
        if (alive) setLoadingHot(false)
      })
    return () => {
      alive = false
    }
  }, [])

  // 分类列表
  useEffect(() => {
    let alive = true
    api.genres
      .list()
      .then((l) => {
        if (alive) setGenreList(l)
      })
      .catch(() => {})
    return () => {
      alive = false
    }
  }, [])

  // 翻页浏览：分类用 genres，"全部"用本地名称索引
  useEffect(() => {
    if (mode !== 'all' || hits) return
    let alive = true
    setLoadingPage(true)
    const req =
      genre === 'all'
        ? api.browse.list(page * PAGE_SIZE, PAGE_SIZE, letter === '全部' ? '' : letter)
        : api.genres.browse(genre, page * PAGE_SIZE, PAGE_SIZE)
    req
      .then((r: any) => {
        if (!alive) return
        setBrowse({ items: r.items as GameItem[], total: r.total, hasMore: r.hasMore })
        if (r.letters && r.letters.offsets) {
          setLetters(Object.keys(r.letters.offsets).filter((k) => k !== '·'))
        }
      })
      .catch((e: any) => {
        if (alive) message.error(e?.message || '加载失败')
      })
      .finally(() => {
        if (alive) setLoadingPage(false)
      })
    return () => {
      alive = false
    }
  }, [mode, page, letter, genre, hits])

  // 名称搜索（防抖）
  useEffect(() => {
    const term = q.trim()
    if (!term) {
      setHits(null)
      setSearching(false)
      return
    }
    setSearching(true)
    const timer = setTimeout(async () => {
      try {
        const list = await api.search.apps(term, 60)
        setHits(list as GameItem[])
      } catch (e: any) {
        message.error(e?.message || '搜索失败')
        setHits([])
      } finally {
        setSearching(false)
      }
    }, 350)
    return () => clearTimeout(timer)
  }, [q])

  /** 一键入库（共用逻辑，DLC 会自动转主游戏、无清单时用最小脚本） */
  const quickInstall = async (appId: string, includeDlc: boolean) => {
    // 勾了「一并添加全部 DLC」→ 直接全部入库，不弹勾选窗
    if (includeDlc) {
      setAdding(appId)
      try {
        const outcome = await installApp(appId, true)
        reportOutcome(outcome, message)
      } finally {
        setAdding('')
      }
      return
    }

    // 没勾 → 先查 DLC 列表，有就弹窗让用户挑要一并入库哪些
    setAdding(appId)
    setDlcPick({ data: null, loading: true })
    try {
      const dl = await api.dlc.list(appId)
      if (!dl.dlcs?.length) {
        setDlcPick(null)
        const outcome = await installApp(appId, false)
        reportOutcome(outcome, message)
        return
      }
      setDlcPick({ data: { appId: dl.appId, name: dl.name, nameZh: dl.nameZh, dlcs: dl.dlcs }, loading: false })
    } catch (e: any) {
      // 查不到 DLC 列表也要能正常入本体
      setDlcPick(null)
      const outcome = await installApp(appId, false)
      reportOutcome(outcome, message)
    } finally {
      setAdding('')
    }
  }

  /** 勾完 DLC：入本体 + 入选中的 DLC */
  const confirmDlc = async (ids: string[]) => {
    const picked = dlcPick?.data
    setDlcPick(null)
    if (!picked) return
    setDlcBusy(true)
    try {
      const outcome = await installApp(picked.appId, false)
      reportOutcome(outcome, message)
      if (ids.length) {
        try {
          const d = await api.dlc.install(picked.appId, ids)
          message.success(
            `另入库 ${d.done.length} 个 DLC${d.failed.length ? `（${d.failed.length} 个失败）` : ''}`,
            5
          )
        } catch (e: any) {
          message.error('DLC 入库失败：' + (e?.message || '未知错误'))
        }
      }
    } finally {
      setDlcBusy(false)
    }
  }

  // 当前列表变化 → 把这一页的封面下到临时缓存，下完刷新一次让卡片命中 svcover://
  useEffect(() => {
    if (!list.length) return
    let alive = true
    const timer = setTimeout(async () => {
      const ok = await prefetchCovers(list).catch(() => 0)
      if (alive && ok > 0) setCacheTick((v) => v + 1)
    }, 300)
    return () => {
      alive = false
      clearTimeout(timer)
    }
  }, [browse.items, hot, hits])

  const list: GameItem[] = hits ? hits : mode === 'hot' ? hot : browse.items
  const totalPages = Math.max(1, Math.ceil(browse.total / PAGE_SIZE))
  const busy = loadingHot || loadingPage || searching

  /** 页码按钮：当前页附近 + 首尾 */
  const pageButtons = (() => {
    const total = totalPages
    if (total <= 1) return [0]
    const set = new Set<number>([0, total - 1])
    for (let d = -2; d <= 2; d += 1) {
      const p = page + d
      if (p >= 0 && p < total) set.add(p)
    }
    const arr = [...set].sort((a, b) => a - b)
    const out: number[] = []
    for (let i = 0; i < arr.length; i += 1) {
      if (i > 0 && arr[i] - arr[i - 1] > 1) out.push(-1)
      out.push(arr[i])
    }
    return out
  })()

  const doJump = () => {
    const n = Number(jumpText)
    if (!Number.isFinite(n) || n < 1) return
    setPage(Math.min(totalPages - 1, Math.max(0, n - 1)))
    setJumpText('')
  }

  const title = hits
    ? `搜索结果（${hits.length}）`
    : mode === 'hot'
      ? '热门游戏推荐'
      : genre === 'all'
        ? `全部游戏（${browse.total.toLocaleString()}）`
        : `${genreList.find((g) => g.id === genre)?.name || '分类'}（${browse.total.toLocaleString()}）`

  return (
    <div className="sv-page">
      <div className="page-head">
        <div>
          <h1 className="page-title">入库</h1>
          <div className="page-sub">
            <span>搜索 Steam 游戏，直接入库或连同 DLC 一起入库</span>
          </div>
        </div>
        <div className="page-actions">
          <Button icon={<PlusOutlined />} onClick={() => openAdd('')}>
            手动导入
          </Button>
        </div>
      </div>

      <div className="sv-addbar">
        <Input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="搜索游戏名称或 AppID，例如 博德之门3 / 1086940"
          prefix={<SearchOutlined style={{ color: 'var(--muted)' }} />}
          allowClear
        />
        <Button type="primary" onClick={() => setQ((v) => v.trim())}>
          搜索
        </Button>
        <Checkbox checked={withDlc} onChange={(e) => setWithDlc(e.target.checked)}>
          入库时一并添加该游戏的全部 DLC
        </Checkbox>
      </div>

      <div className="sv-addtabs">
        <Segmented
          value={mode}
          onChange={(v) => {
            setMode(v as any)
            setPage(0)
          }}
          options={[
            { label: '热门推荐', value: 'hot' },
            { label: '全部游戏', value: 'all' },
          ]}
          disabled={!!hits}
        />
        <div className="sv-addpager">
          <span className="sv-panel-title">{title}</span>
          {!hits && mode === 'all' ? (
            <div className="sv-pager">
              <Button
                size="small"
                icon={<LeftOutlined />}
                disabled={page === 0}
                onClick={() => setPage((p) => Math.max(0, p - 1))}
              />
              {pageButtons.map((p, i) =>
                p === -1 ? (
                  <span key={'gap' + i} className="sv-pager-gap">
                    …
                  </span>
                ) : (
                  <button
                    key={p}
                    className={'sv-pager-btn' + (p === page ? ' active' : '')}
                    onClick={() => setPage(p)}
                  >
                    {(p + 1).toLocaleString()}
                  </button>
                )
              )}
              <Button
                size="small"
                icon={<RightOutlined />}
                disabled={!browse.hasMore}
                onClick={() => setPage((p) => p + 1)}
              />
              <span className="sv-pager-jump">
                共 {totalPages.toLocaleString()} 页，前往
                <Input
                  size="small"
                  value={jumpText}
                  onChange={(e) => setJumpText(e.target.value.replace(/[^\d]/g, ''))}
                  onPressEnter={doJump}
                  style={{ width: 56, margin: '0 6px' }}
                />
                页
                <Button size="small" type="primary" onClick={doJump} style={{ marginLeft: 6 }}>
                  跳转
                </Button>
              </span>
            </div>
          ) : null}
        </div>
      </div>

      {searching && <Spin size="small" style={{ marginBottom: 10 }} />}

      {!hits && mode === 'all' && genreList.length ? (
        <div className="sv-letters">
          {genreList.map((g) => (
            <button
              key={g.id}
              className={'sv-letter' + (genre === g.id ? ' active' : '')}
              title={g.id === 'all' ? '全部游戏' : `${g.name}（${g.count} 款）`}
              onClick={() => {
                setGenre(g.id)
                setLetter('全部')
                setPage(0)
              }}
            >
              {g.name}
            </button>
          ))}
        </div>
      ) : null}

      {!hits && mode === 'all' && genre === 'all' && letters.length ? (
        <div className="sv-letters sv-letters-sub">
          <button
            className={'sv-letter' + (letter === '全部' ? ' active' : '')}
            onClick={() => {
              setLetter('全部')
              setPage(0)
            }}
          >
            字母
          </button>
          {letters.map((L) => (
            <button
              key={L}
              className={'sv-letter' + (letter === L ? ' active' : '')}
              onClick={() => {
                setLetter(L)
                setPage(0)
              }}
            >
              {L}
            </button>
          ))}
        </div>
      ) : null}

      {busy && !list.length ? (
        <div className="sv-empty">
          <Spin />
        </div>
      ) : list.length === 0 ? (
        <div className="sv-empty">
          <Empty
            image={Empty.PRESENTED_IMAGE_SIMPLE}
            description={hits ? '没找到匹配的游戏，换个关键词或直接填 AppID' : '暂时拿不到列表，检查网络或用搜索'}
          />
        </div>
      ) : (
        <div className="sv-grid">
          {list.map((it) => {
            const done = installedIds.has(it.appId)
            const busyOne = adding === it.appId
            const hue = hueOf(it.appId)
            return (
              <div className="sv-pcard" key={it.appId}>
                <div className="sv-pcard-cover" onClick={() => openAdd(it.appId)}>
                  <div
                    className="sv-pc-cover"
                    style={{
                      background: `linear-gradient(140deg, hsl(${hue} 42% 24%), hsl(${(hue + 36) % 360} 38% 13%))`,
                    }}
                  >
                    <CoverImage key={it.appId + '-' + cacheTick} appId={it.appId} name={it.name} alt={it.name || it.appId} prefer={[it.cover, it.coverSmall].filter(Boolean) as string[]} />
                  </div>
                  {done ? <span className="sv-pcard-done">已入库</span> : null}
                </div>
                <div className="sv-pcard-body">
                  <div className="sv-pcard-title" title={it.name || it.appId}>
                    {it.name || `AppID ${it.appId}`}
                  </div>
                  <div className="sv-pcard-id">AppID: {it.appId}</div>
                </div>
                <div className="sv-pcard-actions">
                  <Tooltip title="抓取脚本并写入库">
                    <Button
                      size="small"
                      type="primary"
                      icon={<CloudDownloadOutlined />}
                      loading={busyOne}
                      onClick={() => quickInstall(it.appId, withDlc)}
                    >
                      入库
                    </Button>
                  </Tooltip>
                  <Tooltip title="打开详细面板，手工编辑 depot">
                    <Button size="small" icon={<PlusOutlined />} onClick={() => openAdd(it.appId)} />
                  </Tooltip>
                </div>
              </div>
            )
          })}
        </div>
      )}

      <div className="sv-hint" style={{ marginTop: 18 }}>
        提示：入库只是往 Steam 的 <span className="sv-mono">config/lua</span> 写脚本，Steam 运行中会自动热重载；
        热门推荐来自 Steam 商店精选接口，「全部游戏」用本地名称索引（离线也能翻），
        封面优先取 Steam 客户端本地缓存，取不到再走网络。
      </div>

      <DlcPickerModal
        open={!!dlcPick}
        loading={dlcBusy || !!dlcPick?.loading}
        data={dlcPick?.data || null}
        onCancel={() => {
          setDlcPick(null)
        }}
        onOk={confirmDlc}
      />
    </div>
  )
}
