/**
 * 并发写入验证：两个进程同时反复写同一个 json，旧实现会 EPERM，新实现应全部成功
 */
const path = require('node:path')
const os = require('node:os')
const fs = require('node:fs')
const { spawn } = require('node:child_process')

const util = require('../electron/core/util')

const target = path.join(os.tmpdir(), 'sv-concurrent-' + Date.now(), 'library.json')
fs.mkdirSync(path.dirname(target), { recursive: true })

const worker = `
const util = require(${JSON.stringify(path.join(__dirname, '..', 'electron', 'core', 'util.js'))});
const target = ${JSON.stringify(target)};
let ok = 0, fail = 0, firstErr = '';
for (let i = 0; i < 150; i++) {
  try { util.writeJson(target, { pid: process.pid, i, data: 'x'.repeat(200) }); ok++; }
  catch (e) { fail++; if (!firstErr) firstErr = e.message; }
}
process.send ? process.send({ ok, fail, firstErr }) : console.log(JSON.stringify({ ok, fail, firstErr }));
`
const tmpWorker = path.join(__dirname, 'concurrent-worker.js')
fs.writeFileSync(tmpWorker, worker)

let done = 0
const results = []
for (let i = 0; i < 3; i++) {
  const child = spawn(process.execPath, [tmpWorker], { stdio: ['ignore', 'pipe', 'pipe'] })
  let out = ''
  child.stdout.on('data', (d) => (out += d))
  child.on('close', () => {
    results.push(out.trim())
    done += 1
    if (done === 3) {
      let totalOk = 0
      let totalFail = 0
      for (const r of results) {
        try {
          const j = JSON.parse(r)
          totalOk += j.ok
          totalFail += j.fail
          if (j.firstErr) console.log('失败样本:', j.firstErr)
        } catch (_) {
          console.log('异常输出:', r)
        }
      }
      const final = JSON.parse(fs.readFileSync(target, 'utf8'))
      console.log(`3 个进程 × 150 次并发写入 → 成功 ${totalOk}，失败 ${totalFail}`)
      console.log('最终文件可解析:', typeof final === 'object', '| i =', final.i)
      fs.unlinkSync(tmpWorker)
      process.exit(totalFail ? 1 : 0)
    }
  })
}
