import {
  AppstoreOutlined,
  CloudServerOutlined,
  FileTextOutlined,
  PlusOutlined,
  SettingOutlined,
  ToolOutlined,
} from '@ant-design/icons'
import { Button, Tooltip } from 'antd'
import type { ReactNode } from 'react'
import { useAppStore } from '../store/appStore'
import type { View } from '../types'

const NAV: Array<{ key: View; label: string; icon: ReactNode; hint: string }> = [
  { key: 'library', label: '游戏库', icon: <AppstoreOutlined />, hint: '浏览与管理已入库的 AppID' },
  { key: 'add', label: '入库', icon: <PlusOutlined />, hint: '搜索 Steam 游戏并入库' },
  { key: 'kernel', label: '内核', icon: <CloudServerOutlined />, hint: 'OpenSteamTool 安装与 Steam 启动' },
  { key: 'config', label: '配置', icon: <SettingOutlined />, hint: 'opensteamtool.toml 图形化编辑' },
  { key: 'toolbox', label: '工具', icon: <ToolOutlined />, hint: '备份、清单码查询、维护' },
  { key: 'logs', label: '日志', icon: <FileTextOutlined />, hint: '运行日志与错误追踪' },
]

function BrandMark() {
  return (
    <svg width="19" height="19" viewBox="0 0 24 24" fill="none" aria-hidden>
      <path
        d="M12 2.6 20 7v10l-8 4.4L4 17V7l8-4.4Z"
        stroke="#dff0ff"
        strokeWidth="1.5"
        strokeLinejoin="round"
      />
      <path d="M12 8.2v7.6M8.4 10.3v5.4M15.6 10.3v5.4" stroke="#9fd4ff" strokeWidth="1.4" strokeLinecap="round" />
    </svg>
  )
}

export default function Sidebar() {
  const view = useAppStore((s) => s.view)
  const setView = useAppStore((s) => s.setView)
  const items = useAppStore((s) => s.items)
  const env = useAppStore((s) => s.env)
  const openAdd = useAppStore((s) => s.openAdd)

  const installed = items.filter((i) => i.installed).length

  return (
    <aside className="sv-sidebar">
      <div className="sv-brand" onClick={() => setView('library')} style={{ cursor: 'pointer' }}>
        <div className="sv-logo">
          <BrandMark />
        </div>
        <div>
          <div className="sv-brand-title">SteamVault</div>
          <div className="sv-brand-sub">入库管家 v{env?.appVersion || '1.0'}</div>
        </div>
      </div>

      <div style={{ padding: '0 12px 10px' }}>
        <Button
          type="primary"
          icon={<PlusOutlined />}
          block
          onClick={() => setView('add')}
          style={{ height: 34, fontWeight: 600 }}
        >
          入库
        </Button>
      </div>

      <nav className="sv-nav">
        <div className="sv-nav-group">库</div>
        {NAV.slice(0, 2).map((n) => (
          <Tooltip key={n.key} title={n.hint} placement="right" mouseEnterDelay={0.6}>
            <div
              className={'sv-nav-item' + (view === n.key ? ' active' : '')}
              onClick={() => setView(n.key)}
            >
              {n.icon}
              <span>{n.label}</span>
              {n.key === 'library' ? <span className="sv-nav-badge">{installed}</span> : null}
            </div>
          </Tooltip>
        ))}

        <div className="sv-nav-group">系统</div>
        {NAV.slice(2).map((n) => (
          <Tooltip key={n.key} title={n.hint} placement="right" mouseEnterDelay={0.6}>
            <div
              className={'sv-nav-item' + (view === n.key ? ' active' : '')}
              onClick={() => setView(n.key)}
            >
              {n.icon}
              <span>{n.label}</span>
            </div>
          </Tooltip>
        ))}
      </nav>

      <div className="sv-side-foot">
        <div className="sv-status">
          <span className={'sv-dot ' + (env?.running ? 'ok' : env?.exists ? 'warn' : '')} />
          {env?.exists ? (env.running ? 'Steam 运行中' : 'Steam 未启动') : '未找到 Steam'}
        </div>
        <div className="sv-path">{env?.steamPath || '尚未设置安装目录'}</div>
        <div style={{ marginTop: 8, display: 'flex', gap: 6, alignItems: 'center' }}>
          <span
            className="sv-badge"
            style={{ borderColor: env?.installed ? 'rgba(69,212,131,.35)' : 'rgba(240,180,41,.35)' }}
          >
            {env?.installed ? `内核 ${env.version || '已装'}` : `内核未装 ${env?.installedCount || 0}/3`}
          </span>
          <span className="sv-badge">Lua {env?.luaCount ?? 0}</span>
        </div>
      </div>
    </aside>
  )
}
