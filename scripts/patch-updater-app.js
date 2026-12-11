'use strict'
/**
 * 在应用根组件加「全局更新提示」：任何页面收到新版本都弹窗
 * 用法：node scripts/patch-updater-app.js
 */
const fs = require('node:fs')
const path = require('node:path')

const file = path.join(__dirname, '..', 'src/App.tsx')
let s = fs.readFileSync(file, 'utf8')

if (s.includes('AntApp.useApp()')) {
  console.log('App.tsx 已打过补丁')
  process.exit(0)
}

s = s.replace(
  "import { App as AntApp, ConfigProvider, theme } from 'antd'",
  "import { App as AntApp, ConfigProvider, theme } from 'antd'"
)

// Shell 内部使用 AntApp.useApp() 才能拿到 message/modal
s = s.replace(
  'function Shell() {',
  `function Shell() {
  const { message, modal } = AntApp.useApp()
`
)

s = s.replace(
  `  useEffect(() => {
    if (!isElectron) return undefined
    const off = api.log.onLine(appendLog)
    return off
  }, [appendLog])`,
  `  useEffect(() => {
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
        title: \`发现新版本 \${st.version}\`,
        content: '是否立即下载更新包？下载完成后重启程序即可完成更新。',
        okText: '下载',
        cancelText: '稍后再说',
        onOk: async () => {
          await api.update.download()
        },
      })
    })
    return off
  }, [modal])`
)

fs.writeFileSync(file, s)
console.log('App.tsx: 全局更新提示已加入')
