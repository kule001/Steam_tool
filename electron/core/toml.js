'use strict'
/**
 * opensteamtool.toml 读取 / 写入（保留未识别的自定义段落）
 */
const fs = require('node:fs')
const path = require('node:path')

const DEFAULT_TOML = `# OpenSteamTool 配置文件 · 由 SteamVault 生成
# 位置：<Steam>/opensteamtool.toml（与 steam.exe 同级）
# Steam 运行期间修改会自动热重载

[log]
level = "info"

[manifest]
# 清单请求码上游：opensteamtool / steamrun / wudrm / manifestdex
url = "wudrm"

timeout_resolve_ms = 5000
timeout_connect_ms = 5000
timeout_send_ms = 10000
timeout_recv_ms = 10000

[stats]
enable_api = true

[lua]
# 额外的 Lua 目录，默认目录 <Steam>/config/lua 始终最后加载
paths = []

[inject]
enabled = false

[remote]
# 自定义 steam-monitor 镜像模板，必须包含 {channel} {component} {sha256}
# url_template = "https://fastly.jsdelivr.net/gh/huanyuejue/steam-monitor@main/{channel}/{component}/{sha256}.toml"

[cloud]
enabled = false
`

function unescapeString(s) {
  return String(s)
    .replace(/\\\\/g, '\\')
    .replace(/\\"/g, '"')
    .replace(/\\n/g, '\n')
    .replace(/\\t/g, '\t')
}

function parseValue(raw) {
  const v = String(raw || '').trim()
  if (!v) return ''
  if (v === 'true') return true
  if (v === 'false') return false
  if (/^\[.*\]$/.test(v)) {
    const inner = v.slice(1, -1).trim()
    if (!inner) return []
    const out = []
    const re = /"((?:[^"\\]|\\.)*)"|'([^']*)'|([^,]+)/g
    let m
    while ((m = re.exec(inner))) {
      const item = m[1] !== undefined ? unescapeString(m[1]) : (m[2] ?? m[3] ?? '').trim()
      if (item) out.push(item)
    }
    return out
  }
  const s = v.match(/^"((?:[^"\\]|\\.)*)"$/) || v.match(/^'([^']*)'$/)
  if (s) return unescapeString(s[1] !== undefined ? s[1] : s[2])
  if (/^-?\d+(\.\d+)?$/.test(v)) return Number(v)
  return v
}

