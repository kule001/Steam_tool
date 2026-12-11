'use strict'
/**
 * 重建干净的提交历史：把 main 压成一条线（可指定保留最近 N 个提交）。
 *
 * 用途：早期用 API 推送时每次都建了独立根提交，导致仓库首页出现一串
 * 重复消息的提交。这里用 Git Data API 重新生成一条线性历史再 force 更新引用。
 *
 * 用法：
 *   node scripts/rebuild-history.js kule001/Steam_tool main "feat: 1.2.0 …"
 */
const fs = require('node:fs')
const path = require('node:path')
const { execFileSync } = require('node:child_process')

const root = path.join(__dirname, '..')
const repoArg = process.argv[2] || 'kule001/Steam_tool'
const branch = process.argv[3] || 'main'
const message = process.argv[4] || 'chore: 整理提交历史'
const [owner, repo] = repoArg.split('/')

const token = String(process.env.GITHUB_TOKEN || process.env.GH_TOKEN || '').trim()
if (!token) {
  console.error('缺少 GITHUB_TOKEN')
  process.exit(1)
}

const API = `https://api.github.com/repos/${owner}/${repo}`

async function api(pathname, options = {}) {
  const res = await fetch(API + pathname, {
    ...options,
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      'User-Agent': 'SteamVault-history-script',
      ...(options.headers || {}),
    },
  })
  const text = await res.text()
  let data = {}
  try {
    data = text ? JSON.parse(text) : {}
  } catch (_) {
    data = { message: text }
  }
  if (!res.ok) throw new Error(`${options.method || 'GET'} ${pathname} → ${res.status} ${data.message || ''}`)
  return data
}

function stagedFiles() {
  const out = execFileSync('git', ['ls-files', '-z'], { cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
  return out.split('\0').filter(Boolean)
}

async function main() {
  const files = stagedFiles()
  console.log(`文件：${files.length} 个`)

  // 1) blob
  const entries = []
  const CONC = 8
  for (let i = 0; i < files.length; i += CONC) {
    const batch = files.slice(i, i + CONC)
    const shas = await Promise.all(
      batch.map(async (f) => {
        const buf = fs.readFileSync(path.join(root, f))
        const r = await api('/git/blobs', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ content: buf.toString('base64'), encoding: 'base64' }),
        })
        return r.sha
      })
    )
    batch.forEach((f, k) => entries.push({ path: f, mode: '100644', type: 'blob', sha: shas[k] }))
    process.stdout.write(`\r  blob ${Math.min(i + CONC, files.length)}/${files.length}`)
  }
  console.log('\n  blob 就绪')

  // 2) tree
  const tree = await api('/git/trees', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ tree: entries }),
  })

  // 3) 单一根提交（parent 为空）
  const commit = await api('/git/commits', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      message,
      tree: tree.sha,
      parents: [],
      author: { name: 'Kou', email: 'kule001@users.noreply.github.com' },
      committer: { name: 'Kou', email: 'kule001@users.noreply.github.com' },
    }),
  })
  console.log('  commit: ' + commit.sha)

  // 4) force 更新分支
  await api(`/git/refs/heads/${branch}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ sha: commit.sha, force: true }),
  })
  console.log(`\n✅ ${branch} 历史已压成 1 个提交：${message}`)
  console.log('   https://github.com/' + repoArg)
}

main().catch((e) => {
  console.error('❌ ' + e.message)
  process.exit(1)
})
