'use strict'
/** 模拟客户端：查 latest → 找 patch 资产 → 校验内容 */
const { rawRequest } = require('../electron/core/net')
const API = 'https://api.github.com/repos/kule001/Steam_tool'

;(async () => {
  const res = await rawRequest(API + '/releases/latest', {
    timeout: 25000,
    headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'SteamVault' },
  })
  if (res.status !== 200) {
    console.log('  latest 查询 HTTP ' + res.status)
    return
  }
  const j = JSON.parse(res.buffer.toString('utf8'))
  console.log('  latest: ' + j.tag_name)
  const patches = (j.assets || []).filter((a) => /^patch-.*\.json$/i.test(a.name))
  console.log('  patch 资产: ' + (patches.map((x) => x.name).join(', ') || '(无)'))
  if (patches.length) {
    const r = await rawRequest(API + '/releases/assets/' + patches[0].id, {
      timeout: 60000,
      headers: { Accept: 'application/octet-stream', 'User-Agent': 'SteamVault' },
    })
    if (r.status !== 200) {
      console.log('  patch 下载 HTTP ' + r.status)
      return
    }
    const q = JSON.parse(r.buffer.toString('utf8'))
    console.log('  from=' + q.from + ' to=' + q.to + ' minBase=' + (q.minBase || q.min_base || '?'))
    console.log('  补丁体积 ' + (r.buffer.length / 1048576).toFixed(2) + 'MB')
  }
  const k = (j.assets || []).find((a) => /OpenSteamTool-.*full\.zip$/i.test(a.name))
  console.log('  内核包: ' + (k ? k.name + ' ' + (k.size / 1048576).toFixed(2) + 'MB' : '(当前 release 无，走历史 release)'))
})()
