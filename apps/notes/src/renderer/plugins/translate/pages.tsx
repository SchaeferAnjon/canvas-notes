/**
 * 「翻译」的设置整页（外壳是插件框架的设置整页；照 Fable 那份翻译设计 #setpages，task-0cdg7）：
 * 基本（常规、显示）、范围（网页、笔记、PDF、选中的文字）、服务（翻译服务、缓存）、关于（权限、关于）。
 * 翻译成什么、翻译服务是网页翻译、视频字幕翻译、笔记和 PDF 里的译文小卡共用的同一份设置（视频那颗的字幕设置里只放一行跳过来）。
 * 改了马上存，底下提示条「已存 · …」带「撤回」（useSaid，和软件设置同一条）。
 * Fable 画了、软件里还没有对应功能的几项（AI 回答、笔记整篇翻译、写入笔记、不翻译的网站、缓存保留时间）没放：放了也只是点不动的开关，见设计页「翻译」一节。
 */
import { Group, Lnk, Row, Sel, useSaid } from '@cn/design/settings'
import { useEffect, useState } from 'react'
import { Toggle } from '../../Settings'
import { openSettingsAt } from '../../settings/jump'
import type { PluginPermission } from '../../../shared/plugins'
import { DEFAULT_SCOPE, HOVER_KEYS, LANGS, langName, normalizeTranslate, type TrHover, type TrScope } from '../../../shared/plugins/translate'
import { AboutGroup, PermGroup } from '../common'
import { errText } from '../host'
import { useKeyRows } from '../key-rows'
import { SitesRow } from '../site-list'
import type { PluginSettingsProps } from '../types'
import { EnginePane } from './settings'
import { ID, StyleTiles, styleLabel } from './shared'

/** 改一项：马上存，提示条说改成了什么，「撤回」改回去 */
function useChange(onChange: PluginSettingsProps['onChange']) {
  const said = useSaid()
  return (patch: Record<string, unknown>, hint: string, undo: Record<string, unknown>) => {
    onChange(patch)
    said.saved(hint, () => onChange(undo))
  }
}

/** 常规：翻译成、快捷键、鼠标悬停翻译 */
function TrGeneralPane({ info, onChange }: PluginSettingsProps) {
  const s = normalizeTranslate(info.settings)
  const change = useChange(onChange)
  const key = useKeyRows()
  const langs: (readonly [string, string])[] = LANGS.map((l) => [l.code, l.name] as const)
  if (!LANGS.some((l) => l.code === s.target)) langs.push([s.target, s.target])
  const hoverName = (h: TrHover) => HOVER_KEYS.find((x) => x[0] === h)![1]
  return (
    <>
      <Group title="语言">
        <Row id="trTarget" label="翻译成" desc="原文已经是这种语言时：中文译成英文，其他语言译成简体中文。网页、视频字幕、笔记和 PDF 共用">
          <Sel label="翻译成" value={s.target} options={langs} onChange={(x) => change({ target: x }, `翻译成${langName(x)}`, { target: s.target })} />
        </Row>
      </Group>
      <Group title="操作">
        {key('k-cmd-translate', '翻译当前网页；再按一次显示原文')}
        <Row id="trHover" label="鼠标悬停翻译" desc="指着一段，按一下这个键，只翻译这一段；再按一下收起">
          <Sel
            label="鼠标悬停翻译"
            value={s.hover}
            options={HOVER_KEYS.map(([id, name]) => [id, name] as const)}
            onChange={(x) => change({ hover: x }, x === 'off' ? '鼠标悬停不翻译' : `鼠标悬停翻译：${hoverName(x)}`, { hover: s.hover })}
          />
        </Row>
      </Group>
    </>
  )
}

/** 显示：双语对照 / 只看译文（两张带预览的大卡）、译文样式（七格） */
function DisplayPane({ info, onChange }: PluginSettingsProps) {
  const s = normalizeTranslate(info.settings)
  const change = useChange(onChange)
  const modes = [
    ['below', '双语对照', '译文显示在原文下面'],
    ['only', '只看译文', '隐藏原文'],
  ] as const
  return (
    <>
      <Group title="显示方式">
        <div className="trs-modes" role="radiogroup" aria-label="显示方式">
          {modes.map(([id, name, desc]) => (
            <button key={id} type="button" role="radio" aria-checked={s.display === id} className={'trs-mode-card' + (s.display === id ? ' on' : '')} onClick={() => change({ display: id }, name, { display: s.display })}>
              <span className="hd">
                <span className="rd" />
                <span>
                  <b>{name}</b>
                  <small>{desc}</small>
                </span>
              </span>
              <span className="pv">
                {id === 'below' && <span className="o">Ice caves are only safe in winter.</span>}
                <span className="t">冰洞只有冬天才安全。</span>
              </span>
            </button>
          ))}
        </div>
      </Group>
      <Group title="译文样式">
        <div className="trs-styles">
          {s.display === 'only' && <p className="note">只看译文时不用样式</p>}
          <StyleTiles cols={7} value={s.style} onChange={(x) => change({ style: x }, `译文样式：${styleLabel(x)}`, { style: s.style })} />
        </div>
      </Group>
    </>
  )
}

