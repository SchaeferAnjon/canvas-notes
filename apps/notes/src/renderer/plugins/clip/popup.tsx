/**
 * 剪藏小窗中间那块（设计页「网页栏自己的插件」剪藏做法 1，原型 proto.html#pop=clip；外壳归框架 PopupShell）：
 * 配对的笔记（打开 ⌥⌘P、⌄ 菜单）→ 剪什么（正文、选中的内容、截图、链接；视频页是链接、字幕全文、截图）→ 大按钮跟着换字 → 剪到哪 →
 * 四个开关（图片、带上译文、AI 摘要、高亮模式）→ 这个网站剪过的（最多三条）。右上「已剪藏 · 14:32」、底下右边用哪家 AI 由 index.tsx 给框架。
 */
import { Codicon, type CodiconName } from '@cn/design'
import { useEffect, useRef, useState } from 'react'
import { type ClipMode, PAGE_MODES, type ShotRange, startMode, VIDEO_MODES } from '../../../shared/plugins/clip'
import { isWholeBook } from '../../../shared/read-along'
import { titleOf } from '../../../shared/layout'
import { videoOf } from '../../../shared/video'
import { clock, dateText } from '../../../shared/when'
import { useT } from '../../i18n'
import { vaultName } from '../../vault-name'
import { useKey } from '../../keys'
import { headOf, pairOf, positionOf, usePositions } from '../../read-along/store'
import { Toggle } from '../../Settings'
import { ClipMenu } from '../../web/ClipMenu'
import { notesNow, openPaired, peekNote, pickTarget, showWebNotes, targetNow, noticeErr } from '../../web-notes/flow'
import { useTargets } from '../../web-notes/target'
import { pluginInfo, setPluginSettings, usePageState, usePlugins } from '../host'
import { ID as TR_ID } from '../translate/shared'
import type { PluginPopupProps, WebPage } from '../types'
import { clipNow, ID, pageClipOf, runMode, setClip, toggleHl, useClipBusy } from './actions'
import { type HistItem, useSiteHistory } from './history'

const MODE_ICON: Record<ClipMode, CodiconName> = { text: 'list-flat', sel: 'list-selection', shot: 'screen-cut', link: 'link', subs: 'file-text' }
const MODE_NAME: Record<ClipMode, string> = { text: '正文', sel: '选中的内容', shot: '截图', link: '链接', subs: '字幕全文' }
const BIG: Record<ClipMode, string> = { text: '剪藏这一页', sel: '剪藏选中的内容', shot: '截图', link: '保存链接', subs: '剪藏字幕全文' }
const HIST_ICON: Record<HistItem['kind'], CodiconName> = { page: 'file', clip: 'quote', shot: 'file-media', link: 'link', subs: 'file-text', moment: 'play-circle' }

/** 网页里报上来的：选着字没有 */
export interface ClipPageState {
  sel?: boolean
}

/** 今天的写钟点，别的写哪天（「14:32」「12月9日」） */
export const shortWhen = (ms: number) => (new Date(ms).toDateString() === new Date().toDateString() ? clock(ms) : dateText(ms))

/** 剪藏设置（插件表变了就重画） */
export function useClipSettings() {
  usePlugins()
  return clipNow()
}

/** 这一页整页剪过没有：这次剪的、或者配对那篇里认回来的那一篇（小窗右上那句） */
export function useClipped(page: WebPage | null): { path: string; at: number | null } | null {
  useTargets()
  const note = page ? targetNow(page.url) : null
  const { clipped } = useSiteHistory(page, note, notesNow)
  const now = page ? pageClipOf(page.url) : null
  if (now) return now
  return clipped ? { path: clipped.path, at: clipped.at } : null
}

