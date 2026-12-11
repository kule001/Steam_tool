'use strict'
/**
 * 安排「重启后删除」：给被杀软占用、删不掉的目录/文件用。
 *
 * 用法：
 *   node scripts/sched-delete.js <路径1> [路径2 ...]
 *   node scripts/sched-delete.js --dirs <目录1> [目录2 ...]   # 连目录一起排
 */
const fs = require('node:fs')
const path = require('node:path')
const { execFileSync } = require('node:child_process')

const args = process.argv.slice(2)
const withDirs = args.includes('--dirs')
const targets = args.filter((a) => a !== '--dirs')
if (!targets.length) {
  console.error('用法：node scripts/sched-delete.js [--dirs] <路径...>')
  process.exit(1)
}

const ps = `
$ErrorActionPreference='Continue'
Add-Type -Namespace Win32 -Name SD -MemberDefinition @'
[DllImport("kernel32.dll", CharSet = System.Runtime.InteropServices.CharSet.Unicode, SetLastError = true)]
public static extern bool MoveFileExW(string existing, System.IntPtr newName, int flags);
'@
$n = 0
foreach ($p in @(${targets.map((t) => "'" + t.replace(/'/g, "''") + "'").join(',')})) {
  if (Test-Path -LiteralPath $p) {
    if ([Win32.SD]::MoveFileExW($p, [System.IntPtr]::Zero, 4)) { $n++ }
    else { Write-Output ('FAIL ' + $p) }
  }
}
Write-Output ('scheduled=' + $n)
`

const tmp = path.join(require('node:os').tmpdir(), 'sv-sched-' + process.pid + '.ps1')
fs.writeFileSync(tmp, ps, 'utf8')
try {
  const out = execFileSync('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', tmp], {
    encoding: 'utf8',
    timeout: 120000,
  })
  console.log(out.trim())
} catch (e) {
  console.log('安排失败：' + e.message)
} finally {
  try {
    fs.unlinkSync(tmp)
  } catch (_) {}
}