/** 一个「这里显示翻译」的开关（设置 › 翻译 的 网页、笔记、PDF、选中的文字 四页各一个） */
function ScopeRow({ info, onChange, where, label, desc, on, off }: PluginSettingsProps & { where: keyof TrScope; label: string; desc: string; on: string; off: string }) {
  const s = normalizeTranslate(info.settings)
  const change = useChange(onChange)
  return (
    <Row id={`trScope-${where}`} label={label} desc={desc}>
      <Toggle on={s.scope[where]} label={label} onChange={(v) => change({ scope: { ...s.scope, [where]: v } }, v ? on : off, { scope: s.scope })} />
    </Row>
  )
}

/** 网页：网页翻译开关、总是翻译的网站、剪藏时带上译文 */
function WebPane(props: PluginSettingsProps) {
  const s = normalizeTranslate(props.info.settings)
  const change = useChange(props.onChange)
  return (
    <>
      <Group title="网页">
        <ScopeRow {...props} where="web" label="翻译网页" desc="网页栏的「翻译」图标和快捷键" on="已开启网页翻译" off="已关闭网页翻译" />
        <SitesRow id="trSites" label="总是翻译的网站" sites={s.sites} onChange={(next) => change({ sites: next }, '总是翻译的网站', { sites: s.sites })} />
      </Group>
      <Group title="剪藏">
        <Row id="trClip" label="剪藏时带上译文" desc="整页剪藏时每段原文下面跟一段译文（引用格式）；关闭时只保存原文">
          <Toggle on={s.clipWithTranslation} label="剪藏时带上译文" onChange={(x) => change({ clipWithTranslation: x }, x ? '剪藏时带上译文' : '剪藏时只保存原文', { clipWithTranslation: !x })} />
        </Row>
      </Group>
    </>
  )
}

/** 笔记：右键菜单里的「翻译这一块」 */
function NotePane(props: PluginSettingsProps) {
  return (
    <Group title="笔记">
      <ScopeRow {...props} where="note" label="右键菜单显示「翻译」" desc="在文档里右键一块或选中的一段；译文显示在小卡里，不写入笔记" on="笔记右键菜单显示「翻译」" off="笔记右键菜单不显示「翻译」" />
    </Group>
  )
}

/** PDF：选中工具栏和右键的「翻译」、整份对照（ParaRead） */
function PdfPane(props: PluginSettingsProps) {
  return (
    <Group title="PDF">
      <ScopeRow {...props} where="pdf" label="选中工具栏显示「翻译」" desc="在 PDF 里选中一段后的工具栏和右键菜单；译文显示在小卡里" on="PDF 选中工具栏显示「翻译」" off="PDF 选中工具栏不显示「翻译」" />
      <Row id="trPdfWhole" label="整份对照" desc="保留版面的整份双语对照由 ParaRead 提供">
        <Lnk onClick={() => openSettingsAt('fam-pararead')}>软件家族</Lnk>
      </Row>
    </Group>
  )
}

/** 选中的文字：网页、HTML 选中工具栏上的「翻译」 */
function SelPane(props: PluginSettingsProps) {
  return (
    <Group title="选中的文字">
      <ScopeRow {...props} where="sel" label="选中工具栏显示「翻译」" desc="在网页、HTML 里选中一段后；译文显示在选区下面的小卡里" on="选中工具栏显示「翻译」" off="选中工具栏不显示「翻译」" />
    </Group>
  )
}

/** 缓存：已缓存几段、清空 */
function CachePane({ onNotice }: PluginSettingsProps) {
  const [cached, setCached] = useState<number | null>(null)
  useEffect(() => void window.cnPlugins.call<{ cached: number }>(ID, 'stats').then((r) => setCached(r.cached), () => undefined), [])
  return (
    <Group title="缓存">
      <Row id="trCache" label={cached === null ? '已缓存' : `已缓存 ${cached} 段`} desc="翻译过的段落保存在本机">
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
  )
}

const PERM_DESC: Record<PluginPermission, string> = {
  page: '读取网页正文，在原文下面显示译文',
  net: '把要翻译的文字发给选定的翻译服务',
  'notes:read': '翻译笔记和 PDF 里选中的一段时读取那段文字',
  'notes:write': '剪藏带上译文时写入笔记',
}

/** 权限：只看不改（插件框架共用的权限一组，common.tsx） */
function PermPane({ info }: PluginSettingsProps) {
  return <PermGroup info={info} desc={PERM_DESC} />
}

/** 关于：版本、重置设置（插件框架共用的关于一组，common.tsx） */
function AboutPane({ info, onChange }: PluginSettingsProps) {
  const said = useSaid()
  return (
    <AboutGroup
      id="tr"
      resetDesc="翻译成、显示、样式、总是翻译的网站、鼠标悬停、范围恢复默认；翻译服务、快捷键不变"
      onReset={() => {
        const tr = normalizeTranslate(info.settings)
        onChange({ target: 'zh-CN', display: 'below', style: 'plain', clipWithTranslation: false, sites: [], hover: 'off', scope: DEFAULT_SCOPE })
        said.saved('翻译恢复默认', () => onChange({ target: tr.target, display: tr.display, style: tr.style, clipWithTranslation: tr.clipWithTranslation, sites: tr.sites, hover: tr.hover, scope: tr.scope }))
      }}
    />
  )
}

export { TrGeneralPane, DisplayPane, WebPane, NotePane, PdfPane, SelPane, EnginePane, CachePane, PermPane, AboutPane }
