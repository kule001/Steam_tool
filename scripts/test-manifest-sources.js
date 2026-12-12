'use strict'
/** 实测各清单请求码（manifest request code）上游源当前是否可用。 */
const gid = '8237188497619952451'
const srcs = [
  ['wudrm', `http://gmrc.wudrm.com/manifest/${gid}`, 'plain'],
  ['opensteamtool', `https://manifest.opensteamtool.com/${gid}`, 'plain'],
  ['steamrun', `https://manifest.steam.run/api/manifest/${gid}`, 'json'],
  ['20770407', `https://20770407.xyz/manifest/2103141/${gid}`, 'plain'],
  ['steamtools-games', `https://manifest.steamtools.games/api/manifest/${gid}`, 'json'],
  ['wudrm-https', `https://gmrc.wudrm.com/manifest/${gid}`, 'plain'],
  ['manifestdex', `https://manifest.dex.garyexistence.top/api/v1/manifest/${gid}`, 'json'],
]

;(async () => {
  for (const [name, url, kind] of srcs) {
    const t = Date.now()
    try {
      const c = new AbortController()
      const to = setTimeout(() => c.abort(), 12000)
      const r = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0' }, signal: c.signal })
      clearTimeout(to)
      const txt = (await r.text()).trim()
      let code = ''
      if (kind === 'json') {
        try {
          const j = JSON.parse(txt)
          code = String(j.content || j.code || j.manifest_code || j.request_code || '')
        } catch (_) {}
      }
      if (!code && /^\d+$/.test(txt)) code = txt
      if (!code) {
        const m = txt.match(/(\d{6,})/)
        code = m ? m[1] : ''
      }
      console.log(
        `${code ? '✓' : '✗'} ${name.padEnd(16)} HTTP${String(r.status).padEnd(4)}${Date.now() - t}ms  code=${code || '(无)'}  body=${txt.slice(0, 40).replace(/\n/g, ' ')}`
      )
    } catch (e) {
      console.log(`✗ ${name.padEnd(16)} ${e.name === 'AbortError' ? '超时 12s' : (e.message || '').slice(0, 40)}`)
    }
  }
})()
