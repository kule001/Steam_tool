'use strict'
/**
 * 增量更新：只下载变化的文件 / 打二进制补丁。
 *
 * 实测收益：271.5MB 产物里，1.13.0 → 1.13.1 只变了 app.asar（3.6MB）和 exe 的 64 字节，
 * 全量包 113MB，增量只要 3.6MB（省 98.7%）。
 *
 * 前置条件：打包时必须关掉 asar 完整性校验（scripts/after-pack.js 翻转 fuses），
 * 否则替换 asar 会被 Electron 拒绝启动。
 *
 * 过渡约定：patch.json 里的 minBase 表示「从哪个版本起才支持增量」。
 * 1.13.x 那批 exe 还开着完整性校验，必须全量升级到 1.14.0，
 * 之后（1.14.0 → 1.14.1 …）才能走增量。
 */
const fs = require('node:fs')
const path = require('node:path')

/** 版本号比较 */
function cmpVersion(a, b) {
  const pa = String(a || '0').replace(/^v/i, '').split('.').map((n) => parseInt(n, 10) || 0)
  const pb = String(b || '0').replace(/^v/i, '').split('.').map((n) => parseInt(n, 10) || 0)
  for (let i = 0; i < Math.max(pa.length, pb.length); i += 1) {
    const d = (pa[i] || 0) - (pb[i] || 0)
    if (d) return d
  }
  return 0
}

/** 当前版本能否对 from 这个基准用增量 */
function canUsePatch(current, patch) {
  if (!patch || !patch.from) return false
  if (String(patch.from).replace(/^v/i, '') !== String(current).replace(/^v/i, '')) return false
  const minBase = String(patch.minBase || '')
  if (minBase && cmpVersion(current, minBase) < 0) return false
  return Array.isArray(patch.files) || Array.isArray(patch.patches)
}

/** 需要的资产名（用于在 release assets 里找对应的下载条目） */
function requiredAssets(patch) {
  const names = new Set()
  for (const f of patch.files || []) if (f.asset) names.add(f.asset)
  return [...names]
}

/**
 * 把补丁里列出的文件下载到 staged 目录，并把补丁数据写成 .patches.json，
 * 由重启后的 applyPendingUpdate 一次性应用。
 */
async function preparePatch(patch, stagedDir, downloadOne, log) {
  const say = typeof log === 'function' ? log : () => {}
  fs.mkdirSync(stagedDir, { recursive: true })

  const fileList = patch.files || []
  for (let i = 0; i < fileList.length; i += 1) {
    const f = fileList[i]
    const dest = path.join(stagedDir, ...f.path.split('/'))
    fs.mkdirSync(path.dirname(dest), { recursive: true })
    say(`下载 ${f.path}（${(f.size / 1048576).toFixed(2)} MB）`)
    // 关键：不能直接往 xxx.asar 写。
    // Electron 的 fs 层对 .asar 路径有特殊处理（asar 驱动会把它当成 asar 包解析），
    // 写流一打开就抛 `Invalid package ...app.asar`，导致增量更新每次都失败回退全量。
    // 所以先写 .part，下完再改名——改名不触发 asar 驱动的解析。
    const tmp = dest + '.part'
    await downloadOne(f.asset, tmp, i, fileList.length)
    fs.rmSync(dest, { force: true })
    fs.renameSync(tmp, dest)
  }

  // 二进制补丁
  if (patch.patches && patch.patches.length) {
    fs.writeFileSync(path.join(stagedDir, '.patches.json'), JSON.stringify(patch.patches, null, 2))
  }
  return { files: fileList.length, patches: (patch.patches || []).length }
}

/** 把二进制补丁打到目标文件上（open/write 到指定偏移） */
function applyBinaryPatches(rootDir, stagedDir, log) {
  const say = typeof log === 'function' ? log : () => {}
  const pf = path.join(stagedDir, '.patches.json')
  if (!fs.existsSync(pf)) return { applied: 0, skipped: 0 }

  let list = []
  try {
    list = JSON.parse(fs.readFileSync(pf, 'utf8'))
  } catch (_) {
    return { applied: 0, skipped: 0 }
  }

  let applied = 0
  let skipped = 0
  for (const p of list) {
    const target = path.join(rootDir, ...String(p.path).split('/'))
    try {
      if (!fs.existsSync(target)) {
        skipped += 1
        continue
      }
      const buf = fs.readFileSync(target)
      const fromBuf = Buffer.from(p.from, 'base64')
      const toBuf = Buffer.from(p.to, 'base64')
      if (buf.length < p.offset + fromBuf.length) {
        say(`补丁跳过 ${p.path}：文件长度不符`)
        skipped += 1
        continue
      }
      // 关键校验：本地这段字节必须等于“旧值”，否则说明版本不对，宁可跳过也不能写坏
      const cur = buf.subarray(p.offset, p.offset + fromBuf.length)
      if (!cur.equals(fromBuf)) {
        say(`补丁跳过 ${p.path}：本地字节与旧版本不符（可能已升过级）`)
        skipped += 1
        continue
      }
      toBuf.copy(buf, p.offset)
      fs.writeFileSync(target, buf)
      applied += 1
      say(`已打补丁 ${p.path} @0x${p.offset.toString(16)}（${toBuf.length} 字节）`)
    } catch (e) {
      say(`补丁失败 ${p.path}：${e.message}`)
      skipped += 1
    }
  }
  return { applied, skipped }
}

module.exports = { cmpVersion, canUsePatch, requiredAssets, preparePatch, applyBinaryPatches }
