'use strict'
/** 用真实 SHA 复核签名源 + Auiowu ZIP 分支结构。 */
const fs = require('node:fs')
const crypto = require('node:crypto')
const { getText } = require('../electron/core/net')

const SHA = crypto.createHash('sha256').update(fs.readFileSync('D:/steam/steamclient64.dll')).digest('hex')
const APP = '1091500'
const H = { Accept: 'application/vnd.github+json', 'User-Agent': 'SteamVault' }

const CASES = [
  ['签名 fastly /pattern', `https://fastly.jsdelivr.net/gh/huanyuejue/steam-monitor@main/pattern/steamclient/${SHA}.toml`],
  ['签名 fastly 无channel', `https://fastly.jsdelivr.net/gh/huanyuejue/steam-monitor@main/steamclient/${SHA}.toml`],
  ['签名 api contents', `https://api.github.com/repos/huanyuejue/steam-monitor/contents/pattern/steamclient/${SHA}.toml?ref=main`],
  ['ZIP Auiowu contents', `https://api.github.com/repos/Auiowu/ManifestAutoUpdate/contents?ref=${APP}`],
  ['ZIP Auiowu 分支列表', 'https://api.github.com/repos/Auiowu/ManifestAutoUpdate/branches?per_page=5'],
]

;(async () => {
  console.log('真实 steamclient64.dll SHA:', SHA)
  for (const [name, url] of CASES) {
    const t = Date.now()
    try {
      const r = await getText(url, { timeout: 12000, headers: H })
      let v = ''
      if (r.status === 200) {
        try {
          const j = JSON.parse(r.text)
          v = Array.isArray(j)
            ? `JSON数组 ${j.length} 项: ` + (j[0] && (j[0].name || j[0].sha || '').toString().slice(0, 40))
            : `JSON对象 keys=${Object.keys(j).slice(0, 5).join(',')}`
        } catch (_) {
          v = r.text.includes('[') ? `TOML ${r.text.length} 字节` : r.text.slice(0, 40).replace(/\n/g, ' ')
        }
      } else {
        v = r.text.slice(0, 30).replace(/\n/g, ' ')
      }
      console.log(`${r.status === 200 ? '✓' : '·'} ${name.padEnd(24)} HTTP${String(r.status).padEnd(4)}${String(Date.now() - t).padStart(5)}ms  ${v}`)
    } catch (e) {
      console.log(`✗ ${name.padEnd(24)} ${String(Date.now() - t).padStart(5)}ms  ${(e.message || '').slice(0, 40)}`)
    }
  }
})()
