'use strict'
/**
 * 应用设置（与 opensteamtool.toml 分开：这里放软件自身偏好）
 */
const path = require('node:path')
const { dataDir, readJson, writeJson } = require('./util')

const DEFAULTS = {
  steamPath: '',
  // 封面镜像：media.steampowered.com 实测国内可通；shared.akamai.steamstatic.com 常常连不上。
  // 另外本地缓存（Steam 客户端下载好的图）会优先使用，这里只是没装到本机的兜底。
  coverMirror: 'https://media.steampowered.com/steam/apps/{appid}/header.jpg',
  // 在线清单源：给定 appid 直接返回可用的 lua 脚本（按顺序尝试，取第一个有效结果）
  //
  // 顺序原则（2026-12-13 全源实测后重排）：
  //   ① 先 API 型（maniluahub / steamtools.games）—— 新游覆盖最好，实测只有它们有 2026 新作；
  //      命中就停，避免后面几个源空转。
  //   ② 再 GitHub 镜像 —— 老游戏最全、速度最快。fastly 节点实测 0.47s（gcore 1.2s），
  //      jsd.onmicrosoft 0.87s，都放前面；同仓库的 gh-proxy 候选由 expandUrlCandidates 自动展开，
  //      **不要**把 gh-proxy.org 系列重复写进这里（写了反而多打一次）。
  //   ③ jsdelivr 主域 cdn.jsdelivr.net 实测 ECONNRESET，不要用。
  luaTemplates: [
    'https://maniluahub.com/api/files/{appid}/lua',
    'https://steamtools.games/api/files/{appid}/lua',
    'https://fastly.jsdelivr.net/gh/SSMG64/ManifestHub2@{appid}/{appid}.lua',
    'https://jsd.onmicrosoft.cn/gh/SSMG64/ManifestHub2@{appid}/{appid}.lua',
    'https://gcore.jsdelivr.net/gh/SSMG64/ManifestHub2@{appid}/{appid}.lua',
    'https://gcore.jsdelivr.net/gh/steamtools-games/ManifestHub3@{appid}/{appid}.lua',
    'https://gcore.jsdelivr.net/gh/zhouchentao666/ManifestHubFork@{appid}/{appid}.lua',
  ],
  manifestProvider: 'wudrm',
  // DLC 入库脚本模式：
  //  'auto'（默认）—— 按 DLC 类型自动选：
  //      · 有自己 depot 的 DLC → 脚本只写它自己的 depot，**和本体完全独立**；
  //      · 纯授权型 DLC（公开 appinfo 里查不到自己的 depot）→ 脚本里带主游戏的 depot 行
  //        （它的 depot 物理上就住在主游戏里，不这么写就拿不到清单和密钥），
  //        第一行仍声明主游戏（depot 归属不变、不会冲突），末尾再声明 DLC 自己。
  //  'separate' —— 强制完全分开（纯授权型 DLC 会显示「无清单 无密钥」）。
  //  'share'      —— 强制全部复用主游戏的 depot 行。
  dlcScriptMode: 'auto',
  // ZIP 清单库：拉整个分支快照包（archive），包内可能是 lua，也可能只有 manifest + Key.vdf，
  // 后者由程序自己拼装成 lua（Auiowu/ManifestAutoUpdate 就是这种结构）
  zipTemplates: [
    'https://github.com/SSMG64/ManifestHub2/archive/refs/heads/{app_id}.zip',
    'https://github.com/Auiowu/ManifestAutoUpdate/archive/refs/heads/{app_id}.zip',
  ],
  // hosts 加速用的目标 IP（默认与 SteamTools 常见方案一致）
  hostsAccelIp: '23.52.12.176',
  autoMeta: true,
  extraLaunchArgs: '',
  confirmDelete: true,
  firstRun: true,
}

const file = () => path.join(dataDir(), 'settings.json')

/**
 * 旧版默认封面镜像（国内连不上，会让所有封面都变成占位色块）。
 * 用户没主动改过就用新默认值替掉 —— 只迁移这个特定值，不动用户自定义的镜像。
 */
const LEGACY_COVER_MIRROR =
  'https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/{appid}/header.jpg'

function read() {
  const raw = readJson(file(), {})
  const merged = Object.assign({}, DEFAULTS, raw && typeof raw === 'object' ? raw : {})
  if (merged.coverMirror === LEGACY_COVER_MIRROR) {
    merged.coverMirror = DEFAULTS.coverMirror
    // 顺手把文件也改掉，免得下次又读到旧值
    try {
      writeJson(file(), merged)
    } catch (_) {}
  }
  return merged
}

function patch(part) {
  const next = Object.assign({}, read(), part || {})
  writeJson(file(), next)
  return next
}

function reset() {
  writeJson(file(), Object.assign({}, DEFAULTS))
  return Object.assign({}, DEFAULTS)
}

module.exports = { DEFAULTS, read, patch, reset, file }
