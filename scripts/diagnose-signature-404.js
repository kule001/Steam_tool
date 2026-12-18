'use strict'
/**
 * 判定签名源 404 的根因：路径错 还是 SHA 错。
 *
 * 控制变量：
 *   实验 1：固定真实 SHA，遍历各种路径 → 找出正确路径结构
 *   实验 2：固定正确路径，换不同 SHA（真实/假的/别的组件）→ 看 SHA 是否影响
 *   实验 3：GitHub API 列仓库真实目录 → 权威结论
 */
const fs = require('node:fs')
const crypto = require('node:crypto')
const { getText } = require('../electron/core/net')

const REAL_CLIENT = crypto.createHash('sha256').update(fs.readFileSync('D:/steam/steamclient64.dll')).digest('hex')
const REAL_UI = crypto.createHash('sha256').update(fs.readFileSync('D:/steam/steamui.dll')).digest('hex')
const FAKE = 'f0ba119c48fc700dae769f7087e735d40dc7f3a1f379c01ff163a8386ae1b3ce' // 这是 depot key，不是 SHA
const BASE = 'https://fastly.jsdelivr.net/gh/huanyuejue/steam-monitor@main'
const H = { Accept: 'application/vnd.github+json', 'User-Agent': 'SteamVault' }

async function head(url) {
  try {
    const r = await getText(url, { timeout: 10000, headers: H })
    const bytes = Buffer.byteLength(r.text || '', 'utf8')
    const isToml = /\[[^\]]+\]/.test(r.text || '') && bytes > 50
    return { status: r.status, bytes, isToml }
  } catch (e) {
    return { status: 0, bytes: 0, isToml: false, err: (e.message || '').slice(0, 30) }
  }
}

;(async () => {
  console.log('真实 steamclient64 SHA:', REAL_CLIENT)
  console.log('真实 steamui SHA     :', REAL_UI)
  console.log('假 SHA（depot key）  :', FAKE)

  console.log('\n=== 实验 1：固定真实 SHA，变路径 ===')
  const paths = [
    `/pattern/steamclient/${REAL_CLIENT}.toml`,
    `/ipc/steamclient/${REAL_CLIENT}.toml`,
    `/steamclient/${REAL_CLIENT}.toml`,
    `/pattern/steamui/${REAL_UI}.toml`,
    `/ipc/steamui/${REAL_UI}.toml`,
    `/pattern/steamclient/${REAL_UI}.toml`,
    `/pattern/steamui/${REAL_CLIENT}.toml`,
  ]
  for (const p of paths) {
    const r = await head(BASE + p)
    console.log(`  ${r.isToml ? '✓' : '·'} ${p.slice(0, 62).padEnd(63)} HTTP${String(r.status).padEnd(4)} ${r.bytes}字节`)
  }

  console.log('\n=== 实验 2：固定正确路径 /pattern/steamclient/，变 SHA ===')
  for (const [label, sha] of [
    ['真实 steamclient SHA', REAL_CLIENT],
    ['真实 steamui SHA', REAL_UI],
    ['假 SHA（depot key）', FAKE],
    ['全 0', '0'.repeat(64)],
  ]) {
    const r = await head(`${BASE}/pattern/steamclient/${sha}.toml`)
    console.log(`  ${r.isToml ? '✓' : '·'} ${label.padEnd(24)} HTTP${String(r.status).padEnd(4)} ${r.bytes}字节`)
  }

  console.log('\n=== 实验 3：GitHub API 列真实目录 ===')
  for (const dir of ['', '/pattern', '/ipc', '/pattern/steamclient', '/ipc/steamclient', '/pattern/steamui']) {
    const url = `https://api.github.com/repos/huanyuejue/steam-monitor/contents${dir}?ref=main`
    try {
      const r = await getText(url, { timeout: 12000, headers: H })
      const j = JSON.parse(r.text)
      const names = Array.isArray(j) ? j.map((x) => x.name).slice(0, 5) : Object.keys(j).slice(0, 5)
      console.log(`  ${dir || '/'}`.padEnd(26) + `HTTP${r.status}  ${Array.isArray(j) ? j.length + ' 项' : '对象'}  前几个: ${names.join(', ')}`)
    } catch (e) {
      console.log(`  ${dir || '/'}`.padEnd(26) + `✗ ${(e.message || '').slice(0, 40)}`)
    }
  }
})()
