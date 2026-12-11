'use strict'
/**
 * 让 selftest-ipc.js 在没有 Steam 的机器（CI）上自动跳过依赖环境的检查项
 * 用法：node scripts/patch-selftest-skip.js
 */
const fs = require('node:fs')
const path = require('node:path')

const file = path.join(__dirname, '..', 'scripts/selftest-ipc.js')
let s = fs.readFileSync(file, 'utf8')

/* 1) 加 skip 能力 */
if (!s.includes('function skip(')) {
  s = s.replace(
    'const results = []',
    `const results = []
/** 依赖本机环境（Steam 等）的检查项，在 CI / 干净机器上自动跳过 */
function skip(name, why) {
  results.push(['⏭️', name, why || '已跳过'])
}`
  )
}

/* 2) 探测 Steam 环境 */
if (!s.includes('let hasSteam = false')) {
  s = s.replace(
    'async function main() {',
    `async function main() {
  // 是否存在可用的 Steam 环境（CI 上没有 Steam，相关项自动跳过）
  let hasSteam = false
  try {
    const env = await invoke('env:detect')
    hasSteam = !!env.steamPath
  } catch (_) {}
`
  )
}

/* 3) 依赖 Steam 的项包一层条件 */
const wrap = (name, why) => {
  const re = new RegExp(
    `  await check\\('${name.replace(/[.*+?^${}()|[\\]\\\\]/g, '\\\\$&')}', async \\(\\) => \\{([\\s\\S]*?)\\n  \\}\\)`
  )
  const m = s.match(re)
  if (!m) {
    console.log('  未匹配到：' + name)
    return
  }
  const body = m[1]
  const replacement =
    `  if (hasSteam) {\n` +
    `    await check('${name}', async () => {${body}\n    })\n` +
    `  } else {\n` +
    `    skip('${name}', '${why}')\n` +
    `  }`
  s = s.replace(m[0], replacement)
  console.log('  已改为可跳过：' + name)
}

wrap('env:detect', '本机未安装 Steam（CI/干净环境自动跳过）')
wrap('library:sync', '需要 Steam 环境')
wrap('meta:fill-local', '需要 Steam 环境')
wrap('shell:open-path(lua)', '需要 Steam 环境')

/* 4) 统计里显示跳过数 */
s = s.replace(
  /const failed = results\.filter\(\(r\) => r\[0\] === '❌'\)\.length/,
  "const failed = results.filter((r) => r[0] === '❌').length\n  const skipped = results.filter((r) => r[0] === '⏭️').length"
)

fs.writeFileSync(file, s)
console.log('selftest-ipc.js 已更新')
