'use strict'
/**
 * 打开目录 / 定位文件的稳健实现。
 *
 * 本机实测结论（很关键）：
 *   · 程序以管理员身份运行时，Electron 的 shell.openPath 会触发
 *     「Windows 无法访问指定设备、路径或文件」——请求交给了中等权限的桌面 shell，
 *     被它拒绝了，而 openPath 还返回空串，看着像成功。
 *   · 从程序里 spawn explorer.exe 也不行：Electron 的子进程被关在 Job Object 里，
 *     新起的 explorer 进程出不来窗口（只有进程、没有窗口）。
 *   · 程序**不是**管理员时，shell.openPath 完全正常。
 *   · 管理员运行时，唯一稳定可见的方式是原生目录选择框（dialog.showOpenDialog）。
 *
 * 因此按是否提权走两条路，并把结论写进日志。
 */
const path = require('node:path')
const { execFileSync } = require('node:child_process')
const { shell, dialog } = require('electron')
const { log } = require('./util')

let elevatedCache = null

/** 当前进程是否以管理员身份运行 */
function isElevated() {
  if (elevatedCache !== null) return elevatedCache
  try {
    // net session 只有管理员才能成功执行
    execFileSync('net', ['session'], { timeout: 6000, stdio: 'ignore', windowsHide: true })
    elevatedCache = true
  } catch (_) {
    elevatedCache = false
  }
  return elevatedCache
}

/**
 * 打开一个目录
 * @param {string} target 目录路径
 * @param {{parent?: any}} [opts] parent 为父窗口（原生对话框需要）
 */
async function openSmart(target, opts = {}) {
  const p = path.resolve(String(target || ''))
  const elevated = isElevated()
  const attempts = []

  if (!elevated) {
    // 常规路径：直接唤起资源管理器
    try {
      const err = await shell.openPath(p)
      if (!err) return { ok: true, via: 'openPath', path: p, elevated }
      attempts.push(`openPath: ${err}`)
    } catch (e) {
      attempts.push('openPath 异常: ' + e.message)
    }
    // 退路：explorer.exe
    try {
      const { spawn } = require('node:child_process')
      spawn('explorer.exe', [p], { detached: true, stdio: 'ignore' }).unref()
      return { ok: true, via: 'explorer.exe', path: p, elevated, attempts }
    } catch (e) {
      attempts.push('explorer.exe 异常: ' + e.message)
    }
  } else {
    attempts.push('管理员运行：跳过 shell.openPath（会弹系统错误框）')
  }

  // 最后手段：原生目录选择框（管理员下唯一能看见内容的办法）
  try {
    const parent =
      opts.parent && typeof opts.parent.isDestroyed === 'function' && !opts.parent.isDestroyed() ? opts.parent : undefined
    await dialog.showOpenDialog(parent, {
      title: '打开目录',
      defaultPath: p,
      properties: ['openDirectory', 'createDirectory'],
    })
    return { ok: true, via: 'picker', path: p, elevated, attempts }
  } catch (e) {
    attempts.push('选择框异常: ' + e.message)
  }

  log('warn', `打开目录失败：${p} → ${attempts.join(' | ')}`)
  return { ok: false, path: p, elevated, attempts }
}

/** 在资源管理器中定位某个文件；同样按提权情况处理 */
async function revealSmart(filePath, opts = {}) {
  const p = path.resolve(String(filePath || ''))
  if (!isElevated()) {
    try {
      shell.showItemInFolder(p)
      return { ok: true, via: 'showItemInFolder', path: p }
    } catch (e) {
      log('warn', '定位文件失败：' + e.message)
    }
  }
  const dir = path.dirname(p)
  return openSmart(dir, opts)
}

module.exports = { openSmart, revealSmart, isElevated }
