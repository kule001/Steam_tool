'use strict'
/**
 * 开发模式启动：先起 vite dev server，再把地址通过环境变量传给 electron
 */
const { spawn } = require('node:child_process')
const path = require('node:path')

const root = path.join(__dirname, '..')
const url = process.env.VITE_DEV_SERVER_URL || 'http://localhost:5173'

const electronBin = require('electron')
// 清掉 ELECTRON_RUN_AS_NODE：终端 / IDE 里可能残留这个变量，
// 有它的话 electron 会退化成纯 Node 跑，窗口根本不出现。
const env = Object.assign({}, process.env, { VITE_DEV_SERVER_URL: url })
delete env.ELECTRON_RUN_AS_NODE

const child = spawn(electronBin, ['.'], {
  cwd: root,
  env,
  stdio: 'inherit',
})

child.on('close', (code) => process.exit(code || 0))
