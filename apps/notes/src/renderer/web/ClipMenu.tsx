/**
 * 配对的笔记那个 ⌄ 菜单（task-m73jf，设计页「网页栏自己的插件」剪藏 · 配对菜单）：原来「剪藏到…」小牌和笔记标题下「对着看」两个菜单合成这一个，
 * 剪藏小窗配对那一行的 ⌄、笔记标题下「对着看」、视频那一行和问框底下的「记到哪」都开它（同一功能只写一套代码）。
 * 配了：在右栏打开（右边写读到哪）、从头读 ｜ 换一篇…、新建笔记…、改成只配这一页 / 改成整个网站 ｜ 解除配对；
 * 没配：选择笔记…、新建笔记…（弹现在剪藏去处那个选择框）。同新建菜单 .shell-menu.pop12。
 */
import { useEffect } from 'react'
import { inBook, isWholeBook, pageHead } from '../../shared/read-along'
import { videoOf } from '../../shared/video'
import { useT } from '../i18n'
import { followNote, readFromStart, rescopeNote, unpairNote } from '../read-along/pairing'
import { bookName, headOf, pairOf, positionOf } from '../read-along/store'
import { MenuItem, Popover } from '../shell/Shell'
import { noticeErr, pickTarget, unpairSite } from '../web-notes/flow'
import '../read-along/read-along.css'

const short = (t: string, n: number) => (t.length > n ? t.slice(0, n) + '…' : t)

export function ClipMenu(props: {
  /** 贴着它弹（小窗配对那一行的 ⌄、标题下「对着看」、视频那一行的按钮、问框底下那一行） */
  anchor: HTMLElement
  /** 这个网页（视频）的网址：换一篇、新建按它的网站配；不给时用那篇配的网址 */
  url?: string
  /** 网页（视频）标题：新建那一行先填的名字 */
  title?: string
  /** 配对的那篇；没配是 null */
  note: string | null
  onClose(): void
  /** end：右边和按钮对齐 */
  align?: 'end'
}) {
  const t = useT()
  const n = props.note
  // Esc 先收这个菜单、不往下传：开在设置整页（按网站那一页的 ⋯）、小窗里时，Esc 不连设置、小窗一起关
  const close = props.onClose
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.isComposing) return
      e.preventDefault()
      e.stopImmediatePropagation()
      close()
    }
    window.addEventListener('keydown', k, true)
    return () => window.removeEventListener('keydown', k, true)
  }, [close])
  const book = n ? pairOf(n) : undefined
  const pos = book ? positionOf(book) : undefined
  const url = props.url ?? pos?.url ?? book ?? ''
  const title = props.title ?? (book ? bookName(book) : '')
  const run = (f: () => Promise<unknown> | unknown) => () => {
    props.onClose()
    void Promise.resolve()
      .then(f)
      .catch(noticeErr)
  }
  const pick = (fresh: boolean) => run(() => url && pickTarget(url, title, fresh))
  // 视频网站一个视频一篇（target.ts 的 pairKey）：没有「整个网站 / 只这一页」可改
  const video = !!book && !!videoOf(book)
  const whole = !!book && isWholeBook(book)
  return (
    <Popover anchor={props.anchor} label={t('配对的笔记')} className="pop12 ra-menu cmenu" align={props.align} gap={4} onClose={props.onClose}>
      <div role="menu" aria-label={t('配对的笔记')}>
        {n ? (
          <>
            {book && (
              <>
                <MenuItem icon="globe" label={t('在右栏打开')} right={pos && inBook(book, pos.url) ? t('读到 {at}', { at: short(headOf(pos), 14) }) : undefined} onClick={run(() => followNote(n, t('已打开配对的网页')))} />
                <MenuItem icon="book" label={t('从头读')} right={short(bookName(book), 12)} onClick={run(() => readFromStart(n))} />
                <div className="ms" />
              </>
            )}
            <MenuItem icon="arrow-swap" label={t('换一篇…')} onClick={pick(false)} />
            <MenuItem icon="new-file" label={t('新建笔记…')} onClick={pick(true)} />
            {book &&
              !video &&
              (whole ? (
                <MenuItem icon="file" label={t('改成只配这一页')} right={pos ? short(pageHead(pos.title, pos.url), 12) : undefined} onClick={run(() => rescopeNote(n, false))} />
              ) : (
                <MenuItem icon="globe" label={t('改成整个网站')} right={new URL(book).host} onClick={run(() => rescopeNote(n, true))} />
              ))}
            <div className="ms" />
            <MenuItem icon="close" label={t('解除配对')} onClick={run(() => (props.url ? unpairSite(props.url) : unpairNote(n)))} />
          </>
        ) : (
          <>
            <MenuItem icon="file" label={t('选择笔记…')} onClick={pick(false)} />
            <MenuItem icon="new-file" label={t('新建笔记…')} onClick={pick(true)} />
          </>
        )}
      </div>
    </Popover>
  )
}
