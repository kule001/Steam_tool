import { useEffect, useState } from 'react'
import { App as AntApp, Alert, Button, Input, Space, Tag, Tooltip } from 'antd'
import {
  AppstoreOutlined,
  CloudDownloadOutlined,
  FolderOpenOutlined,
  ImportOutlined,
  PlayCircleOutlined,
  PoweroffOutlined,
  ReloadOutlined,
  SyncOutlined,
  SafetyCertificateOutlined,
  ThunderboltOutlined,
} from '@ant-design/icons'
import { useAppStore } from '../store/appStore'
import { api } from '../lib/bridge'
import { formatBytes, formatDateTime } from '../lib/format'
import type { GreenLumaStatus, PatternStatus } from '../types'

type HostsState = { enabled: boolean; ip: string; path: string; domains: number; writable: boolean }

export default function KernelPage() {
  const { message, modal } = AntApp.useApp()
  const env = useAppStore((s) => s.env)
  const refreshEnv = useAppStore((s) => s.refreshEnv)
  const loadItems = useAppStore((s) => s.loadItems)
  const [busy, setBusy] = useState('')
  const [pathInput, setPathInput] = useState('')
  const [gl, setGl] = useState<GreenLumaStatus | null>(null)
  const [hostsState, setHostsState] = useState<HostsState | null>(null)
  const [pattern, setPattern] = useState<PatternStatus | null>(null)
  const hostsOn = !!hostsState?.enabled

  const loadAux = async () => {
    try {
      const [g, h] = await Promise.all([api.greenluma.status(), api.hosts.status()])
      setGl(g)
      setHostsState(h)
      // 签名库状态（Steam 更新后 rva 会失效，这里先探一次）
      try { setPattern(await api.kernel.patternStatus()) } catch (_) {}
    } catch (_) {}
  }

  useEffect(() => {
    void loadAux()
  }, [env?.steamPath])

  const addAllToGreenLuma = async () => {
    const ids = useAppStore
      .getState()
      .items.filter((i) => i.installed)
      .map((i) => i.appId)
    if (!ids.length) {
      message.warning('库里还没有已入库的条目')
      return
    }
    setBusy('gl-add')
    try {
      const r = await api.greenluma.add(ids)
      message.success(`已写入 ${r.added.length} 个 AppID（跳过 ${r.skipped.length} 个已存在）`)
      await loadAux()
    } catch (e: any) {
      message.error(e?.message || '写入 AppList 失败')
    } finally {
      setBusy('')
    }
  }

  const glAction = async (kind: 'clear' | 'restore') => {
    setBusy(kind === 'clear' ? 'gl-clear' : 'gl-restore')
    try {
      if (kind === 'clear') {
        const r = await api.greenluma.clear()
        message.success(`已清理 ${r.removed} 个自建条目`)
      } else {
        const r = await api.greenluma.restore()
        message.success(`已从备份恢复 ${r.restored} 个文件`)
      }
      await loadAux()
    } catch (e: any) {
      message.error(e?.message || '操作失败')
    } finally {
      setBusy('')
    }
  }

  /** 一键修复签名（Steam 更新后 rva 整体平移导致失效） */
  const repairPattern = async () => {
    setBusy('pattern')
    try {
      const r = await api.kernel.patternRepair()
      setPattern(r.after)
      if (r.okAll) {
        const fixed = r.results.filter((x) => x.ok).map((x) => `${x.key} ${x.changed} 条`)
        message.success(`签名已修复（${fixed.join('，') || '无需改动'}），重启 Steam 后生效`)
      } else {
        message.warning('还有签名没能修好，可以点「从上游同步签名」拉当前版本')
      }
    } catch (e: any) {
      message.error('修复失败：' + (e?.message || '未知错误'))
    } finally {
      setBusy('')
    }
  }

  /**
   * 从上游同步当前 Steam 版本对应的签名。
   *
   * 内核自己也会去拉，但它走 raw.githubusercontent.com（国内不通）+ gh-proxy 回退（部分路径 404），
   * 经常「下了但不是当前版本」。这里按 dll 的 SHA256 直接去上游取对应的那一份。
   */
  const syncPattern = async () => {
    setBusy('pattern')
    try {
      const results = await api.kernel.patternSync()
      const ok = results.filter((x) => x.ok)
      const bad = results.filter((x) => !x.ok)
      // 同步完立刻复检，确认真的装上了
      try {
        setPattern(await api.kernel.patternStatus())
      } catch (_) {}
      if (bad.length === 0) {
        message.success(
          `签名已同步（${ok.map((x) => `${x.label} ${x.source || '本地已有'}`).join('，')}），重启 Steam 后生效`,
          6
        )
      } else if (ok.length) {
        message.warning(
          `部分同步成功：${ok.map((x) => x.label).join('、')}；` +
            `${bad.map((x) => `${x.label}：${x.message}`).join('；')}`,
          10
        )
      } else {
        message.warning(
          `上游还没有当前版本的签名：${bad.map((x) => `${x.label}（${x.message}）`).join('；')}`,
          10
        )
      }
    } catch (e: any) {
      message.error('同步失败：' + (e?.message || '未知错误'))
    } finally {
      setBusy('')
    }
  }

  const hostsAction = async (on: boolean) => {
    setBusy(on ? 'hosts-on' : 'hosts-off')
    try {
      if (on) {
        // 先探测目标 IP：不通就别写，否则商店/社区/登录会全部失联
        const p = await api.hosts.probe()
        if (!p.ok) {
          message.error(`目标 IP ${p.ip || ''} 当前不可达（${p.error}），已放弃启用`)
          return
        }
        const r = await api.hosts.enable()
        message.success(`已启用 hosts 加速（${r.ip}，${r.domains} 个域名，握手 ${p.ms}ms）`)
      } else {
        await api.hosts.disable()
        message.success('已关闭 hosts 加速')
      }
      await loadAux()
    } catch (e: any) {
      message.error(e?.message || 'hosts 修改失败（需要管理员权限）')
    } finally {
      setBusy('')
    }
  }

  /** 单独测一下目标 IP 的连通性 */
  const hostsProbe = async () => {
    setBusy('hosts-probe')
    try {
      const p = await api.hosts.probe()
      if (p.ok) message.success(`目标 IP ${p.ip} 可达，443 握手 ${p.ms}ms`)
      else message.warning(`目标 IP ${p.ip || ''} 不可达：${p.error}`)
    } catch (e: any) {
      message.error(e?.message || '探测失败')
    } finally {
      setBusy('')
    }
  }

  const after = async () => {
    await refreshEnv()
    await loadItems()
  }

  const installRelease = async () => {
    if (!env?.exists) {
      message.warning('请先设置 Steam 安装目录')
      return
    }
    if (env.running) {
      modal.confirm({
        title: 'Steam 正在运行',
        content: '覆盖 DLL 可能因为文件占用而失败。建议先结束 Steam 进程，安装完成后再启动。',
        okText: '继续安装',
        cancelText: '取消',
        onOk: doInstallRelease,
      })
      return
    }
    await doInstallRelease()
  }

  const doInstallRelease = async () => {
    setBusy('release')
    try {
      const r = await api.kernel.installRelease()
      message.success(`内核已安装${r?.tag ? '（' + r.tag + '）' : ''}`)
      await after()
    } catch (e: any) {
      message.error(e?.message || '安装失败，可改用「从 zip 安装」')
    } finally {
      setBusy('')
    }
  }

  const installZip = async () => {
    setBusy('zip')
    try {
      const r = await api.kernel.installZip()
      if (!r) return
      message.success(`已写入 ${r.installed?.length || 0} 个 DLL`)
      await after()
    } catch (e: any) {
      message.error(e?.message || '安装失败')
    } finally {
      setBusy('')
    }
  }

  const uninstall = () => {
    modal.confirm({
      title: '卸载内核？',
      content: '会彻底删除 Steam 目录下的三个内核 DLL（OpenSteamTool.dll / dwmapi.dll / xinput1_4.dll），并清理历史备份目录，无法还原。需要时可重新下载安装。',
      okText: '卸载',
      okButtonProps: { danger: true },
      cancelText: '取消',
      onOk: async () => {
        setBusy('uninstall')
        try {
          const r = await api.kernel.uninstall()
          message.success(`已移动 ${r.moved?.length || 0} 个文件到备份目录`)
          await after()
        } catch (e: any) {
          message.error(e?.message || '卸载失败')
        } finally {
          setBusy('')
        }
      },
    })
  }

  const applyPath = async () => {
    if (!pathInput.trim()) return
    try {
      await api.env.setSteamPath(pathInput.trim())
      await after()
      message.success('Steam 目录已更新')
    } catch (e: any) {
      message.error(e?.message || '路径无效')
    }
  }

  const pickDir = async () => {
    try {
      const r = await api.env.pickSteamDir()
      if (!r) return
      await after()
      message.success('Steam 目录已更新')
    } catch (e: any) {
      message.error(e?.message || '未找到 steam.exe')
    }
  }

  const launch = async (onlineFix = false) => {
    try {
      const r: any = await api.steam.launch(onlineFix)
      if (r?.alreadyRunning) {
        message.info('Steam 已经在运行，没有重复启动（重复启动会让 Steam 报「无法向安装目录写入数据」）')
      } else {
        message.success(
          onlineFix
            ? `已带 -onlinefix 启动 Steam${r?.deElevated ? '（已自动降权到普通权限，避免 Steam 报致命错误）' : ''}`
            : `已启动 Steam${r?.deElevated ? '（已自动降权到普通权限，避免 Steam 报致命错误）' : ''}`
        )
      }
      setTimeout(() => void refreshEnv(), 2500)
    } catch (e: any) {
      message.error(e?.message || '启动失败')
    }
  }

  const restart = async () => {
    setBusy('restart')
    try {
      const r: any = await api.steam.restart(false)
      if (r && r.alive === false) {
        message.error('Steam 启动后立刻退出了，请确认没有别的实例占用安装目录（任务管理器里结束 steam.exe 与 steamwebhelper.exe）')
      } else {
        message.success('Steam 已重启')
      }
      setTimeout(() => void refreshEnv(), 3000)
    } catch (e: any) {
      message.error(e?.message || '重启失败')
    } finally {
      setBusy('')
    }
  }

  const kill = () => {
    modal.confirm({
      title: '结束 Steam 进程？',
      content: '会强制结束 steam.exe 与 steamwebhelper.exe，未保存的游戏进度可能丢失。',
      okText: '结束进程',
      okButtonProps: { danger: true },
      cancelText: '取消',
      onOk: async () => {
        try {
          await api.steam.kill()
          await after()
          message.success('已结束 Steam')
        } catch (e: any) {
          message.error(e?.message || '操作失败')
        }
      },
    })
  }

  return (
    <div>
      <div className="page-head">
        <div>
          <h1 className="page-title">内核与运行环境</h1>
          <div className="page-sub">
            <span>OpenSteamTool 代理 DLL 安装、Steam 进程控制</span>
          </div>
        </div>
        <div className="page-actions">
          <Button icon={<FolderOpenOutlined />} onClick={() => api.shell.openPath('steam').catch((e: any) => message.error(e?.message || '打开失败'))} disabled={!env?.exists}>
            打开 Steam 目录
          </Button>
          <Button icon={<SyncOutlined />} onClick={() => after()}>
            刷新状态
          </Button>
        </div>
      </div>

      {!env?.exists && (
        <div className="sv-panel" style={{ marginBottom: 16 }}>
          <Alert
            type="warning"
            showIcon
            message="未找到 Steam 安装目录"
            description={
              <div style={{ marginTop: 8 }}>
                <div className="sv-hint" style={{ marginBottom: 8 }}>
                  通常会自动读取注册表 <span className="sv-mono">HKCU\Software\Valve\Steam\SteamPath</span>，也可以手动指定包含 steam.exe 的目录。
                </div>
                <Space.Compact style={{ width: '100%', maxWidth: 560 }}>
                  <Input value={pathInput} onChange={(e) => setPathInput(e.target.value)} placeholder="D:\\Steam" />
                  <Button onClick={applyPath}>应用</Button>
                  <Button onClick={pickDir}>浏览…</Button>
                </Space.Compact>
              </div>
            }
          />
        </div>
      )}

      <div className="sv-stat-row">
        <div className="sv-stat">
          <div className="sv-stat-label">Steam 目录</div>
          <div className="sv-stat-value" style={{ fontSize: 13, fontWeight: 500, wordBreak: 'break-all' }}>
            {env?.steamPath || '未设置'}
          </div>
        </div>
        <div className="sv-stat">
          <div className="sv-stat-label">进程状态</div>
          <div className="sv-stat-value">
            <span className={'sv-dot ' + (env?.running ? 'ok' : 'warn')} style={{ marginRight: 2 }} />
            {env?.running ? '运行中' : '未启动'}
          </div>
        </div>
        <div className="sv-stat">
          <div className="sv-stat-label">内核文件</div>
          <div className="sv-stat-value">
            {env?.installedCount ?? 0}
            <small>/ {env?.total ?? 3}</small>
            {env?.version ? <small>v{env.version}</small> : null}
          </div>
        </div>
        <div className="sv-stat">
          <div className="sv-stat-label">Lua 入库脚本</div>
          <div className="sv-stat-value">
            {env?.luaCount ?? 0}
            <small>个</small>
            {env?.exists && env?.luaWritable === false ? (
              <small style={{ color: 'var(--err)' }}>不可写</small>
            ) : null}
          </div>
        </div>
      </div>

      {env?.exists && env?.luaWritable === false && (
        <Alert
          style={{ marginBottom: 16 }}
          type="error"
          showIcon
          message="无法写入 Steam 的 lua 目录，入库会失败"
          description={
            <div>
              当前进程能读取 <span className="sv-mono">{env?.luaDir}</span>，但没有写入权限，
              点「入库」会报 <span className="sv-mono">EPERM: operation not permitted</span>。
              <br />
              常见原因：程序以管理员运行、但 Steam 正以普通权限占用该目录；或当前进程的权限级别过低（受限令牌）。
              <br />
              解决办法：先在下面「结束进程」里结束 Steam，再重新运行本程序；仍然不行就用「右键 → 以管理员身份运行」启动本程序。
            </div>
          }
        />
      )}

      {env?.elevated && (
        <Alert
          style={{ marginBottom: 16 }}
          type="info"
          showIcon
          message="本程序正以管理员身份运行"
          description={
            <div>
              本机 UAC 已关闭，所有进程本就是同一权限级别，因此启动 Steam 不需要降权；
              但 <strong>写入 hosts</strong> 需要管理员权限，当前状态正好可用。
            </div>
          }
        />
      )}

      {env?.running && (
        <Alert
          style={{ marginBottom: 16 }}
          type="info"
          showIcon
          message="Steam 正在运行"
          description="安装或覆盖 DLL 前建议先结束 Steam 进程；Lua 文件的新增 / 修改 / 删除会被自动热重载，无需重启。"
        />
      )}

      <div className="sv-panel" style={{ marginBottom: 16 }}>
        <div className="sv-panel-title">
          <ThunderboltOutlined /> 内核文件
          <Tag color={env?.installed ? 'green' : 'orange'} style={{ marginLeft: 6 }}>
            {env?.installed ? '已安装' : '未完整安装'}
          </Tag>
        </div>

        {(env?.files || []).map((f) => (
          <div
            key={f.name}
            style={{
              display: 'grid',
              gridTemplateColumns: '220px 1fr 90px 120px 90px',
              gap: 10,
              alignItems: 'center',
              padding: '9px 0',
              borderTop: '1px solid var(--line-soft)',
              fontSize: 12.5,
            }}
          >
            <span className="sv-mono">{f.name}</span>
            <span className="sv-hint">{f.role}</span>
            <Tag color={f.exists ? 'green' : 'red'} style={{ width: 62, textAlign: 'center' }}>
              {f.exists ? '存在' : '缺失'}
            </Tag>
            <span className="sv-hint">{f.size ? formatBytes(f.size) : '—'}</span>
            <span className="sv-hint">{f.mtime ? formatDateTime(f.mtime).slice(5, 16) : '—'}</span>
          </div>
        ))}

        <div className="sv-split" />

        <Space wrap>
          <Button
            type="primary"
            icon={<CloudDownloadOutlined />}
            loading={busy === 'release'}
            onClick={installRelease}
          >
            一键安装 / 更新内核
          </Button>
          <Button icon={<ImportOutlined />} loading={busy === 'zip'} onClick={installZip}>
            从 zip 安装
          </Button>
          <Tooltip title="彻底删除三个内核 DLL，不留备份">
            <Button danger icon={<PoweroffOutlined />} loading={busy === 'uninstall'} onClick={uninstall}>
              卸载内核
            </Button>
          </Tooltip>
        </Space>

        <div className="sv-hint" style={{ marginTop: 10 }}>
          「一键安装」会读取 GitHub Release 最新版本的 zip 包；如果网络不可达，请手动下载
          <span className="sv-mono"> OpenSteamTool-x.x.x-Release.zip </span>后使用「从 zip 安装」。安装前会自动备份同名旧文件。
        </div>
      </div>

      <div className="sv-panel">
        <div className="sv-panel-title">
          <PlayCircleOutlined /> Steam 进程
        </div>
        <Space wrap>
          <Button icon={<PlayCircleOutlined />} onClick={() => launch(false)} disabled={!env?.exists}>
            启动 Steam
          </Button>
          <Button icon={<PlayCircleOutlined />} onClick={() => launch(true)} disabled={!env?.exists}>
            带 -onlinefix 启动
          </Button>
          <Button icon={<ReloadOutlined />} loading={busy === 'restart'} onClick={restart} disabled={!env?.exists}>
            重启 Steam
          </Button>
          <Button danger icon={<PoweroffOutlined />} onClick={kill}>
            结束进程
          </Button>
        </Space>
        <div className="sv-hint" style={{ marginTop: 10 }}>
          -onlinefix 用于需要大厅匹配的联机游戏（基于 480 的在线修复），同一时间只能运行一个此类游戏。
        </div>
        {env?.elevated && (
          <div className="sv-hint" style={{ marginTop: 6, color: 'var(--warn, #e0a34e)' }}>
            当前程序以管理员身份运行，Steam 不能以管理员身份启动（会报「无法向其安装目录写入数据」）。
            点「启动 Steam」时程序会自动改用「打开文件」方式交给桌面 shell 启动，Steam 以普通权限运行；
            「重启 Steam」= 先结束进程、等它彻底退出、再打开一次。
          </div>
        )}
      </div>
      <div className="sv-panel">
        <div className="sv-panel-title">
          <AppstoreOutlined /> GreenLuma AppList
        </div>
        <Space wrap>
          <Button
            loading={busy === 'gl-add'}
            onClick={addAllToGreenLuma}
            disabled={!env?.exists}
          >
            写入当前库的 AppID
          </Button>
          <Button loading={busy === 'gl-clear'} onClick={() => glAction('clear')} disabled={!gl?.exists}>
            清理自建条目
          </Button>
          <Button loading={busy === 'gl-restore'} onClick={() => glAction('restore')} disabled={!gl?.backupCount}>
            从备份恢复
          </Button>
          <Button icon={<SyncOutlined />} onClick={() => loadAux()}>
            刷新
          </Button>
        </Space>
        <div className="sv-hint" style={{ marginTop: 10 }}>
          {gl ? (
            gl.exists ? (
              <>
                <Tag color="blue">{gl.dir}</Tag>
                <span>已有 {gl.total} 个 ID，其中本工具写入 {gl.ours.length} 个</span>
                {gl.backupCount ? <Tag color="green" style={{ marginLeft: 8 }}>备份 {gl.backupCount} 个</Tag> : null}
                {gl.installed ? <Tag color="gold" style={{ marginLeft: 8 }}>检测到 GreenLuma DLL</Tag> : null}
              </>
            ) : (
              <>未检测到 AppList 目录：需要先安装并可运行 GreenLuma 后再写入。</>
            )
          ) : (
            '读取中…'
          )}
        </div>
        <div className="sv-hint" style={{ marginTop: 6 }}>
          只写 <span className="sv-mono">AppList\&lt;序号&gt;.txt</span>，并且只清理本工具写过的条目，不会动别人的文件；写入后会自动备份到本地，Steam 大版本更新后可一键恢复。
        </div>
      </div>

      <div className="sv-panel" style={{ marginBottom: 16 }}>
        <div className="sv-panel-title">
          <SafetyCertificateOutlined /> 签名库
          <Tag color={pattern?.okAll ? 'green' : pattern ? 'orange' : 'default'} style={{ marginLeft: 6 }}>
            {pattern ? (pattern.okAll ? '正常' : '需要修复') : '未检测'}
          </Tag>
        </div>

        {pattern ? (
          <>
            <div style={{ color: 'var(--dim)', fontSize: 12.5, marginBottom: 10, lineHeight: 1.7 }}>
              检测内核签名特征码能否在当前 Steam 的 dll 里命中。
              若 Steam 更新后签名不再对应，会弹「signature file not found」——
              这需要上游发布对应版本的签名，程序只检测、不会改写签名文件。
            </div>
            {(pattern.items || []).map((it) => (
              <div
                key={it.key}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 8,
                  padding: '6px 0',
                  borderTop: '1px solid var(--line)',
                  fontSize: 12.5,
                }}
              >
                <Tag
                  color={it.status === 'ok' ? 'green' : it.status === 'stale' ? 'orange' : 'red'}
                >
                  {it.status === 'ok'
                    ? '正常'
                    : it.status === 'stale'
                      ? '需修复'
                      : it.status === 'missing'
                        ? '缺签名'
                        : '不可用'}
                </Tag>
                <span style={{ minWidth: 190 }}>{it.label}</span>
                <span style={{ color: 'var(--dim)' }}>
                  {it.total ? `${it.rvaOk}/${it.total} 匹配` : it.message}
                </span>
              </div>
            ))}
            {pattern.items?.find((x) => x.status === 'stale') ? (
              <div style={{ color: 'var(--err)', fontSize: 12, marginTop: 6 }}>
                {pattern.items.find((x) => x.status === 'stale')?.message}
              </div>
            ) : null}
            <div style={{ marginTop: 10, display: 'flex', gap: 8 }}>
              <Button
                icon={<ReloadOutlined />}
                loading={busy === 'pattern'}
                onClick={repairPattern}
              >
                重新检测
              </Button>
              <Button
                icon={<CloudDownloadOutlined />}
                loading={busy === 'pattern'}
                onClick={syncPattern}
              >
                从上游同步签名
              </Button>
            </div>
            <div style={{ color: 'var(--dim)', fontSize: 11.5, marginTop: 8 }}>
              修复后要完全退出 Steam 再启动（关窗口不够，需退出托盘）。
              <br />
              「从上游同步签名」按当前 Steam 的 dll 哈希去上游取对应版本；上游还没发布时会明确告诉你。
            </div>
          </>
        ) : (
          <div style={{ color: 'var(--dim)', fontSize: 12.5 }}>正在检测签名…</div>
        )}
      </div>

      <div className="sv-panel">
        <div className="sv-panel-title">
          <ThunderboltOutlined /> hosts 加速
        </div>
        <Space wrap>
          <Button
            type={hostsOn ? 'default' : 'primary'}
            loading={busy === 'hosts-on'}
            onClick={() => hostsAction(true)}
          >
            启用加速
          </Button>
          <Button danger loading={busy === 'hosts-off'} onClick={() => hostsAction(false)} disabled={!hostsOn}>
            关闭加速
          </Button>
          <Button icon={<SyncOutlined />} onClick={() => loadAux()}>
            刷新
          </Button>
          <Button icon={<ThunderboltOutlined />} loading={busy === 'hosts-probe'} onClick={hostsProbe}>
            检测 IP
          </Button>
        </Space>
        <div className="sv-hint" style={{ marginTop: 10 }}>
          {hostsState ? (
            hostsOn ? (
              <>
                <Tag color="green">已启用</Tag>
                目标 IP <span className="sv-mono">{hostsState.ip}</span>，共 {hostsState.domains} 个 Steam 域名
                {!hostsState.writable ? <Tag color="red" style={{ marginLeft: 8 }}>hosts 不可写</Tag> : null}
              </>
            ) : (
              <>
                <Tag>未启用</Tag>
                {hostsState.path}
                {!hostsState.writable ? <Tag color="red" style={{ marginLeft: 8 }}>需要管理员权限</Tag> : null}
              </>
            )
          ) : (
            '读取中…'
          )}
        </div>
        <div className="sv-hint" style={{ marginTop: 6 }}>
          只维护带本工具标记的一段 hosts 记录，关闭时整段移除，不会改动系统原有条目。修改 hosts 需要管理员权限。
        </div>
      </div>
    </div>
  )
}
