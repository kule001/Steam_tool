'use strict'
/**
 * 通过 CDP 抓渲染进程的 console 报错 / 执行一段 JS
 * 用法：
 *   node scripts/cdp-console.js                       # 只看报错
 *   node scripts/cdp-eval.js "表达式"                  # 在页面里执行 JS 并打印结果
 */
const fs = require('node:fs')

const PORT = Number(process.env.CDP_PORT || 9333)
const TITLE = (process.env.CDP_TITLE || 'SteamVault').toLowerCase()
const EXPR = process.argv[2] || ''

async function main() {
  const res = await fetch(`http://127.0.0.1:${PORT}/json/list`)
  const list = await res.json()
  const page = list.find((t) => t.type === 'page' && String(t.title || '').toLowerCase().includes(TITLE))
  if (!page) {
    console.error('没找到目标页面')
    process.exit(1)
  }
  const ws = new WebSocket(page.webSocketDebuggerUrl)
  let id = 0
  const pending = new Map()

  const send = (method, params) =>
    new Promise((resolve) => {
      const myId = ++id
      pending.set(myId, resolve)
      ws.send(JSON.stringify({ id: myId, method, params }))
    })

  ws.addEventListener('message', (ev) => {
    let msg = {}
    try {
      msg = JSON.parse(ev.data)
    } catch (_) {}
    if (msg.id && pending.has(msg.id)) {
      pending.get(msg.id)(msg.result)
      pending.delete(msg.id)
    }
  })

  await new Promise((r) => ws.addEventListener('open', r))

  if (EXPR) {
    const r = await send('Runtime.evaluate', { expression: EXPR, awaitPromise: true, returnByValue: true })
    console.log(JSON.stringify(r && r.result ? r.result.value : r, null, 1))
    ws.close()
    return
  }

  // 收集 console 消息
  const logs = []
  ws.addEventListener('message', (ev) => {
    let msg = {}
    try {
      msg = JSON.parse(ev.data)
    } catch (_) {}
    if (msg.method === 'Runtime.consoleAPICalled') {
      logs.push({
        level: msg.params.type,
        text: (msg.params.args || []).map((a) => a.value ?? a.description ?? '').join(' '),
      })
    }
    if (msg.method === 'Runtime.exceptionThrown') {
      logs.push({ level: 'exception', text: msg.params.exceptionDetails?.text || '' })
    }
  })
  await send('Runtime.enable')
  await send('Page.enable')
  await send('Page.reload', { ignoreCache: false })
  await new Promise((r) => setTimeout(r, 6000))
  console.log('=== console ===')
  logs.forEach((l) => console.log(`[${l.level}] ${l.text}`))
  ws.close()
}

main().catch((e) => {
  console.error('失败：' + e.message)
  process.exit(1)
})
