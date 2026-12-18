'use strict'
/**
 * 实测各类 Steam 入库清单源的当前可用性。
 *
 * 分三类：
 *   A. lua 清单源 —— 按 appid 直接返回可用 lua（软件配置 → 在线源）
 *   B. ZIP 清单库 —— 整个分支快照包
 *   C. 清单请求码源 —— GID → request code
 *
 * 用法：node scripts/probe-lua-sources.js [appid ...]
 */
const { getText } = require('../electron/core/net')

const APPS = process.argv.slice(2).length ? process.argv.slice(2) : ['2103140', '431960', '1091500']

/** A. lua 清单源：{appid} 会被替换 */
const LUA_SOURCES = [
  { k: 'maniluahub', t: 'https://maniluahub.com/api/files/{appid}/lua' },
  { k: 'steamtools.games', t: 'https://steamtools.games/api/files/{appid}/lua' },
  { k: 'ManifestHub2', t: 'https://gcore.jsdelivr.net/gh/SSMG64/ManifestHub2@{appid}/{appid}.lua' },
  { k: 'ManifestHub3', t: 'https://gcore.jsdelivr.net/gh/steamtools-games/ManifestHub3@{appid}/{appid}.lua' },
  { k: 'ManifestHubFork', t: 'https://gcore.jsdelivr.net/gh/zhouchentao666/ManifestHubFork@{appid}/{appid}.lua' },
  // 候选源（社区常见，测完才知道能不能用）
  { k: 'ManifestHub2-fastly', t: 'https://fastly.jsdelivr.net/gh/SSMG64/ManifestHub2@{appid}/{appid}.lua' },
  { k: 'steamtools-gh-pages', t: 'https://steamtools-games.github.io/ManifestHub3/{appid}/{appid}.lua' },
  { k: 'ghproxy-ManifestHub2', t: 'https://gh-proxy.com/https://raw.githubusercontent.com/SSMG64/ManifestHub2/{appid}/{appid}.lua' },
]

/** B. ZIP 清单库 */
const ZIP_SOURCES = [
  { k: 'SSMG64/ManifestHub2', t: 'https://api.github.com/repos/SSMG64/ManifestHub2/contents?ref={appid}' },
  { k: 'Auiowu/ManifestAutoUpdate', t: 'https://api.github.com/repos/Auiowu/ManifestAutoUpdate/contents?ref={appid}' },
]

/** C. 请求码 */
const CODE_SOURCES = [
  { k: 'wudrm', t: 'http://gmrc.wudrm.com/manifest/{gid}' },
  { k: '20770407', t: 'https://20770407.xyz/manifest/2103141/{gid}' },
  { k: 'opensteamtool', t: 'https://manifest.opensteamtool.com/{gid}' },
  { k: 'steamrun', t: 'https://manifest.steam.run/api/manifest/{gid}' },
]

const GID = '8237188497619952451'

/** 判断一段文本是不是有效 lua 清单（有 addappid 且不是全 0 占位） */
function judgeLua(text) {
  const s = String(text || '')
  if (!s.trim()) return '空'
  const ids = [...s.matchAll(/addappid\s*\(\s*(\d{1,20})\s*(?:,|\))/g)].map((m) => m[1])
  if (!ids.length) return /function\s+\w/.test(s) ? '辅助脚本(无 addappid)' : '非 lua'
  const real = ids.filter((x) => x !== '0' && x !== '00000000')
  if (!real.length) return '⚠ 全0占位'
  const hasKey = /addappid\s*\(\s*\d+\s*,\s*\d+\s*,\s*"[0-9a-fA-F]{32,}"/.test(s)
  const hasGid = /setManifestid\s*\(/.test(s)
  return `✓ app ${ids.length} 个 · 密钥 ${hasKey ? '有' : '无'} · 清单 ${hasGid ? '有' : '无'}`
}

async function probe(label, url, judge) {
  const t = Date.now()
  try {
    const r = await getText(url, { timeout: 12000 })
    const verdict = r.status === 200 ? judge(r.text) : 'HTTP ' + r.status
    console.log(`  ${verdict.startsWith('✓') ? '✓' : '·'} ${label.padEnd(24)} ${String(r.status).padEnd(4)} ${String(Date.now() - t).padStart(5)}ms  ${verdict}`)
    if (r.status === 200 && r.text) {
      const head = r.text.trim().split('\n').find((l) => l.trim() && !l.startsWith('--')) || ''
      if (head) console.log(`      ${head.slice(0, 90)}`)
    }
  } catch (e) {
    console.log(`  ✗ ${label.padEnd(24)} ${' '.repeat(4)} ${String(Date.now() - t).padStart(5)}ms  ${(e.message || '').slice(0, 60)}`)
  }
}

;(async () => {
  console.log(`AppID: ${APPS.join(', ')}`)
  console.log('\n=== A. lua 清单源 ===')
  for (const app of APPS) {
    console.log(`\n[${app}]`)
    for (const s of LUA_SOURCES) await probe(s.k, s.t.replace(/\{appid\}/g, app), judgeLua)
  }

  console.log('\n=== B. ZIP 清单库（GitHub contents API 探分支 existence）===')
  for (const app of [APPS[0]]) {
    for (const s of ZIP_SOURCES) await probe(s.k, s.t.replace(/\{appid\}/g, app), (t) => {
      try {
        const j = JSON.parse(t)
        return Array.isArray(j) ? `✓ 分支存在，${j.length} 个文件` : '非数组响应'
      } catch (_) {
        return '非 JSON'
      }
    })
  }

  console.log('\n=== C. 清单请求码 ===')
  for (const s of CODE_SOURCES) {
    await probe(s.k, s.t.replace(/\{gid\}/g, GID), (t) => (/^\d{6,}$/.test(t.trim()) ? '✓ code=' + t.trim().slice(0, 12) + '…' : '非纯数字：' + t.trim().slice(0, 30)))
  }
})()
