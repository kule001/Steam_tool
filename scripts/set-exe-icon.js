'use strict'
/**
 * 把图标与版本信息写进打包好的 exe（替代 rcedit）。
 *
 * 为什么要自己写：electron-builder 自带的 rcedit 2.6.0 对 Electron 33 的 180MB exe
 * 一律报 "Fatal error: Unable to commit changes"（换路径、提权完整性标签、重试都无效）。
 * resedit 是纯 JS 的 PE 资源编辑器，不依赖外部二进制，对大文件也没问题。
 *
 * 用法：node scripts/set-exe-icon.js <exe路径> [版本号]
 *       node scripts/set-exe-icon.js ../out/build1155/win-unpacked/SteamVault.exe 1.15.5
 */
const fs = require('node:fs')
const path = require('node:path')

const exePath = process.argv[2]
const version = process.argv[3] || require(path.join(__dirname, '..', 'package.json')).version
const icoPath = path.join(__dirname, '..', 'build', 'icon.ico')

if (!exePath) {
  console.error('用法：node scripts/set-exe-icon.js <exe路径> [版本号]')
  process.exit(1)
}
if (!fs.existsSync(exePath)) {
  console.error('找不到 exe：' + exePath)
  process.exit(1)
}
if (!fs.existsSync(icoPath)) {
  console.error('找不到图标：' + icoPath + '（先跑 scripts/make-icon.ps1）')
  process.exit(1)
}

const { NtExecutable, NtExecutableResource, Resource, Data } = require('resedit')

const exe = NtExecutable.from(fs.readFileSync(exePath), { ignoreCert: true })
const res = NtExecutableResource.from(exe)

/* ---------- 1) 替换图标 ---------- */
// ICO 解析：把每个尺寸拆成 RT_ICON 条目，再合成一个 RT_GROUP_ICON
const icoBuf = fs.readFileSync(icoPath)
const count = icoBuf.readUInt16LE(4)
const icons = []
for (let i = 0; i < count; i += 1) {
  const off = 6 + i * 16
  const w = icoBuf.readUInt8(off) || 256
  const h = icoBuf.readUInt8(off + 1) || 256
  const size = icoBuf.readUInt32LE(off + 8)
  const dataOff = icoBuf.readUInt32LE(off + 12)
  icons.push({
    width: w,
    height: h,
    data: icoBuf.subarray(dataOff, dataOff + size),
  })
}

// 删掉旧的 icon 组与图标位图
for (const g of Resource.IconGroupEntry.fromEntries(res.entries)) {
  res.removeResourceEntry(g.type, g.id, g.lang)
}
for (const e of [...res.entries]) {
  if (e.type === 3 || e.type === 14) res.removeResourceEntry(e.type, e.id, e.lang)
}

// resedit 提供 replaceIconsForResource：一次把 RT_ICON + RT_GROUP_ICON 都写好。
// 它内部先调 icon.isIcon()，返回 false 时走「直接用 icon.bin」那条分支，
// 所以这里给个带 bin 的普通对象 + isIcon()=false 就行（不需要 IconFileEntry）。
Resource.IconGroupEntry.replaceIconsForResource(
  res.entries,
  1,
  1033,
  icons.map((ic) => ({
    width: ic.width,
    height: ic.height,
    bitCount: 32,
    bin: ic.data,
    isIcon: () => false,
  }))
)

/* ---------- 2) 版本信息 ---------- */
try {
  const vi = Resource.VersionInfo.fromEntries(res.entries)[0]
  if (vi) {
    vi.setFileVersion(version)
    vi.setProductVersion(version)
    vi.setStringValues(
      { lang: 1033, codepage: 1200 },
      {
        ProductName: 'SteamVault',
        FileDescription: 'SteamVault 入库管家',
        CompanyName: 'Kou',
        LegalCopyright: 'Copyright © 2026 Kou',
        OriginalFilename: 'SteamVault.exe',
        InternalName: 'SteamVault',
      }
    )
    vi.outputToResourceEntries(res.entries)
  }
} catch (e) {
  console.log('  ⚠ 版本信息更新失败（不影响图标）：' + e.message)
}

/* ---------- 3) 写回 ---------- */
res.outputResource(exe)
const out = Buffer.from(exe.generate())
fs.writeFileSync(exePath, out)

console.log(
  '✅ 图标已写入：' +
    path.basename(exePath) +
    '（' +
    icons.length +
    ' 个尺寸，' +
    (out.length / 1048576).toFixed(1) +
    ' MB）'
)
void Data
