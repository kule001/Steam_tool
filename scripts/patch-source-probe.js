'use strict'
/** 把 sources.probe 接到 preload / types / mock。 */
const fs = require('node:fs')
const path = require('node:path')
const ROOT = path.join(__dirname, '..')

const edits = [
  [
    'electron/preload.js',
    "    defaults: () => call('settings:defaults'),",
    "    defaults: () => call('settings:defaults'),\n  },\n  sources: {\n    // 测当前文本框里的源（不必先保存）\n    probe: (templates, apps) => call('sources:probe', { templates, apps }),",
  ],
  [
    'src/types.ts',
    '    defaults(): Promise<TomlConfig>',
    '    defaults(): Promise<TomlConfig>\n  }\n  /** 在线清单源连通性测试 */\n  sources: {\n    probe(templates: string[] | string, apps?: string[]): Promise<SourceProbeResult>',
  ],
  [
    'src/lib/mock.ts',
    '    defaults: async () => (await wait(), DEFAULT_TOML),',
    "    defaults: async () => (await wait(), DEFAULT_TOML),\n  },\n  sources: {\n    probe: async () => (await wait(), { items: [], summary: '(mock)', ok: 0, empty: 0, fail: 0, probeApps: [] }),",
  ],
]

for (const [rel, from, to] of edits) {
  const f = path.join(ROOT, rel)
  let s = fs.readFileSync(f, 'utf8')
  if (!s.includes(from)) {
    console.log('✗ ' + rel + ' 锚点没找到')
    continue
  }
  if (s.includes('sources: {')) {
    console.log('- ' + rel + ' 已有')
    continue
  }
  fs.writeFileSync(f, s.replace(from, to))
  console.log('✓ ' + rel)
}

// types 结果类型
{
  const f = path.join(ROOT, 'src', 'types.ts')
  let s = fs.readFileSync(f, 'utf8')
  if (!s.includes('interface SourceProbeResult')) {
    s =
      s +
      `
/** 在线源连通性测试结果 */
export interface SourceProbeResult {
  items: Array<{
    template: string
    level: 'ok' | 'empty' | 'miss' | 'fail'
    detail: string
    results: Array<{
      appId: string
      url: string
      status: number
      ms: number
      level: 'ok' | 'empty' | 'miss' | 'fail'
      detail: string
      bytes?: number
    }>
  }>
  summary: string
  ok: number
  empty: number
  fail: number
  probeApps: string[]
}
`
    fs.writeFileSync(f, s)
    console.log('✓ types.ts 结果类型')
  }
}
