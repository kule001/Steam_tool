'use strict'
/**
 * 清单请求码（manifest request code）查询
 * OpenSteamTool 运行时需要它才能下载「受保护」的 manifest
 */
const { getText } = require('./net')
const { log } = require('./util')

const PROVIDERS = {
  opensteamtool: {
    label: 'OpenSteamTool 官方',
    build: (gid) => `https://manifest.opensteamtool.com/${gid}`,
    parse: 'plain',
  },
  steamrun: {
    label: 'SteamRun',
    build: (gid) => `https://manifest.steam.run/api/manifest/${gid}`,
    parse: 'json',
  },
  wudrm: {
    label: 'WUDRM（国内推荐）',
    build: (gid) => `http://gmrc.wudrm.com/manifest/${gid}`,
    parse: 'plain',
  },
  // ManifestDeX 生态里常用的备用源，需要 depot_id
  x20770407: {
    label: '20770407（需 depot_id）',
    build: (gid, opts) => `https://20770407.xyz/manifest/${(opts && opts.depotId) || '0'}/${gid}`,
    parse: 'plain',
  },
}

function parseCode(kind, text) {
  const body = String(text || '').trim()
  if (!body) return ''
  if (kind === 'json') {
    try {
      const j = JSON.parse(body)
      const c = String(j.content || j.code || j.manifest_code || j.request_code || '').trim()
      return /^\d+$/.test(c) ? c : ''
    } catch (_) {
      const m = body.match(/"content"\s*:\s*"?(\d+)"?/)
      return m ? m[1] : ''
    }
  }
  if (/^\d+$/.test(body)) return body
  const m = body.match(/(\d{6,})/)
  return m ? m[1] : ''
}

/**
 * 降级链：首选源失败时依次尝试这些。
 *
 * 为什么需要：wudrm 走的是 Cloudflare，实测**间歇性 522**（同一 gid 隔几分钟就又能通），
 * 单源失败不该让整条入库链路断掉。
 *
 * 链里只放**实测当前可用**的源：
 *   ✓ wudrm       —— 国内可通，但会间歇 522
 *   ✓ 20770407    —— 国内可通，**需要 depotId**（没有就跳过）
 *   ✗ opensteamtool —— 实测 HTTP 403（Cloudflare 拦截）
 *   ✗ steamrun      —— 实测 HTTP 500（Failed to fetch upstream）
 * 坏源留在链里只会白等 12 秒超时，所以不放。
 */
const FALLBACK_ORDER = ['wudrm', 'x20770407']

async function fetchManifestCode(gid, providerKey = 'wudrm', opts = {}) {
  const key = String(providerKey || '').trim()
  if (!PROVIDERS[key]) throw new Error('未知的清单提供方：' + key)
  if (!/^\d{1,20}$/.test(String(gid).trim())) throw new Error('GID 必须是纯数字')

  const gidStr = String(gid).trim()
  // 首选源 → 降级链里剩下的（去重、保持顺序）
  const chain = [key].concat(FALLBACK_ORDER.filter((k) => k !== key && PROVIDERS[k]))
  const tried = []
  let last = null

  for (const k of chain) {
    const provider = PROVIDERS[k]
    // 需要 depotId 的源在拿不到 depotId 时直接跳过
    if (/depot_id|depotId/.test(provider.label) && !(opts && opts.depotId)) continue
    const url = provider.build(gidStr, opts)
    const started = Date.now()
    log('info', `查询清单请求码 GID=${gidStr} ← ${provider.label}`)
    try {
      const res = await getText(url, { timeout: 12000 })
      const elapsed = Date.now() - started
      const code = res.status === 200 ? parseCode(provider.parse, res.text) : ''
      const result = {
        ok: !!code,
        gid: gidStr,
        provider: k,
        providerLabel: provider.label,
        url,
        status: res.status,
        code,
        elapsed,
        raw: String(res.text || '').slice(0, 400),
        tried,
      }
      if (code) {
        if (tried.length) log('info', `清单请求码由备用源 ${provider.label} 提供（前面 ${tried.length} 个源失败）`)
        return result
      }
      tried.push(`${provider.label}: HTTP ${res.status}`)
      last = result
    } catch (e) {
      tried.push(`${provider.label}: ${e.message}`)
      last = {
        ok: false,
        gid: gidStr,
        provider: k,
        providerLabel: provider.label,
        url,
        status: 0,
        code: '',
        elapsed: Date.now() - started,
        raw: e.message,
        tried: tried.slice(),
      }
    }
  }
  if (last) {
    last.tried = tried
    return last
  }
  throw new Error('所有清单请求码上游都不可用')
}

module.exports = { PROVIDERS, fetchManifestCode, parseCode, FALLBACK_ORDER }
