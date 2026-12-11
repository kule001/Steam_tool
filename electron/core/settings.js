'use strict'
/**
 * 应用设置（与 opensteamtool.toml 分开：这里放软件自身偏好）
 */
const path = require('node:path')
const { dataDir, readJson, writeJson } = require('./util')

const DEFAULTS = {
  steamPath: '',
  coverMirror: 'https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/{appid}/header.jpg',
  // 在线清单源：给定 appid 直接返回可用的 lua 脚本（按顺序尝试，取第一个有效结果）
  // 前三条是 GitHub 清单仓库（一分支一 AppID），走 jsDelivr 国内可用节点；
  // 后两条是网页版清单生成站，作为跨后端兜底（未收录时会返回全 0 占位脚本，程序会自动跳过）。
  luaTemplates: [
    'https://gcore.jsdelivr.net/gh/SSMG64/ManifestHub2@{appid}/{appid}.lua',
    'https://gcore.jsdelivr.net/gh/steamtools-games/ManifestHub3@{appid}/{appid}.lua',
    'https://gcore.jsdelivr.net/gh/zhouchentao666/ManifestHubFork@{appid}/{appid}.lua',
    'https://maniluahub.com/api/files/{appid}/lua',
    'https://steamtools.games/api/files/{appid}/lua',
  ],
  manifestProvider: 'wudrm',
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

function read() {
  const raw = readJson(file(), {})
  return Object.assign({}, DEFAULTS, raw && typeof raw === 'object' ? raw : {})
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
