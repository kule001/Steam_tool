'use strict'
/**
 * 清理打包产物目录：
 *   ① 逐个删除 out* / app-out* / portable / release* 等构建产物
 *   ② 被占用的文件用 MoveFileEx(MOVEFILE_DELAY_UNTIL_REBOOT) 安排重启后删除
 * 用法：node scripts/clean-build-artifacts.js [--dry]
 */
const fs = require('node:fs')
const path = require('node:path')
const { execFileSync } = require('node:child_process')

const root = path.join(__dirname, '..')
const dry = process.argv.includes('--dry')

const TARGET_DIRS = fs
  .readdirSync(root, { withFileTypes: true })
  .filter(
    (d) =>
      d.isDirectory() &&
      (/^out\d+$/.test(d.name) ||
        /^app-out\d*$/.test(d.name) ||
        ['portable', 'release', 'release-build', '_stale-portable-build', 'app-tmp', 'SteamVaultData'].includes(d.name))
  )
  .map((d) => d.name)

let freed = 0
let locked = []

function delFile(p) {
  try {
    const st = fs.statSync(p)
    fs.unlinkSync(p)
    freed += st.size
    return true
  } catch (e) {
    if (e.code === 'ENOENT') return true
    locked.push(p)
    return false
  }
}

function walk(dir) {
  let names = []
  try {
    names = fs.readdirSync(dir)
  } catch (_) {
    return
  }
  for (const n of names) {
    const full = path.join(dir, n)
    let st
    try {
      st = fs.lstatSync(full)
    } catch (_) {
      continue
    }
    if (st.isDirectory()) walk(full)
    else delFile(full)
  }
  try {
    fs.rmdirSync(dir)
  } catch (_) {}
}

for (const name of TARGET_DIRS) {
  const full = path.join(root, name)
  if (!fs.existsSync(full)) continue
  const before = sizeOf(full)
  if (!dry) walk(full)
  const after = sizeOf(full)
  console.log(`  ${name}: ${(before / 1048576).toFixed(1)} MB → ${(after / 1048576).toFixed(1)} MB`)
}

function sizeOf(dir) {
  let total = 0
  const walk2 = (d) => {
    let names = []
    try {
      names = fs.readdirSync(d)
    } catch (_) {
      return
    }
    for (const n of names) {
      const f = path.join(d, n)
      let st
      try {
        st = fs.lstatSync(f)
      } catch (_) {
        continue
      }
      if (st.isDirectory()) walk2(f)
      else total += st.size
    }
  }
  walk2(dir)
  return total
}

/* 残留文件：安排重启后删除 */
if (locked.length && !dry) {
  const ps = `
$ErrorActionPreference='SilentlyContinue'
Add-Type -Namespace Win32 -Name Native -MemberDefinition '
[DllImport("kernel32.dll", CharSet=CharSet.Unicode, SetLastError=true)]
public static extern bool MoveFileEx(string existing, string newName, int flags);
'
$items = @(
${locked.map((f) => "  '" + f.replace(/'/g, "''") + "'").join(',\n')}
)
$n=0
foreach ($f in $items) {
  if (Test-Path -LiteralPath $f) {
    if ([Win32.Native]::MoveFileEx($f, $null, 4)) { $n++ }
  }
}
Write-Output "scheduled=$n"
`
  const tmp = path.join(require('node:os').tmpdir(), 'sv-sched-del.ps1')
  fs.writeFileSync(tmp, ps, 'utf8')
  try {
    const out = execFileSync('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', tmp], {
      encoding: 'utf8',
      timeout: 120000,
    })
    console.log('已安排重启后删除:', out.trim())
  } catch (e) {
    console.log('安排重启删除失败:', e.message)
  }
}

console.log('\n释放:', (freed / 1048576).toFixed(1), 'MB')
console.log('仍被占用:', locked.length, '个文件')
locked.slice(0, 5).forEach((f) => console.log('   ', f))
