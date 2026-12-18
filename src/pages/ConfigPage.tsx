import { useEffect, useState } from 'react'
import {
  App as AntApp,
  Alert,
  Button,
  Col,
  Collapse,
  Form,
  Input,
  InputNumber,
  Row,
  Select,
  Space,
  Switch,
  Tag,
} from 'antd'
import { ApiOutlined, FolderOpenOutlined, LinkOutlined, SaveOutlined, UndoOutlined } from '@ant-design/icons'
import { useAppStore } from '../store/appStore'
import { api } from '../lib/bridge'
import type { TomlConfig, SourceProbeResult } from '../types'

const PROVIDERS = [
  { value: 'wudrm', label: 'WUDRM（国内推荐）' },
  { value: 'steamrun', label: 'SteamRun' },
  { value: 'opensteamtool', label: 'OpenSteamTool 官方' },
  { value: 'manifestdex', label: 'ManifestDeX' },
]

const DEFAULT_CFG: TomlConfig = {
  logLevel: 'info',
  manifestProvider: 'wudrm',
  dlcScriptMode: 'auto',
  timeoutResolve: 5000,
  timeoutConnect: 5000,
  timeoutSend: 10000,
  timeoutRecv: 10000,
  statsEnabled: true,
  luaPaths: [],
  injectEnabled: false,
  injectX64: '',
  injectX86: '',
  remoteTemplate: '',
  cloudEnabled: false,
  cloudLibrary: '',
  rawText: '',
}

