'use strict'
/**
 * 把「入库时弹 DLC 勾选窗」接进 AddPage / AddDrawer。
 * 规则：勾了「一并添加全部 DLC」→ 不弹窗直接全入；没勾 → 弹窗让用户挑。
 */
const fs = require('node:fs')
const path = require('node:path')

const root = path.join(__dirname, '..')

/* ---------------- AddPage ---------------- */
{
  const f = path.join(root, 'src/pages/AddPage.tsx')
  let s = fs.readFileSync(f, 'utf8')

  if (!s.includes('DlcPickerModal')) {
    // import
    s = s.replace(
      "import { useAppStore } from '../store/appStore'",
      [
        "import { useAppStore } from '../store/appStore'",
        "import DlcPickerModal, { type DlcPickerData } from '../components/DlcPickerModal'",
      ].join('\n')
    )

    // 状态
    s = s.replace(
      '  const [withDlc, setWithDlc] = useState(false)',
      [
        '  const [withDlc, setWithDlc] = useState(false)',
        '  const [dlcPick, setDlcPick] = useState<{ data: DlcPickerData | null; loading: boolean } | null>(null)',
        '  const [dlcBusy, setDlcBusy] = useState(false)',
      ].join('\n')
    )

    // quickInstall 改造
    s = s.replace(
      `  const quickInstall = async (appId: string, includeDlc: boolean) => {
    setAdding(appId)
    try {
      const outcome = await installApp(appId, includeDlc)
      reportOutcome(outcome, message)
    } finally {
      setAdding('')
    }
  }`,
      `  const quickInstall = async (appId: string, includeDlc: boolean) => {
    // 勾了「一并添加全部 DLC」→ 直接全部入库，不弹勾选窗
    if (includeDlc) {
      setAdding(appId)
      try {
        const outcome = await installApp(appId, true)
        reportOutcome(outcome, message)
      } finally {
        setAdding('')
      }
      return
    }

    // 没勾 → 先查 DLC 列表，有就弹窗让用户挑要一并入库哪些
    setAdding(appId)
    setDlcPick({ data: null, loading: true })
    try {
      const dl = await api.dlc.list(appId)
      if (!dl.dlcs?.length) {
        setDlcPick(null)
        const outcome = await installApp(appId, false)
        reportOutcome(outcome, message)
        return
      }
      setDlcPick({ data: { appId: dl.appId, name: dl.name, nameZh: dl.nameZh, dlcs: dl.dlcs }, loading: false })
    } catch (e: any) {
      // 查不到 DLC 列表也要能正常入本体
      setDlcPick(null)
      const outcome = await installApp(appId, false)
      reportOutcome(outcome, message)
    } finally {
      setAdding('')
    }
  }

  /** 勾完 DLC：入本体 + 入选中的 DLC */
  const confirmDlc = async (ids: string[]) => {
    const picked = dlcPick?.data
    setDlcPick(null)
    if (!picked) return
    setDlcBusy(true)
    try {
      const outcome = await installApp(picked.appId, false)
      reportOutcome(outcome, message)
      if (ids.length) {
        try {
          const d = await api.dlc.install(picked.appId, ids)
          message.success(
            \`另入库 \${d.done.length} 个 DLC\${d.failed.length ? \`（\${d.failed.length} 个失败）\` : ''}\`,
            5
          )
        } catch (e: any) {
          message.error('DLC 入库失败：' + (e?.message || '未知错误'))
        }
      }
    } finally {
      setDlcBusy(false)
    }
  }`
    )

    // 弹窗挂载（放在页面末尾）
    s = s.replace(
      '    </div>\n  )\n}',
      `    </div>

    <DlcPickerModal
      open={!!dlcPick}
      loading={dlcBusy || !!dlcPick?.loading}
      data={dlcPick?.data || null}
      onCancel={() => {
        setDlcPick(null)
      }}
      onOk={confirmDlc}
    />
  )
}`
    )

    fs.writeFileSync(f, s)
    console.log('AddPage: DLC 勾选窗已接入')
  }
}

/* ---------------- AddDrawer ---------------- */
{
  const f = path.join(root, 'src/components/AddDrawer.tsx')
  let s = fs.readFileSync(f, 'utf8')

  if (!s.includes('DlcPickerModal')) {
    s = s.replace(
      "import { useAppStore } from '../store/appStore'",
      [
        "import { useAppStore } from '../store/appStore'",
        "import DlcPickerModal, { type DlcPickerData } from './DlcPickerModal'",
      ].join('\n')
    )

    s = s.replace(
      '  const [withDlc, setWithDlc] = useState(false)',
      [
        '  const [withDlc, setWithDlc] = useState(false)',
        '  const [dlcPick, setDlcPick] = useState<{ data: DlcPickerData | null; loading: boolean } | null>(null)',
      ].join('\n')
    )

    fs.writeFileSync(f, s)
    console.log('AddDrawer: 状态与 import 已加（弹窗部分按需手改）')
  }
}