function parseToml(text) {
  const sections = {}
  let cur = ''
  for (const rawLine of String(text || '').split(/\r?\n/)) {
    const line = rawLine.replace(/\s+#.*$/, '').trim()
    if (!line || line.startsWith('#')) continue
    const sec = line.match(/^\[([A-Za-z0-9_.-]+)\]$/)
    if (sec) {
      cur = sec[1]
      sections[cur] = sections[cur] || {}
      continue
    }
    const kv = line.match(/^([A-Za-z0-9_.-]+)\s*=\s*(.*)$/)
    if (!kv) continue
    sections[cur] = sections[cur] || {}
    sections[cur][kv[1]] = parseValue(kv[2])
  }
  return sections
}

function get(sections, sec, key, fallback) {
  const s = sections[sec]
  if (!s || s[key] === undefined) return fallback
  return s[key]
}

/** 转成界面用的扁平配置对象 */
function toViewModel(sections) {
  return {
    logLevel: get(sections, 'log', 'level', 'info'),
    manifestProvider: get(sections, 'manifest', 'url', 'wudrm'),
    timeoutResolve: get(sections, 'manifest', 'timeout_resolve_ms', 5000),
    timeoutConnect: get(sections, 'manifest', 'timeout_connect_ms', 5000),
    timeoutSend: get(sections, 'manifest', 'timeout_send_ms', 10000),
    timeoutRecv: get(sections, 'manifest', 'timeout_recv_ms', 10000),
    statsEnabled: get(sections, 'stats', 'enable_api', true),
    luaPaths: get(sections, 'lua', 'paths', []),
    injectEnabled: get(sections, 'inject', 'enabled', false),
    injectX64: get(sections, 'inject', 'library_x64', ''),
    injectX86: get(sections, 'inject', 'library_x86', ''),
    remoteTemplate: get(sections, 'remote', 'url_template', ''),
    cloudEnabled: get(sections, 'cloud', 'enabled', false),
    cloudLibrary: get(sections, 'cloud', 'library', ''),
    rawText: '',
  }
}

const KNOWN_SECTIONS = ['log', 'manifest', 'stats', 'lua', 'inject', 'remote', 'cloud']

/** 由界面配置生成 TOML 文本（保留未识别段落原文） */
function buildToml(vm, previousText = '') {
  const extra = extractUnknownSections(previousText)
  const lines = []
  lines.push('# OpenSteamTool 配置文件 · 由 SteamVault 生成')
  lines.push('# 位置：<Steam>/opensteamtool.toml（与 steam.exe 同级），修改后自动热重载')
  lines.push('')
  lines.push('[log]')
  lines.push(`level = "${vm.logLevel || 'info'}"`)
  lines.push('')
  lines.push('[manifest]')
  lines.push('# 清单请求码上游：opensteamtool / steamrun / wudrm / manifestdex')
  lines.push(`url = "${vm.manifestProvider || 'wudrm'}"`)
  lines.push('')
  lines.push(`timeout_resolve_ms = ${Number(vm.timeoutResolve) || 5000}`)
  lines.push(`timeout_connect_ms = ${Number(vm.timeoutConnect) || 5000}`)
  lines.push(`timeout_send_ms = ${Number(vm.timeoutSend) || 10000}`)
  lines.push(`timeout_recv_ms = ${Number(vm.timeoutRecv) || 10000}`)
  lines.push('')
  lines.push('[stats]')
  lines.push(`enable_api = ${vm.statsEnabled ? 'true' : 'false'}`)
  lines.push('')
  lines.push('[lua]')
  lines.push('# 额外的 Lua 目录；默认目录 <Steam>/config/lua 始终最后加载')
  const paths = Array.isArray(vm.luaPaths) ? vm.luaPaths.filter(Boolean) : []
  lines.push(`paths = [${paths.map((p) => `"${String(p).replace(/\\/g, '\\\\')}"`).join(', ')}]`)
  lines.push('')
  lines.push('[inject]')
  lines.push(`enabled = ${vm.injectEnabled ? 'true' : 'false'}`)
  if (vm.injectX64) lines.push(`library_x64 = "${vm.injectX64}"`)
  if (vm.injectX86) lines.push(`library_x86 = "${vm.injectX86}"`)
  lines.push('')
  lines.push('[remote]')
  lines.push('# 自定义 steam-monitor 镜像模板，必须包含 {channel} {component} {sha256}')
  if (vm.remoteTemplate) lines.push(`url_template = "${vm.remoteTemplate}"`)
  else lines.push('# url_template = "https://fastly.jsdelivr.net/gh/huanyuejue/steam-monitor@main/{channel}/{component}/{sha256}.toml"')
  lines.push('')
  lines.push('[cloud]')
  lines.push(`enabled = ${vm.cloudEnabled ? 'true' : 'false'}`)
  if (vm.cloudLibrary) lines.push(`library = "${vm.cloudLibrary}"`)
  if (extra.length) {
    lines.push('')
    lines.push(extra.join('\n').trim())
  }
  lines.push('')
  return lines.join('\n')
}

/** 抓取不属于已知段落的原始文本，写回时原样附在末尾 */
function extractUnknownSections(text) {
  const out = []
  let collecting = false
  let buf = []
  const flush = () => {
    if (collecting && buf.length) out.push(buf.join('\n'))
    buf = []
  }
  for (const line of String(text || '').split(/\r?\n/)) {
    const sec = line.trim().match(/^\[([A-Za-z0-9_.-]+)\]$/)
    if (sec) {
      flush()
      collecting = !KNOWN_SECTIONS.includes(sec[1])
      if (collecting) buf.push(line)
      continue
    }
    if (collecting) buf.push(line)
  }
  flush()
  return out
}

function readToml(file) {
  let text = ''
  try {
    text = fs.readFileSync(file, 'utf8')
  } catch (_) {
    text = ''
  }
  const sections = parseToml(text || DEFAULT_TOML)
  const vm = toViewModel(sections)
  vm.rawText = text || DEFAULT_TOML
  vm.exists = !!text
  return vm
}

function writeToml(file, vm) {
  const prev = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : ''
  if (prev) {
    const bak = path.join(path.dirname(file), 'opensteamtool.toml.bak')
    try {
      fs.writeFileSync(bak, prev, 'utf8')
    } catch (_) {}
  }
  const text = buildToml(vm, prev)
  fs.writeFileSync(file, text, 'utf8')
  return text
}

module.exports = { parseToml, readToml, writeToml, buildToml, DEFAULT_TOML }
