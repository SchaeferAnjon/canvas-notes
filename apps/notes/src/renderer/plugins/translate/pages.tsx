/**
 * 「视频和翻译」的设置整页（设计页「网页栏自己的插件」#v-set，外壳是插件框架的设置整页）：左边分「视频」「翻译」「关于」三组九页。
 * 设计页画了视频工具、字幕、翻译 · 常规、范围、翻译服务、快捷键六页；记下这一刻、框一块问、关于三页照同类补（同一个插件已画的几页的样子）。
 * 视频的设置存在本机（userData/video/state.json，主进程 main/video），翻译的存在插件设置里；两边改了马上存，小窗、视频那一条、字幕菜单跟着变。
 * 原来散在「设置 › 网页和视频」的字幕那几项搬到这里，那边只留一行链接过来。
 */
import { Codicon } from '@cn/design'
import { Group, Lnk, Row, Sel, Seg, useSaid } from '@cn/design/settings'
import { useEffect, useState } from 'react'
import { composing } from '../../ime'
import { keyFor, useKeys } from '../../keys'
import { useKeyRecorder, useKeySlots } from '../../settings/keys'
import { Toggle } from '../../Settings'
import { useUpdateState } from '../../update'
import { openAiSettings } from '../../ai-chat-host'
import { DEFAULT_SCOPE, LANGS, langName, normalizeTranslate, STYLES, type TrScope } from '../../../shared/plugins/translate'
import { DEFAULT_VIDEO_SETTINGS, type SubMode, type VideoSettings } from '../../../shared/video-api'
import { setVideoSettings, useVideoSettings } from '../../video/store'
import { closePluginSettings } from '../settings-page'
import { errText } from '../host'
import type { PluginSettingsProps } from '../types'
import { EnginePane } from './settings'
import { ID } from './shared'

/** 改视频设置：存好后底下提示条说一句，带撤销 */
function useVideoSet() {
  const said = useSaid()
  const cur = useVideoSettings()
  return (patch: Partial<VideoSettings>, hint: string) => {
    const old = Object.fromEntries(Object.keys(patch).map((k) => [k, cur[k as keyof VideoSettings]])) as Partial<VideoSettings>
    void setVideoSettings(patch).then(
      () => said.saved(hint, () => void setVideoSettings(old)),
      (e) => said.say(errText(e)),
    )
  }
}

