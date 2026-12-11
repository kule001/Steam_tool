'use strict'
/**
 * 通过 GitHub REST API（api.github.com）推送代码。
 *
 * 为什么不用 git push：本机 github.com:443 不通（api.github.com 通），
 * 所以改走 Git Data API —— 只依赖 api 域名，现成的 gh 令牌即可。
 *
 * 用法：
 *   GITHUB_TOKEN=xxx node scripts/push-to-github.js [owner/repo] [branch] ["提交说明"]
 */
const fs = require('node:fs')
const path = require('node:path')
const { execFileSync } = require('node:child_process')

const root = path.join(__dirname, '..')
const repoArg = process.argv[2] || 'kule001/Steam_tool'
const branch = process.argv[3] || 'main'
const message = process.argv[4] || 'chore: 更新代码'
const [owner, repo] = repoArg.split('/')

const token = String(process.env.GITHUB_TOKEN || process.env.GH_TOKEN || '').trim()
if (!token) {
  console.error('缺少 GITHUB_TOKEN 环境变量')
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
      'User-Agent': 'SteamVault-push-script',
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
  if (!res.ok) {
    throw new Error(`${options.method || 'GET'} ${pathname} → ${res.status} ${data.message || text.slice(0, 200)}`)
  }
  return data
}

/** 取已暂存的文件清单（.gitignore 已过滤掉产物与依赖） */
function stagedFiles() {
  const out = execFileSync('git', ['ls-files', '-z'], { cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
  return out.split('\0').filter(Boolean)
}

async function createBlob(file) {
  const abs = path.join(root, file)
  const buf = fs.readFileSync(abs)
  const res = await api('/git/blobs', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ content: buf.toString('base64'), encoding: 'base64' }),
  })
  return res.sha
}

async function main() {
  const files = stagedFiles()
  console.log(`待推送文件：${files.length} 个`)

  // 1) 逐个建 blob（并发 8）
  const entries = []
  const CONC = 8
  for (let i = 0; i < files.length; i += CONC) {
    const batch = files.slice(i, i + CONC)
    const shas = await Promise.all(batch.map(createBlob))
    batch.forEach((f, k) => entries.push({ path: f, mode: '100644', type: 'blob', sha: shas[k] }))
    process.stdout.write(`\r  blob ${Math.min(i + CONC, files.length)}/${files.length}`)
  }
  console.log('\n  blob 全部就绪')

  // 2) 建 tree
  const tree = await api('/git/trees', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ base_tree: undefined, tree: entries }),
  })
  console.log('  tree: ' + tree.sha)

  // 3) 建 commit（挂到当前分支尖端，保持历史是一条线）
  let ref = null
  try {
    ref = await api(`/git/refs/heads/${branch}`)
  } catch (_) {
    ref = null
  }

  if (ref && ref.object && ref.object.sha) {
    // 远端当前 commit 的 tree 与新 tree 相同 → 内容没变，跳过
    try {
      const head = await api(`/git/commits/${ref.object.sha}`)
      if (head.tree && head.tree.sha === tree.sha) {
        console.log('\n✅ 远端已是最新内容，未产生新提交')
        console.log('   https://github.com/' + repoArg)
        return
      }
    } catch (_) {}
  }

  const parents = ref && ref.object ? [ref.object.sha] : []
  const commit = await api('/git/commits', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      message,
      tree: tree.sha,
      parents,
      author: { name: 'Kou', email: 'kule001@users.noreply.github.com' },
      committer: { name: 'Kou', email: 'kule001@users.noreply.github.com' },
    }),
  })
  console.log('  commit: ' + commit.sha + (parents.length ? ' (父: ' + parents[0].slice(0, 7) + ')' : ' (根提交)'))

  // 4) 更新分支引用
  if (ref) {
    await api(`/git/refs/heads/${branch}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sha: commit.sha, force: true }),
    })
  } else {
    await api('/git/refs', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ref: `refs/heads/${branch}`, sha: commit.sha }),
    })
  }
  console.log(`\n✅ 已推送到 ${repoArg} 的 ${branch} 分支`)
  console.log(`   https://github.com/${repoArg}`)
}

main().catch((e) => {
  console.error('\n❌ 推送失败：' + e.message)
  process.exit(1)
})
