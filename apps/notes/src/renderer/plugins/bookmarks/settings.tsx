/**
 * 书签管家的设置整页（设计页「自带插件六个」书签管家一节，task-0cdg7）：外壳是插件框架的设置整页（和软件设置同一个框架），
 * 这里给每一页的内容，用软件设置的部件。三页：
 * - 常规：新标签页打开方式（从 设置 › 网页和视频 搬来，那边只留一行链接）、快捷书签存在哪、快捷键（和 设置 › 快捷键 同一套）；
 * - AI 整理：整理书签页「AI 整理」用哪家模型（从 BookmarkKeeper 自己的设置页搬来，存的还是它那一份；它的页面要开设置时开这里）；
 * - 关于：版本、权限。
 */
import { Codicon } from '@cn/design'
import { Group, Row, Sel, useSaid } from '@cn/design/settings'
import { useEffect, useState } from 'react'
import { AI_PROVIDERS, type BkAiInfo, type BkAiTest } from '../../../shared/plugins/bookmarks'
import type { WebPrefs } from '../../../shared/prefs'
import { useT } from '../../i18n'
import { composing } from '../../ime'
import { withKeys } from '../../keys'
import { publishSettings, usePrefs } from '../../settings-store'
import { errText, webHost } from '../host'
import { AboutGroup, PermGroup } from '../common'
import { useKeyRows } from '../key-rows'
import type { PluginSettingsProps } from '../types'
import { ID } from './store'
import { PERM_DESC } from './texts'

type Home = { version: string | null; icloud: boolean | null }

const useHome = () => {
  const [h, setH] = useState<Home | null>(null)
  useEffect(() => void window.cnPlugins.call<Home>(ID, 'home').then(setH, () => setH(null)), [])
  return h
}

// ---------------------------------------------------------------- 常规

export function GeneralPane() {
  const t = useT()
  const said = useSaid()
  const newTab = usePrefs((s) => s.web.newTab)
  const home = useHome()
  const key = useKeyRows('bk')
  const setNewTab = (v: WebPrefs['newTab']) => {
    const old = newTab
    if (old === v) return
    const put = (x: WebPrefs['newTab']) => window.cn.setSettings({ web: { newTab: x } }).then(publishSettings)
    void put(v).then(
      () => said.saved(withKeys(v === 'blank' ? t('{k:web-new-tab} 以后打开空白页') : t('{k:web-new-tab} 以后打开书签首页')), () => void put(old)),
      (e) => said.say(errText(e)),
    )
  }
  return (
    <>
      <Group title={t('新标签页')}>
        <Row id="bkNewTab" label={t('新标签页打开方式')} desc={withKeys(t('{k:web-new-tab} 和标签页栏的 +'))}>
          <Sel
            label={t('新标签页打开方式')}
            value={newTab}
            options={[
              ['bookmarks', t('书签首页')],
              ['blank', t('空白页')],
            ]}
            onChange={setNewTab}
          />
        </Row>
        <Row
          id="bkQuick"
          info
          label={t('快捷书签')}
          desc={home?.icloud === null || !home ? '' : home.icloud ? t('保存在 iCloud 云盘，和 Chrome、Safari、其他 Mac 同步') : t('仅保存在本机：iCloud 云盘未打开或未安装 BookmarkKeeper')}
        />
      </Group>
      <Group title={t('快捷键')}>
        {key('k-cmd-bookmarks-open-popup')}
        {key('k-cmd-bookmarks-add')}
        {key('k-cmd-web-new-tab')}
        {key('k-cmd-web-bookmarks-bar')}
      </Group>
    </>
  )
}

// ---------------------------------------------------------------- AI 整理