/** 网站名单：一行一个，× 移除；最下面一格添加（「自动显示的网站」「总是翻译的网站」） */
function SiteList(props: { label: string; sites: string[]; onChange(next: string[]): void }) {
  const [q, setQ] = useState('')
  const add = () => {
    const s = q.trim().replace(/^https?:\/\//, '').replace(/^www\./, '').replace(/\/.*$/, '').toLowerCase()
    if (!/^[a-z0-9.-]+\.[a-z0-9-]+$|^localhost$|^\d+\.\d+\.\d+\.\d+$/.test(s)) return
    if (!props.sites.includes(s)) props.onChange([...props.sites, s])
    setQ('')
  }
  return (
    <div className="vts-sites" role="list" aria-label={props.label}>
      {props.sites.map((s) => (
        <div key={s} className="vts-site" role="listitem">
          <Codicon name="globe" size={14} />
          <span className="truncate">{s}</span>
          <button type="button" className="iconbtn" aria-label={`移除 ${s}`} data-tip="移除" onClick={() => props.onChange(props.sites.filter((x) => x !== s))}>
            <Codicon name="close" size={12} />
          </button>
        </div>
      ))}
      <div className="vts-site add">
        <Codicon name="add" size={14} />
        <input value={q} placeholder="添加网站，比如 example.com" aria-label={`${props.label}：添加网站`} onChange={(e) => setQ(e.currentTarget.value)} onKeyDown={(e) => !composing(e) && e.key === 'Enter' && add()} />
        <button type="button" className="sa-btn" disabled={!q.trim()} onClick={add}>
          添加
        </button>
      </div>
    </div>
  )
}

/** 名单那一行：说明里列前几个，「编辑…」展开名单 */
function SitesRow(props: { id: string; label: string; sites: string[]; onChange(next: string[]): void }) {
  const [open, setOpen] = useState(false)
  const shown = props.sites.slice(0, 3).join(' · ') + (props.sites.length > 3 ? ` 等 ${props.sites.length} 个` : '')
  return (
    <Row id={props.id} label={props.label} desc={props.sites.length ? shown : '无'} more={open ? <SiteList label={props.label} sites={props.sites} onChange={props.onChange} /> : undefined}>
      <button type="button" className="sa-btn" aria-expanded={open} onClick={() => setOpen(!open)}>
        {open ? '完成' : '编辑…'}
      </button>
    </Row>
  )
}

// ---------------------------------------------------------------- 视频

/** 视频工具：打开视频网页时显示不显示、自动显示的网站、工具收着时按 ⌥S ⌥D；时刻怎么画、怎么排 */
function ToolsPane() {
  const v = useVideoSettings()
  const set = useVideoSet()
  const K = useKeys()
  const keys = [K('video-moment'), K('video-ask')].filter(Boolean).join('、')
  return (
    <>
      <Group title="显示">
        <Row id="vtTools" label="打开视频网页时">
          <Seg
            label="打开视频网页时"
            value={v.tools}
            options={[
              ['hide', '不显示'],
              ['last', '和上次一样'],
            ]}
            onChange={(x) => set({ tools: x }, x === 'hide' ? '打开视频网页时不显示视频工具' : '打开视频网页时和上次一样')}
          />
        </Row>
        <SitesRow id="vtSites" label="自动显示的网站" sites={v.toolSites} onChange={(next) => set({ toolSites: next }, '自动显示的网站')} />
        <Row id="vtHidden" label={`视频工具隐藏时按 ${keys}`}>
          <span className="vts-wide">
            <Seg
              label={`视频工具隐藏时按 ${keys}`}
              value={v.hiddenKeys}
              options={[
                ['show', '记下并显示视频工具'],
                ['only', '只记下'],
              ]}
              onChange={(x) => set({ hiddenKeys: x }, x === 'show' ? '记下并显示视频工具' : '只记下，不显示视频工具')}
            />
          </span>
        </Row>
      </Group>
      <Group title="时刻">
        <Row id="vtMarks" label="时间轴上的时刻">
          <Seg
            label="时间轴上的时刻"
            value={v.marks}
            options={[
              ['ticks', '刻度'],
              ['all', '刻度和问过的'],
            ]}
            onChange={(x) => set({ marks: x }, x === 'all' ? '问过的画成空心圆' : '问过的也画成刻度')}
          />
        </Row>
        <Row id="vtOrder" label="时刻列表">
          <Sel
            label="时刻列表"
            value={v.order}
            options={[
              ['time', '按时间'],
              ['latest', '按时间倒序'],
            ]}
            onChange={(x) => set({ order: x }, x === 'time' ? '时刻列表按时间' : '时刻列表按时间倒序')}
          />
        </Row>
      </Group>
    </>
  )
}

/** 字幕：默认怎么显示、原文语言、放在哪、打开就开、没有字幕时、字幕全文带译文 */
function SubsPane() {
  const v = useVideoSettings()
  const set = useVideoSet()
  return (
    <>
      <Group title="显示">
        <Row id="vtMode" label="默认">
          <span className="vts-wide">
            <Seg
              label="字幕默认怎么显示"
              value={v.mode}
              options={
                [
                  ['bi', '双语'],
                  ['tr', '只看译文'],
                  ['orig', '只看原文'],
                  ['off', '关'],
                ] as const satisfies readonly (readonly [SubMode, string])[]
              }
              onChange={(x) => set({ mode: x }, `字幕默认：${{ bi: '双语', tr: '只看译文', orig: '只看原文', off: '关' }[x]}`)}
            />
          </span>
        </Row>
        <Row id="vtSrc" label="原文语言" desc="视频有好几条字幕时先用这种语言的">
          <Sel label="原文语言" value={v.srcLang} options={[['auto', '自动识别'], ...LANGS.map((l) => [l.code, l.name] as const)]} onChange={(x) => set({ srcLang: x }, `原文语言：${x === 'auto' ? '自动识别' : langName(x)}`)} />
        </Row>
        <Row id="vtPlace" label="位置">
          <Seg
            label="字幕放在哪"
            value={v.place}
            options={[
              ['over', '盖在画面上'],
              ['below', '放在画面下面'],
            ]}
            onChange={(x) => set({ place: x }, x === 'over' ? '字幕盖在画面上' : '字幕放在画面下面')}
          />
        </Row>
        <Row id="vtAutoSubs" label="打开视频就开字幕">
          <Toggle on={v.autoSubs} label="打开视频就开字幕" onChange={(x) => set({ autoSubs: x }, x ? '打开视频就开字幕' : '打开视频时字幕关着')} />
        </Row>
        <Row id="vtStt" label="没有字幕时" desc="下载音频，用 Soniox 把声音转成文字；密钥在 设置 › 网页和视频">
          <Sel
            label="没有字幕时"
            value={v.autoStt ? 'auto' : 'ask'}
            options={[
              ['auto', '自动声音转文字'],
              ['ask', '点「生成字幕」时'],
            ]}
            onChange={(x) => set({ autoStt: x === 'auto' }, x === 'auto' ? '打开没字幕的视频时自动生成字幕' : '点「生成字幕」才生成')}
          />
        </Row>
      </Group>
      <Group title="字幕全文">
        <Row id="vtWithTr" label="保存字幕全文时附带译文">
          <Toggle on={v.withTranslation} label="保存字幕全文时附带译文" onChange={(x) => set({ withTranslation: x }, x ? '字幕全文附带译文' : '字幕全文只保存原文')} />
        </Row>
      </Group>
    </>
  )
}

/**
 * 这个插件的快捷键那几行：和 设置 › 快捷键 同一套（useKeySlots 列键、useKeyRecorder 点键位录新键、撞了说撞了谁、能对调），
 * 改了两边一样；固定的键（⌥V、⌥K ⌥J ⌥L）只写出来
 */
function useVtKeys() {
  const slots = useKeySlots('')
  // 速记的全局键不在这几行里：用不到改软件设置那一份
  const rec = useKeyRecorder({ settings: undefined as never, onChange: () => Promise.reject(new Error('速记键不在这里改')) }, slots)
  return (row: string, desc?: string) => {
    const s = slots.find((x) => x.row === row)
    if (!s) return null
    return (
      <Row key={row} id={`vt-${row}`} label={s.label} desc={desc ?? s.desc} more={rec.more(s)}>
        {rec.button(s)}
      </Row>
    )
  }
}

/** 记下这一刻（设计页没画，照同一插件别的页补）：键、记进哪篇、写进什么 */
function MomentPane() {
  const key = useVtKeys()
  return (
    <>
      <Group title="快捷键">{key('kSnap', '视频工具隐藏时也能按')}</Group>
      <Group title="写进笔记">
        <Row id="vtMomentTo" info label="记到哪" desc="这个网站配对的笔记；还没配对时第一次记先问一次。中间开着那篇时插在光标处，没开着接在末尾" />
        <Row id="vtMomentWhat" info label="写进什么" desc="这一帧的截图、这一句的原文和译文两行、前后各 4 行字幕、能点回这一秒的时间" />
      </Group>
    </>
  )
}

/** 框一块问（设计页没画，照同一插件别的页补）：键、用哪家 AI、问的记进哪篇 */
function AskPane() {
  const key = useVtKeys()
  return (
    <>
      <Group title="快捷键">{key('kBox', '视频工具隐藏时也能按')}</Group>
      <Group title="回答">
        <Row id="vtAskAi" label="用哪家 AI" desc="和 AI 对话用同一家">
          <Lnk
            onClick={() => {
              closePluginSettings()
              openAiSettings()
            }}
          >
            设置 › AI
          </Lnk>
        </Row>
        <Row id="vtAskTo" info label="记到哪" desc="问的话、框的那一帧和回答记进这个网站配对的笔记，和记下这一刻同一篇" />
      </Group>
    </>
  )
}

// ---------------------------------------------------------------- 翻译

/** 翻译 · 常规：翻成、显示、样式、总是翻译的网站、剪藏带译文、缓存 */
function TrGeneralPane({ info, onChange, onNotice }: PluginSettingsProps) {
  const s = normalizeTranslate(info.settings)
  const said = useSaid()
  const [cached, setCached] = useState<number | null>(null)
  useEffect(() => void window.cnPlugins.call<{ cached: number }>(ID, 'stats').then((r) => setCached(r.cached), () => undefined), [])
  const change = (patch: Record<string, unknown>, hint: string, undo: Record<string, unknown>) => {
    onChange(patch)
    said.saved(hint, () => onChange(undo))
  }
  const langs: (readonly [string, string])[] = LANGS.map((l) => [l.code, l.name] as const)
  if (!LANGS.some((l) => l.code === s.target)) langs.push([s.target, s.target])
  return (
    <>
      <Group title="翻译">
        <Row id="trTarget" label="翻成" desc="网页本身就是这种语言时，中文翻成英文，别的翻成简体中文">
          <Sel label="翻成" value={s.target} options={langs} onChange={(x) => change({ target: x }, `翻成${langName(x)}`, { target: s.target })} />
        </Row>
        <Row id="trDisplay" label="显示">
          <Seg
            label="译文怎么显示"
            value={s.display}
            options={[
              ['below', '对照'],
              ['only', '只看译文'],
            ]}
            onChange={(x) => change({ display: x }, x === 'below' ? '对照' : '只看译文', { display: s.display })}
          />
        </Row>
        <Row id="trStyle" label="译文样式" desc={s.display === 'only' ? '只看译文时没有样式' : undefined}>
          <Sel label="译文样式" value={s.style} disabled={s.display === 'only'} options={STYLES.map((x) => [x.id, x.name] as const)} onChange={(x) => change({ style: x }, `译文样式：${STYLES.find((y) => y.id === x)?.name ?? x}`, { style: s.style })} />
        </Row>
        <SitesRow id="trSites" label="总是翻译的网站" sites={s.sites} onChange={(next) => change({ sites: next }, '总是翻译的网站', { sites: s.sites })} />
        <Row id="trClip" label="剪藏时带上译文" desc="整页剪藏时每段原文下面附一段译文；只看译文时也保存原文">
          <Toggle on={s.clipWithTranslation} label="剪藏时带上译文" onChange={(x) => change({ clipWithTranslation: x }, x ? '剪藏时带上译文' : '剪藏时只保存原文', { clipWithTranslation: !x })} />
        </Row>
      </Group>
      <Group title="缓存">
        <Row id="trCache" label="翻译缓存" desc={cached !== null ? `${cached} 段 · 保存在本机` : '保存在本机'}>
          <button
            type="button"
            className="sa-btn"
            disabled={!cached}
            onClick={async () => {
              try {
                await window.cnPlugins.call(ID, 'clearCache')
                setCached(0)
                onNotice('已清空翻译缓存')
              } catch (e) {
                onNotice(errText(e))
              }
            }}
          >
            清空
          </button>
        </Row>
      </Group>
    </>
  )
}

/** 范围：翻译出现在哪（偏好「全软件插件别只放网页栏」），各一个开关 */
function ScopePane({ info, onChange }: PluginSettingsProps) {
  const s = normalizeTranslate(info.settings)
  const said = useSaid()
  const k = keyFor('translate')
  const rows: [keyof TrScope, string, string][] = [
    ['web', '网页', `网页栏上「视频和翻译」的小窗${k ? `、${k}` : ''}；在视频页，网页和字幕一起翻译`],
    ['note', '笔记', '文档右键「翻译这段」'],
    ['pdf', 'PDF', '选中一段后工具栏上的「翻译」、右键「翻译」'],
    ['sel', '选中的文字', '网页、HTML 里选中一段后工具栏上的「翻译」'],
  ]
  const set = (key: keyof TrScope, on: boolean, name: string) => {
    onChange({ scope: { ...s.scope, [key]: on } })
    said.saved(on ? `${name}里显示翻译` : `${name}里不显示翻译`, () => onChange({ scope: s.scope }))
  }
  return (
    <Group title="翻译出现在">
      {rows.map(([key, name, desc]) => (
        <Row key={key} id={`trScope-${key}`} label={name} desc={desc}>
          <Toggle on={s.scope[key]} label={`在${name}中显示翻译`} onChange={(v) => set(key, v, name)} />
        </Row>
      ))}
    </Group>
  )
}

// ---------------------------------------------------------------- 关于

/** 快捷键：这个插件的键一览（改在 设置 › 快捷键），视频快捷键生效范围 */
function KeysPane() {
  const key = useVtKeys()
  const v = useVideoSettings()
  const set = useVideoSet()
  return (
    <>
      <Group title="视频">
        {key('k-cmd-video-tools', '视频页上')}
        {key('kSnap', '视频工具隐藏时也能按')}
        {key('kBox', '视频工具隐藏时也能按')}
        {key('k-cmd-video-toggle')}
        {key('k-cmd-video-back')}
        {key('k-cmd-video-fwd')}
        <Row id="vtkOn" label="视频快捷键生效范围" desc={v.keysOn === 'all' ? '所有网页上，相同的扩展程序快捷键不生效' : '其他网页上，相同的扩展程序快捷键生效'}>
          <Seg
            label="视频快捷键生效范围"
            value={v.keysOn}
            options={[
              ['video', '仅视频页'],
              ['all', '所有网页'],
            ]}
            onChange={(x) => set({ keysOn: x }, x === 'video' ? '视频快捷键仅在视频页生效' : '视频快捷键在所有网页生效')}
          />
        </Row>
      </Group>
      <Group title="翻译">{key('k-cmd-translate', '在视频页，网页和字幕一起翻译')}</Group>
    </>
  )
}

/** 关于（设计页没画，照剪藏、拦广告的关于页补）：版本、重置设置 */
function AboutPane({ info, onChange }: PluginSettingsProps) {
  const st = useUpdateState()
  const said = useSaid()
  const v = useVideoSettings()
  return (
    <Group title="视频和翻译">
      <Row id="vtVer" label="版本" desc="画布笔记自带，随画布笔记更新">
        <span className="vts-ver">{st?.current ?? ''}</span>
      </Row>
      <Row id="vtReset" label="重置设置" desc="视频工具、字幕、翻译的设置恢复默认；翻译服务、快捷键、自动显示的网站不变">
        <button
          type="button"
          className="sa-btn"
          onClick={() => {
            const keep = { keys: v.keys, keysOn: v.keysOn, toolSites: v.toolSites }
            const before = { ...v }
            void setVideoSettings({ ...DEFAULT_VIDEO_SETTINGS, ...keep })
            const tr = normalizeTranslate(info.settings)
            onChange({ target: 'zh-CN', display: 'below', style: 'plain', clipWithTranslation: false, sites: [], scope: DEFAULT_SCOPE })
            said.saved('视频和翻译恢复默认', () => {
              void setVideoSettings(before)
              onChange({ target: tr.target, display: tr.display, style: tr.style, clipWithTranslation: tr.clipWithTranslation, sites: tr.sites, scope: tr.scope })
            })
          }}
        >
          重置
        </button>
      </Row>
    </Group>
  )
}

export { ToolsPane, SubsPane, MomentPane, AskPane, TrGeneralPane, ScopePane, EnginePane, KeysPane, AboutPane }
