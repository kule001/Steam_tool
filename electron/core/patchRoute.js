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

    // 2) 找出所有补丁清单，挑「基线正好等于当前版本」的那个
    //    一次发布可能同时挂多个补丁（1.15.0→1.15.2、1.15.1→1.15.2），
    //    只取第一个会漏掉一部分用户，所以这里遍历匹配。
    const patchAssets = assets.filter((a) => /^patch-.*\.json$/i.test(a.name))
    if (!patchAssets.length) return null

    let doc = null
    for (const pa of patchAssets) {
      try {
        const r = await rawRequest(repoApi + '/releases/assets/' + pa.id, {
          timeout: 30000,
          headers: { Accept: 'application/octet-stream', 'User-Agent': 'SteamVault' },
        })
        if (r.status !== 200) continue
        const cand = JSON.parse(r.buffer.toString('utf8'))
        if (patch.canUsePatch(cur, cand)) {
          doc = cand
          log('info', '命中补丁 ' + pa.name)
          break
        }
      } catch (_) {
        // 单个补丁坏了不影响试下一个
      }
    }
    if (!doc) return null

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