/** 一格字（API 地址、模型名称）：回车或离开时保存，没改不存 */
function TextField(props: { label: string; value: string; placeholder?: string; mono?: boolean; onSave(v: string): void }) {
  const [v, setV] = useState(props.value)
  useEffect(() => setV(props.value), [props.value])
  const commit = () => v.trim() !== props.value && props.onSave(v.trim())
  return (
    <input
      className={'sa-fld bk-fld' + (props.mono ? ' mono' : '')}
      aria-label={props.label}
      placeholder={props.placeholder}
      value={v}
      spellCheck={false}
      autoComplete="off"
      onChange={(e) => setV(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => !composing(e) && e.key === 'Enter' && commit()}
    />
  )
}

export function AiPane() {
  const t = useT()
  const said = useSaid()
  const [c, setC] = useState<BkAiInfo | null>(null)
  const [key, setKey] = useState('')
  const [test, setTest] = useState<BkAiTest | 'run' | null>(null)
  useEffect(() => void window.cnPlugins.call<BkAiInfo>(ID, 'aiConfig').then(setC, (e) => said.say(errText(e))), [])
  const set = (patch: Record<string, unknown>, hint: string) =>
    window.cnPlugins.call<BkAiInfo>(ID, 'setAiConfig', patch).then(
      (n) => (setC(n), setTest(null), said.saved(hint)),
      (e) => said.say(errText(e)),
    )
  if (!c) return null
  const p = AI_PROVIDERS.find((x) => x.id === c.provider)
  const runTest = () => {
    setTest('run')
    void window.cnPlugins.call<BkAiTest>(ID, 'aiTest').then(setTest, (e) => setTest({ ok: false, error: errText(e) }))
  }
  return (
    <>
      <Group title={t('模型')}>
        <Row id="bkAiProvider" label={t('服务商')} desc={p?.keyUrl ? undefined : t('填写任意 OpenAI 兼容接口的地址、模型名称和 API Key')}>
          <Sel label={t('服务商')} value={c.provider} options={AI_PROVIDERS.map((x) => [x.id, t(x.name)] as const)} onChange={(v) => void set({ provider: v }, t('整理书签用 {name}', { name: t(AI_PROVIDERS.find((x) => x.id === v)!.name) }))} />
        </Row>
        <Row id="bkAiBase" full label={t('API 地址')}>
          <TextField label={t('API 地址')} mono value={c.baseUrl} placeholder="https://…/v1" onSave={(v) => void set({ baseUrl: v }, t('API 地址：{url}', { url: v }))} />
        </Row>
        <Row id="bkAiModel" label={t('模型名称')}>
          <TextField label={t('模型名称')} mono value={c.model} onSave={(v) => void set({ model: v }, t('模型名称：{model}', { model: v }))} />
        </Row>
        <Row
          id="bkAiKey"
          full
          label="API Key"
          desc={
            <>
              {c.keyTail ? t('已填写 ••••{tail}，保存在本机，不同步、不上传', { tail: c.keyTail }) : t('未填写')}
              {p?.keyUrl && (
                <>
                  {' · '}
                  <button type="button" className="sa-lnk" onClick={() => webHost()?.open(p.keyUrl, true)}>
                    {t('前往 {name} 获取 API Key', { name: t(p.name) })}
                    <Codicon name="link-external" size={11} />
                  </button>
                </>
              )}
            </>
          }
        >
          <form
            className="sa-inline"
            onSubmit={(e) => {
              e.preventDefault()
              if (key.trim()) void set({ apiKey: key }, t('已保存 API Key')).then(() => setKey(''))
            }}
          >
            <input className="sa-fld mono" type="password" aria-label="API Key" placeholder={c.keyTail ? t('已填 ••••{tail}', { tail: c.keyTail }) : t('粘贴 API Key')} value={key} autoComplete="off" onChange={(e) => setKey(e.target.value)} />
            <button type="submit" className="sa-btn" disabled={!key.trim()}>
              <Codicon name="save" size={14} />
              {t('保存')}
            </button>
            {c.keyTail && (
              <button type="button" className="sa-btn ghost" onClick={() => void set({ apiKey: null }, t('已删除 API Key'))}>
                {t('删除')}
              </button>
            )}
          </form>
        </Row>
        <Row
          id="bkAiTest"
          label={t('测试连接')}
          desc={
            test === null ? (
              t('向模型发送一条测试消息')
            ) : test === 'run' ? (
              <span className="bk-test">
                <Codicon name="loading" size={12} className="spin" />
                {t('正在连接…')}
              </span>
            ) : test.ok ? (
              <span className="bk-test ok" role="status">
                <i />
                {t('连接成功 · {ms} 毫秒 · 回复「{text}」', { ms: test.ms, text: test.text })}
              </span>
            ) : (
              <span className="bk-test bad" role="status">
                <i />
                {test.error}
              </span>
            )
          }
        >
          <button type="button" className="btn btn-sm" disabled={test === 'run' || !c.keyTail} onClick={runTest}>
            {t('测试连接')}
          </button>
        </Row>
      </Group>
      <Group title={t('用途')}>
        <Row id="bkAiWhere" info label={t('整理书签页 › AI 整理')} desc={t('按内容给书签分类，确认后移到书签栏中新建的文件夹；书签的标题和网址会发送给所选服务商')} />
      </Group>
    </>
  )
}

// ---------------------------------------------------------------- 关于


export function AboutPane({ info }: PluginSettingsProps) {
  const t = useT()
  const home = useHome()
  return (
    <>
      <AboutGroup id="bk">
        <Row id="bkHomeVer" label={t('书签首页')} desc={t('BookmarkKeeper（MIT 许可证）')}>
          <span className="pset-ver">{home?.version ?? ''}</span>
        </Row>
      </AboutGroup>
      <PermGroup info={info} desc={PERM_DESC} />
    </>
  )
}
