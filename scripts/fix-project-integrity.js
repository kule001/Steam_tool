'use strict'
/**
 * 批量把整个项目的完整性标签提升回「中等」。
 *
 * 为什么需要：整个项目目录（源码、bat、脚本）都带着「低完整性（Low Mandatory Level）」标签，
 * Windows 规定从低完整性文件启动的进程一定是低完整性令牌 → 连 D:\SteamVaultData 的日志都写不了，
 * 更别说 Steam 目录了。
 *
 * 用法：
 *   node scripts/fix-project-integrity.js            # 修项目（排除 node_modules 与产物目录）
 *   node scripts/fix-project-integrity.js <目录...>   # 修指定目录
 */
const fs = require('node:fs')
const path = require('node:path')
const { execFileSync } = require('node:child_process')

const root = path.join(__dirname, '..')

const SKIP_DIRS = new Set([
  'node_modules', '.git', 'dist', 'release', 'release2', 'out', 'app', 'portable',
  'rel-v', 'relv2', 'app-out', 'app-out2', 'app-out3', 'app-tmp', '.tmp',
])

const EXTS = new Set([
  '.exe', '.dll', '.asar', '.bat', '.cmd', '.js', '.ts', '.tsx', '.jsx', '.json',
  '.yml', '.yaml', '.html', '.css', '.md', '.txt', '.node', '.png', '.ico', '.svg',
])

function labelOf(file) {
  try {
    const out = execFileSync('icacls', [file], { encoding: 'utf8', windowsHide: true, timeout: 15000 })
    if (/High Mandatory/i.test(out)) return 'High'
    if (/Medium Mandatory/i.test(out)) return 'Medium'
    if (/Low Mandatory/i.test(out)) return 'Low'
    return ''
  } catch (_) {
    return ''
  }
}

function setMedium(file) {
  try {
    execFileSync('icacls', [file, '/setintegritylevel', 'M'], { encoding: 'utf8', windowsHide: true, timeout: 15000 })
    return true
  } catch (_) {
    return false
  }
}

function scan(target, list, depth) {
  let entries = []
  try {
    entries = fs.readdirSync(target, { withFileTypes: true })
  } catch (_) {
    return list
  }
  for (const e of entries) {
    const full = path.join(target, e.name)
    if (e.isDirectory()) {
      if (SKIP_DIRS.has(e.name)) continue
      if (depth < 6) scan(full, list, depth + 1)
    } else if (EXTS.has(path.extname(e.name).toLowerCase()) || e.name.endsWith('.asar')) {
      list.push(full)
    }
  }
  return list
}

function main() {
  const args = process.argv.slice(2)
  const targets = args.length ? args.map((p) => path.resolve(p)) : [root]

  let checked = 0
  let fixed = 0
  const failed = []

  for (const t of targets) {
    if (!fs.existsSync(t)) continue
    // 目录本身也可能有标签
    const dirLabel = labelOf(t)
    if (dirLabel === 'Low') {
      if (setMedium(t)) {
        fixed++
        console.log('  目录已提升：' + path.relative(root, t) || t)
      } else {
        failed.push(t + '（目录）')
      }
    }

    for (const f of scan(t, [], 0)) {
      checked++
      const label = labelOf(f)
      if (!label || label !== 'Low') continue
      if (setMedium(f)) {
        fixed++
        if (fixed <= 10) console.log('  已修正 ' + path.relative(root, f))
      } else {
        failed.push(path.relative(root, f))
      }
    }
  }

  console.log(`\n检查 ${checked} 个文件，修正 ${fixed} 个`)
  if (failed.length) {
    console.log('修正失败（需要管理员权限）：')
    failed.slice(0, 10).forEach((f) => console.log('  ' + f))
    process.exitCode = 1
  } else if (fixed) {
    console.log('✓ 全部恢复为「中等完整性」：双击启动即为普通权限，不会再出现 EPERM 或写不了日志')
  }
}

main()
