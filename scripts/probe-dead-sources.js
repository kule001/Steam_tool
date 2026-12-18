'use strict'
/**
 * 补测所有失效源 / 历史源（含 git 历史里出现过的 gh-proxy 系列）。
 *
 * 用法：node scripts/probe-dead-sources.js
 */
const { getText } = require('../electron/core/net')

const APP = '1091500' // 赛博朋克，收录最全，能排除「该游戏没收录」的干扰
const GID = '8237188497619952451'
const SHA = 'f0ba119c48fc700dae769f7087e735d40dc7f3a1f379c01ff163a8386ae1b3ce'

/** 每个探针：名字 / URL / 期望 / 判定 */
const CASES = [
  // ── jsDelivr 各节点 ──
  ['jsdelivr主域', `https://cdn.jsdelivr.net/gh/SSMG64/ManifestHub2@${APP}/${APP}.lua`, 'lua'],
  ['jsd.onmicrosoft', `https://jsd.onmicrosoft.cn/gh/SSMG64/ManifestHub2@${APP}/${APP}.lua`, 'lua'],
  ['fastly节点', `https://fastly.jsdelivr.net/gh/SSMG64/ManifestHub2@${APP}/${APP}.lua`, 'lua'],
  ['gcore节点', `https://gcore.jsdelivr.net/gh/SSMG64/ManifestHub2@${APP}/${APP}.lua`, 'lua'],

  // ── GitHub raw + 各代理（git 历史里出现过的）──
  ['raw直连', `https://raw.githubusercontent.com/SSMG64/ManifestHub2/${APP}/${APP}.lua`, 'lua'],
  ['gh-proxy.org', `https://gh-proxy.org/https://raw.githubusercontent.com/SSMG64/ManifestHub2/${APP}/${APP}.lua`, 'lua'],
  ['cdn.gh-proxy.org', `https://cdn.gh-proxy.org/https://raw.githubusercontent.com/SSMG64/ManifestHub2/${APP}/${APP}.lua`, 'lua'],
  ['edgeone.gh-proxy.org', `https://edgeone.gh-proxy.org/https://raw.githubusercontent.com/SSMG64/ManifestHub2/${APP}/${APP}.lua`, 'lua'],
  ['gh-proxy.com', `https://gh-proxy.com/https://raw.githubusercontent.com/SSMG64/ManifestHub2/${APP}/${APP}.lua`, 'lua'],
  ['ghproxy.net', `https://ghproxy.net/https://raw.githubusercontent.com/SSMG64/ManifestHub2/${APP}/${APP}.lua`, 'lua'],

  // ── API 型 ──
  ['maniluahub', `https://maniluahub.com/api/files/${APP}/lua`, 'lua'],
  ['steamtools.games', `https://steamtools.games/api/files/${APP}/lua`, 'lua'],
  ['api.steamtools.games', `https://api.steamtools.games/files/${APP}/lua`, 'lua'],

  // ── GitHub Pages ──
  ['gh-pages ManifestHub3', `https://steamtools-games.github.io/ManifestHub3/${APP}/${APP}.lua`, 'lua'],

  // ── 请求码 ──
  ['请求码 opensteamtool', `https://manifest.opensteamtool.com/${GID}`, 'code'],
  ['请求码 steamrun', `https://manifest.steam.run/api/manifest/${GID}`, 'code'],
  ['请求码 wudrm-http', `http://gmrc.wudrm.com/manifest/${GID}`, 'code'],
  ['请求码 wudrm-https', `https://gmrc.wudrm.com/manifest/${GID}`, 'code'],
  ['请求码 20770407', `https://20770407.xyz/manifest/2103141/${GID}`, 'code'],
  ['请求码 manifestdex', `https://manifest.dex.garyexistence.top/api/v1/manifest/${GID}`, 'code'],

  // ── ZIP 清单库 ──
  ['ZIP Auiowu contents', `https://api.github.com/repos/Auiowu/ManifestAutoUpdate/contents?ref=${APP}`, 'json'],
  ['ZIP SSMG64 contents', `https://api.github.com/repos/SSMG64/ManifestHub2/contents?ref=${APP}`, 'json'],
  ['ZIP Auiowu archive直链', `https://github.com/Auiowu/ManifestAutoUpdate/archive/refs/heads/${APP}.zip`, 'zip'],
  ['ZIP SSMG64 archive直链', `https://github.com/SSMG64/ManifestHub2/archive/refs/heads/${APP}.zip`, 'zip'],

  // ── 签名源 ──
  ['签名 fastly huanyuejue', `https://fastly.jsdelivr.net/gh/huanyuejue/steam-monitor@main/pattern/steamclient/${SHA}.toml`, 'toml'],
  ['签名 raw huanyuejue', `https://raw.githubusercontent.com/huanyuejue/steam-monitor/main/pattern/steamclient/${SHA}.toml`, 'toml'],
  ['签名 OpenSteam001', `https://fastly.jsdelivr.net/gh/OpenSteam001/steam-monitor@pattern/steamclient/${SHA}.toml`, 'toml'],
]

function judge(kind, text) {
  const s = String(text || '')
  if (kind === 'code') return /^\d{6,}$/.test(s.trim()) ? `✓ 请求码 ${s.trim().slice(0, 10)}…` : '✗ 非请求码：' + s.trim().slice(0, 25)
  if (kind === 'json') {
    try {
      const j = JSON.parse(s)
      return Array.isArray(j) ? `✓ ${j.length} 个文件` : '✗ 非数组'
    } catch (_) { return '✗ 非 JSON' }
  }
  if (kind === 'zip') return s.length > 100 ? `✓ 二进制 ${s.length} 字节` : '✗ 响应过小'
  if (kind === 'toml') return /\[.*\]/.test(s) && s.length > 50 ? `✓ TOML ${s.length} 字节` : '✗ 非 TOML'
  // lua
  const ids = [...s.matchAll(/addappid\s*\(\s*(\d{1,20})\s*(?:,|\))/g)].map((m) => m[1])
  if (!ids.length) return /function\s+\w/.test(s) ? '△ 辅助脚本' : '✗ 非 lua'
  const real = ids.filter((x) => x !== '0')
  if (!real.length) return '✗ 全0占位'
  return `✓ ${ids.length} app · 密钥${/addappid\(\d+,\d+,"[0-9a-f]{32,}"/.test(s) ? '有' : '无'}`
}

;(async () => {
  console.log(`补测源（AppID=${APP}, GID=${GID.slice(0, 10)}…）\n`)
  const stats = { ok: 0, dead: 0 }
  for (const [name, url, kind] of CASES) {
    const t = Date.now()
    process.stdout.write(`  ${name.padEnd(26)}`)
    try {
      const r = await getText(url, { timeout: 12000 })
      const v = judge(kind, r.text)
      const ok = v.startsWith('✓')
      if (ok) stats.ok++; else stats.dead++
      console.log(`HTTP${String(r.status).padEnd(4)} ${String(Date.now() - t).padStart(5)}ms  ${v}`)
    } catch (e) {
      stats.dead++
      const msg = e.name === 'AbortError' ? '超时 12s' : (e.message || '').slice(0, 55)
      console.log(`  ${' '.repeat(4)} ${String(Date.now() - t).padStart(5)}ms  ✗ ${msg}`)
    }
  }
  console.log(`\n可用 ${stats.ok} / 失效 ${stats.dead}`)
})()
