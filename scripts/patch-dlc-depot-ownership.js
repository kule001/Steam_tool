'use strict'
/**
 * 修 depot 归属冲突：
 *
 * Steam 的 appinfo 里，**DLC 的内容 depot 会挂在主游戏下面**（条目带 dlcappid / optionaldlc 标记）。
 * 之前我们把本体 appinfo 里的 depot 无差别写进本体的脚本，于是
 * 「属于某个 DLC 的 depot」被本体声明了一次、那个 DLC 又声明了一次
 * → 同一个 depot 被两个 app 声明 → 内核构建 depot 依赖时崩 steamclient（Steam 起不来）。
 *
 * 修法：
 *   ① steamcmd.appInfo 给每个 depot 打 isDlc 标记（条目里有 dlcappid / config.optionaldlc）
 *   ② synthLua.build 剔除「属于别的 DLC」的 depot（自己的 depot 即 id === appId 的保留）
 */
const fs = require('node:fs')
const path = require('node:path')

const ROOT = path.join(__dirname, '..')

// ① steamcmd.js
{
  const f = path.join(ROOT, 'electron', 'core', 'steamcmd.js')
  let s = fs.readFileSync(f, 'utf8')
  if (!s.includes('isDlc:')) {
    const before = s
    s = s.replace(
      "      gid: pub.gid ? String(pub.gid) : '',",
      "      gid: pub.gid ? String(pub.gid) : '',\n" +
        "      // DLC 的内容 depot 在 appinfo 里挂在**主游戏**下面（条目带 dlcappid 标记）。\n" +
        "      // 它只能归属那个 DLC 自己，写进本体的脚本会造成 depot 归属冲突（内核崩 steamclient）。\n" +
        "      isDlc: !!(v && (v.dlcappid || (v.config && v.config.optionaldlc))),"
    )
    if (s === before) {
      console.log('✗ steamcmd.js 替换失败（锚点没找到）')
      process.exit(1)
    }
    fs.writeFileSync(f, s)
    console.log('① steamcmd.js 已加 isDlc 标记')
  } else {
    console.log('① steamcmd.js 已有 isDlc 标记')
  }
}

// ② synthLua.js
{
  const f = path.join(ROOT, 'electron', 'core', 'synthLua.js')
  let s = fs.readFileSync(f, 'utf8')
  if (!s.includes('d.isDlc')) {
    const before = s
    s = s.replace(
      '  const depots = []\n  for (const d of info.depots) {',
      '  const depots = []\n' +
        '  for (const d of info.depots) {\n' +
        '    // 属于**别的** DLC 的 depot 不能写进来：它归那个 DLC，\n' +
        '    // 写进本体脚本会让同一个 depot 被两个 app 声明 → 内核崩 steamclient\n' +
        '    if (d.isDlc && String(d.id) !== String(id)) continue'
    )
    if (s === before) {
      console.log('✗ synthLua.js 替换失败（锚点没找到）')
      process.exit(1)
    }
    fs.writeFileSync(f, s)
    console.log('② synthLua.js 已剔除他 DLC 的 depot')
  } else {
    console.log('② synthLua.js 已有剔除逻辑')
  }
}
