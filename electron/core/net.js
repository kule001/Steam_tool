'use strict'
/**
 * 极简 HTTP 客户端：支持重定向、超时、下载到文件
 */
const http = require('node:http')
const https = require('node:https')
const fs = require('node:fs')
const path = require('node:path')
const { URL } = require('node:url')

const DEFAULT_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36 SteamVault/1.0'

function rawRequest(url, options = {}, redirects = 0) {
  return new Promise((resolve, reject) => {
    let u
    try {
      u = new URL(url)
    } catch (_) {
      return reject(new Error('无效的 URL: ' + url))
    }
    const mod = u.protocol === 'http:' ? http : https
    const headers = Object.assign(
      {
        'User-Agent': DEFAULT_UA,
        Accept: '*/*',
      },
      options.headers || {}
    )
    const req = mod.request(
      u,
      { method: options.method || 'GET', headers, timeout: options.timeout || 12000 },
      (res) => {
        if ([301, 302, 303, 307, 308].includes(res.statusCode) && res.headers.location && redirects < 6) {
          res.resume()
          let next
          try {
            next = new URL(res.headers.location, u).toString()
          } catch (_) {
            return reject(new Error('重定向地址无效'))
          }
          return resolve(rawRequest(next, options, redirects + 1))
        }
        const chunks = []
        res.on('data', (c) => chunks.push(c))
        res.on('end', () =>
          resolve({
            status: res.statusCode,
            headers: res.headers,
            buffer: Buffer.concat(chunks),
            text: Buffer.concat(chunks).toString('utf8'),
          })
        )
        res.on('error', (e) => reject(e))
      }
    )
    req.on('error', (e) => reject(new Error(e.message || '网络请求失败')))
    req.on('timeout', () => req.destroy(new Error('请求超时')))
    if (options.body) req.write(options.body)
    req.end()
  })
}

async function getText(url, options = {}) {
  const res = await rawRequest(url, options)
  return res
}

async function getJson(url, options = {}) {
  const res = await rawRequest(url, options)
  try {
    return { status: res.status, json: JSON.parse(res.text), text: res.text }
  } catch (_) {
    return { status: res.status, json: null, text: res.text }
  }
}

async function download(url, dest, onProgress) {
  const res = await rawRequest(url, { timeout: 120000 })
  if (res.status !== 200) throw new Error('下载失败，HTTP ' + res.status)
  fs.mkdirSync(path.dirname(dest), { recursive: true })
  fs.writeFileSync(dest, res.buffer)
  if (typeof onProgress === 'function') onProgress(res.buffer.length)
  return { path: dest, size: res.buffer.length }
}

module.exports = { rawRequest, getText, getJson, download }
