/**
 * 「剪藏到」菜单（剪藏去处重新设计）：地址栏小牌、视频那一行、视频问框底下三处同一个菜单、同一套动作（同一功能只写一套）。
 * 同新建菜单 .shell-menu.pop12，300 宽：头一行「剪藏到」；配了：那一篇（右边灰字写在哪个文件夹，行尾打勾）、「换一篇…」「新建笔记…」弹选择框，
 * 隔一道线「解除配对」；没配：「选择笔记…」「新建笔记…」。
 */
import { Codicon } from '@cn/design'
import { titleOf } from '../../shared/layout'
import { useT } from '../i18n'
import { Popover } from '../shell/Shell'
import { noticeErr, openPaired, pickTarget, unpairSite } from '../web-notes/flow'
import '../web-notes/web-notes.css'

export function ClipMenu(props: {
  /** 贴着它弹（小牌、视频那一行的按钮、问框底下那一行） */
  anchor: HTMLElement
  /** 这个网页（视频）的网址：配对按它的网站 */
  url: string
  /** 网页（视频）标题：新建那一行先填的名字 */
  title: string
  /** 这个网站配对的那篇；没配是 null */
  note: string | null
  onClose(): void
  /** end：右边和按钮对齐（地址栏小牌） */
  align?: 'end'
}) {
  const t = useT()
  const n = props.note
  const dir = n && n.includes('/') ? n.slice(0, n.lastIndexOf('/')).split('/').join(' / ') : ''
  const run = (f: () => Promise<unknown> | void) => () => {
    props.onClose()
    void Promise.resolve(f()).catch(noticeErr)
  }
  const pick = (fresh: boolean) => run(() => pickTarget(props.url, props.title, fresh))
  return (
    <Popover anchor={props.anchor} label={t('剪藏到')} className="pop12 cmenu" align={props.align} gap={6} onClose={props.onClose}>
      <div role="menu" aria-label={t('剪藏到')}>
        <div className="mh">{t('剪藏到')}</div>
        {n ? (
          <>
            <button type="button" role="menuitem" className="pi" data-k="cur" onClick={run(() => openPaired(n))}>
              <Codicon name="file" />
              <span className="t">{titleOf(n)}</span>
              {dir && (
                <span className="r">
                  <span className="rt">{dir}</span>
                </span>
              )}
              <Codicon name="check" size={14} className="ck" />
            </button>
            <button type="button" role="menuitem" className="pi" data-k="pick" onClick={pick(false)}>
              <Codicon name="arrow-swap" />
              <span className="t">{t('换一篇…')}</span>
            </button>
            <button type="button" role="menuitem" className="pi" data-k="new" onClick={pick(true)}>
              <Codicon name="new-file" />
              <span className="t">{t('新建笔记…')}</span>
            </button>
            <div className="ms" />
            <button type="button" role="menuitem" className="pi" data-k="off" onClick={run(() => unpairSite(props.url))}>
              <Codicon name="close" />
              <span className="t">{t('解除配对')}</span>
            </button>
          </>
        ) : (
          <>
            <button type="button" role="menuitem" className="pi" data-k="pick" onClick={pick(false)}>
              <Codicon name="file" />
              <span className="t">{t('选择笔记…')}</span>
            </button>
            <button type="button" role="menuitem" className="pi" data-k="new" onClick={pick(true)}>
              <Codicon name="new-file" />
              <span className="t">{t('新建笔记…')}</span>
            </button>
          </>
        )}
      </div>
    </Popover>
  )
}