export default function ConfigPage() {
  const { message } = AntApp.useApp()
  const config = useAppStore((s) => s.config)
  const loadConfig = useAppStore((s) => s.loadConfig)
  const saveConfig = useAppStore((s) => s.saveConfig)
  const settings = useAppStore((s) => s.settings)
  const patchSettings = useAppStore((s) => s.patchSettings)
  const refreshEnv = useAppStore((s) => s.refreshEnv)
  const [form] = Form.useForm<TomlConfig>()
  const [saving, setSaving] = useState(false)
  const [sources, setSources] = useState('')
  const [zipSources, setZipSources] = useState('')
  const [mirror, setMirror] = useState('')
  const [launchArgs, setLaunchArgs] = useState('')
  const [probing, setProbing] = useState(false)
  const [probeResult, setProbeResult] = useState<SourceProbeResult | null>(null)
  const [restoringSources, setRestoringSources] = useState(false)

  /** 一键恢复内置推荐源：直接落盘，不必再点「保存配置」 */
  const doRestoreSources = async () => {
    setRestoringSources(true)
    try {
      const r = await api.sources.restore()
      setSources((r.luaTemplates || []).join('\n'))
      setProbeResult(null)
      // 同步刷新全局 settings（refreshEnv 会带回最新 settings），
      // 否则下面的 useEffect 会用旧值把文本框盖回去
      await refreshEnv()
      message.success(`已恢复 ${r.count} 个推荐源并保存`)
    } catch (e: any) {
      message.error('恢复失败：' + (e?.message || '未知错误'))
    } finally {
      setRestoringSources(false)
    }
  }

  /** 测试文本框里当前这些源的连通性（不必先保存） */
  const doProbeSources = async () => {
    const list = sources.split(/\r?\n/).map((s) => s.trim()).filter(Boolean)
    if (!list.length) {
      message.warning('先填几个在线源再测')
      return
    }
    setProbing(true)
    setProbeResult(null)
    try {
      const r = await api.sources.probe(list)
      setProbeResult(r)
      if (r.fail) message.warning(`${r.fail} 个源连接失败，看下面的结果`)
      else message.success(`${r.ok} 个源可用`)
    } catch (e: any) {
      message.error('测试失败：' + (e?.message || '未知错误'))
    } finally {
      setProbing(false)
    }
  }

  useEffect(() => {
    void loadConfig()
  }, [loadConfig])

  useEffect(() => {
    if (config) form.setFieldsValue(config)
  }, [config, form])

  useEffect(() => {
    if (settings) {
      setSources((settings.luaTemplates || []).join('\n'))
      setZipSources((settings.zipTemplates || []).join('\n'))
      setMirror(settings.coverMirror || '')
      setLaunchArgs(settings.extraLaunchArgs || '')
    }
  }, [settings])

  const save = async () => {
    try {
      const values = await form.validateFields()
      setSaving(true)
      const cfg: TomlConfig = { ...(config || DEFAULT_CFG), ...values }
      await saveConfig(cfg)
      await patchSettings({
        manifestProvider: cfg.manifestProvider,
        dlcScriptMode: (cfg as any).dlcScriptMode || 'auto',
        luaTemplates: sources.split(/\r?\n/).map((s) => s.trim()).filter(Boolean),
        zipTemplates: zipSources.split(/\r?\n/).map((s) => s.trim()).filter(Boolean),
        coverMirror: mirror.trim(),
        extraLaunchArgs: launchArgs.trim(),
      })
      await refreshEnv()
      message.success('配置已写入 opensteamtool.toml（运行中的 Steam 会热重载）')
    } catch (e: any) {
      if (e?.errorFields) return
      message.error(e?.message || '保存失败')
    } finally {
      setSaving(false)
    }
  }

  const reset = () => {
    form.setFieldsValue(DEFAULT_CFG)
    message.info('已恢复表单默认值，点击「保存配置」后生效')
  }

  return (
    <div>
      <div className="page-head">
        <div>
          <h1 className="page-title">配置</h1>
          <div className="page-sub">
            <span className="sv-mono">{config?.path || '<Steam>/opensteamtool.toml'}</span>
            {config?.exists ? <Tag color="green">已存在</Tag> : <Tag color="orange">尚未创建</Tag>}
          </div>
        </div>
        <div className="page-actions">
          <Button icon={<UndoOutlined />} onClick={reset}>
            恢复默认
          </Button>
          <Button icon={<FolderOpenOutlined />} onClick={() => api.shell.openPath('toml').catch((e: any) => message.error(e?.message || '打开失败'))}>
            打开所在目录
          </Button>
          <Button type="primary" icon={<SaveOutlined />} loading={saving} onClick={save}>
            保存配置
          </Button>
        </div>
      </div>

      {config?.fallback && (
        <Alert
          type="warning"
          showIcon
          style={{ marginBottom: 16 }}
          message="尚未定位 Steam 目录，当前显示的是默认模板"
          description="请先到「内核」页设置 Steam 安装目录，保存后才会写入真实的 opensteamtool.toml。"
        />
      )}

      <Form form={form} layout="vertical" initialValues={DEFAULT_CFG} requiredMark={false}>
        <div className="sv-panel" style={{ marginBottom: 16 }}>
          <div className="sv-panel-title">
            <LinkOutlined /> 清单获取
          </div>
          <Row gutter={[16, 0]}>
            <Col xs={24} md={8}>
              <Form.Item name="manifestProvider" label="清单请求码上游">
                <Select options={PROVIDERS} />
              </Form.Item>
            </Col>
            <Col xs={24} md={8}>
              <Form.Item
                name="dlcScriptMode"
                label="DLC 入库脚本模式"
                tooltip={"separate：本体 1 个 lua、每个 DLC 各自 1 个 lua，纯授权型 DLC 只写 addappid，内容随本体下载；share：纯授权型 DLC 的脚本里复用主游戏的 depot 行（内容完整但会重复声明同一个 depot）"}
              >
                <Select
                  options={[
                    { value: 'auto', label: '自动（推荐）' },
                    { value: 'separate', label: '强制分开' },
                    { value: 'share', label: '强制复用主游戏 depot' },
                  ]}
                />
              </Form.Item>
            </Col>
            <Col xs={12} md={4}>
              <Form.Item name="timeoutResolve" label="解析超时 (ms)">
                <InputNumber min={500} step={500} style={{ width: '100%' }} />
              </Form.Item>
            </Col>
            <Col xs={12} md={4}>
              <Form.Item name="timeoutConnect" label="连接超时 (ms)">
                <InputNumber min={500} step={500} style={{ width: '100%' }} />
              </Form.Item>
            </Col>
            <Col xs={12} md={4}>
              <Form.Item name="timeoutSend" label="发送超时 (ms)">
                <InputNumber min={1000} step={1000} style={{ width: '100%' }} />
              </Form.Item>
            </Col>
            <Col xs={12} md={4}>
              <Form.Item name="timeoutRecv" label="接收超时 (ms)">
                <InputNumber min={1000} step={1000} style={{ width: '100%' }} />
              </Form.Item>
            </Col>
          </Row>
          <div className="sv-hint">
            受保护的 manifest 需要运行时向该上游查询 request code；国内网络优先 WUDRM，其余上游超时较多。
          </div>
        </div>

        <div className="sv-panel" style={{ marginBottom: 16 }}>
          <div className="sv-panel-title">运行选项</div>
          <Row gutter={16}>
            <Col span={8}>
              <Form.Item name="statsEnabled" label="统计 / 成就 API" valuePropName="checked">
                <Switch />
              </Form.Item>
            </Col>
            <Col span={8}>
              <Form.Item name="injectEnabled" label="游戏进程注入" valuePropName="checked">
                <Switch />
              </Form.Item>
            </Col>
            <Col span={8}>
              <Form.Item name="cloudEnabled" label="云存档重定向" valuePropName="checked">
                <Switch />
              </Form.Item>
            </Col>
            <Col span={12}>
              <Form.Item name="injectX64" label="注入库 x64">
                <Input placeholder="OpenSteamTool.GameHook.x64.dll" className="sv-mono" />
              </Form.Item>
            </Col>
            <Col span={12}>
              <Form.Item name="injectX86" label="注入库 x86">
                <Input placeholder="OpenSteamTool.GameHook.x86.dll" className="sv-mono" />
              </Form.Item>
            </Col>
            <Col span={12}>
              <Form.Item name="cloudLibrary" label="云存档重定向库">
                <Input placeholder="cloud_redirect.dll" className="sv-mono" />
              </Form.Item>
            </Col>
            <Col span={12}>
              <Form.Item name="logLevel" label="日志级别（仅 Debug 构建）">
                <Select
                  options={['trace', 'debug', 'info', 'warn', 'error'].map((v) => ({ value: v, label: v }))}
                />
              </Form.Item>
            </Col>
          </Row>
        </div>

        <div className="sv-panel" style={{ marginBottom: 16 }}>
          <div className="sv-panel-title">目录与镜像</div>
          <Form.Item name="luaPaths" label="额外 Lua 目录（默认目录永远最后加载，优先级最高）">
            <Select mode="tags" placeholder="D:\\my-lua" tokenSeparators={[',', ';']} />
          </Form.Item>
          <Form.Item
            name="remoteTemplate"
            label="steam-monitor 镜像模板（必须含 {channel} {component} {sha256}）"
          >
            <Input placeholder="https://fastly.jsdelivr.net/gh/huanyuejue/steam-monitor@main/{channel}/{component}/{sha256}.toml" className="sv-mono" />
          </Form.Item>
        </div>
      </Form>

      <div className="sv-panel" style={{ marginBottom: 16 }}>
        <div className="sv-panel-title">SteamVault 在线源与显示</div>
        <div className="sv-hint" style={{ marginBottom: 8 }}>
          在线清单源用于「快速入库 → 从在线清单源获取完整脚本」，每行一个模板，<span className="sv-mono">{'{appid}'}</span> 会被替换成 AppID。按顺序尝试，取第一个有效结果（全 0 占位脚本、AppID 不匹配都会自动跳过）。留空则只能导入本地脚本。
        </div>
        <Space wrap style={{ marginBottom: 8 }}>
          <Button
            size="small"
            icon={<LinkOutlined />}
            onClick={async () => {
              try {
                const d = await api.settings.defaults()
                setSources((d.luaTemplates || []).join('\n'))
                message.success('已填入推荐清单源，点右上角「保存配置」生效')
              } catch (e: any) {
                message.error(e?.message || '读取默认源失败')
              }
            }}
          >
            填入推荐源
          </Button>
          <Button size="small" type="text" onClick={() => setSources('')}>
            清空
          </Button>
          <Button
            size="small"
            icon={<ApiOutlined />}
            loading={probing}
            onClick={doProbeSources}
            disabled={!sources.trim()}
          >
            测试连通性
          </Button>
          <Button
            size="small"
            icon={<UndoOutlined />}
            loading={restoringSources}
            onClick={doRestoreSources}
            title="恢复成软件内置的推荐源，并立即保存（误删后点这个）"
          >
            恢复默认源
          </Button>
        </Space>
        <Input.TextArea
          rows={4}
          value={sources}
          onChange={(e) => setSources(e.target.value)}
          placeholder={
            'https://gcore.jsdelivr.net/gh/SSMG64/ManifestHub2@{appid}/{appid}.lua\n' +
            'https://maniluahub.com/api/files/{appid}/lua'
          }
          className="sv-mono"
          style={{ fontSize: 12 }}
        />

        {probeResult ? (
          <div className="sv-panel" style={{ marginTop: 10, padding: 10, background: 'var(--panel-2, #141a22)' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8 }}>
              <span style={{ fontWeight: 600 }}>连通性结果</span>
              <span className="sv-hint">{probeResult.summary}</span>
              <span className="sv-hint" style={{ marginLeft: 'auto' }}>
                测试 AppID：{probeResult.probeApps.join('、')}（不代表你实际入库的游戏）
              </span>
              <Button size="small" type="text" onClick={() => setProbeResult(null)}>收起</Button>
            </div>
            {probeResult.items.map((it, idx) => (
              <div
                key={idx}
                style={{
                  display: 'flex',
                  gap: 8,
                  alignItems: 'flex-start',
                  padding: '5px 0',
                  borderTop: '1px solid var(--border, #243040)',
                  fontSize: 12,
                }}
              >
                <Tag
                  color={it.level === 'ok' ? 'green' : it.level === 'empty' ? 'orange' : 'red'}
                  style={{ margin: 0, minWidth: 54, textAlign: 'center' }}
                >
                  {it.level === 'ok' ? '可用' : it.level === 'empty' ? '未收录' : '失败'}
                </Tag>
                <div style={{ minWidth: 0, flex: 1 }}>
                  <div className="sv-mono" style={{ wordBreak: 'break-all', lineHeight: 1.4 }}>
                    {it.template}
                  </div>
                  <div className="sv-hint">{it.detail}</div>
                  {it.results.length ? (
                    <div className="sv-hint" style={{ fontSize: 11 }}>
                      {it.results.map((r) => `${r.appId} ${r.status || 'ERR'} ${r.ms}ms`).join(' · ')}
                    </div>
                  ) : null}
                </div>
              </div>
            ))}
            <div className="sv-hint" style={{ marginTop: 8 }}>
              判定标准：返回内容里有非 0 的 <span className="sv-mono">addappid</span> 才算可用；全 0 占位或 404 视为「未收录」（该源没收录这两个测试游戏，不代表源坏了）。
            </div>
          </div>
        ) : null}

        <div className="sv-hint" style={{ marginTop: 6 }}>
          已实测可用：<span className="sv-mono">SSMG64/ManifestHub2</span>、<span className="sv-mono">steamtools-games/ManifestHub3</span>、<span className="sv-mono">zhouchentao666/ManifestHubFork</span>（GitHub 清单仓库，一分支一 AppID，走 jsDelivr 节点；未收录返回 404，最干净）；以及 <span className="sv-mono">maniluahub.com</span> / <span className="sv-mono">steamtools.games</span> 的 <span className="sv-mono">/api/files/&lt;appid&gt;/lua</span>。manifestdex.com、steamtoolsapp.com 被 Cloudflare 拦截（403）。
        </div>
        <div className="sv-hint" style={{ marginTop: 16, marginBottom: 6 }}>
          ZIP 清单库（可选）：按 AppID 下载整包，包内可含 <span className="sv-mono">{'{app_id}.lua'}</span> 或 <span className="sv-mono">.st</span>、<span className="sv-mono">*.manifest</span>、<span className="sv-mono">key.vdf</span>。安装时脚本落到 <span className="sv-mono">config/lua</span>，manifest 落到 <span className="sv-mono">depotcache</span>，key.vdf 里的密钥会合并进脚本。
        </div>
        <Input.TextArea
          rows={2}
          value={zipSources}
          onChange={(e) => setZipSources(e.target.value)}
          placeholder={'https://example.com/manifest/{app_id}.zip'}
          className="sv-mono"
          style={{ fontSize: 12 }}
        />
        <Row gutter={16} style={{ marginTop: 14 }}>
          <Col span={14}>
            <div className="sv-hint" style={{ marginBottom: 6 }}>封面图模板</div>
            <Input
              value={mirror}
              onChange={(e) => setMirror(e.target.value)}
              className="sv-mono"
              placeholder="https://media.st.dl.eccdnx.com/steam/apps/{appid}/header.jpg"
            />
          </Col>
          <Col span={10}>
            <div className="sv-hint" style={{ marginBottom: 6 }}>启动 Steam 附加参数</div>
            <Input
              value={launchArgs}
              onChange={(e) => setLaunchArgs(e.target.value)}
              placeholder="-no-browser +open steam://open/minigameslist"
              className="sv-mono"
            />
          </Col>
        </Row>
        <div className="sv-hint" style={{ marginTop: 10 }}>
          这些设置保存在本地 settings.json，点击右上角「保存配置」时一并生效。
        </div>
      </div>

      <Collapse
        items={[
          {
            key: 'raw',
            label: '查看当前 TOML 原文',
            children: <pre className="sv-code">{config?.rawText || '（文件不存在，保存后生成）'}</pre>,
          },
        ]}
      />
    </div>
  )
}
