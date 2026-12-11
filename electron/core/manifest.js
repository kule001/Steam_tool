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

async function fetchManifestCode(gid, providerKey = 'wudrm', opts = {}) {
  const key = String(providerKey || '').trim()
  const provider = PROVIDERS[key]
  if (!provider) throw new Error('未知的清单提供方：' + key)
  if (!/^\d{1,20}$/.test(String(gid).trim())) throw new Error('GID 必须是纯数字')

  const url = provider.build(String(gid).trim(), opts)
  const started = Date.now()
  log('info', `查询清单请求码 GID=${gid} ← ${provider.label}`)
  const res = await getText(url, { timeout: 12000 })
  const elapsed = Date.now() - started
  const code = res.status === 200 ? parseCode(provider.parse, res.text) : ''
  return {
    ok: !!code,
    gid: String(gid),
    provider: key,
    providerLabel: provider.label,
    url,
    status: res.status,
    code,
    elapsed,
    raw: String(res.text || '').slice(0, 400),
  }
}

module.exports = { PROVIDERS, fetchManifestCode, parseCode }
