'use strict'
/**
 * AddDrawer 也接上 DLC 勾选窗：
 * 只有**单个 AppID** 且未勾「同时入库全部 DLC」时才弹（批量输入时逐个弹太烦）。
 */
const fs = require('node:fs')
const path = require('node:path')

const f = path.join(__dirname, '..', 'src/components/AddDrawer.tsx')
let s = fs.readFileSync(f, 'utf8')

if (!s.includes('confirmDlcPick')) {
  // 1) 在 submitQuick 开头插入「单 id 时先问 DLC」
  s = s.replace(
    `  const submitQuick = async () => {
    const ids = parseIds(idsText)
    if (!ids.length) {
      message.warning('请输入至少一个 AppID')
      return`,
    `  const submitQuick = async () => {
    const ids = parseIds(idsText)
    if (!ids.length) {
      message.warning('请输入至少一个 AppID')
      return
    }
    // 单个 AppID 且没勾「全部 DLC」→ 先弹窗让用户挑要一并入库哪些 DLC
    if (!withDlc && ids.length === 1) {
      const one = ids[0]
      setDlcPick({ data: null, loading: true })
      try {
        const dl = await api.dlc.list(one)
        if (dl.dlcs?.length) {
          setDlcPick({
            data: { appId: dl.appId, name: dl.name, nameZh: dl.nameZh, dlcs: dl.dlcs },
            loading: false,
          })
          return
        }
      } catch (_) {
        // 查不到就照常入库本体
      }
      setDlcPick(null)
    }`
  )

  // 2) 确认 DLC 的处理
  s = s.replace(
    '  /** 打开目录：管理员身份下会自动改用原生文件对话框，并给出说明 */',
    `  /** 勾完 DLC：入本体 + 入选中的 DLC */
  const confirmDlcPick = async (dlcIds: string[]) => {
    const picked = dlcPick?.data
    setDlcPick(null)
    if (!picked) return
    setSaving(true)
    try {
      const r = await api.online.fetchLua(picked.appId)
      await api.library.importText(r.text, \`\${picked.appId}.lua\`)
      if (dlcIds.length) {
        const d = await api.dlc.install(picked.appId, dlcIds)
        message.success(
          \`\${picked.appId} 已入库，另入库 \${d.done.length} 个 DLC\${d.failed.length ? \`（\${d.failed.length} 个失败）\` : ''}\`,
          6
        )
      } else {
        message.success(\`\${picked.appId} 已入库\`)
      }
      await useAppStore.getState().loadItems()
    } catch (e: any) {
      message.error(e?.message || '入库失败')
    } finally {
      setSaving(false)
    }
  }

  /** 打开目录：管理员身份下会自动改用原生文件对话框，并给出说明 */`
  )

  // 3) 弹窗挂载（放在 Drawer 之后、return 内部）
  s = s.replace(
    `    </Drawer>
  )
}`,
    `    </Drawer>

    <DlcPickerModal
      open={!!dlcPick}
      loading={saving || !!dlcPick?.loading}
      data={dlcPick?.data || null}
      onCancel={() => {
        setDlcPick(null)
      }}
      onOk={confirmDlcPick}
    />
  )
}`
  )

  fs.writeFileSync(f, s)
  console.log('AddDrawer: DLC 勾选窗已接入')
}
