'use strict'
/**
 * 验证修复：主进程构建 13 万条索引时，轻量 IPC 还能不能穿插响应。
 *
 * 原理：Electron 主进程单线程。以前 allSorted() 同步跑 1~2 分钟，
 * 期间所有 IPC 响应都排队发不出去 → 前端一直转圈。
 * 现在分片 setImmediate yield，轻量请求应该能在分片间隙返回。
 *
 * 模拟方式：在主进程里同时启动 allSorted() 和 setImmediate 计时器，
 * 看计时器有没有被长时间阻塞。
 */
const browse = require('../electron/core/browse')

;(async () => {
  console.log('启动索引构建…')
  const t0 = Date.now()
  const work = browse.allSorted()

  // 模拟轻量 IPC：每 100ms 打一次点，看最大延迟
  let ticks = 0
  let maxGap = 0
  let last = Date.now()
  const timer = setInterval(() => {
    const now = Date.now()
    const gap = now - last
    if (gap > maxGap) maxGap = gap
    last = now
    ticks++
  }, 100)

  const list = await work
  clearInterval(timer)
  const total = Date.now() - t0
  console.log(`索引构建完成: ${list.length} 个, ${total}ms`)
  console.log(`期间定时器触发 ${ticks} 次, 最大间隔 ${maxGap}ms`)
  if (maxGap < 1000) {
    console.log('✓ 主进程未被堵死（事件循环有在转），IPC 可以穿插响应')
  } else {
    console.log(`✗ 仍有 ${maxGap}ms 的长阻塞`)
  }
})()
