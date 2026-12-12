/**
 * 剪藏插件做的事（task-m73jf）：小窗的大按钮、⇧⌘S、⋯、右键、⌘K、点图标（设置里「点击图标」选了剪藏这一页）都走这里，同一套。
 * - 正文：整页剪藏（主进程 web:clip-page，去处由 web-notes/flow.ts 的 pageDestAsk 照剪藏设置定）；
 * - 选中的内容：叫网页剪下选着的那段，和 ⌘S、小条「剪藏」同一条路（preload/plugins/clip.ts → webview.ts 的 act('clip')）；
 * - 截图：可见区域、整页（主进程截），框选（网页上拖一块，同按住 ⌘ 框一块那一套，preload/webview-reader.ts 的 armBox）；
 * - 保存链接：一行链接（视频页是视频卡），AI 摘要开着时上面写一句；
 * - 字幕全文：视频那边存好的字幕全文那一篇（renderer/video 那条，按时间分段），配对那篇末尾加一行链接。
 * 截图、链接、字幕全文和 ⌘S 剪一段同一条路进配对的那篇（flow.ts 的 clipPiece：没配对先问、底栏能撤销、能换一篇）。
 */
import { useSyncExternalStore } from 'react'
import { type ClipMode, type ClipSettings, normalizeClip, type ShotRange } from '../../../shared/plugins/clip'
import { relLink, videoCardMd, videoOf, watchUrl } from '../../../shared/video'
import { mdUrl } from '../../../shared/layout'
import { sourceLabel } from '../../../shared/web-link'
import { t } from '../../../shared/i18n'
import { anchorOf, type PopAnchor } from '../../pop-place'
import { saveImages } from '../../web/image-drop'
import { clipPiece, noticeErr, openPaired, pageClipped, pageDestAsk, type Piece, targetNow } from '../../web-notes/flow'
import { clipSuffix } from '../translate/shared'
import { errText, pluginInfo, setPluginSettings, webHost } from '../host'
import type { WebPage } from '../types'

export const ID = 'clip'

/** 剪藏现在的设置 */
export const clipNow = (): ClipSettings => normalizeClip(pluginInfo(ID)?.settings)
export const setClip = (patch: Partial<ClipSettings>) => setPluginSettings(ID, patch).catch((e) => webHost()?.notice(errText(e)))

// ---------------------------------------------------------------- 正在剪（大按钮转圈、不让再点）

let busy: string | null = null
const subs = new Set<() => void>()
const setBusy = (b: string | null) => {
  busy = b
  subs.forEach((f) => f())
}
export const useClipBusy = () =>
  useSyncExternalStore(
    (f) => (subs.add(f), () => void subs.delete(f)),
    () => busy,
  )

const where = (at: Element | PopAnchor | null | undefined): PopAnchor | null => (!at ? null : at instanceof Element ? anchorOf(at) : at)

// ---------------------------------------------------------------- 这一页剪过没有（小窗右上「已剪藏 · 14:32」）

