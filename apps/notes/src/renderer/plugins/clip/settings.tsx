/**
 * 剪藏的设置整页（设计页「网页栏自己的插件」剪藏设置整页，原型 proto.html#scene=set-clip）：外壳是框架的 PluginSettingsView（和软件设置同一个框架），
 * 这里给每一页的内容，用软件设置的部件（Group、Row、Sel、Seg、Toggle）。设计页画了常规、配对、正文和图片、笔记开头和来源、按网站、摘要和标签；
 * 截图、视频页、权限、关于没画，照同一个插件已画的几页和沉浸式翻译的做法补：一组一张表，左边名字和说明，右边控件。
 * 和别处同一份的设置不另存：「带上译文」是双语翻译的 clipWithTranslation，「字幕全文带译文」是视频的 withTranslation，配对只存在笔记属性里。
 */
import { Codicon } from '@cn/design'
import { Group, Lnk, Row, Seg, Sel, Toggle } from '@cn/design/settings'
import { useEffect, useRef, useState } from 'react'
import { type ClipMode, type ClipProps, clipPageText, DEFAULT_CLIP, normalizeClip, PAGE_MODES, siteRoot, VIDEO_MODES, ymdhm } from '../../../shared/plugins/clip'
import { PERMISSION_LABEL, type PluginPermission } from '../../../shared/plugins'
import { isWholeBook } from '../../../shared/read-along'
import { INBOX, mdUrl, titleOf } from '../../../shared/layout'
import { videoOf } from '../../../shared/video'
import { app } from '../../ctx/actions'
import { useT } from '../../i18n'
import { useKey } from '../../keys'
import { openAiSettings } from '../../ai-chat-host'
import { usePairs } from '../../read-along/store'
import { openSettingsAt } from '../../settings/jump'
import { ClipMenu } from '../../web/ClipMenu'
import { Favicon } from '../../web/favicons'
import { noticeErr } from '../../web-notes/flow'
import { pluginInfo, setPluginSettings, usePlugins, webHost } from '../host'
import { ID as TR_ID } from '../translate/shared'
import type { PluginSettingsGroup, PluginSettingsProps } from '../types'

const MODE_NAME: Record<ClipMode, string> = { text: '正文', sel: '选中的内容', shot: '截图', link: '链接', subs: '字幕全文' }

/** 键帽（照设置 › 快捷键里那一颗的样子）：这里只看，改在设置 › 快捷键 */
function Kc({ id }: { id: string }) {
  const k = useKey(id)
  return k ? <span className="c-kc">{k}</span> : null
}

