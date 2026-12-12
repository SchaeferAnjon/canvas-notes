/**
 * 剪藏主进程这半（task-m73jf）：设置存在插件表里（normalizeClip）；界面要的几样本事：
 * - shot：截右栏网页的可见区域，或整页（Chrome 调试协议 Page.captureScreenshot 截到网页底，最高 16000）；存成 PNG / JPEG；
 * - summary：这一页的一句 AI 摘要（保存链接时写在链接上面；整页剪藏的摘要在 web/index.ts 的 clipPage 里问）；
 * - aiLabel：用的哪家 AI（小窗底下写）；
 * - box / key：网页预加载报来的（框选好的一块、网页里按了 ⌥⇧H），转给界面。
 * 整页剪藏、剪一段、配对这些照旧在 web/index.ts、界面的 web-notes/flow.ts（同一功能只写一套）。
 */
import { webContents, type WebContents } from 'electron'
import { CLIP, type ClipSettings, normalizeClip } from '../../../shared/plugins/clip'
import { clipSummary, isOurWebview } from '../../web'
import { extractPage } from '../../web/page-clip'
import type { MainPlugin, PluginHost } from '../host'

/** 整页截图最高多少（CSS 像素）：再长的网页只截上面这一段 */
const FULL_MAX = 16_000

function ourPage(wcId: unknown): WebContents {
  const wc = typeof wcId === 'number' ? webContents.fromId(wcId) : undefined
  if (!wc || wc.isDestroyed() || !isOurWebview(wc)) throw new Error('该页已关闭')
  return wc
}

/** 整页：照网页内容的高截（不滚动网页）；调试协议被别人占着（开着开发者工具）时截可见区域 */
async function fullPage(wc: WebContents, jpeg: boolean): Promise<Uint8Array> {
  const dbg = wc.debugger
  if (dbg.isAttached()) return visible(wc, jpeg)
  dbg.attach('1.3')
  try {
    const m = (await dbg.sendCommand('Page.getLayoutMetrics')) as { cssContentSize?: { width: number; height: number }; contentSize: { width: number; height: number } }
    const size = m.cssContentSize ?? m.contentSize
    const width = Math.max(1, Math.ceil(size.width))
    const height = Math.max(1, Math.min(FULL_MAX, Math.ceil(size.height)))
    const r = (await dbg.sendCommand('Page.captureScreenshot', { format: jpeg ? 'jpeg' : 'png', ...(jpeg ? { quality: 85 } : {}), captureBeyondViewport: true, clip: { x: 0, y: 0, width, height, scale: 1 } })) as { data: string }
    return new Uint8Array(Buffer.from(r.data, 'base64'))
  } finally {
    dbg.detach()
  }
}

async function visible(wc: WebContents, jpeg: boolean): Promise<Uint8Array> {
  const img = await wc.capturePage()
  if (img.isEmpty()) throw new Error('截图为空（页面尚未绘制）')
  return new Uint8Array(jpeg ? img.toJPEG(85) : img.toPNG())
}

export const clipPlugin: MainPlugin<ClipSettings> = {
  manifest: CLIP,
  normalizeSettings: normalizeClip,
  setup(host: PluginHost<ClipSettings>) {
    host.handle('shot', async (_ctx, wcId, range) => {
      const wc = ourPage(wcId)
      const jpeg = host.settings().shotFormat === 'jpeg'
      return range === 'full' ? fullPage(wc, jpeg) : visible(wc, jpeg)
    })
    host.handle('summary', async (_ctx, wcId) => {
      const page = await extractPage(ourPage(wcId))
      return clipSummary(page)
    })
    host.handle('aiLabel', () => host.aiLabel())
    // 网页里框好了一块（剪藏小窗「截图 · 框选」那一下）：交给界面截那一块、剪进去
    host.handle(
      'box',
      (ctx, rect) => {
        const r = rect as { x?: unknown; y?: unknown; w?: unknown; h?: unknown } | null
        if (!r || ![r.x, r.y, r.w, r.h].every((n) => typeof n === 'number' && Number.isFinite(n))) throw new Error('截图的位置不对')
        host.emit('box', { wcId: ctx.sender.id, rect: { x: r.x, y: r.y, w: r.w, h: r.h } })
      },
      { page: true },
    )
    // 网页有焦点时按了剪藏的键（⌥⇧H 高亮模式）：网页里接、交给界面
    host.handle('key', (_ctx, k) => void (k === 'hl' && host.emit('key', 'hl')), { page: true })
  },
}
