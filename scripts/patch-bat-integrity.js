'use strict'
/**
 * 给 bat 脚本插入「修正完整性标签」这一步（保持 GBK + CRLF 编码不变）。
 * 用法：node scripts/patch-bat-integrity.js
 */
const fs = require('node:fs')
const path = require('node:path')

const root = path.join(__dirname, '..')

const GBK_ICONV = { to: 'gbk' }

function readGbk(file) {
  const buf = fs.readFileSync(file)
  // Node 只支持 utf8/latin1，用 latin1 读再按字节处理；GBK 中文在这里不能解，
  // 所以改为调用系统编码转换：这里用 PowerShell 的读法更稳，直接用 iconv 风格的手写转换
  return decodeGbk(buf)
}

function decodeGbk(buf) {
  // 简单实现：借助 TextDecoder（Node 内置支持 gbk）
  try {
    return new TextDecoder('gbk').decode(buf)
  } catch (_) {
    return buf.toString('latin1')
  }
}

function encodeGbk(text) {
  // 用反向映射表实现 GBK 编码
  const table = buildTable()
  const out = []
  for (const ch of text) {
    const code = ch.codePointAt(0)
    if (code < 128) {
      out.push(code)
      continue
    }
    const gbk = table.get(ch)
    if (gbk) {
      out.push(gbk[0], gbk[1])
    } else {
      out.push(0x3f) // ?
    }
  }
  return Buffer.from(out)
}

let TABLE = null
function buildTable() {
  if (TABLE) return TABLE
  TABLE = new Map()
  // 由系统 locale 生成映射：借助 PowerShell 一次性转换更省事，这里用内置 gbk 表
  const { execFileSync } = require('node:child_process')
  const sample = '　'
  void sample
  // 用 Node 内置的 GBK 解码器做往返
  const chars = []
  for (let hi = 0x81; hi <= 0xfe; hi++) {
    for (let lo = 0x40; lo <= 0xfe; lo++) {
      if (lo === 0x7f) continue
      const buf = Buffer.from([hi, lo])
      try {
        const s = new TextDecoder('gbk', { fatal: false }).decode(buf)
        if (s.length === 1 && s !== '�' && !TABLE.has(s)) {
          TABLE.set(s, [hi, lo])
          chars.push(s)
        }
      } catch (_) {}
    }
  }
  return TABLE
}

/**
 * 插入位置与内容：
 *   启动.bat      → 启动前修正 app 目录（否则双击也会是低完整性 → EPERM）
 *   打包安装包.bat → 打包后修正产物
 */
function patch(file, marker, insert) {
  const full = path.join(root, file)
  if (!fs.existsSync(full)) return
  const text = decodeGbk(fs.readFileSync(full))
  if (text.includes('fix-integrity.js')) {
    console.log('  ' + file + ' 已打过补丁')
    return
  }
  if (!text.includes(marker)) {
    console.log('  ' + file + ' 没找到锚点，跳过')
    return
  }
  const next = text.replace(marker, insert + marker)
  fs.writeFileSync(full, encodeGbk(next))
  console.log('  ' + file + ' 已插入完整性修正步骤')
}

console.log('给 bat 插入完整性修正：')
patch('启动.bat', 'rem ---------- 0. 已在运行就别再开 ----------', [
  'rem ---------- 0.5 修正完整性标签 ----------',
  'rem electron 发行包继承了下载标记，exe 会被打上「低完整性」标签，',
  'rem Windows 规定从低完整性文件启动的进程一定是低完整性令牌 —— 即使管理员双击，',
  'rem 也会写不了 Steam 目录（EPERM: operation not permitted）。这里提升回中等完整性。',
  'node scripts\\fix-integrity.js app 2>nul',
  '',
].join('\r\n'))

patch('打包安装包.bat', 'echo [2/2] 正在打包免安装版到 portable\\ ...', [
  'echo [2/3] 修正产物完整性标签 ...',
  'call node scripts\\fix-integrity.js portable-tmp\\win-unpacked',
  '',
].join('\r\n'))