export function ClipBody({ page, onClose }: PluginPopupProps) {
  const t = useT()
  const s = useClipSettings()
  useTargets()
  usePositions()
  const busy = useClipBusy()
  const url = page?.url ?? ''
  const video = !!videoOf(url)
  const sel = !!usePageState<ClipPageState>(page?.wcId, ID)?.sel
  const note = page ? targetNow(url) : null
  const [mode, setMode] = useState<ClipMode>(() => startMode(s, url, video, sel))
  const [range, setRange] = useState<ShotRange>(s.shot)
  const [menu, setMenu] = useState(false)
  const menuBtn = useRef<HTMLButtonElement>(null)
  const bigBtn = useRef<HTMLButtonElement>(null)
  const { items } = useSiteHistory(page, note, notesNow)
  const pageKey = useKey('clip-page')
  const selKey = useKey('clip-selection')
  const pairedKey = useKey('clip-open-paired')
  const hlKey = useKey('clip-highlight')
  usePlugins()
  const trOn = pluginInfo(TR_ID)?.settings.clipWithTranslation === true

  // 换了网页（小窗开着时点了链接）：剪什么照新网页重挑
  useEffect(() => setMode(startMode(clipNow(), url, video, sel)), [url])
  // 选着的字没了：「选中的内容」不能点，落回正文
  useEffect(() => {
    if (mode === 'sel' && !sel) setMode('text')
  }, [sel])

  if (!page) return null
  const modes = video ? VIDEO_MODES : PAGE_MODES
  const book = note ? pairOf(note) : undefined
  const pos = book ? positionOf(book) : undefined
  const dir = note && note.includes('/') ? note.slice(0, note.lastIndexOf('/')).split('/').join(' / ') : ''
  const scope = book ? (videoOf(book) ? t('这个视频') : isWholeBook(book) ? t('整个网站') : t('只这一页')) : ''
  const read = pos && book && pos.url.startsWith(book.replace(/\/$/, '')) ? t('读到 {at}', { at: headOf(pos) }) : ''
  const key = mode === 'text' ? pageKey : mode === 'sel' ? selKey : null

  // 按了就收起小窗（剪完底栏说一句；框选要在网页上拖）；没配对时问的小菜单挂在这颗图标下面
  const go = () => {
    const icon = document.querySelector<HTMLElement>(`.wactions [data-plugin="${ID}"]`)
    onClose()
    runMode(mode, page, range, icon)
  }
  // 剪到哪（按钮下面那一两行）
  const dest = note ? (
    mode === 'text' && s.paired === 'new' ? (
      <>
        <div className="ps-dest">
          <Codicon name="new-file" size={14} />
          <span className="truncate">{t('新建一篇 · {dir}', { dir: dir || vaultName() })}</span>
        </div>
        <div className="ps-dest c-dest2">
          <Codicon name="link" size={14} />
          <span className="truncate">{t('《{title}》末尾添加链接', { title: titleOf(note) })}</span>
        </div>
      </>
    ) : (
      <div className="ps-dest">
        <Codicon name="file-text" size={14} />
        <span className="truncate">{t('《{title}》末尾', { title: titleOf(note) })}</span>
      </div>
    )
  ) : (
    <div className="ps-dest">
      <Codicon name="folder" size={14} />
      <span className="truncate">{s.unpaired === 'inbox' && mode === 'text' ? t('收件箱') : t('剪藏时选择笔记')}</span>
    </div>
  )

  return (
    <>
      <div className="ps-sec">
        <div className="ps-lab">{t('配对的笔记')}</div>
        {note ? (
          <div className="c-pair" data-testid="clip-pair">
            <Codicon name="file-text" size={16} className="c-pic on" />
            <div className="c-ptx">
              <div className="c-pt truncate">{titleOf(note)}</div>
              <div className="c-ps truncate">{[dir || vaultName(), scope, read].filter(Boolean).join(' · ')}</div>
            </div>
            <button type="button" className="c-btn" data-tip={t('打开配对的笔记')} data-key={pairedKey ?? undefined} data-side="below" onClick={() => openPaired(note)}>
              {t('打开')}
            </button>
            <button ref={menuBtn} type="button" className={'c-ib' + (menu ? ' on' : '')} aria-label={t('配对的笔记')} aria-haspopup="menu" aria-expanded={menu} onClick={() => setMenu((v) => !v)}>
              <Codicon name="chevron-down" size={14} />
            </button>
            {menu && menuBtn.current && <ClipMenu anchor={menuBtn.current} url={url} title={page.title} note={note} align="end" onClose={() => setMenu(false)} />}
          </div>
        ) : (
          <div className="c-pair none" data-testid="clip-pair">
            <Codicon name="file-text" size={16} className="c-pic" />
            <div className="c-ptx">
              <div className="c-pt">{t('未配对')}</div>
            </div>
            <button type="button" className="c-btn" onClick={() => void pickTarget(url, page.title, false).catch(noticeErr)}>
              {t('选择笔记…')}
            </button>
            <button type="button" className="c-btn" onClick={() => void pickTarget(url, page.title, true).catch(noticeErr)}>
              {t('新建…')}
            </button>
          </div>
        )}
      </div>

      <div className="ps-sec c-act">
        <div className="sa-seg c-seg" role="radiogroup" aria-label={t('剪藏类型')}>
          {modes.map((m) => {
            const off = m === 'sel' && !sel
            return (
              <button key={m} type="button" role="radio" aria-checked={mode === m} className={(mode === m ? 'on' : '') + (off ? ' off' : '')} disabled={off} data-tip={off ? t('先在网页上选中文字') : undefined} data-side="below" onClick={() => setMode(m)}>
                <Codicon name={MODE_ICON[m]} size={14} />
                {t(MODE_NAME[m])}
              </button>
            )
          })}
        </div>
        {mode === 'shot' && (
          <div className="sa-seg c-seg sm" role="radiogroup" aria-label={t('截图范围')}>
            {(['visible', 'full', 'box'] as const).map((r) => (
              <button key={r} type="button" role="radio" aria-checked={range === r} className={range === r ? 'on' : ''} onClick={() => setRange(r)}>
                {r === 'visible' ? t('可见区域') : r === 'full' ? t('整页') : t('框选')}
              </button>
            ))}
          </div>
        )}
        <button ref={bigBtn} type="button" className="ps-big" disabled={!!busy || (mode === 'sel' && !sel)} onClick={go}>
          {busy && <Codicon name="loading" size={14} className="spin" />}
          {t(BIG[mode])}
          {key && <span className="k">{key}</span>}
        </button>
        {dest}
      </div>

      <div className="ps-hr" />
      <div className="ps-sec c-opts">
        <div className="ps-row">
          <Codicon name="file-media" size={16} />
          {t('图片')}
          <span className="r">
            {t('保存到附件')}
            <Toggle on={s.images} label={t('图片保存到附件')} onChange={(v) => void setClip({ images: v })} />
          </span>
        </div>
        <div className="ps-row">
          <Codicon name="whole-word" size={16} />
          {t('带上译文')}
          <span className="r">
            <Toggle on={trOn} label={t('带上译文')} onChange={(v) => void setPluginSettings(TR_ID, { clipWithTranslation: v }).catch(noticeErr)} />
          </span>
        </div>
        <div className="ps-row">
          <Codicon name="sparkle" size={16} />
          {t('AI 摘要')}
          <span className="r">
            <Toggle on={s.ai} label={t('AI 摘要')} onChange={(v) => void setClip({ ai: v })} />
          </span>
        </div>
        {!video && (
          <div className="ps-row">
            <Codicon name="edit" size={16} />
            {t('高亮模式')}
            <span className="r">
              {hlKey && <span className="c-kbd">{hlKey}</span>}
              <Toggle on={s.hl} label={t('高亮模式')} onChange={(v) => (v !== s.hl ? toggleHl() : undefined)} />
            </span>
          </div>
        )}
      </div>

      {!!note && items.length > 0 && (
        <>
          <div className="ps-hr" />
          <div className="ps-sec c-hist">
            <div className="ps-lab">
              {t('这个网站')}
              <button type="button" className="r c-more" aria-label={t('在右栏「笔记」中查看全部')} data-tip={t('在右栏「笔记」中查看全部')} data-side="below" onClick={() => showWebNotes(note)}>
                <Codicon name="chevron-right" size={12} />
              </button>
            </div>
            {items.map((it, i) => (
              <button key={i} type="button" className="c-it" onClick={() => (it.md ? peekNote(it.path, it.md) : openPaired(it.path))}>
                <Codicon name={HIST_ICON[it.kind]} size={14} />
                <span className="n truncate">{it.title}</span>
                {it.at !== null && <span className="tm">{shortWhen(it.at)}</span>}
              </button>
            ))}
          </div>
        </>
      )}
    </>
  )
}
