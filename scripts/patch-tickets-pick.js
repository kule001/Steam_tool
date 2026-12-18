'use strict'
/** 把 tickets.pick 接到 preload / types / mock / 前端。 */
const fs = require('node:fs')
const path = require('node:path')

const ROOT = path.join(__dirname, '..')
const edits = [
  [
    'electron/preload.js',
    "    importFile: (filePath) => call('tickets:import-file', { filePath }),",
    "    importFile: (filePath) => call('tickets:import-file', { filePath }),\n    pick: () => call('tickets:pick'),",
  ],
  [
    'src/types.ts',
    '    importFile(filePath: string): Promise<TicketImportResult & { file: string }>',
    '    importFile(filePath: string): Promise<TicketImportResult & { file: string }>\n    pick(): Promise<{ canceled: boolean; filePath: string }>',
  ],
  [
    'src/lib/mock.ts',
    "    importFile: async () => (await wait(), { file: 'mock.txt', done: [], missing: [], warnings: [] }),",
    "    importFile: async () => (await wait(), { file: 'mock.txt', done: [], missing: [], warnings: [] }),\n    pick: async () => (await wait(), { canceled: true, filePath: '' }),",
  ],
]

for (const [rel, from, to] of edits) {
  const f = path.join(ROOT, rel)
  let s = fs.readFileSync(f, 'utf8')
  if (!s.includes(from)) {
    console.log('✗ ' + rel + ' 锚点没找到')
    continue
  }
  if (s.includes('pick: () => call(\'tickets:pick\')') || s.includes('pick(): Promise<{ canceled')) {
    console.log('- ' + rel + ' 已有')
    continue
  }
  fs.writeFileSync(f, s.replace(from, to))
  console.log('✓ ' + rel)
}

// 前端：改用 tickets.pick
{
  const f = path.join(ROOT, 'src', 'pages', 'ToolboxPage.tsx')
  let s = fs.readFileSync(f, 'utf8')
  const from =
    "      const picked = await api.files.pick({ filters: [{ name: '票据文本', extensions: ['txt'] }] })\n" +
    '      if (!picked || !picked.length) return\n' +
    '      const r = await api.tickets.importFile(picked[0])'
  const to =
    '      const picked = await api.tickets.pick()\n' +
    '      if (picked.canceled || !picked.filePath) return\n' +
    '      const r = await api.tickets.importFile(picked.filePath)'
  if (s.includes(from)) {
    fs.writeFileSync(f, s.replace(from, to))
    console.log('✓ ToolboxPage 改用 tickets.pick')
  } else {
    console.log('- ToolboxPage 已是 tickets.pick 或锚点不同')
  }
}
