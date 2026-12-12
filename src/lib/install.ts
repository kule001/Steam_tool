import type { MessageInstance } from 'antd/es/message/interface'
import { api } from './bridge'
import { useAppStore } from '../store/appStore'

/**
 * 一键入库 —— 入库页卡片和入库抽屉共用同一份逻辑。
 *
 * 之前两边各写了一套，结果入库页加了「DLC 转主游戏」「最小脚本」处理，
 * 抽屉那份还是旧的，从抽屉入库 DLC 会误报成功。抽出来一次解决。
 */
export interface InstallOutcome {
  ok: boolean
  appId: string
  /** 只生成了最小脚本（Steam 侧还没有清单数据） */
  minimal?: boolean
  /** 入的是 DLC，实际写的是主游戏的脚本 */
  viaDlc?: { dlcAppId: string; dlcName: string; parentAppId: string }
  synthesized?: boolean
  note?: string
  /** 连带入库的 DLC 结果描述 */
  dlcMsg?: string
  error?: string
}

/**
 * 抓脚本 → 写入库（可选连同 DLC）
 * 只负责干活，提示交给调用方（不同界面文案可以不一样）
 */
export async function installApp(appId: string, includeDlc = false): Promise<InstallOutcome> {
  try {
    const r = await api.online.fetchLua(appId)
    await api.library.importText(r.text, `${appId}.lua`)

    let dlcMsg = ''
    if (includeDlc) {
      try {
        const d = await api.dlc.install(appId)
        dlcMsg = `，另入库 ${d.done.length} 个 DLC${d.failed.length ? `（${d.failed.length} 个失败）` : ''}`
      } catch (e: any) {
        dlcMsg = `，DLC 入库失败：${e?.message || '未知错误'}`
      }
    }

    await useAppStore.getState().loadItems()
    await useAppStore.getState().refreshEnv()

    return {
      ok: true,
      appId,
      minimal: r.minimal,
      viaDlc: r.viaDlc,
      synthesized: r.synthesized,
      note: r.note,
      dlcMsg,
    }
  } catch (e: any) {
    return { ok: false, appId, error: e?.message || '入库失败' }
  }
}

/** 按结果弹对应级别的提示（成功 / DLC 转主游戏 / 仅有空壳 / 失败） */
export function reportOutcome(outcome: InstallOutcome, message: MessageInstance) {
  if (!outcome.ok) {
    message.error(`${outcome.appId} → ${outcome.error}`)
    return
  }
  if (outcome.viaDlc) {
    const { dlcAppId, dlcName, parentAppId } = outcome.viaDlc
    message.success(
      `${dlcAppId} 是 DLC${dlcName ? `（${dlcName}）` : ''}，已改为入库主游戏 ${parentAppId}，DLC 会随主游戏自动解锁`,
      7
    )
    return
  }
  if (outcome.minimal) {
    message.warning(
      `${outcome.appId} 已入库存档，但 Steam 还没有它的清单数据：库里能看到，下载可能失败（${
        outcome.note || '缺少清单与密钥'
      }）`,
      8
    )
    return
  }
  message.success(
    `${outcome.appId} 已入库${
      outcome.synthesized ? `（本地拼装：${outcome.note || '含 depot 与密钥'}）` : ''
    }${outcome.dlcMsg || ''}`
  )
}
