/**
 * 剪藏小窗中间那块（设计页「网页栏自己的插件」剪藏做法 1，原型 proto.html#pop=clip；外壳归框架 PopupShell）：
 * 配对的笔记（打开 ⌥⌘P、⌄ 菜单）→ 剪什么（正文、选中的内容、截图、链接；视频页是链接、字幕全文、截图）→ 大按钮跟着换字 → 剪到哪 →
 * 四个开关（图片、带上译文、AI 摘要、高亮模式）→ 这个网站剪过的（最多三条）。右上「已剪藏 · 14:32」、底下右边用哪家 AI 由 index.tsx 给框架。
 */
import type { SiteItem } from '@cn/plugin-api'
import type { PluginPopupProps, WebPage } from '@cn/plugin-api/app'
import { Codicon, type CodiconName, Toggle } from '@cn/plugin-api/ui'
import { TRANSLATE_ID as TR_ID } from '@cn/plugin-api/translate'
import { useEffect, useRef, useState } from 'react'
import { type ClipMode, ID, PAGE_MODES, type ShotRange, startMode, VIDEO_MODES } from '../shared'
import { runMode, toggleHl } from './actions'
import { clipNow, ctx, setClip, useClipSettings, useT } from './ctx'

const MODE_ICON: Record<ClipMode, CodiconName> = { text: 'list-flat', sel: 'list-selection', shot: 'screen-cut', link: 'link', subs: 'file-text' }
const MODE_NAME: Record<ClipMode, string> = { text: '正文', sel: '选中的内容', shot: '截图', link: '链接', subs: '字幕全文' }
const BIG: Record<ClipMode, string> = { text: '剪藏这一页', sel: '剪藏选中的内容', shot: '截图', link: '保存链接', subs: '剪藏字幕全文' }
const HIST_ICON: Record<SiteItem['kind'], CodiconName> = { page: 'file', clip: 'quote', shot: 'file-media', link: 'link', subs: 'file-text', moment: 'play-circle' }

/** 网页里报上来的：选着字没有 */
export interface ClipPageState {
  sel?: boolean
}

/** 今天的写钟点，别的写哪天（「14:32」「12月9日」） */
export const shortWhen = (ms: number) => (new Date(ms).toDateString() === new Date().toDateString() ? ctx().time.clock(ms) : ctx().time.date(ms))

/** 这一页整页剪过没有：这次剪的、或者配对那篇里认回来的那一篇（小窗右上那句） */
export function useClipped(page: WebPage | null): { path: string; at: number | null } | null {
  const c = ctx()
  c.pairing.use()
  const note = page ? c.pairing.target(page.url) : null
  const { clipped } = c.pairing.useSiteHistory(page, note)
  const now = page ? c.clip.clippedAt(page.url) : null
  if (now) return now
  return clipped ? { path: clipped.path, at: clipped.at } : null
}

export function ClipBody({ page, onClose }: PluginPopupProps) {
  const t = useT()
  const s = useClipSettings()
  const c = ctx()
  const P = c.pairing
  P.use()
  const busy = c.clip.useBusy()
  const url = page?.url ?? ''
  const video = !!c.video.of(url)
  const sel = !!c.web.usePageState<ClipPageState>(page?.wcId)?.sel
  const note = page ? P.target(url) : null
  const [mode, setMode] = useState<ClipMode>(() => startMode(s, url, video, sel))
  const [range, setRange] = useState<ShotRange>(s.shot)
  const [menu, setMenu] = useState(false)
  const menuBtn = useRef<HTMLButtonElement>(null)
  const bigBtn = useRef<HTMLButtonElement>(null)
  const { items } = P.useSiteHistory(page, note)
  const pageKey = c.commands.useKey('clip-page')
  const selKey = c.commands.useKey('clip-selection')
  const pairedKey = c.commands.useKey('clip-open-paired')
  const hlKey = c.commands.useKey('clip-highlight')
  c.plugins.use()
  const trOn = c.plugins.info(TR_ID)?.settings.clipWithTranslation === true

  // 换了网页（小窗开着时点了链接）：剪什么照新网页重挑
  useEffect(() => setMode(startMode(clipNow(), url, video, sel)), [url])
  // 选着的字没了：「选中的内容」不能点，落回正文
  useEffect(() => {
    if (mode === 'sel' && !sel) setMode('text')
  }, [sel])

  if (!page) return null
  const modes = video ? VIDEO_MODES : PAGE_MODES
  const book = note ? P.book(note) : null
  const at = book ? P.readAt(book) : null
  const dir = note && note.includes('/') ? note.slice(0, note.lastIndexOf('/')).split('/').join(' / ') : ''
  const scope = book ? (c.video.of(book) ? t('这个视频') : P.wholeSite(book) ? t('整个网站') : t('只这一页')) : ''
  const read = at ? t('读到 {at}', { at }) : ''
  const vaultName = c.vault.name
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
          <span className="truncate">{t('《{title}》末尾添加链接', { title: c.vault.title(note) })}</span>
        </div>
      </>
    ) : (
      <div className="ps-dest">
        <Codicon name="file-text" size={14} />
        <span className="truncate">{t('《{title}》末尾', { title: c.vault.title(note) })}</span>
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
          <div className="ps-card" data-testid="clip-pair">
            <Codicon name="file-text" size={16} className="ic on" />
            <div className="tx">
              <div className="t truncate">{c.vault.title(note)}</div>
              <div className="s truncate">{[dir || vaultName(), scope, read].filter(Boolean).join(' · ')}</div>
            </div>
            <button type="button" className="ps-btn" data-tip={t('打开配对的笔记')} data-key={pairedKey ?? undefined} data-side="below" onClick={() => P.open(note)}>
              {t('打开')}
            </button>
            <button ref={menuBtn} type="button" className={'c-ib' + (menu ? ' on' : '')} aria-label={t('配对的笔记')} aria-haspopup="menu" aria-expanded={menu} onClick={() => setMenu((v) => !v)}>
              <Codicon name="chevron-down" size={14} />
            </button>
            {menu && menuBtn.current && <P.Menu anchor={menuBtn.current} url={url} title={page.title} note={note} align="end" onClose={() => setMenu(false)} />}
          </div>
        ) : (
          <div className="ps-card none" data-testid="clip-pair">
            <Codicon name="file-text" size={16} className="ic" />
            <div className="tx">
              <div className="t">{t('未配对')}</div>
            </div>
            <button type="button" className="ps-btn" onClick={() => void P.pick(url, page.title, false).catch(c.clip.error)}>
              {t('选择笔记…')}
            </button>
            <button type="button" className="ps-btn" onClick={() => void P.pick(url, page.title, true).catch(c.clip.error)}>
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
            <Toggle on={trOn} label={t('带上译文')} onChange={(v) => void c.plugins.setSettings(TR_ID, { clipWithTranslation: v }).catch(c.clip.error)} />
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
              <button type="button" className="r c-more" aria-label={t('在右栏「笔记」中查看全部')} data-tip={t('在右栏「笔记」中查看全部')} data-side="below" onClick={() => P.showNotes(note)}>
                <Codicon name="chevron-right" size={12} />
              </button>
            </div>
            {items.map((it, i) => (
              <button key={i} type="button" className="c-it" onClick={() => (it.md ? P.peek(it.path, it.md) : P.open(it.path))}>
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
