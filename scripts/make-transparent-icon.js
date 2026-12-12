'use strict'
/**
 * 把白底图标转成透明底。
 *
 * 为什么要抠：图标是霓虹线条 + 外发光，白底放在深色任务栏/侧边栏上会露出一圈白框。
 * 但简单阈值（>250 判白）会把发光过渡切出锯齿，所以按「离纯白的距离」算 alpha：
 *   纯白 → 0（全透明）
 *   浅色光晕 → 中间值（半透明，柔和的发光保留下来）
 *   彩色线条 → 255（不透明）
 *
 * 用法：node scripts/make-transparent-icon.js <输入png> <输出png>
 */
const fs = require('node:fs')
const path = require('node:path')
const { PNG } = require('pngjs')

const [srcPath, dstPath] = process.argv.slice(2)
if (!srcPath || !dstPath) {
  console.error('用法：node scripts/make-transparent-icon.js <输入png> <输出png>')
  process.exit(1)
}

const png = PNG.sync.read(fs.readFileSync(srcPath))
const { width, height, data } = png

/** 到纯白的最大可能距离（(0,0,0) → 255√3） */
const MAX_DIST = Math.sqrt(3) * 255

// 增益：把「彩色程度」放大成不透明度。1.0 太淡，2.4 实测线条饱满、光晕仍柔和
const GAIN = 2.4
// 低于这个 alpha 直接归零，去掉白底边缘的压缩噪点
const CUTOFF = 16

for (let i = 0; i < data.length; i += 4) {
  const r = data[i]
  const g = data[i + 1]
  const b = data[i + 2]
  const dist = Math.sqrt((255 - r) ** 2 + (255 - g) ** 2 + (255 - b) ** 2) / MAX_DIST
  let a = Math.round(dist * 255 * GAIN)
  if (a < CUTOFF) a = 0
  else if (a > 255) a = 255
  data[i + 3] = a
}

fs.writeFileSync(dstPath, PNG.sync.write(png))

// 统计一下透明比例，便于判断抠图是否过头
let transparent = 0
let opaque = 0
for (let i = 3; i < data.length; i += 4) {
  if (data[i] === 0) transparent += 1
  else if (data[i] === 255) opaque += 1
}
const total = width * height
console.log(
  `已生成 ${path.basename(dstPath)}（${width}x${height}）` +
    `  全透明 ${((transparent / total) * 100).toFixed(1)}%` +
    `  不透明 ${((opaque / total) * 100).toFixed(1)}%` +
    `  半透明 ${(((total - transparent - opaque) / total) * 100).toFixed(1)}%`
)
