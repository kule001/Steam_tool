import React from 'react'

/**
 * 全局错误边界。
 *
 * 为什么需要：React 里任何一个组件渲染时抛异常，整棵组件树会被卸载，
 * 页面就只剩 BrowserWindow 的 backgroundColor（#0a0e13 深色）——
 * **用户看到的是一片黑，什么提示都没有**，只能猜。
 * 有了它至少能看到「哪个组件出的错 + 错误栈 + 日志路径」。
 */
type Props = { children: React.ReactNode }
type State = { error: Error | null; info: string }

export class ErrorBoundary extends React.Component<Props, State> {
  state: State = { error: null, info: '' }

  static getDerivedStateFromError(error: Error): State {
    return { error, info: '' }
  }

  componentDidCatch(error: Error, info: React.ErrorInfo) {
    this.setState({ error, info: info.componentStack || '' })
    try {
      // 把渲染错误写进主进程日志，IPC 不可用时忽略
      const api = (window as any).sv
      if (api && api.log && api.log.error) api.log.error('渲染异常：' + (error?.message || error))
    } catch (_) {
      /* 忽略 */
    }
    // eslint-disable-next-line no-console
    console.error('[SteamVault] 渲染异常', error, info.componentStack)
  }

  render() {
    const { error, info } = this.state
    if (!error) return this.props.children
    return (
      <div style={{ padding: 32, color: '#e6edf5', fontFamily: 'system-ui, sans-serif' }}>
        <h2 style={{ marginTop: 0, color: '#ff6b6b' }}>界面出错了</h2>
        <p style={{ color: '#8ea0b3' }}>
          出错组件：{info ? info.trim().split('\n')[0] : '(未知)'}
        </p>
        <pre
          style={{
            background: '#141a22',
            border: '1px solid #243040',
            borderRadius: 6,
            padding: 14,
            whiteSpace: 'pre-wrap',
            wordBreak: 'break-all',
            fontSize: 12,
            color: '#c9d6e3',
            maxHeight: '46vh',
            overflow: 'auto',
          }}
        >
          {String(error?.stack || error?.message || error)}
        </pre>
        <p style={{ color: '#8ea0b3', fontSize: 13 }}>
          完整日志：<code>D:\SteamVaultData\steamvault.log</code>
        </p>
        <button
          onClick={() => window.location.reload()}
          style={{
            marginTop: 8,
            padding: '8px 18px',
            borderRadius: 6,
            border: '1px solid #3a7bd5',
            background: '#3a7bd5',
            color: '#fff',
            cursor: 'pointer',
          }}
        >
          重新加载
        </button>
      </div>
    )
  }
}
