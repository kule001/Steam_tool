import { useEffect, useMemo, useState } from 'react'
import { Button, Checkbox, Empty, Input, Modal, Space, Spin, Tag } from 'antd'
import { CheckOutlined, ClearOutlined } from '@ant-design/icons'
import type { DlcItem } from '../types'

export interface DlcPickerData {
  appId: string
  name: string
  nameZh: string
  dlcs: DlcItem[]
}

/**
 * 入库时的 DLC 勾选窗。
 *
 * 规则：
 *   · 勾了「入库时一并添加该游戏的全部 DLC」→ 不弹这个窗，直接全部入库
 *   · 没勾 → 弹这个窗，用户挑要一并入库的 DLC
 *   · 没有 DLC 的游戏 → 也不弹（直接入库本体）
 */
export default function DlcPickerModal({
  open,
  loading,
  data,
  onCancel,
  onOk,
}: {
  open: boolean
  loading: boolean
  data: DlcPickerData | null
  onCancel: () => void
  onOk: (ids: string[]) => void
}) {
  const [sel, setSel] = useState<string[]>([])
  const [kw, setKw] = useState('')

  // 每次打开重置选择（默认全选——多数人想要的是全都要）
  useEffect(() => {
    if (open && data) {
      setSel(data.dlcs.map((d) => d.appId))
      setKw('')
    }
  }, [open, data])

  const list = useMemo(() => {
    if (!data) return []
    const k = kw.trim().toLowerCase()
    if (!k) return data.dlcs
    return data.dlcs.filter(
      (d) =>
        d.appId.toLowerCase().includes(k) ||
        (d.name || '').toLowerCase().includes(k) ||
        (d.nameZh || '').toLowerCase().includes(k)
    )
  }, [data, kw])

  const allIds = useMemo(() => (data ? data.dlcs.map((d) => d.appId) : []), [data])
  const allChecked = allIds.length > 0 && sel.length === allIds.length
  const indeterminate = sel.length > 0 && sel.length < allIds.length

  const toggle = (id: string, on: boolean) => {
    setSel((prev) => (on ? [...new Set([...prev, id])] : prev.filter((x) => x !== id)))
  }

  const setAll = (on: boolean) => setSel(on ? allIds : [])

  return (
    <Modal
      open={open}
      onCancel={onCancel}
      width={560}
      title={
        <span>
          一并入库 DLC
          {data?.nameZh || data?.name ? (
            <span style={{ color: 'var(--dim)', fontWeight: 400, marginLeft: 8, fontSize: 13 }}>
              {data.nameZh || data.name}（{data.appId}）
            </span>
          ) : null}
        </span>
      }
      footer={
        <Space>
          <Button onClick={onCancel}>只入本体</Button>
          <Button
            type="primary"
            disabled={!sel.length}
            loading={loading}
            onClick={() => onOk(sel)}
          >
            入库本体 + {sel.length} 个 DLC
          </Button>
        </Space>
      }
    >
      {loading && !data ? (
        <div style={{ padding: '28px 0', textAlign: 'center' }}>
          <Spin tip="正在获取 DLC 列表…" />
        </div>
      ) : !data || !data.dlcs.length ? (
        <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="这个游戏没有可入库的 DLC" />
      ) : (
        <>
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 10,
              marginBottom: 10,
              flexWrap: 'wrap',
            }}
          >
            <Checkbox
              checked={allChecked}
              indeterminate={indeterminate}
              onChange={(e) => setAll(e.target.checked)}
            >
              全选（{sel.length}/{allIds.length}）
            </Checkbox>
            <Button size="small" icon={<CheckOutlined />} onClick={() => setAll(true)}>
              全选
            </Button>
            <Button size="small" icon={<ClearOutlined />} onClick={() => setAll(false)}>
              全不选
            </Button>
            <Input.Search
              placeholder="按名称或 AppID 过滤"
              allowClear
              style={{ width: 200, marginLeft: 'auto' }}
              onChange={(e) => setKw(e.target.value)}
            />
          </div>

          <div
            style={{
              maxHeight: 340,
              overflowY: 'auto',
              border: '1px solid var(--line)',
              borderRadius: 8,
              padding: '4px 0',
            }}
          >
            {list.length === 0 ? (
              <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="没有匹配的 DLC" />
            ) : (
              list.map((d) => {
                const on = sel.includes(d.appId)
                return (
                  <label
                    key={d.appId}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: 8,
                      padding: '6px 12px',
                      cursor: 'pointer',
                    }}
                  >
                    <Checkbox checked={on} onChange={(e) => toggle(d.appId, e.target.checked)} />
                    <span style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis' }}>
                      {d.nameZh || d.name || d.appId}
                    </span>
                    {d.nameZh && d.name ? (
                      <span
                        style={{
                          color: 'var(--dim)',
                          fontSize: 12,
                          flex: '0 1 auto',
                          maxWidth: '38%',
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                          whiteSpace: 'nowrap',
                        }}
                      >
                        {d.name}
                      </span>
                    ) : null}
                    <Tag style={{ flex: 'none', marginInlineEnd: 0 }}>{d.appId}</Tag>
                  </label>
                )
              })
            )}
          </div>

          <div style={{ color: 'var(--dim)', fontSize: 12, marginTop: 8 }}>
            勾选的 DLC 会与本体游戏一起入库；DLC 的 depot 归属主游戏，写入清单后随本体一起解锁。
          </div>
        </>
      )}
    </Modal>
  )
}
