'use strict'
/** 实测 GitHub archive zip 走各代理能否下载（zipRepo 期待 zip 包，不是 API JSON）。 */
const APP = '1091500'
const RAW = `https://github.com/Auiowu/ManifestAutoUpdate/archive/refs/heads/${APP}.zip`
const URLS = [
  ['直连', RAW],
  ['gh-proxy.org', 'https://gh-proxy.org/' + RAW],
  ['cdn.gh-proxy.org', 'https://cdn.gh-proxy.org/' + RAW],
  ['edgeone.gh-proxy.org', 'https://edgeone.gh-proxy.org/' + RAW],
  ['gh.llkk.cc', 'https://gh.llkk.cc/' + RAW],
]

;(async () => {
  for (const [name, url] of URLS) {
    const t = Date.now()
    const ctl = new AbortController()
    const to = setTimeout(() => ctl.abort(), 20000)
    try {
      const r = await fetch(url, {
        headers: { 'User-Agent': 'Mozilla/5.0' },
        signal: ctl.signal,
      })
      // 只读前 512 字节判断是不是真 zip（PK 魔数）
      const buf = Buffer.from(await r.arrayBuffer())
      const isZip = buf[0] === 0x50 && buf[1] === 0x4b
      console.log(
        `${isZip ? '✓' : '·'} ${name.padEnd(22)} HTTP${String(r.status).padEnd(4)}${String(Date.now() - t).padStart(6)}ms  ` +
          `${(buf.length / 1024).toFixed(0)}KB  ${isZip ? 'ZIP魔数PK✓' : '内容: ' + buf.slice(0, 30).toString('utf8').replace(/\n/g, ' ')}`
      )
    } catch (e) {
      console.log(`✗ ${name.padEnd(22)} ${String(Date.now() - t).padStart(6)}ms  ${(e.message || '').slice(0, 45)}`)
    } finally {
      clearTimeout(to)
    }
  }
})()