function GeneralPane({ info, onChange }: PluginSettingsProps) {
  const t = useT()
  const s = normalizeClip(info.settings)
  const folders = app().allFolders()
  return (
    <>
      <Group title={t('点网页栏上的图标')}>
        <Row id="clipClick" label={t('点击图标')}>
          <Seg label={t('点击图标')} value={s.click} options={[['popup', t('打开剪藏窗口')], ['page', t('剪藏这一页')]]} onChange={(v) => onChange({ click: v })} />
        </Row>
        <Row id="clipDefMode" label={t('默认类型')}>
          <Sel label={t('默认类型')} value={s.defMode} options={[['last', t('上次用的')], ...PAGE_MODES.map((m) => [m, t(MODE_NAME[m])] as const)]} onChange={(v) => onChange({ defMode: v })} />
        </Row>
      </Group>
      <Group title={t('剪藏到哪里')}>
        <Row id="clipPaired" label={t('配过对的网站')} desc={s.paired === 'new' ? t('正文另建一篇，放在配对那篇旁边；那篇末尾添加一行链接') : t('正文接在配对那篇末尾')}>
          <Sel label={t('配过对的网站')} value={s.paired} options={[['new', t('另建一篇 + 链接')], ['append', t('接在那篇末尾')]]} onChange={(v) => onChange({ paired: v })} />
        </Row>
        <Row id="clipUnpaired" label={t('没配过对的网站')} desc={s.unpaired === 'ask' ? t('第一次剪藏时询问，选择后配成一对') : t('正文建在收件箱，和这个网站配成一对')}>
          <Sel label={t('没配过对的网站')} value={s.unpaired} options={[['ask', t('先问')], ['inbox', t('添加到收件箱')]]} onChange={(v) => onChange({ unpaired: v })} />
        </Row>
        <Row id="clipInbox" label={t('收件箱')} desc={t('未选择笔记时保存到这里')}>
          <Sel label={t('收件箱')} value={s.inbox && folders.includes(s.inbox) ? s.inbox : ''} options={[['', INBOX], ...folders.filter((f) => f && f !== INBOX).map((f) => [f, f.split('/').join(' / ')] as const)]} onChange={(v) => onChange({ inbox: v })} />
        </Row>
      </Group>
      <Group title={t('快捷键')}>
        <Row id="clipKeyPage" label={t('剪藏这一页')} desc={t('不打开窗口，直接剪藏')}>
          <Kc id="clip-page" />
        </Row>
        <Row id="clipKeySel" label={t('剪藏选中的一段')}>
          <Kc id="clip-selection" />
        </Row>
        <Row id="clipKeyPop" label={t('打开剪藏窗口')}>
          <Kc id="clip-open-popup" />
        </Row>
        <Row id="clipKeyPaired" label={t('打开配对的笔记')}>
          <Kc id="clip-open-paired" />
        </Row>
        <Row id="clipKeyHl" label={t('高亮模式')}>
          <Kc id="clip-highlight" />
        </Row>
        <Row id="clipKeyEdit" label="" info more={<Lnk onClick={() => openSettingsAt('k-cmd-clip-open-popup')}>{t('在「快捷键」中修改')}</Lnk>} />
      </Group>
    </>
  )
}

function PairPane({ info, onChange }: PluginSettingsProps) {
  const t = useT()
  const s = normalizeClip(info.settings)
  return (
    <Group title={t('配对')}>
      <Row id="clipScope" label={t('新配对的范围')}>
        <Seg label={t('新配对的范围')} value={s.scope} options={[['site', t('整个网站')], ['page', t('只这一页')]]} onChange={(v) => onChange({ scope: v })} />
      </Row>
      <Row id="clipFollow" label={t('打开配对的笔记时')} desc={t('网页跟着打开到上次读到的那段')}>
        <Toggle on={s.follow} label={t('打开配对的笔记时网页跟着打开')} onChange={(v) => onChange({ follow: v })} />
      </Row>
      <Row id="clipMark" label={t('标签页上的配对记号')}>
        <Seg label={t('标签页上的配对记号')} value={s.mark ? 'on' : 'off'} options={[['on', t('显示')], ['off', t('隐藏')]]} onChange={(v) => onChange({ mark: v === 'on' })} />
      </Row>
    </Group>
  )
}

function ContentPane({ info, onChange }: PluginSettingsProps) {
  const t = useT()
  const s = normalizeClip(info.settings)
  usePlugins()
  const tr = pluginInfo(TR_ID)?.settings.clipWithTranslation === true
  return (
    <Group title={t('正文')}>
      <Row id="clipExtract" label={t('取正文')} desc={t('去掉导航、广告、评论')}>
        <Seg label={t('取正文')} value={s.extract} options={[['article', t('正文')], ['page', t('整页')]]} onChange={(v) => onChange({ extract: v })} />
      </Row>
      <Row id="clipImages" label={t('图片')}>
        <Sel label={t('图片')} value={s.images ? 'save' : 'web'} options={[['save', t('保存到附件文件夹')], ['web', t('保留网上的地址')]]} onChange={(v) => onChange({ images: v === 'save' })} />
      </Row>
      <Row id="clipMath" label={t('公式')} desc={t('写成 TeX：行内 $…$，单独一行 $$…$$')}>
        <Toggle on={s.math} label={t('公式写成 TeX')} onChange={(v) => onChange({ math: v })} />
      </Row>
      <Row id="clipCode" label={t('代码块')} desc={t('带语言的围栏')}>
        <Toggle on={s.code} label={t('代码块带语言')} onChange={(v) => onChange({ code: v })} />
      </Row>
      <Row id="clipTr" label={t('带上译文')} desc={t('这一页开着翻译时，剪藏时带上译文')}>
        <Toggle on={tr} label={t('带上译文')} onChange={(v) => void setPluginSettings(TR_ID, { clipWithTranslation: v }).catch(noticeErr)} />
      </Row>
    </Group>
  )
}

