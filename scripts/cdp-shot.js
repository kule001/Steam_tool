'use strict'
/**
 * 通过 Chrome DevTools Protocol 截取运行中的 Electron 应用窗口。
 *
 * 用法：
 *   1) 先用调试端口启动应用：
 *      node_modules\electron\dist\electron.exe . --remote-debugging-port=9222
 *   2) 再执行本脚本：
 *      node scripts/cdp-shot.js <输出png>
 *
 * 不依赖第三方包：Node 22 自带 WebSocket。
 */
const fs = require('node:fs')

const out = process.argv[2] || 'shot.png'
const PORT = Number(process.env.CDP_PORT || 9222)

async function main() {
  const res = await fetch(`http://127.0.0.1:${PORT}/json/list`)
  const list = await res.json()
  const want = (process.env.CDP_TITLE || '').toLowerCase()
  const pages = list.filter((t) => t.type === 'page' && t.webSocketDebuggerUrl)
  const page = (want && pages.find((t) => String(t.title || '').toLowerCase().includes(want))) || pages[0]
  if (!page) {
    console.error('没找到可调试的页面，先用 --remote-debugging-port 启动应用')
    process.exit(1)
  }

  const ws = new WebSocket(page.webSocketDebuggerUrl)
  const done = new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('超时')), 20000)
    ws.addEventListener('open', () => {
      ws.send(JSON.stringify({ id: 1, method: 'Page.captureScreenshot', params: { format: 'png' } }))
    })
    ws.addEventListener('message', (ev) => {
      let msg = {}
      try {
        msg = JSON.parse(ev.data)
      } catch (_) {}
      if (msg.id === 1) {
        clearTimeout(timer)
        if (msg.result && msg.result.data) resolve(Buffer.from(msg.result.data, 'base64'))
        else reject(new Error('没拿到截图数据: ' + JSON.stringify(msg).slice(0, 200)))
      }
    })
    ws.addEventListener('error', (e) => {
      clearTimeout(timer)
      reject(new Error('WebSocket 出错'))
    })
  })

  const buf = await done
  fs.writeFileSync(out, buf)
  console.log('已保存：' + out + '（' + Math.round(buf.length / 1024) + ' KB）')
  ws.close()
}

main().catch((e) => {
  console.error('失败：' + e.message)
  process.exit(1)
})
