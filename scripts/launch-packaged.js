'use strict'
/**
 * 启动打包版 SteamVault 并抓渲染进程的控制台输出。
 *
 * 为什么要专门写这个：
 *  ① 打包版启动时若环境里残留 ELECTRON_RUN_AS_NODE=1，electron 会退化成纯 Node
 *     （表现为 `bad option: --remote-debugging-port`、窗口不出现），所以必须清掉。
 *  ② 用管道接 head 会让子进程被提前关闭，所以这里用 detached spawn，不接管 stdout。
 */
const { spawn } = require('node:child_process')
const path = require('node:path')
const http = require('node:http')

const EXE = process.argv[2]
const PORT = process.argv[3] || '9333'
const WAIT = Number(process.argv[4] || 12000)

if (!EXE) {
  console.error('用法: node scripts/launch-packaged.js <exe路径> [端口] [等待毫秒]')
  process.exit(1)
}

const env = Object.assign({}, process.env)
delete env.ELECTRON_RUN_AS_NODE

const child = spawn(path.resolve(EXE), [`--remote-debugging-port=${PORT}`], {
  env,
  detached: true,
  stdio: 'ignore',
  cwd: path.dirname(path.resolve(EXE)),
})
child.unref()
console.log('已启动:', path.resolve(EXE), 'pid', child.pid)

const get = (url) =>
  new Promise((resolve) => {
    const req = http.get(url, { timeout: 8000 }, (res) => {
      let s = ''
      res.on('data', (d) => (s += d))
      res.on('end', () => resolve(s))
    })
    req.on('error', () => resolve(''))
    req.on('timeout', () => {
      req.destroy()
      resolve('')
    })
  })

;(async () => {
  await new Promise((r) => setTimeout(r, WAIT))
  const list = await get(`http://127.0.0.1:${PORT}/json/list`)
  let targets = []
  try {
    targets = JSON.parse(list)
  } catch (_) {}
  const page = targets.find((t) => t.type === 'page')
  if (!page) {
    console.log('没有找到页面目标。/json/list =', list.slice(0, 300))
    console.log('可能 electron 仍被 ELECTRON_RUN_AS_NODE 影响，或端口没开。')
    process.exit(2)
  }
  console.log('页面:', page.title, '|', page.url)

  // 用 CDP 订阅 console + exception
  const WebSocket = require('ws')
  const ws = new WebSocket(page.webSocketDebuggerUrl, { perMessageDeflate: false, maxPayload: 256 * 1024 * 1024 })
  let id = 0
  const pending = new Map()
  const send = (method, params) => {
    const msgId = ++id
    ws.send(JSON.stringify({ id: msgId, method, params: params || {} }))
    return new Promise((resolve) => pending.set(msgId, resolve))
  }
  const logs = []
  ws.on('message', (raw) => {
    let m
    try {
      m = JSON.parse(raw.toString())
    } catch (_) {
      return
    }
    if (m.id && pending.has(m.id)) {
      pending.get(m.id)(m.result)
      pending.delete(m.id)
      return
    }
    if (m.method === 'Runtime.consoleAPICalled') {
      const t = (m.params.type || '').toUpperCase()
      const txt = (m.params.args || [])
        .map((a) => (a.value !== undefined ? a.value : a.description || a.type))
        .join(' ')
      logs.push(`[${t}] ${txt}`)
    } else if (m.method === 'Runtime.exceptionThrown') {
      const d = m.params.exceptionDetails || {}
      logs.push(
        `[EXCEPTION] ${d.text || ''} ${d.exception ? d.exception.description || d.exception.value : ''}`
      )
    } else if (m.method === 'Log.entryAdded') {
      const e = m.params.entry || {}
      logs.push(`[${(e.level || '').toUpperCase()}] ${e.text || ''} ${e.url || ''}`)
    }
  })
  await new Promise((r) => ws.on('open', r))
  await send('Runtime.enable')
  await send('Log.enable')
  await send('Page.enable')
  await send('Page.reload', { ignoreCache: true })
  await new Promise((r) => setTimeout(r, 6000))
  const dom = await send('Runtime.evaluate', {
    expression:
      "JSON.stringify({url:location.href,rootLen:(document.getElementById('root')||{innerHTML:''}).innerHTML.length,bodyLen:document.body.innerHTML.length,title:document.title})",
    returnByValue: true,
  })
  console.log('\n=== DOM ===')
  console.log(dom.result && dom.result.value)
  console.log('\n=== 渲染进程日志 ===')
  if (!logs.length) console.log('(无 console 输出)')
  logs.slice(0, 40).forEach((l) => console.log('  ' + l))
  ws.close()
  process.exit(0)
})()
