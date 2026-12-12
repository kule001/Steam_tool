'use strict'
/**
 * 应用已下载好的更新包：把暂存的新版本覆盖到程序目录。
 *
 * 为什么要独立成文件：这段逻辑要在**启动早期**执行（此时上一个进程已退出、
 * exe 不再被 Windows 锁住，才能安全替换），而且要能被单独测试。
 * 刻意不依赖 electron 的 app 对象，程序目录由调用方传入。
 */
const fs = require('node:fs')
const path = require('node:path')

/** 这些文件要替换（其余数据目录不动） */
const REPLACE_PATTERNS = [/^SteamVault\.exe$/i, /^resources[\/\\]/i]

/**
 * 复制文件；目标以 .asar 结尾时先写 .part 再改名。
 *
 * Electron 的 fs 层对 .asar 路径有特殊处理：往 xxx.asar 写数据时，asar 驱动会把这个路径
 * 当成「要写入一个 asar 包」来解析，直接抛 `Invalid package ...app.asar`。
 * 后果是 `copyFileSync(..., dst.asar)` 必定失败——这正是之前下载完 113MB、重启后版本号
 * 却还停在 1.14.0 的原因（替换那步静默失败，只在日志里留了 warn）。
 * rename 不经过 asar 驱动解析，所以用 .part 中转。
 */
function copyViaTemp(src, dst) {
  if (!/\.asar$/i.test(dst)) {
    fs.copyFileSync(src, dst)
    return
  }
  const tmp = dst + '.part'
  fs.rmSync(tmp, { force: true })
  fs.copyFileSync(src, tmp)
  fs.rmSync(dst, { force: true })
  fs.renameSync(tmp, dst)
}

/**
 * @param {string} appDir   程序所在目录
 * @param {string} updDir   更新暂存目录（含 pending.json 与 staged/）
 * @param {(msg:string)=>void} log
 */
function applyPendingUpdate(appDir, updDir, log) {
  const say = typeof log === 'function' ? log : () => {}
  try {
    const marker = path.join(updDir, 'pending.json')
    if (!fs.existsSync(marker)) return { applied: false }
    const info = JSON.parse(fs.readFileSync(marker, 'utf8'))
    if (!info.staged || !fs.existsSync(info.staged)) {
      fs.unlinkSync(marker)
      return { applied: false }
    }

    const backup = path.join(appDir, '.old-version')
    try {
      fs.rmSync(backup, { recursive: true, force: true })
      fs.mkdirSync(backup, { recursive: true })
    } catch (_) {}

    // 只收集要替换的文件
    const files = []
    const walk = (d, rel) => {
      for (const e of fs.readdirSync(d, { withFileTypes: true })) {
        const abs = path.join(d, e.name)
        const r = rel ? rel + path.sep + e.name : e.name
        if (e.isDirectory()) walk(abs, r)
        else if (REPLACE_PATTERNS.some((p) => p.test(r))) files.push({ abs, rel: r })
      }
    }
    walk(info.staged, '')

    let replaced = 0
    for (const f of files) {
      const dst = path.join(appDir, f.rel)
      if (!dst.startsWith(appDir)) continue
      try {
        if (fs.existsSync(dst)) {
          const bk = path.join(backup, f.rel)
          fs.mkdirSync(path.dirname(bk), { recursive: true })
          copyViaTemp(dst, bk)
        }
        fs.mkdirSync(path.dirname(dst), { recursive: true })
        copyViaTemp(f.abs, dst)
        replaced += 1
      } catch (e) {
        say(`更新替换失败 ${f.rel}：${e.message}`)
      }
    }

    fs.unlinkSync(marker)
    say(`已应用更新 ${info.version}：替换 ${replaced} 个文件（旧版本备份在 .old-version）`)

    // 增量更新：先把下载好的文件放到位，再对「大小没变、只有少量字节变化」的文件打补丁
    // （典型是 exe 里嵌的构建信息；asar 完整性已关闭，所以 exe 不必动也能跑）
    let patchResult = { applied: 0, skipped: 0 }
    try {
      const { applyBinaryPatches } = require('./patch')
      patchResult = applyBinaryPatches(appDir, info.staged, say)
      if (patchResult.applied) {
        say(`已应用二进制补丁 ${patchResult.applied} 处${patchResult.skipped ? `（跳过 ${patchResult.skipped}）` : ''}`)
      }
    } catch (e) {
      say('应用二进制补丁失败：' + e.message)
    }

    return { applied: true, version: info.version, replaced, patches: patchResult.applied }
  } catch (e) {
    say('应用更新失败：' + e.message)
    return { applied: false, error: e.message }
  }
}

module.exports = { applyPendingUpdate, REPLACE_PATTERNS }