/** 这次打开软件以来剪过的整页：网址 → 剪进的那篇、什么时候（重开以后从配对那篇里认，history.ts） */
const pageClips = new Map<string, { path: string; at: number }>()
export const pageClipOf = (url: string) => pageClips.get(url.replace(/#.*$/, '')) ?? null

/** 整页剪藏这一页：配了对直接剪；没配对照设置先问一次（at：小菜单挂在哪）或放进收件箱 */
export async function clipThisPage(page: Pick<WebPage, 'url' | 'title'> & { wcId?: number }, at?: Element | PopAnchor | null): Promise<void> {
  if (busy || !/^https?:/i.test(page.url)) return
  setBusy('text')
  try {
    const dest = await pageDestAsk(page.url, page.title, where(at))
    if (!dest) return
    const { path } = await window.cn.clipCurrentPage(page.url, dest)
    pageClips.set(page.url.replace(/#.*$/, ''), { path, at: Date.now() })
    pageClipped(path, dest, { say: true, extra: page.wcId === undefined ? '' : clipSuffix({ wcId: page.wcId, url: page.url, title: page.title }) })
  } catch (e) {
    noticeErr(e)
  } finally {
    setBusy(null)
  }
}

/** 剪选中的内容：网页里选着的那段，和 ⌘S 同一条路（还没配对先问，小菜单挂在网页上那条小条下面） */
export function clipSelection(page: WebPage) {
  webHost()?.command(page.wcId, ID, 'sel')
}

// ---------------------------------------------------------------- 截图

const shotType = () => (clipNow().shotFormat === 'jpeg' ? 'image/jpeg' : 'image/png')

/** 截下来的一张图：存进配对那篇的附件、插在末尾，下面一行来源（回到这个网页） */
export function shotPiece(page: Pick<WebPage, 'url' | 'title'>, bytes: Uint8Array, type: string): Piece {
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

/** 框选那一下等着网页报回来：哪个网页、标题 */
let boxFor: { wcId: number; url: string; title: string; at: PopAnchor | null } | null = null

/** 截图：可见区域、整页现截；框选叫网页拖一块（拖好主进程转回来，onBox） */
export async function clipShot(page: WebPage, range: ShotRange, at?: Element | PopAnchor | null): Promise<void> {
  if (busy) return
  if (range === 'box') {
    boxFor = { wcId: page.wcId, url: page.url, title: page.title, at: where(at) }
    webHost()?.command(page.wcId, ID, 'box')
    return webHost()?.notice(t('在网页上框选截图区域 · Esc 取消'))
  }
  setBusy('shot')
  try {
    const bytes = await window.cnPlugins.call<Uint8Array>(ID, 'shot', page.wcId, range)
    await clipPiece(shotPiece(page, bytes, shotType()), where(at))
  } catch (e) {
    noticeErr(e)
  } finally {
    setBusy(null)
  }
}

/** 网页里框好了一块（主进程转来的）：截那一块、剪进配对的那篇 */
export async function onBox(p: unknown) {
  const d = p as { wcId?: unknown; rect?: { x: number; y: number; w: number; h: number } } | null
  const f = boxFor
  if (!f || !d?.rect || d.wcId !== f.wcId) return
  boxFor = null
  setBusy('shot')
  try {
    const bytes = await window.cnReading.capture(f.wcId, d.rect)
    await clipPiece(shotPiece(f, bytes, 'image/png'), f.at)
  } catch (e) {
    noticeErr(e)
  } finally {
    setBusy(null)
  }
}

// ---------------------------------------------------------------- 保存链接

/** 一句 AI 摘要（设置里 AI 摘要开着时）：主进程抽正文问一次；没答上不写 */
async function summaryOf(page: WebPage): Promise<string | null> {
  if (!clipNow().ai) return null
  try {
    return await window.cnPlugins.call<string | null>(ID, 'summary', page.wcId)
  } catch {
    return null
  }
}

/** 保存链接：一行链接（视频页照设置写视频卡，封面存进附件），AI 摘要开着时上面一行引文写那一句 */
export async function clipLink(page: WebPage, at?: Element | PopAnchor | null): Promise<void> {
  if (busy) return
  setBusy('link')
  try {
    const sum = await summaryOf(page)
    const lead = sum ? `> ${sum}\n\n` : ''
    const v = videoOf(page.url)
    const meta = v ? await window.cnVideo.meta(page.url).catch(() => null) : null
    const piece: Piece = {
      url: page.url,
      title: page.title,
      async md(path) {
        if (v && clipNow().videoCard) {
          const m = meta ?? { title: page.title, channel: '', duration: 0, cover: null }
          let cover: string | null = null
          if (m.cover) {
            const saved = await window.cnWeb.saveImage({ kind: 'url', url: m.cover }, m.title, { note: path }).catch(() => null)
            cover = saved ? mdUrl(relLink(path, saved.path)) : null
          }
          return lead + videoCardMd(v, { title: m.title || page.title, channel: m.channel, duration: m.duration }, cover, { comment: false })
        }
        const name = (page.title || page.url).replace(/[[\]\n]/g, ' ').trim()
        return `${lead}[${name}](${mdUrl(v ? watchUrl(v) : page.url)})`
      },
      done: (title) => t('已保存到《{title}》末尾', { title }),
    }
    await clipPiece(piece, where(at))
  } catch (e) {
    noticeErr(e)
  } finally {
    setBusy(null)
  }
}

// ---------------------------------------------------------------- 字幕全文

/** 视频页的字幕全文：视频那边存好的那一篇（按时间分段，没有就等它存好），配对那篇末尾加一行链接到它 */
export async function clipSubs(page: WebPage, at?: Element | PopAnchor | null): Promise<void> {
  if (busy) return
  setBusy('subs')
  try {
    const st = await window.cnVideo.state(page.wcId)
    if (!st || st.subs === 'none') throw new Error(t('这个视频没有字幕'))
    if (!st.material) throw new Error(st.subs === 'login' ? t('登录 B 站后才能获取字幕') : t('字幕尚未获取完成，稍后再剪藏'))
    const mat = st.material
    const stem = mat.split('/').pop()!.replace(/\.md$/i, '')
    const piece: Piece = { url: page.url, title: page.title, md: async () => `[[${stem}]]`, done: (title) => t('已剪藏字幕全文到《{title}》', { title }) }
    await clipPiece(piece, where(at))
  } catch (e) {
    noticeErr(e)
  } finally {
    setBusy(null)
  }
}

// ---------------------------------------------------------------- 大按钮、快捷键

/** 小窗的大按钮：照选着的那种剪 */
export function runMode(mode: ClipMode, page: WebPage, range: ShotRange, at?: Element | PopAnchor | null) {
  // 记下这次用的那种（设置里「默认类型」选了上次用的，下次小窗就停在它）
  const s = clipNow()
  if (videoOf(page.url)) {
    if (s.lastVideoMode !== mode) void setClip({ lastVideoMode: mode })
  } else if (s.lastMode !== mode) void setClip({ lastMode: mode })
  if (mode === 'text') return void clipThisPage(page, at)
  if (mode === 'sel') return clipSelection(page)
  if (mode === 'shot') return void clipShot(page, range, at)
  if (mode === 'link') return void clipLink(page, at)
  return void clipSubs(page, at)
}

/** ⌥⌘P：在中间打开这个网站配对的那篇；没配对说一句 */
export function openPairedNote(page: WebPage | null) {
  const note = page ? targetNow(page.url) : null
  if (!note) return webHost()?.notice(t('这个网站未配对笔记'))
  openPaired(note)
}

/** ⌥⇧H：高亮模式开 / 关（网页里选一段直接剪进配对那篇），底栏说一句 */
export function toggleHl() {
  const on = !clipNow().hl
  void setClip({ hl: on })
  webHost()?.notice(on ? t('已打开高亮模式：选中文字即剪藏') : t('已关闭高亮模式'))
}