function ShotPane({ info, onChange }: PluginSettingsProps) {
  const t = useT()
  const s = normalizeClip(info.settings)
  return (
    <Group title={t('截图')}>
      <Row id="clipShotRange" label={t('默认截图范围')}>
        <Seg label={t('默认截图范围')} value={s.shot} options={[['visible', t('可见区域')], ['full', t('整页')], ['box', t('框选')]]} onChange={(v) => onChange({ shot: v })} />
      </Row>
      <Row id="clipShotFmt" label={t('格式')}>
        <Seg label={t('格式')} value={s.shotFormat} options={[['png', 'PNG'], ['jpeg', 'JPEG']]} onChange={(v) => onChange({ shotFormat: v })} />
      </Row>
    </Group>
  )
}

function VideoPane({ info, onChange }: PluginSettingsProps) {
  const t = useT()
  const s = normalizeClip(info.settings)
  const [withTr, setWithTr] = useState<boolean | null>(null)
  useEffect(() => void window.cnVideo.settings().then((v) => setWithTr(v.withTranslation), noticeErr), [])
  return (
    <Group title={t('视频页')}>
      <Row id="clipVidMode" label={t('默认类型')}>
        <Seg label={t('视频页默认类型')} value={s.lastVideoMode} options={VIDEO_MODES.map((m) => [m, t(MODE_NAME[m])] as const)} onChange={(v) => onChange({ lastVideoMode: v })} />
      </Row>
      <Row id="clipVidCard" label={t('链接写成')}>
        <Seg label={t('链接写成')} value={s.videoCard ? 'card' : 'line'} options={[['card', t('视频卡')], ['line', t('一行链接')]]} onChange={(v) => onChange({ videoCard: v === 'card' })} />
      </Row>
      <Row id="clipVidTr" label={t('字幕全文带译文')}>
        <Toggle on={withTr ?? false} disabled={withTr === null} label={t('字幕全文带译文')} onChange={(v) => void window.cnVideo.setSettings({ withTranslation: v }).then((x) => setWithTr(x.withTranslation), noticeErr)} />
      </Row>
    </Group>
  )
}

const PROP_NAME: Record<keyof ClipProps, string> = { source: '来源', author: '作者', published: '发布日期', clipped: '剪藏时间', tags: '标签', summary: '摘要' }

function TplPane({ info, onChange }: PluginSettingsProps) {
  const t = useT()
  const s = normalizeClip(info.settings)
  // 预览：右栏开着的网页（没开时一个编的例子），作者、日期是举例
  const cur = webHost()?.page()
  const page = cur && /^https?:/.test(cur.url) ? { url: cur.url, title: cur.title || cur.url } : { url: 'https://example.com/article', title: t('示例网页') }
  const now = new Date()
  const name = s.name === 'title-date' ? `${page.title} · ${ymdhm(now).slice(0, 10)}` : s.name === 'date-title' ? `${ymdhm(now).slice(0, 10)} ${page.title}` : page.title
  const text = clipPageText({ ...page, title: name, byline: 'J. Rivera', published: '2026-03-03', markdown: t('（正文）') }, { props: s.props, stamp: ymdhm(now), ...(s.props.summary ? { summary: t('（一句 AI 摘要）') } : {}), ...(s.props.tags ? { tags: [t('（标签）')] } : {}) }, mdUrl)
  return (
    <>
      <Group title={t('新建笔记')}>
        <Row id="clipName" label={t('名字')}>
          <Sel label={t('名字')} value={s.name} options={[['title', t('网页标题')], ['title-date', t('标题 · 日期')], ['date-title', t('日期 标题')]]} onChange={(v) => onChange({ name: v })} />
        </Row>
        <Row id="clipProps" label={t('属性')} full>
          <div className="c-cks" role="group" aria-label={t('属性')}>
            {(Object.keys(PROP_NAME) as (keyof ClipProps)[]).map((k) => (
              <button key={k} type="button" role="checkbox" aria-checked={s.props[k]} className={'c-ck' + (s.props[k] ? ' on' : '')} onClick={() => onChange({ props: { ...s.props, [k]: !s.props[k] } })}>
                {s.props[k] && <Codicon name="check" size={12} />}
                {t(PROP_NAME[k])}
              </button>
            ))}
          </div>
        </Row>
      </Group>
      <Group title={t('预览')}>
        <Row id="clipPreview" label="" full info more={<pre className="c-prev" data-testid="clip-preview">{text}</pre>} />
      </Group>
    </>
  )
}

