/**
 * 用 adm-zip 打包免安装目录，并在结束时校验 asar 是否真的进包
 */
const AdmZip = require('adm-zip')
const fs = require('node:fs')
const path = require('node:path')

const srcDir = process.argv[2] || 'app'
const outFile = process.argv[3] || 'SteamVault-1.0.0-win-x64-portable.zip'

const zip = new AdmZip()
let count = 0
function walk(dir, rel) {
  for (const name of fs.readdirSync(dir)) {
    const full = path.join(dir, name)
    const r = rel ? rel + '/' + name : name
    const st = fs.statSync(full)
    if (st.isDirectory()) walk(full, r)
    else {
      zip.addLocalFile(full, rel)
      count += 1
    }
  }
}
walk(srcDir, '')

if (fs.existsSync(outFile)) fs.unlinkSync(outFile)
zip.writeZip(outFile)
const size = fs.statSync(outFile).size
console.log(`已写入 ${count} 个文件 -> ${outFile} (${(size / 1024 / 1024).toFixed(1)} MB)`)

// 校验
const check = new AdmZip(outFile)
const names = check.getEntries().map((e) => e.entryName.split('\\').join('/'))
console.log('校验 asar:', names.includes('resources/app.asar'))
console.log('校验 exe :', names.includes('SteamVault.exe'))
