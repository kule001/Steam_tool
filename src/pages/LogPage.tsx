import { useMemo, useRef, useState } from 'react'
import { Button, Segmented, Space } from 'antd'
import { ClearOutlined, DownloadOutlined } from '@ant-design/icons'
import { useAppStore } from '../store/appStore'

function pad(n: number) {
  return String(n).padStart(2, '0')
}

function timeOf(ts: number) {
  const d = new Date(ts)
  return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`
}

export default function LogPage() {
  const logs = useAppStore((s) => s.logs)
  const clearLogs = useAppStore((s) => s.clearLogs)
  const [level, setLevel] = useState<'all' | 'info' | 'warn' | 'error'>('all')
  const boxRef = useRef<HTMLDivElement>(null)

  const list = useMemo(() => {
    if (level === 'all') return logs
    return logs.filter((l) => l.level === level)
  }, [logs, level])

  const exportLog = () => {
    const text = logs.map((l) => `[${new Date(l.ts).toLocaleString('zh-CN', { hour12: false })}] [${l.level}] ${l.msg}`).join('\n')
    const blob = new Blob([text], { type: 'text/plain;charset=utf-8' })
    const a = document.createElement('a')
    a.href = URL.createObjectURL(blob)
    a.download = `steamvault-log-${Date.now()}.txt`
    a.click()
    URL.revokeObjectURL(a.href)
  }

  return (
    <div>
      <div className="page-head">
        <div>
          <h1 className="page-title">运行日志</h1>
          <div className="page-sub">
            共 {logs.length} 条 · 实时追加（主进程事件通过 IPC 推送）
          </div>
        </div>
        <div className="page-actions">
          <Segmented
            value={level}
            onChange={(v) => setLevel(v as any)}
            options={[
              { label: '全部', value: 'all' },
              { label: '信息', value: 'info' },
              { label: '警告', value: 'warn' },
              { label: '错误', value: 'error' },
            ]}
          />
          <Button icon={<DownloadOutlined />} onClick={exportLog}>
            导出
          </Button>
          <Button icon={<ClearOutlined />} onClick={clearLogs}>
            清屏
          </Button>
        </div>
      </div>

      <div className="sv-log" ref={boxRef}>
        {list.length === 0 ? (
          <div className="sv-hint">暂无日志</div>
        ) : (
          list.map((l, i) => (
            <div className="sv-log-line" key={`${l.ts}-${i}`}>
              <span className="sv-log-time">{timeOf(l.ts)}</span>
              <span className={'sv-log-lv ' + l.level}>{l.level}</span>
              <span
                style={{
                  color:
                    l.level === 'error' ? '#ffb3b3' : l.level === 'warn' ? '#f3d68d' : 'var(--dim)',
                }}
              >
                {l.msg}
                {l.extra ? `  ${l.extra}` : ''}
              </span>
            </div>
          ))
        )}
      </div>

      <div className="sv-hint" style={{ marginTop: 10 }}>
        如需更详细的调试信息，可在启动前设置环境变量 <span className="sv-mono">STEAMVAULT_DEBUG=1</span>。
      </div>
    </div>
  )
}
