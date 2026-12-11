'use strict'
/**
 * 开发模式启动：先起 vite dev server，再把地址通过环境变量传给 electron
 */
const { spawn } = require('node:child_process')
const path = require('node:path')

const root = path.join(__dirname, '..')
const url = process.env.VITE_DEV_SERVER_URL || 'http://localhost:5173'

const electronBin = require('electron')
const child = spawn(electronBin, ['.'], {
  cwd: root,
  env: Object.assign({}, process.env, { VITE_DEV_SERVER_URL: url }),
  stdio: 'inherit',
})

child.on('close', (code) => process.exit(code || 0))
