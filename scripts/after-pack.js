'use strict'
/**
 * electron-builder 的 afterPack 钩子：翻转 Electron fuses。
 *
 * 关掉 EnableEmbeddedAsarIntegrityValidation 的原因：
 *   默认开启时，打包会在 SteamVault.exe 里嵌一份 app.asar 的 SHA256。
 *   于是「只替换 resources/app.asar」会被 Electron 判定为篡改、拒绝启动，
 *   而 exe 在程序运行中又覆盖不了 → 增量更新根本做不成。
 *   关掉后只换 asar 就行，exe 完全不动，更新量从 ~113MB 降到 ~3.6MB。
 *   代价是失去 asar 篡改检测——自更新场景可以接受。
 */
const path = require('node:path')
const fs = require('node:fs')

exports.default = async function afterPack(context) {
  let fuses
  try {
    fuses = require('@electron/fuses')
  } catch (e) {
    console.log('  ⚠ 未安装 @electron/fuses，跳过 fuses 翻转（增量更新将不可用）')
    return
  }
  const { flipFuses, FuseVersion, FuseV1Options } = fuses

  const exeName = 'SteamVault.exe'
  const candidates = [
    path.join(context.appOutDir, exeName),
    path.join(context.appOutDir, 'steamvault.exe'),
  ]
  const exe = candidates.find((p) => fs.existsSync(p))
  if (!exe) {
    console.log('  ⚠ 找不到主程序，跳过 fuses 翻转')
    return
  }

  try {
    await flipFuses(exe, {
      version: FuseVersion.V1,
      [FuseV1Options.EnableEmbeddedAsarIntegrityValidation]: false,
      // 顺带关掉这个：否则改了 asar 后 Electron 可能拒绝加载（与上面配套）
      [FuseV1Options.OnlyLoadAppFromAsar]: false,
    })
    console.log('  ✓ 已关闭 asar 完整性校验（供增量更新使用）')
  } catch (e) {
    console.log('  ⚠ 翻转 fuses 失败：' + e.message)
  }
}
