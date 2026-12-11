'use strict'
/**
 * 给工具箱页加「软件更新」面板
 * 用法：node scripts/patch-updater-ui-page.js
 */
const fs = require('node:fs')
const path = require('node:path')

const file = path.join(__dirname, '..', 'src/pages/ToolboxPage.tsx')
let s = fs.readFileSync(file, 'utf8')

/* 1) 引入 Progress 与 UpdateState 类型 */
if (!s.includes('Progress,')) {
  s = s.replace(
    "import { App as AntApp, Button, Input, Select, Space, Table, Tag } from 'antd'",
    "import { App as AntApp, Button, Input, Progress, Select, Space, Table, Tag } from 'antd'"
  )
}
if (!s.includes('UpdateState')) {
  s = s.replace(
    "import type { ManifestResult, StorageUsage, DataDirInfo } from '../types'",
    "import type { ManifestResult, StorageUsage, DataDirInfo, UpdateState } from '../types'"
  )
}

/* 2) 状态与逻辑 */
if (!s.includes('const [upd, setUpd]')) {
  s = s.replace(
    '  const [migrating, setMigrating] = useState(false)',
    `  const [migrating, setMigrating] = useState(false)
  const [upd, setUpd] = useState<UpdateState>({})

  /** 订阅主进程推送的更新状态 */
  useEffect(() => {
    if (!isElectron) return
    const off = api.update.onStatus((st: UpdateState) => setUpd(st))
    return () => off()
  }, [])

  /** 手动检查更新 */
  const checkUpdate = async (silent = false) => {
    try {
      const r = await api.update.check(silent)
      setUpd((old) => ({ ...old, ...r }))
      if (r?.dev) {
        message.info('开发模式下不检查更新')
      } else if (r?.available) {
        modal.confirm({
          title: \`发现新版本 \${r.version}\`,
          content: '是否立即下载？下载完成后重启即可完成更新。',
          okText: '下载',
          cancelText: '稍后',
          onOk: async () => {
            await api.update.download()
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
  }`
  )
}

/* 3) 面板 */
if (!s.includes('软件更新')) {
  const panel = `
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
            <Progress percent={upd.percent || 0} size="small" />
          </div>
        )}
        <div className="sv-hint" style={{ marginTop: 8 }}>
          {upd.message || '更新包来自 GitHub Releases（kule001/Steam_tool）。下载完成后重启程序生效。'}
        </div>
      </div>
`
  // 插到「数据目录」面板之前
  s = s.replace(
    `      <div className="sv-panel" style={{ marginBottom: 16 }}>
        <div className="sv-panel-title">
          <FolderOpenOutlined /> 数据目录
        </div>`,
    panel +
      `      <div className="sv-panel" style={{ marginBottom: 16 }}>
        <div className="sv-panel-title">
          <FolderOpenOutlined /> 数据目录
        </div>`
  )
}

fs.writeFileSync(file, s)
console.log('ToolboxPage: 软件更新面板已加入')
