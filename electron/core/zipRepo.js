'use strict'
/**
 * 自定义 ZIP 清单库
 *
 * 支持两类包：
 *   1) 直接带 lua / st 的包（SteamTools 生态常见）
 *   2) 只有 `*.manifest` + `Key.vdf` 的「分支快照包」（如 GitHub 清单仓库的
 *      archive/refs/heads/{appid}.zip）——本模块会自己拼出 lua
 *
 * 拼装规则：
 *   addappid(appid)
 *   addappid(depot, 0, "key")        ← 来自 Key.vdf
 *   setManifestid(depot, "gid")      ← 来自 `<depot>_<gid>.manifest` 文件名
 */
const fs = require('node:fs')
const path = require('node:path')
const os = require('node:os')
const { execFileSync } = require('node:child_process')
const AdmZip = require('adm-zip')

const { download } = require('./net')
const { log } = require('./util')
const stfile = require('./stfile')
const luaCore = require('./lua')
const library = require('./library')
const manifestRec = require('./manifestRec')

/* ----------------------------- 工具 ----------------------------- */

function fill(tpl, appId) {
  return String(tpl)
    .replace(/\{app_id\}/gi, appId)
    .replace(/\{appid\}/gi, appId)
}

/** 直连 GitHub 的地址补国内代理（archive 包很大，不走代理基本下不动） */
function expandZipCandidates(url) {
  const list = [url]
  if (/^https:\/\/(github\.com|codeload\.github\.com)\//i.test(url)) {
    list.push('https://gh-proxy.org/' + url)
    list.push('https://cdn.gh-proxy.org/' + url)
    list.push('https://edgeone.gh-proxy.org/' + url)
    list.push('https://gh.llkk.cc/' + url)
  }
  return list
}

/** 解析 key.vdf：`"123" { "DecryptionKey" "abc..." }` */
function parseKeyVdf(text) {
  const out = {}
  const re = /"(\d{1,20})"\s*\{[^}]*?"DecryptionKey"\s*"([0-9a-fA-F]{64})"/g
  let m
  while ((m = re.exec(text))) out[m[1]] = m[2].toLowerCase()
  return out
}

