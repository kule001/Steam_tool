import { useEffect } from 'react'
import { App as AntApp, ConfigProvider, theme } from 'antd'
import zhCN from 'antd/locale/zh_CN'
import { api, isElectron } from './lib/bridge'
import { useAppStore } from './store/appStore'
import Sidebar from './components/Sidebar'
import AddDrawer from './components/AddDrawer'
import EntryDrawer from './components/EntryDrawer'
import LibraryPage from './pages/LibraryPage'
import AddPage from './pages/AddPage'
import KernelPage from './pages/KernelPage'
import ConfigPage from './pages/ConfigPage'
import ToolboxPage from './pages/ToolboxPage'
import LogPage from './pages/LogPage'

function Shell() {
  const { message, modal } = AntApp.useApp()

  const view = useAppStore((s) => s.view)
  const init = useAppStore((s) => s.init)
  const appendLog = useAppStore((s) => s.appendLog)
  const error = useAppStore((s) => s.error)

  useEffect(() => {
    void init()
  }, [init])

  useEffect(() => {
    if (!isElectron) return undefined
    const off = api.log.onLine(appendLog)
    return off
  }, [appendLog])

  // 全局：收到新版本就提示（不管当前在哪个页面）
  useEffect(() => {
    if (!isElectron) return undefined
    let prompted = false
    const off = api.update.onStatus((st) => {
      if (prompted || !st?.available || !st?.version) return
      prompted = true
      modal.confirm({
        title: `发现新版本 ${st.version}`,
        content: '是否立即下载更新包？下载完成后重启程序即可完成更新。',
        okText: '下载',
        cancelText: '稍后再说',
        onOk: async () => {
          await api.update.download()
        },
      })
    })
    return off
  }, [modal])

  return (
    <div className="sv-shell">
      <Sidebar />
      <main className="sv-main">
        <div className="sv-scroll">
          {error ? (
            <div className="sv-panel" style={{ borderColor: 'rgba(255,107,107,.35)', marginBottom: 16 }}>
              <div className="sv-panel-title" style={{ color: 'var(--err)' }}>
                启动信息
              </div>
              <div style={{ color: 'var(--dim)', fontSize: 12.5, lineHeight: 1.7 }}>{error}</div>
            </div>
          ) : null}
          {view === 'library' && <LibraryPage />}
          {view === 'add' && <AddPage />}
          {view === 'kernel' && <KernelPage />}
          {view === 'config' && <ConfigPage />}
          {view === 'toolbox' && <ToolboxPage />}
          {view === 'logs' && <LogPage />}
        </div>
      </main>
      <AddDrawer />
      <EntryDrawer />
    </div>
  )
}

export default function App() {
  return (
    <ConfigProvider
      locale={zhCN}
      theme={{
        algorithm: theme.darkAlgorithm,
        token: {
          colorPrimary: '#5cb3ff',
          colorInfo: '#5cb3ff',
          colorBgBase: '#0a0e13',
          colorBgContainer: '#131b25',
          colorBgElevated: '#18222e',
          colorBorder: '#1e2a36',
          colorBorderSecondary: '#17212c',
          colorText: '#e6edf5',
          colorTextSecondary: '#93a4b7',
          borderRadius: 8,
          fontSize: 13,
          fontFamily: "'Microsoft YaHei UI','PingFang SC','Segoe UI',system-ui,sans-serif",
          wireframe: false,
        },
        components: {
          Card: { colorBgContainer: 'transparent' },
          Table: { headerBg: '#151f29', rowHoverBg: '#18232e', borderColor: '#1e2a36' },
          Tabs: { itemColor: '#93a4b7', itemSelectedColor: '#5cb3ff' },
        },
      }}
    >
      <AntApp>
        <Shell />
      </AntApp>
    </ConfigProvider>
  )
}