function SitesPane({ info, onChange }: PluginSettingsProps) {
  const t = useT()
  const s = normalizeClip(info.settings)
  const pairs = usePairs()
  const [menu, setMenu] = useState<{ note: string; url: string; el: HTMLElement } | null>(null)
  const rows = [...pairs].filter(([, book]) => /^https?:/.test(book)).sort((a, b) => a[1].localeCompare(b[1]))
  const btns = useRef(new Map<string, HTMLButtonElement>())
  if (!rows.length) return <p className="c-empty">{t('没有配对的网站')}</p>
  return (
    <div className="sa-card c-sites">
      <table className="c-tbl">
        <thead>
          <tr>
            <th>{t('网站')}</th>
            <th>{t('配对的笔记')}</th>
            <th>{t('剪藏类型')}</th>
            <th>{t('范围')}</th>
            <th aria-label={t('更多')} />
          </tr>
        </thead>
        <tbody>
          {rows.map(([note, book]) => {
            const v = videoOf(book)
            const root = siteRoot(book)
            const modes = v ? VIDEO_MODES : PAGE_MODES
            const cur = s.sites[root]
            return (
              <tr key={note}>
                <td>
                  <span className="c-site">
                    <Favicon url={book} size={14} />
                    <span className="truncate">{book.replace(/^https?:\/\//, '').replace(/\/$/, '')}</span>
                  </span>
                </td>
                <td className="truncate">{titleOf(note)}</td>
                <td>
                  <select
                    className="c-tsel"
                    aria-label={t('{site} 剪藏类型', { site: new URL(book).host })}
                    value={cur && modes.includes(cur) ? cur : ''}
                    onChange={(e) => {
                      const next = { ...s.sites }
                      if (e.currentTarget.value) next[root] = e.currentTarget.value as ClipMode
                      else delete next[root]
                      onChange({ sites: next })
                    }}
                  >
                    <option value="">{t('默认')}</option>
                    {modes.map((m) => (
                      <option key={m} value={m}>
                        {t(MODE_NAME[m])}
                      </option>
                    ))}
                  </select>
                </td>
                <td>{v ? t('只这个视频') : isWholeBook(book) ? t('整个网站') : t('只这一页')}</td>
                <td>
                  <button
                    ref={(el) => void (el ? btns.current.set(note, el) : btns.current.delete(note))}
                    type="button"
                    className="c-ib"
                    aria-label={t('{name} 的配对', { name: titleOf(note) })}
                    onClick={() => setMenu((m) => (m?.note === note ? null : { note, url: book, el: btns.current.get(note)! }))}
                  >
                    <Codicon name="ellipsis" size={14} />
                  </button>
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
      {menu && <ClipMenu anchor={menu.el} note={menu.note} url={menu.url} align="end" onClose={() => setMenu(null)} />}
    </div>
  )
}

function AiPane({ info, onChange }: PluginSettingsProps) {
  const t = useT()
  const s = normalizeClip(info.settings)
  const [label, setLabel] = useState('')
  useEffect(() => void window.cnPlugins.call<string>('clip', 'aiLabel').then(setLabel, () => undefined), [])
  return (
    <Group title={t('AI')}>
      <Row id="clipAi" label={t('AI 摘要')} desc={t('正文和链接上面写一句话')}>
        <Toggle on={s.ai} label={t('AI 摘要')} onChange={(v) => onChange({ ai: v })} />
      </Row>
      <Row id="clipTags" label={t('自动添加标签')} desc={t('照库里已有的标签挑，不新造')}>
        <Toggle on={s.tags} label={t('自动添加标签')} onChange={(v) => onChange({ tags: v })} />
      </Row>
      <Row id="clipAiWho" label={t('用哪家 AI')} desc={label ? t('跟随设置 › AI：{name}', { name: label }) : t('跟随设置 › AI')} info more={<Lnk onClick={openAiSettings}>{t('在设置 › AI 中修改')}</Lnk>} />
    </Group>
  )
}

const PERM_DESC: Record<PluginPermission, string> = {
  'notes:read': '读取这个网站配对的笔记，列出剪藏过的内容',
  'notes:write': '把剪藏的内容写进笔记，修改配对属性',
  net: '保存网页上的图；AI 摘要、标签交给设置里那一家 AI',
  page: '取正文、选中的内容、截图，高亮模式在网页上标黄',
}

function PermPane({ info }: PluginSettingsProps) {
  const t = useT()
  return (
    <Group title={t('权限')}>
      {info.permissions.map((p) => (
        <Row key={p} id={`clipPerm-${p}`} label={t(PERMISSION_LABEL[p])} desc={t(PERM_DESC[p])}>
          <Codicon name="check" size={14} className="c-permok" />
        </Row>
      ))}
    </Group>
  )
}

function AboutPane({ onChange }: PluginSettingsProps) {
  const t = useT()
  const [ver, setVer] = useState('')
  useEffect(() => void window.cn.updateStatus().then((u) => setVer(u.current), () => undefined), [])
  return (
    <Group title={t('关于')}>
      <Row id="clipVer" label={t('版本')} desc={t('内置')}>
        <span className="c-ver">{ver}</span>
      </Row>
      <Row id="clipReset" label={t('重置设置')} desc={t('恢复默认设置；配对和笔记不受影响')}>
        <button type="button" className="btn btn-sm" onClick={() => onChange({ ...DEFAULT_CLIP })}>
          {t('重置')}
        </button>
      </Row>
    </Group>
  )
}

/** 设置整页的页（页名、说明在 scripts/i18n.mjs 登记，画的时候翻） */
export const PAGES: PluginSettingsGroup[] = [
  {
    name: '通用',
    pages: [
      { id: 'general', name: '常规', icon: 'settings-gear', desc: '点击图标、剪藏到哪里、快捷键', Body: GeneralPane },
      { id: 'pair', name: '配对', icon: 'note', desc: '一个网站对应一篇笔记；剪藏、AI 问答、记下这一刻都保存到这一篇', Body: PairPane },
    ],
  },
  {
    name: '内容',
    pages: [
      { id: 'content', name: '正文和图片', icon: 'list-flat', desc: '「正文」剪藏的内容', Body: ContentPane },
      { id: 'shot', name: '截图', icon: 'screen-cut', desc: '截图范围、保存格式', Body: ShotPane },
      { id: 'video', name: '视频页', icon: 'device-camera-video', desc: '视频页的剪藏类型、链接写法', Body: VideoPane },
    ],
  },
  { name: '写法', pages: [{ id: 'tpl', name: '笔记开头和来源', icon: 'list-unordered', desc: '剪藏新建的那篇写哪些属性、叫什么名字', Body: TplPane }] },
  { name: '网站', pages: [{ id: 'sites', name: '按网站', icon: 'globe', desc: '每个网站配对的笔记和默认剪藏类型；配对保存在那篇笔记的属性里', Body: SitesPane }] },
  { name: 'AI', pages: [{ id: 'ai', name: '摘要和标签', icon: 'sparkle', desc: '交给 AI 做的两件事，默认都关着', Body: AiPane }] },
  {
    name: '关于',
    pages: [
      { id: 'perm', name: '权限', icon: 'shield', desc: '剪藏能读写什么', Body: PermPane },
      { id: 'about', name: '关于', icon: 'info', desc: '版本、重置设置', Body: AboutPane },
    ],
  },
]
