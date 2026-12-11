'use strict'
/**
 * hosts 加速：把 Steam 关键域名指向国内可用 IP。
 * 只维护带自己标记的一段，其余内容原样保留；写入需要管理员权限。
 */
const fs = require('node:fs')
const path = require('node:path')
const { log } = require('./util')

const BEGIN = '# >>> SteamVault Accelerate Begin >>>'
const END = '# <<< SteamVault Accelerate End <<<'

const DEFAULT_IP = '23.52.12.176'
const DOMAINS = [
  'store.steampowered.com',
  'api.steampowered.com',
  'steamcommunity.com',
  'www.steamcommunity.com',
  'cdn.steamcommunity.com',
  'steamcdn-a.akamaihd.net',
  'media.steampowered.com',
  'cs.steampowered.com',
  'login.steampowered.com',
  'help.steampowered.com',
  'partner.steamgames.com',
]

function hostsPath() {
  return path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'drivers', 'etc', 'hosts')
}

function readHosts() {
  const p = hostsPath()
  try {
    return fs.readFileSync(p, 'utf8')
  } catch (e) {
    return '' // 读不到就当作空（写入时会失败并报错）
  }
}

function stripBlock(content) {
  const lines = String(content || '').split(/\r?\n/)
  const out = []
  let skip = false
  for (const line of lines) {
    const t = line.trim()
    if (t === BEGIN) {
      skip = true
      continue
    }
    if (t === END) {
      skip = false
      continue
    }
    if (!skip) out.push(line)
  }
  while (out.length && out[out.length - 1].trim() === '') out.pop()
  return out.length ? out.join('\n') + '\n' : ''
}

function status() {
  const content = readHosts()
  const on = content.includes(BEGIN)
  let ip = ''
  if (on) {
    const m = new RegExp(BEGIN + '[\\s\\S]*?^([0-9.]+)\\s+' + DOMAINS[0].replace(/\./g, '\\.'), 'm').exec(content)
    ip = m ? m[1] : ''
  }
  return { enabled: on, ip, path: hostsPath(), domains: DOMAINS.length, writable: canWrite() }
}

function canWrite() {
  try {
    fs.accessSync(hostsPath(), fs.constants.W_OK)
    return true
  } catch (_) {
    return false
  }
}

/**
 * 探测目标 IP 是否真的可用（443 端口连通 + 握手耗时）。
 *
 * 必须探测的原因：写死 hosts 等于把 Steam 的流量全部钉死到一个 IP，
 * 一旦这个 IP 失效（Akamai 节点随时会变），商店 / 社区 / 登录会**全部连不上**，
 * 而且因为 DNS 已被绕过，用户很难自己想到是 hosts 的问题。
 */
function probe(ip, timeoutMs = 6000) {
  const net = require('node:net')
  const target = String(ip || '').trim()
  return new Promise((resolve) => {
    if (!/^\d{1,3}(\.\d{1,3}){3}$/.test(target)) {
      resolve({ ok: false, error: 'IP 格式不正确' })
      return
    }
    const started = Date.now()
    let done = false
    const finish = (r) => {
      if (done) return
      done = true
      resolve(r)
    }
    const sock = net.connect({ host: target, port: 443 })
    sock.setTimeout(timeoutMs)
    sock.on('connect', () => {
      const ms = Date.now() - started
      sock.destroy()
      finish({ ok: true, ms, ip: target })
    })
    sock.on('timeout', () => {
      sock.destroy()
      finish({ ok: false, error: `连接超时（${timeoutMs}ms）`, ip: target })
    })
    sock.on('error', (e) => {
      sock.destroy()
      finish({ ok: false, error: e.message, ip: target })
    })
  })
}

async function enable(ip) {
  const target = String(ip || DEFAULT_IP).trim()
  if (!/^\d{1,3}(\.\d{1,3}){3}$/.test(target)) throw new Error('IP 格式不正确：' + target)
  if (!canWrite()) throw new Error('hosts 不可写：需要管理员权限运行本程序')

  // 写之前先探一下：目标 IP 不通就不能写，否则 Steam 相关站点会全部失联
  const p = await probe(target)
  if (!p.ok) {
    throw new Error(
      `目标 IP ${target} 当前不可达（${p.error}）。写死 hosts 会让商店/社区/登录全部连不上，已放弃启用。`
    )
  }

  const base = stripBlock(readHosts())
  const block = [BEGIN, ...DOMAINS.map((d) => `${target}  ${d}`), END].join('\n')
  const next = (base ? base.replace(/\s*$/, '\n') : '') + block + '\n'
  fs.writeFileSync(hostsPath(), next, 'utf8')
  // 让 DNS 缓存失效
  try {
    require('node:child_process').execFileSync('ipconfig', ['/flushdns'], { stdio: 'ignore', windowsHide: true })
  } catch (_) {}
  log('info', `已启用 hosts 加速（${target}，握手 ${p.ms}ms）`)
  return { enabled: true, ip: target, domains: DOMAINS.length, probe: p }
}

function disable() {
  if (!canWrite()) throw new Error('hosts 不可写：需要管理员权限运行本程序')
  const next = stripBlock(readHosts())
  fs.writeFileSync(hostsPath(), next, 'utf8')
  try {
    require('node:child_process').execFileSync('ipconfig', ['/flushdns'], { stdio: 'ignore', windowsHide: true })
  } catch (_) {}
  log('info', '已关闭 hosts 加速')
  return { enabled: false }
}

module.exports = { status, enable, disable, probe, DOMAINS, DEFAULT_IP, hostsPath }
