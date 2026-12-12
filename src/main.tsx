import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App'
import { ErrorBoundary } from './components/ErrorBoundary'
import './styles.css'

// 渲染层任何未捕获异常都记到控制台，配合主进程的 console 监听写进日志文件
window.addEventListener('error', (e) => {
  // eslint-disable-next-line no-console
  console.error('[SteamVault] window.onerror', e.message, e.filename, e.lineno)
})
window.addEventListener('unhandledrejection', (e) => {
  // eslint-disable-next-line no-console
  console.error('[SteamVault] unhandledrejection', String((e as PromiseRejectionEvent)?.reason))
})

ReactDOM.createRoot(document.getElementById('root') as HTMLElement).render(
  <React.StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </React.StrictMode>
)
