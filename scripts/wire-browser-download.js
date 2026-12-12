'use strict'
/**
 * 加「用浏览器下载」备选通道
 * 用法：node scripts/wire-browser-download.js
 */
const fs = require('node:fs')
const path = require('node:path')

const root = path.join(__dirname, '..')

/* updater.js */
{
  const f = path.join(root, 'electron/core/updater.js')
  let s = fs.readFileSync(f, 'utf8')

  if (!s.includes('function openBrowser')) {
    s = s.replace(
      '/** 应用已下载的更新（逻辑在 updateApply.js，便于单测） */',
      [
        '/** 用浏览器下载更新包（软件内下载受国内带宽限制，浏览器往往更快） */',
        'function openBrowser() {',
        '  try {',
        '    const url =',
        "      (lastRelease && lastRelease.asset && lastRelease.asset.browserDownload) ||",
        "      (lastRelease && lastRelease.url) ||",
        "      REPO_URL + '/releases/latest'",
        "    const { shell } = require('electron')",
        '    shell.openExternal(url)',
        "    log('info', '已在浏览器打开下载页：' + url)",
        '    return { ok: true, url }',
        '  } catch (e) {',
        '    return { ok: false, error: e.message }',
        '  }',
        '}',
        '',
        '/** 应用已下载的更新（逻辑在 updateApply.js，便于单测） */',
      ].join('\n')
    )
  }

  if (!s.includes('browserDownload:')) {
    s = s.replace(
      '    asset: pkg ? { name: pkg.name, size: pkg.size, url: pkg.browser_download_url, id: pkg.id } : null,',
      '    asset: pkg\n      ? { name: pkg.name, size: pkg.size, url: pkg.browser_download_url, browserDownload: pkg.browser_download_url, id: pkg.id }\n      : null,'
    )
  }

  if (!s.includes('openBrowser,')) {
    s = s.replace(
      'module.exports = { check, download, quitAndInstall, applyPendingUpdate, onChange, snapshot }',
      'module.exports = { check, download, quitAndInstall, applyPendingUpdate, openBrowser, onChange, snapshot }'
    )
  }

  s = s.replace(
    "emit({ downloading: true, percent: 0, message: '开始下载更新…' })",
    "emit({ downloading: true, percent: 0, message: '开始下载更新…（国内网络较慢，也可以改用浏览器下载）' })"
  )

  fs.writeFileSync(f, s)
  console.log('updater.js: openBrowser 已就位')
}

/* ipc.js */
{
  const f = path.join(root, 'electron/ipc.js')
  let s = fs.readFileSync(f, 'utf8')
  if (!s.includes('update:open-browser')) {
    s = s.replace(
      "  handle('update:install', () => updater.quitAndInstall())",
      [
        "  handle('update:install', () => updater.quitAndInstall())",
        "  handle('update:open-browser', () => updater.openBrowser())",
      ].join('\n')
    )
    fs.writeFileSync(f, s)
    console.log('ipc.js: update:open-browser 已注册')
  }
}

/* preload.js */
{
  const f = path.join(root, 'electron/preload.js')
  let s = fs.readFileSync(f, 'utf8')
  if (!s.includes('update:open-browser')) {
    s = s.replace(
      "    install: () => call('update:install'),",
      [
        "    install: () => call('update:install'),",
        "    openBrowser: () => call('update:open-browser'),",
      ].join('\n')
    )
    fs.writeFileSync(f, s)
    console.log('preload.js: openBrowser 已暴露')
  }
}

/* types.ts */
{
  const f = path.join(root, 'src/types.ts')
  let s = fs.readFileSync(f, 'utf8')
  if (!s.includes('openBrowser')) {
    s = s.replace(
      '    install(): Promise<{ ok: boolean }>',
      [
        '    install(): Promise<{ ok: boolean }>',
        '    /** 用浏览器打开更新包下载地址（软件内下载慢时的备选） */',
        '    openBrowser(): Promise<{ ok: boolean; url?: string }>',
      ].join('\n')
    )
    fs.writeFileSync(f, s)
    console.log('types.ts: openBrowser 已加')
  }
}
