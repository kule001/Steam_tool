'use strict'
/**
 * 在线清单源连通性与占位脚本识别测试
 * 运行：node scripts/test-online-source.js
 */
const path = require('node:path')
const Module = require('node:module')

const handlers = new Map()
const fakeElectron = {
  ipcMain: { handle: (ch, fn) => handlers.set(ch, fn) },
  dialog: { showOpenDialog: async () => ({ canceled: true, filePaths: [] }) },
  shell: { openPath: async (p) => p, showItemInFolder: () => true, openExternal: async () => true },
  app: { getPath: () => path.join(process.env.APPDATA || process.cwd(), 'SteamVault'), getVersion: () => '1.0.0' },
}
const originalLoad = Module._load
Module._load = function (request) {
  if (request === 'electron') return fakeElectron
  return originalLoad.apply(this, arguments)
}

const { registerIpc } = require('../electron/ipc')
registerIpc(() => null)

async function invoke(channel, payload = {}) {
  const fn = handlers.get(channel)
  const res = await fn({}, payload)
  if (!res || res.ok !== true) throw new Error((res && res.error) || '返回异常')
  return res.data
}

const cases = [
  {
    appid: '2399830',
    name: 'ARK: Survival Ascended',
    expectOk: true,
    // 镜像节点（jsdelivr 各节点 / raw / 国内代理）可用性随网络环境变化，
    // 这里只要求「命中已知镜像或代理形式」，不锁死某一个节点
    expectHosts: ['jsdelivr', 'raw.githubusercontent.com', 'gh-proxy', 'gh.llkk.cc', 'maniluahub', 'steamtools.games'],
  },
  { appid: '413150', name: 'Stardew Valley', expectOk: true },
  { appid: '1086940', name: 'Baldur\u2019s Gate 3', expectOk: true },
  { appid: '999999999', name: '不存在的 AppID（占位脚本）', expectOk: false },
]

async function main() {
  let failed = 0
  for (const c of cases) {
    try {
      const r = await invoke('online:fetch-lua', { appId: c.appid })
      const keyCount = r.parsed.counts.key
      const gidCount = r.parsed.counts.manifest
      if (!c.expectOk) {
        console.log(`❌ ${c.appid} 本应被拒绝，却拿到了 ${r.text.length} 字节`)
        failed += 1
        continue
      }
      if (keyCount === 0) {
        console.log(`❌ ${c.appid} 没有 depot key`)
        failed += 1
        continue
      }
      if (c.expectHosts && !c.expectHosts.some((h) => String(r.url).includes(h))) {
        console.log(`❌ ${c.appid} 命中的源不在已知镜像/代理列表里：${r.url}`)
        failed += 1
        continue
      }
      if (c.expectHost && !String(r.url).includes(c.expectHost)) {
        console.log(`❌ ${c.appid} 期望走 ${c.expectHost}，实际 ${r.url}`)
        failed += 1
        continue
      }
      console.log(`✅ ${c.appid} ${c.name} — ${r.text.length} 字节 · depot ${r.parsed.counts.all} · key ${keyCount} · 清单 ${gidCount} · 源 ${r.url}`)
    } catch (e) {
      if (c.expectOk) {
        console.log(`❌ ${c.appid} ${c.name} — ${e.message.split('\n')[0]}`)
        failed += 1
      } else {
        console.log(`✅ ${c.appid} 已被正确拒绝：${e.message.split('\n')[0]}`)
      }
    }
  }
  console.log(`\n共 ${cases.length} 项，失败 ${failed} 项`)
  process.exit(failed ? 1 : 0)
}

main()
