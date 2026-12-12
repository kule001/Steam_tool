'use strict'
/**
 * 修正可执行文件的完整性标签（Integrity Level）。
 *
 * 为什么需要：npm 下载的 electron 发行包里的 exe 继承了 Zone.Identifier，
 * 被打上「低完整性（Low Mandatory Level）」标签。Windows 规定：**从低完整性
 * 标记的文件启动的进程，运行时令牌一定是低完整性**，哪怕你是管理员双击启动。
 *
 * 后果：低完整性进程写不了 Medium 级别的目录（例如 D:\steam\config\lua），
 * 表现为 `EPERM: operation not permitted`，而目录的 ACL 看起来完全正常。
 *
 * 这个脚本把目标目录里的 exe / dll / asar / bat 全部提升回「中等完整性」。
 *
 * 用法：
 *   node scripts/fix-integrity.js [目录...]        # 默认修 app 目录与 electron 发行版
 */
const fs = require('node:fs')
const path = require('node:path')
const { execFileSync } = require('node:child_process')

const root = path.join(__dirname, '..')

const DEFAULT_TARGETS = [
  path.join(root, 'app'),
  path.join(root, 'node_modules', 'electron', 'dist'),
]

const EXTS = new Set(['.exe', '.dll', '.asar', '.bat', '.cmd', '.node'])
const SKIP_DIR = new Set(['locales', 'swiftshader'])

function collect(dir, out) {
  let entries = []
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true })
  } catch (_) {
    return out
  }
  for (const e of entries) {
    const full = path.join(dir, e.name)
    if (e.isDirectory()) {
      if (!SKIP_DIR.has(e.name)) collect(full, out)
    } else if (EXTS.has(path.extname(e.name).toLowerCase())) {
      out.push(full)
    }
  }
  return out
}

/** 读取文件的完整性标签，返回 'Low' | 'Medium' | 'High' | '' */
function labelOf(file) {
  try {
    const out = execFileSync('icacls', [file], { encoding: 'utf8', windowsHide: true, timeout: 15000 })
    const m = /Mandatory Label[^\r\n]*/i.exec(out)
    if (!m) return ''
    if (/High Mandatory/i.test(m[0])) return 'High'
    if (/Medium Mandatory/i.test(m[0])) return 'Medium'
    if (/Low Mandatory/i.test(m[0])) return 'Low'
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

function main() {
  const argv = process.argv.slice(2)
  // --dirs：只修目录本身的标签（快，适合启动时调用；子文件靠继承）
  const dirsOnly = argv.includes('--dirs')
  const list = argv.filter((a) => a !== '--dirs')
  const targets = list.length ? list.map((p) => path.resolve(p)) : DEFAULT_TARGETS

  if (dirsOnly) {
    let n = 0
    for (const t of targets) {
      if (!fs.existsSync(t)) continue
      const label = labelOf(t)
      if (label !== 'Low') continue
      if (setMedium(t)) {
        n++
        console.log('  目录标签已提升：' + path.relative(root, t))
      }
    }
    console.log(n ? '✓ 目录完整性标签已恢复为「中等」' : '目录完整性标签正常')
    return
  }
  let checked = 0
  let fixed = 0
  const failed = []

  for (const t of targets) {
    if (!fs.existsSync(t)) continue
    const files = fs.statSync(t).isDirectory() ? collect(t, []) : [t]
    for (const f of files) {
      checked++
      const label = labelOf(f)
      if (!label || label === 'Medium' || label === 'High') continue
      if (setMedium(f)) {
        fixed++
        if (fixed <= 8) console.log('  已修正 ' + path.relative(root, f) + '（' + label + ' → Medium）')
      } else {
        failed.push(path.relative(root, f))
      }
    }
  }

  console.log(`\n检查 ${checked} 个文件，修正 ${fixed} 个`)
  if (failed.length) {
    console.log('以下文件修正失败（需要管理员权限）：')
    failed.slice(0, 10).forEach((f) => console.log('  ' + f))
    process.exitCode = 1
  } else if (fixed) {
    console.log('✓ 完整性标签已全部恢复为「中等」，双击启动即为普通权限，不会再出现 EPERM')
  }
}

main()
