'use strict'
/**
 * 极简静态服务器：把 dist 目录跑在 127.0.0.1:<port>
 * 用途：浏览器预览界面（file:// 直接打开会因 ES module 的 CORS 限制白屏）
 */
const http = require('node:http')
const fs = require('node:fs')
const path = require('node:path')

const root = path.join(__dirname, '..', 'dist')
const port = Number(process.argv[2] || 8123)

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.map': 'application/json; charset=utf-8',
}

if (!fs.existsSync(root)) {
  console.error('未找到 dist 目录，请先执行：npm run build')
  process.exit(1)
}

const server = http.createServer((req, res) => {
  let urlPath = '/'
  try {
    urlPath = decodeURIComponent(String(req.url || '/').split('?')[0])
  } catch (_) {}
  if (urlPath === '/' || urlPath === '') urlPath = '/index.html'

  const file = path.normalize(path.join(root, urlPath))
  if (!file.startsWith(path.normalize(root))) {
    res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' })
    res.end('403 越界访问')
    return
  }

  fs.readFile(file, (err, buf) => {
    if (err) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' })
      res.end('404 ' + urlPath)
      return
    }
    res.writeHead(200, {
      'Content-Type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream',
      'Cache-Control': 'no-cache',
    })
    res.end(buf)
  })
})

server.on('error', (e) => {
  if (e.code === 'EADDRINUSE') {
    console.error(`端口 ${port} 已被占用，换一个：node scripts/serve.js 8124`)
  } else {
    console.error(e.message)
  }
  process.exit(1)
})

server.listen(port, '127.0.0.1', () => {
  console.log(`网页预览已启动： http://127.0.0.1:${port}/`)
  console.log('提示：网页模式使用内置模拟数据，只能看界面；真正的入库操作请用桌面版。')
  console.log('按 Ctrl+C 停止。')
})
