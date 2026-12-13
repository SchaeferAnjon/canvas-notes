/**
 * 剪藏插件做的事（task-m73jf）：小窗的大按钮、快捷键、点图标（设置里「点击图标」选了剪藏这一页）都走这里，同一套。
 * - 正文：整页剪藏（软件的 ctx.clip.page，和 ⇧⌘S、⋯、右键同一份，去处照剪藏设置定）；
 * - 选中的内容：叫网页剪下选着的那段，和 ⌘S、小条「剪藏」同一条路（page/ 那一半 → ctx.selection.clip）；
 * - 截图：可见区域、整页（主进程那一半截），框选（网页上拖一块，page/ 那一半的 ctx.box）；
 * - 保存链接：一行链接（视频页是视频卡），AI 摘要开着时上面写一句；
 * - 字幕全文：视频那边存好的字幕全文那一篇，配对那篇末尾加一行链接。
 * 截图、链接、字幕全文和 ⌘S 剪一段同一条路进配对的那篇（ctx.clip.piece：没配对先问、底栏能撤销、能换一篇）。
 */
import { type ClipPiece, relLink } from '@cn/plugin-api'
import type { WebPage } from '@cn/plugin-api/app'
import type { ClipMode, ShotRange } from '../shared'
import { clipNow, ctx, setClip, t } from './ctx'

/** 截图存成什么 */
const shotType = () => (clipNow().shotFormat === 'jpeg' ? 'image/jpeg' : 'image/png')

/** 剪选中的内容：网页里选着的那段，和 ⌘S 同一条路（还没配对先问，小菜单挂在网页上那条小条下面） */
export function clipSelection(page: WebPage) {
  ctx().web.command(page.wcId, 'sel')
}

/** 框选那一下等着网页报回来：哪个网页、标题、问的小菜单挂在哪 */
let boxFor: { wcId: number; url: string; title: string; at: Element | null } | null = null

/** 截图：可见区域、整页现截；框选叫网页拖一块（拖好主进程转回来，onBox） */
export async function clipShot(page: WebPage, range: ShotRange, at?: Element | null): Promise<void> {
  const c = ctx()
  if (c.clip.busy()) return
  if (range === 'box') {
    boxFor = { wcId: page.wcId, url: page.url, title: page.title, at: at ?? null }
    c.web.command(page.wcId, 'box')
    return c.notice(t('在网页上框选截图区域 · Esc 取消'))
  }
  await c.clip.withBusy('shot', async () => {
    const bytes = await c.call<Uint8Array>('shot', page.wcId, range)
    await c.clip.piece(c.clip.shotPiece(page, bytes, shotType()), at)
  })
}

/** 网页里框好了一块（主进程转来的）：截那一块、剪进配对的那篇 */
export async function onBox(p: unknown) {
  const d = p as { wcId?: unknown; rect?: { x: number; y: number; w: number; h: number } } | null
  const f = boxFor
  if (!f || !d?.rect || d.wcId !== f.wcId) return
  boxFor = null
  const c = ctx()
  await c.clip.withBusy('shot', async () => {
    const bytes = await c.clip.capture(f.wcId, d.rect!)
    await c.clip.piece(c.clip.shotPiece(f, bytes, 'image/png'), f.at)
  })
}

// ---------------------------------------------------------------- 保存链接

/** 一句 AI 摘要（设置里 AI 摘要开着时）：主进程抽正文问一次；没答上不写 */
async function summaryOf(page: WebPage): Promise<string | null> {
  if (!clipNow().ai) return null
  try {
    return await ctx().call<string | null>('summary', page.wcId)
  } catch {
    return null
  }
}

/** 保存链接：一行链接（视频页照设置写视频卡，封面存进附件），AI 摘要开着时上面一行引文写那一句 */
export async function clipLink(page: WebPage, at?: Element | null): Promise<void> {
  const c = ctx()
  await c.clip.withBusy('link', async () => {
    const sum = await summaryOf(page)
    const lead = sum ? `> ${sum}\n\n` : ''
    const v = c.video.of(page.url)
    const meta = v ? await c.video.meta(page.url).catch(() => null) : null
    const piece: ClipPiece = {
      url: page.url,
      title: page.title,
      async md(path) {
        if (v && clipNow().videoCard) {
          const m = meta ?? { title: page.title, channel: '', duration: 0, cover: null }
          let cover: string | null = null
          if (m.cover) {
            const saved = await c.clip.saveImage({ kind: 'url', url: m.cover }, m.title, { note: path }).catch(() => null)
            cover = saved ? c.vault.mdUrl(relLink(path, saved.path)) : null
          }
          return lead + c.video.cardMd(v, { title: m.title || page.title, channel: m.channel, duration: m.duration }, cover, { comment: false })
        }
        const name = (page.title || page.url).replace(/[[\]\n]/g, ' ').trim()
        return `${lead}[${name}](${c.vault.mdUrl(v ? c.video.watchUrl(v) : page.url)})`
      },
      done: (title) => t('已保存到《{title}》末尾', { title }),
    }
    await c.clip.piece(piece, at)
  })
}

// ---------------------------------------------------------------- 字幕全文

/** 视频页的字幕全文：视频那边存好的那一篇（按时间分段，没有就等它存好），配对那篇末尾加一行链接到它 */
export async function clipSubs(page: WebPage, at?: Element | null): Promise<void> {
  const c = ctx()
  await c.clip.withBusy('subs', async () => {
    const st = await c.video.state(page.wcId)
    if (!st || st.subs === 'none') throw new Error(t('这个视频没有字幕'))
    if (!st.material) throw new Error(st.subs === 'login' ? t('登录 B 站后才能获取字幕') : t('字幕尚未获取完成，稍后再剪藏'))
    const stem = st.material.split('/').pop()!.replace(/\.md$/i, '')
    await c.clip.piece({ url: page.url, title: page.title, md: async () => `[[${stem}]]`, done: (title) => t('已剪藏字幕全文到《{title}》', { title }) }, at)
  })
}

// ---------------------------------------------------------------- 大按钮、快捷键

/** 小窗的大按钮：照选着的那种剪 */
export function runMode(mode: ClipMode, page: WebPage, range: ShotRange, at?: Element | null) {
  // 记下这次用的那种（设置里「默认类型」选了上次用的，下次小窗就停在它）
  const s = clipNow()
  if (ctx().video.of(page.url)) {
    if (s.lastVideoMode !== mode) void setClip({ lastVideoMode: mode })
  } else if (s.lastMode !== mode) void setClip({ lastMode: mode })
  if (mode === 'text') return void ctx().clip.page(page, at)
  if (mode === 'sel') return clipSelection(page)
  if (mode === 'shot') return void clipShot(page, range, at)
  if (mode === 'link') return void clipLink(page, at)
  return void clipSubs(page, at)
}

/** ⌥⌘P：在中间打开这个网站配对的那篇；没配对说一句 */
export function openPairedNote(page: WebPage | null) {
  const note = page ? ctx().pairing.target(page.url) : null
  if (!note) return ctx().notice(t('这个网站未配对笔记'))
  ctx().pairing.open(note)
}

/** ⌥⇧H：高亮模式开 / 关（网页里选一段直接剪进配对那篇），底栏说一句 */
export function toggleHl() {
  const on = !clipNow().hl
  void setClip({ hl: on })
  ctx().notice(on ? t('已打开高亮模式：选中文字即剪藏') : t('已关闭高亮模式'))
}
