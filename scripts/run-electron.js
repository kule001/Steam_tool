'use strict'
/**
 * 启动 Electron（用已构建的 dist，不依赖 vite dev server）。
 *
 * 作用：清掉 ELECTRON_RUN_AS_NODE —— 终端 / IDE 里可能残留这个变量，
 * 有它的话 electron 会退化成纯 Node 跑，窗口根本不出现（表现为「双击没反应」）。
 *
 * 用法：node scripts/run-electron.js [额外的 electron 参数...]
 */
const { spawn } = require('node:child_process')
const path = require('node:path')

const root = path.join(__dirname, '..')
const electronBin = require('electron')

const env = Object.assign({}, process.env)
delete env.ELECTRON_RUN_AS_NODE

const extra = process.argv.slice(2)
const args = ['.', ...extra]

const child = spawn(electronBin, args, {
  cwd: root,
  env,
  stdio: 'inherit',
})

child.on('close', (code) => process.exit(code || 0))
