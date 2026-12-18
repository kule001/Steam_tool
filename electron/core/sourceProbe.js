'use strict'
/**
 * 配置页「测试连通性」用：对在线源模板逐个实测，判断返回的到底是不是有效 lua。
 *
 * 不是简单 ping：必须确认返回内容里有非 0 的 addappid，才算这个源对这个游戏真的可用。
 * 判定分档：
 *   ok    有效 lua（有非 0 的 addappid）
 *   empty 全 0 占位（源活着但没收录这个游戏）
 *   miss  404（没收录，最干净的情况）
 *   fail  网络层失败 / HTTP 错误
 */
const { getText } = require('./net')

/** 测试用的 AppID：覆盖老游戏 + 新游戏，避免单个游戏没收录造成误判 */
const PROBE_APPS = ['1091500', '431960']

/** 判断一段文本是否是有效 lua 清单 */
function judgeLua(text) {
  const s = String(text || '')
  if (!s.trim()) return { level: 'fail', detail: '空响应' }
  const ids = [...s.matchAll(/addappid\s*\(\s*(\d{1,20})\s*(?:,|\))/g)].map((m) => m[1])
  if (!ids.length) {
    if (/\bfunction\s+[A-Za-z_]/.test(s)) return { level: 'empty', detail: '辅助脚本（无 addappid）' }
    return { level: 'fail', detail: '非 lua 内容' }
  }
  const real = ids.filter((x) => x !== '0' && x !== '00000000')
  if (!real.length) return { level: 'empty', detail: `全 0 占位（${ids.length} 条）` }
  const hasKey = /addappid\s*\(\s*\d+\s*,\s*\d+\s*,\s*"[0-9a-fA-F]{32,}"/.test(s)
  const hasGid = /setManifestid\s*\(/.test(s)
  return {
    level: 'ok',
    detail: `${real.length} 个 app${hasKey ? ' · 有密钥' : ''}${hasGid ? ' · 有清单' : ''}`,
    bytes: Buffer.byteLength(s, 'utf8'),
  }
}

/**
 * 测一个模板。
 * @param {string} tpl  含 {appid} 占位符的模板
 * @param {string[]} apps 要测的 AppID 列表（默认 PROBE_APPS）
 */
async function probeTemplate(tpl, apps) {
  const t = String(tpl || '').trim()
  const idList = Array.isArray(apps) && apps.length ? apps : PROBE_APPS
  if (!t) return { template: t, level: 'fail', detail: '空模板', results: [] }

  const results = []
  for (const app of idList) {
    const url = t.replace(/\{appid\}/gi, app).replace(/\{APPID\}/g, app)
    const started = Date.now()
    try {
      const res = await getText(url, { timeout: 10000 })
      const ms = Date.now() - started
      let verdict
      if (res.status !== 200) {
        verdict = { level: res.status === 404 ? 'miss' : 'fail', detail: 'HTTP ' + res.status }
      } else {
        verdict = judgeLua(res.text)
      }
      results.push({ appId: app, url, status: res.status, ms, ...verdict })
    } catch (e) {
      results.push({
        appId: app,
        url,
        status: 0,
        ms: Date.now() - started,
        level: 'fail',
        detail: (e.name === 'AbortError' ? '超时 10s' : e.message || '网络错误').slice(0, 60),
      })
    }
  }

  // 总体判定：任一 AppID 拿到有效 lua 就算这个源 ok；
  // 否则若全是 404/全0 → 当前测试游戏没收录（empty）；有网络错误 → fail
  const ok = results.filter((r) => r.level === 'ok')
  const detail = ok.map((r) => `${r.appId} ${r.detail}`).join('；')
  let level = 'fail'
  if (ok.length) level = 'ok'
  else if (results.length && results.every((r) => r.level === 'miss' || r.level === 'empty')) level = 'empty'
  return { template: t, level, detail: detail || results.map((r) => `${r.appId}: ${r.detail}`).join('；'), results }
}

/** 批量测多个模板 */
async function probeTemplates(templates, apps) {
  const list = (templates || []).filter((x) => String(x || '').trim())
  if (!list.length) return { items: [], summary: '没有配置在线源' }
  const items = []
  for (const t of list) items.push(await probeTemplate(t, apps))
  const ok = items.filter((i) => i.level === 'ok').length
  const empty = items.filter((i) => i.level === 'empty').length
  const fail = items.filter((i) => i.level === 'fail').length
  return {
    items,
    summary: `可用 ${ok} · 未收录 ${empty} · 失败 ${fail}（共 ${items.length} 个源）`,
    ok,
    empty,
    fail,
    probeApps: Array.isArray(apps) && apps.length ? apps : PROBE_APPS,
  }
}

module.exports = { PROBE_APPS, judgeLua, probeTemplate, probeTemplates }
