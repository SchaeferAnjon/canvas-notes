/**
 * 整页剪藏这一页、截图剪进配对的那篇、正在剪（task-m73jf 时写在剪藏插件里，2026-12-12 剪藏照插件规范改时搬回软件，task-ubzwo）：
 * ⇧⌘S、⋯、右键、⌘K「剪藏这一页」、剪藏小窗的大按钮、Chrome 扩展程序都走这里，同一套。剪藏插件经 ctx.clip（spec/app-host.ts）用它。
 */
import { useSyncExternalStore } from 'react'
import { normalizeClip, type ClipSettings, ID as CLIP } from '../../../plugins/clip/shared'
import { sourceLabel } from '../../shared/web-link'
import { t } from '../../shared/i18n'
import { anchorOf, type PopAnchor } from '../pop-place'
import { saveImages } from '../web/image-drop'
import { noticeErr, pageClipped, pageDestAsk, type Piece } from './flow'
import { trClipSuffix as clipSuffix } from '../plugins/services'
import { pluginInfo, usePlugins } from '../plugins/host'

/** 剪藏插件现在的设置（剪藏关着时照默认的） */
export const clipSettingsNow = (): ClipSettings => normalizeClip(pluginInfo(CLIP)?.settings)

/** 竖排标签上的配对记号显示不显示（剪藏设置 › 配对，网页面板画记号时问） */
export function useClipMark(): boolean {
  usePlugins()
  return clipSettingsNow().mark
}

// ---------------------------------------------------------------- 正在剪（大按钮转圈、不让再点）

let busy: string | null = null
const subs = new Set<() => void>()
const setBusy = (b: string | null) => {
  busy = b
  subs.forEach((f) => f())
}
export const clipBusy = () => busy
export const useClipBusy = () =>
  useSyncExternalStore(
    (f) => (subs.add(f), () => void subs.delete(f)),
    () => busy,
  )

/** 剪的时候记着在剪（同时只剪一样），出错底栏说一句，剪完清掉 */
export async function withClipBusy(kind: string, fn: () => Promise<void>): Promise<void> {
  if (busy) return
  setBusy(kind)
  try {
    await fn()
  } catch (e) {
    noticeErr(e)
  } finally {
    setBusy(null)
  }
}

export const anchorAt = (at: Element | PopAnchor | null | undefined): PopAnchor | null => (!at ? null : at instanceof Element ? anchorOf(at) : at)

// ---------------------------------------------------------------- 这一页剪过没有（小窗右上「已剪藏 · 14:32」）

/** 这次打开软件以来剪过的整页：网址 → 剪进的那篇、什么时候（重开以后从配对那篇里认，site-history.ts） */
const pageClips = new Map<string, { path: string; at: number }>()
export const pageClipOf = (url: string) => pageClips.get(url.replace(/#.*$/, '')) ?? null

/** 整页剪藏这一页：配了对直接剪；没配对照设置先问一次（at：小菜单挂在哪）或放进收件箱 */
export async function clipThisPage(page: { url: string; title: string; wcId?: number }, at?: Element | PopAnchor | null): Promise<void> {
  if (!/^https?:/i.test(page.url)) return
  await withClipBusy('text', async () => {
    const dest = await pageDestAsk(page.url, page.title, anchorAt(at))
    if (!dest) return
    const { path } = await window.cn.clipCurrentPage(page.url, dest)
    pageClips.set(page.url.replace(/#.*$/, ''), { path, at: Date.now() })
    pageClipped(path, dest, { say: true, extra: page.wcId === undefined ? '' : clipSuffix({ wcId: page.wcId, url: page.url, title: page.title }) })
  })
}

/** 截下来的一张图：存进配对那篇的附件、插在末尾，下面一行来源（回到这个网页） */
export function shotPiece(page: { url: string; title: string }, bytes: Uint8Array, type: string): Piece {
  return {
    url: page.url,
    title: page.title,
    async md(path) {
      const r = await saveImages(path, [{ src: { kind: 'bytes', bytes, type, name: t('截图') }, alt: '', shot: true, source: { title: sourceLabel({ title: page.title, url: page.url }), url: page.url } }], '\n\n')
      if (r.errors.length) throw new Error(r.errors[0])
      return r.md.join('\n\n')
    },
    done: (title) => t('已截图到《{title}》', { title }),
  }
}
