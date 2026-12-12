'use strict'
/**
 * 增量更新路由：从 Release 里找 patch-*.json，能用就只下变化的文件。
 *
 * 依赖由调用方注入（避免和 updater.js 循环 require）：
 *   { repoApi, rawRequest, downloadWithProgress, updateDir, emit, log, version }
 */
const fs = require('node:fs')
const path = require('node:path')
const patch = require('./patch')

function createPatchRoute(deps) {
  const { repoApi, rawRequest, downloadWithProgress, updateDir, emit, log, version } = deps

  return async function tryPatchRoute() {
    const cur = String(version || '')
    let assets = []

    // 1) 拿 release 资产列表
    try {
      const res = await rawRequest(repoApi + '/releases/latest', {
        timeout: 20000,
        headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'SteamVault' },
      })
      if (res.status !== 200) return null
      const rel = JSON.parse(res.buffer.toString('utf8'))
      assets = Array.isArray(rel.assets) ? rel.assets : []
    } catch (_) {
      return null
    }

    const patchAsset = assets.find((a) => /^patch-.*\.json$/i.test(a.name))
    if (!patchAsset) return null

    // 2) 下补丁清单
    let doc = null
    try {
      const r = await rawRequest(repoApi + '/releases/assets/' + patchAsset.id, {
        timeout: 30000,
        headers: { Accept: 'application/octet-stream', 'User-Agent': 'SteamVault' },
      })
      if (r.status !== 200) return null
      doc = JSON.parse(r.buffer.toString('utf8'))
    } catch (_) {
      return null
    }

    // 3) 能不能用这个补丁
    if (!patch.canUsePatch(cur, doc)) {
      log(
        'info',
        '增量不可用（当前 ' +
          cur +
          ' / 基线 ' +
          doc.from +
          ' / 最低 ' +
          (doc.minBase || '-') +
          '），走全量'
      )
      return null
    }
    if (patch.cmpVersion(doc.to, cur) <= 0) return null

    const need = patch.requiredAssets(doc)
    const byName = new Map(assets.map((a) => [a.name, a]))
    const missing = need.filter((n) => !byName.has(n))
    if (missing.length) {
      log('warn', '增量缺少资产：' + missing.join(', ') + '，走全量')
      return null
    }

    // 4) 准备暂存目录
    const dir = updateDir()
    const staged = path.join(dir, 'staged')
    try {
      fs.rmSync(staged, { recursive: true, force: true })
    } catch (_) {}
    fs.mkdirSync(staged, { recursive: true })

    const totalBytes = (doc.files || []).reduce((n, it) => n + (it.size || 0), 0)
    log(
      'info',
      '走增量更新 ' + cur + ' → ' + doc.to + '：需下载 ' + (totalBytes / 1048576).toFixed(2) + ' MB'
    )

    let doneBytes = 0
    const downloadOne = async (assetName, dest, idx, total) => {
      const a = byName.get(assetName)
      if (!a) throw new Error('缺少资产 ' + assetName)
      await downloadWithProgress(repoApi + '/releases/assets/' + a.id, dest, (got, _tot, speed) => {
        const all = doneBytes + got
        const pct = totalBytes ? Math.round((all / totalBytes) * 100) : 0
        emit({
          downloading: true,
          percent: pct,
          transferred: all,
          total: totalBytes,
          speed: speed || 0,
          message:
            '增量更新 ' +
            (idx + 1) +
            '/' +
            total +
            '：' +
            (all / 1048576).toFixed(1) +
            ' / ' +
            (totalBytes / 1048576).toFixed(1) +
            ' MB',
        })
      })
      doneBytes += a.size || 0
    }

    await patch.preparePatch(doc, staged, downloadOne, (msg) => log('info', msg))

    fs.writeFileSync(
      path.join(dir, 'pending.json'),
      JSON.stringify({ version: doc.to, staged, incremental: true, at: Date.now() })
    )

    emit({
      downloading: false,
      downloaded: true,
      percent: 100,
      version: doc.to,
      message:
        '增量包已下载（' + (totalBytes / 1048576).toFixed(1) + ' MB），重启后自动应用',
    })
    return { ok: true, version: doc.to, incremental: true, bytes: totalBytes, staged }
  }
}

module.exports = { createPatchRoute }
