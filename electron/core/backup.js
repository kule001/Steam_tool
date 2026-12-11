'use strict'
/**
 * 备份 / 恢复：把 config/lua 目录与 opensteamtool.toml 打包成 zip
 */
const fs = require('node:fs')
const path = require('node:path')
const AdmZip = require('adm-zip')
const { dataDir, stamp, log, humanSize } = require('./util')

function backupDir() {
  const d = path.join(dataDir(), 'backups')
  fs.mkdirSync(d, { recursive: true })
  return d
}

function createBackup(steamPath, label = '') {
  const luaDir = path.join(steamPath, 'config', 'lua')
  if (!fs.existsSync(luaDir)) throw new Error('Lua 目录不存在：' + luaDir)

  const zip = new AdmZip()
  const names = fs.readdirSync(luaDir).filter((f) => /\.(lua|st)$/i.test(f))
  for (const name of names) {
    zip.addLocalFile(path.join(luaDir, name), 'lua')
  }
  const toml = path.join(steamPath, 'opensteamtool.toml')
  if (fs.existsSync(toml)) zip.addLocalFile(toml, '', 'opensteamtool.toml')

  const safe = String(label || '').replace(/[^\w\u4e00-\u9fa5-]/g, '')
  const fileName = `lua-${stamp()}${safe ? '-' + safe : ''}.zip`
  const dest = path.join(backupDir(), fileName)
  zip.writeZip(dest)
  const size = fs.statSync(dest).size
  log('info', `已备份 ${names.length} 个 Lua 文件 → ${dest}（${humanSize(size)}）`)
  return { path: dest, fileName, size, count: names.length, humanSize: humanSize(size) }
}

function listBackups() {
  const d = backupDir()
  return fs
    .readdirSync(d)
    .filter((f) => /\.zip$/i.test(f))
    .map((f) => {
      const full = path.join(d, f)
      const st = fs.statSync(full)
      return { path: full, fileName: f, size: st.size, humanSize: humanSize(st.size), mtime: st.mtimeMs }
    })
    .sort((a, b) => b.mtime - a.mtime)
}

/** 恢复备份：只覆盖同名 lua 文件与 toml，不做目录清空 */
function restoreBackup(zipPath, steamPath) {
  if (!fs.existsSync(zipPath)) throw new Error('备份文件不存在：' + zipPath)
  const luaDir = path.join(steamPath, 'config', 'lua')
  fs.mkdirSync(luaDir, { recursive: true })

  const zip = new AdmZip(zipPath)
  const entries = zip.getEntries().filter((e) => !e.isDirectory)
  const restored = []
  let tomlRestored = false

  for (const e of entries) {
    const base = path.basename(e.entryName)
    const inLua = /(^|\/)lua\//i.test(e.entryName) || /\.(lua|st)$/i.test(base)
    if (/^opensteamtool\.toml$/i.test(base) && !inLua) {
      fs.writeFileSync(path.join(steamPath, 'opensteamtool.toml'), e.getData())
      tomlRestored = true
      continue
    }
    if (inLua && /\.(lua|st)$/i.test(base)) {
      fs.writeFileSync(path.join(luaDir, base), e.getData())
      restored.push(base)
    }
  }

  log('info', `恢复备份 ${path.basename(zipPath)}：写入 ${restored.length} 个 Lua 文件`)
  return { restored, count: restored.length, tomlRestored }
}

module.exports = { backupDir, createBackup, listBackups, restoreBackup }