function findTar() {
  const candidates = [path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe'), 'tar.exe']
  for (const c of candidates) {
    try {
      if (c.includes(path.sep) && !fs.existsSync(c)) continue
      execFileSync(c, ['--version'], { stdio: 'ignore', timeout: 5000, windowsHide: true })
      return c
    } catch (_) {}
  }
  return ''
}

function walk(dir, base = dir, out = []) {
  let names = []
  try {
    names = fs.readdirSync(dir)
  } catch (_) {
    return out
  }
  for (const name of names) {
    const full = path.join(dir, name)
    let st
    try {
      st = fs.statSync(full)
    } catch (_) {
      continue
    }
    if (st.isDirectory()) walk(full, base, out)
    else out.push({ full, rel: path.relative(base, full), size: st.size })
  }
  return out
}

/** GitHub 的 archive zip 里有些条目会让 adm-zip 报 Invalid filename，优先用 bsdtar */
function extract(zipPath, outDir) {
  fs.mkdirSync(outDir, { recursive: true })
  const tar = findTar()
  if (tar) {
    try {
      execFileSync(tar, ['-xf', zipPath, '-C', outDir], { timeout: 180000, windowsHide: true })
      if (walk(outDir).length) return 'tar'
    } catch (_) {}
  }
  const zip = new AdmZip(zipPath)
  zip.extractAllTo(outDir, true)
  return 'adm-zip'
}

/** 没有现成 lua 时，用 manifest 文件名 + Key.vdf 拼一个 */
function synthesize(appId, files) {
  const keyFile = files.find((f) => /(^|[\\/])key\.vdf$/i.test(f.rel))
  const keys = keyFile ? parseKeyVdf(fs.readFileSync(keyFile.full, 'utf8')) : {}

  const manifests = []
  for (const f of files) {
    const base = path.basename(f.rel)
    const m = /^(\d{1,20})_(\d{1,25})\.manifest$/i.exec(base)
    if (m) manifests.push({ depot: m[1], gid: m[2], file: f })
  }

  if (!manifests.length && !Object.keys(keys).length) {
    throw new Error('包内既没有 lua/st，也没有 .manifest 与 key.vdf，无法组装')
  }

  const lines = [`addappid(${appId})`]
  for (const [depot, key] of Object.entries(keys)) {
    // 主 AppID 的 key 不重复写成 depot
    if (depot === String(appId)) continue
    lines.push(`addappid(${depot}, 0, "${key}")`)
  }
  for (const m of manifests) lines.push(`setManifestid(${m.depot}, "${m.gid}")`)

  return {
    text: lines.join('\n') + '\n',
    keys: Object.keys(keys).length,
    manifests: manifests.length,
  }
}

/* ----------------------------- 主流程 ----------------------------- */

async function install(appId, steamPath, templates) {
  const id = String(appId || '').trim()
  if (!/^\d{1,20}$/.test(id)) throw new Error('AppID 必须是纯数字')
  const list = (templates || []).filter(Boolean)
  if (!list.length) throw new Error('尚未配置 ZIP 清单库，请先在「配置 → ZIP 清单库」添加模板')

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sv-zip-'))
  const zipPath = path.join(tmpDir, `${id}.zip`)
  const tried = []

  let downloaded = null
  for (const tpl of list) {
    for (const url of expandZipCandidates(fill(tpl, id))) {
      if (downloaded) break
      try {
        const r = await download(url, zipPath)
        downloaded = { url, size: r.size }
      } catch (e) {
        tried.push(`${url.split('/')[2]} → ${e.message}`)
      }
    }
    if (downloaded) break
  }
  if (!downloaded) throw new Error('全部 ZIP 清单库均失败：\n' + tried.slice(0, 8).join('\n'))

  const outDir = path.join(tmpDir, 'x')
  let how = ''
  try {
    how = extract(zipPath, outDir)
  } catch (e) {
    throw new Error('解压失败：' + e.message)
  }
  const files = walk(outDir)
  if (!files.length) throw new Error('压缩包解压后没有任何文件')

  const scriptFile =
    files.find((f) => new RegExp(`^${id}\\.(lua|st)$`, 'i').test(path.basename(f.rel))) ||
    files.find((f) => /\.lua$/i.test(f.rel)) ||
    files.find((f) => /\.st$/i.test(f.rel))

  let text = ''
  let mergedKeys = 0
  let manifests = 0
  let synth = null

  if (scriptFile) {
    const raw = fs.readFileSync(scriptFile.full)
    text = /\.st$/i.test(scriptFile.rel) ? stfile.decode(raw).text : raw.toString('utf8')

    let parsed = luaCore.parseLua(text, path.basename(scriptFile.rel))
    if (!parsed.appId) throw new Error('压缩包内的脚本没有主 AppID')

    const keyFile = files.find((f) => /(^|[\\/])key\.vdf$/i.test(f.rel))
    if (keyFile) {
      const keys = parseKeyVdf(fs.readFileSync(keyFile.full, 'utf8'))
      const have = new Map((parsed.depots || []).map((d) => [String(d.id), d.key || '']))
      const extra = Object.entries(keys).filter(([depot, key]) => have.get(depot) !== key)
      if (extra.length) {
        text += '\n' + extra.map(([depot, key]) => `addappid(${depot}, 0, "${key}")`).join('\n') + '\n'
        mergedKeys = extra.length
      }
    }
  } else {
    synth = synthesize(id, files)
    text = synth.text
    mergedKeys = synth.keys
  }

  const depotDir = path.join(steamPath, 'depotcache')
  fs.mkdirSync(depotDir, { recursive: true })
  for (const f of files) {
    const base = path.basename(f.rel)
    if (!/\.manifest$/i.test(base)) continue
    try {
      fs.copyFileSync(f.full, path.join(depotDir, base))
      manifests += 1
    } catch (e) {
      log('warn', `写入 manifest 失败 ${base}：${e.message}`)
    }
  }

  const parsed2 = luaCore.parseLua(text, `${id}.lua`)
  const res = library.importLuaText(text, `${id}.lua`, steamPath)
  try {
    manifestRec.record(id, steamPath)
  } catch (_) {}

  log(
    'info',
    `ZIP 清单库安装 ${id}：${synth ? '自动拼装' : '脚本导入'} · depot ${parsed2.counts.all} · key ${parsed2.counts.key} · manifest ${manifests} · ${how} · ${downloaded.url}`
  )

  try {
    fs.rmSync(tmpDir, { recursive: true, force: true })
  } catch (_) {}

  return {
    appId: id,
    ok: true,
    source: downloaded.url,
    synthesized: !!synth,
    depots: parsed2.counts.all,
    keys: parsed2.counts.key,
    mergedKeys,
    manifests,
    luaBytes: Buffer.byteLength(text, 'utf8'),
    filePath: res.filePath,
  }
}

module.exports = { install, parseKeyVdf, synthesize, expandZipCandidates }
