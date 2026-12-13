/**
 * AI 回答里的图（task-5rk3i）主进程这一半：还没存的放进内存交给小框（cn-file://mem），「保存到库」、拖进笔记、拖上白板、记进笔记时
 * 存成库里的 .html（沿用「做个可视化」存网页那段：起名、属性写进 <head>、提交），「在中间打开」存进库里的「AI 图」文件夹（同一张图只存一份），
 * 「存储为…」另存到别处，「拷贝为图片」截那一块。
 */
import { atomicWrite } from '@cn/atomic'
import * as git from '@cn/git'
import { app, clipboard, ClipboardItem, dialog, type BrowserWindow, ipcMain } from 'electron'
import { existsSync } from 'node:fs'
import { mkdir, readdir, readFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { type FigLang, figPage, figStem, figTitle } from '../shared/ai-fig'
import { t } from '../shared/i18n'
import { memPut } from './attachments'
import { withVizMeta } from './reading/prompts'
import type { Vault } from './vault'

const LANGS: readonly string[] = ['svg', 'html']
/** 「在中间打开」还没存的图时存进的文件夹（用户「按照推荐」：点了就存进库，退出再开也在） */
export const FIG_FOLDER = 'AI 图' // 不翻：库里的文件夹名

/**
 * 认「同一张图」：存进去的那份比 figPage 多了 <head> 里的属性（类型、来源），没写图名的包了一个 <title>（界面语言的「AI 画的图」）；
 * 包的那一层的样式（figPage 改过：旧版存的 SVG 没有「最宽到画布宽」那一句）也不算；这几样和空白都不算，剩下的一样就是同一张
 */
const figKey = (html: string) =>
  html
    .replace(/<meta name="(?:类型|来源)" content="[^"]*">/g, '') // 不翻：写进文件的属性名
    .replace(/<title>[^<]*<\/title>/gi, '')
    .replace(/<style>html,body\{margin:0;[^<]*<\/style>/, '')
    .replace(/<head>\s*<\/head>/gi, '')
    .replace(/\s+/g, '')
const needCode = (code: unknown, lang: unknown): { code: string; lang: FigLang } => {
  if (typeof code !== 'string' || !code.trim() || code.length > 2_000_000 || typeof lang !== 'string' || !LANGS.includes(lang)) throw new Error(t('图的参数不对'))
  return { code, lang: lang as FigLang }
}

export function setupAiFig(deps: { vault(): Vault | null; win(): BrowserWindow | null }) {
  const needVault = () => {
    const v = deps.vault()
    if (!v) throw new Error(t('未打开库'))
    return v
  }
  const send = (ch: string, ...args: unknown[]) => deps.win()?.webContents.send(ch, ...args)
  /** 已经发出去、还没写成文件的名字（连着存两张同名的不撞） */
  const reserved = new Set<string>()

  /**
   * 存一张进库：挨着 near 那篇（没有放「收件箱」；给了 into 就放那个文件夹），名字取图的标题，没有标题叫「AI 画的图」，重名加「 2」「 3」；
   * 属性写进 <head>（类型 可视化、来源）
   */
  async function save(code: string, lang: FigLang, near: string | null, fallback: string, into?: string): Promise<{ path: string; title: string }> {
    const v = needVault()
    const title = figTitle(code) ?? fallback
    const folder = into ?? (near && near.includes('/') ? near.slice(0, near.lastIndexOf('/')) : near ? '' : '收件箱') // 不翻：库里的文件夹名
    let path = ''
    for (let n = 1; ; n++) {
      path = `${folder ? folder + '/' : ''}${figStem(title) || fallback}${n > 1 ? ` ${n}` : ''}.html`
      if (!reserved.has(path) && !existsSync(v.abs(path))) break
    }
    reserved.add(path)
    try {
      // 不翻：写进文件的属性
      const props: Record<string, string> = { 类型: '可视化', 来源: near ? `[[${near.split('/').pop()!.replace(/\.md$/i, '')}]] AI 对话` : 'AI 对话' }
      const html = withVizMeta(figPage(lang, code, title), props)
      await mkdir(dirname(v.abs(path)), { recursive: true })
      await atomicWrite(v.abs(path), html)
    } finally {
      reserved.delete(path)
    }
    return { path, title }
  }

  ipcMain.handle('fig:mem', (_e, code: unknown, lang: unknown) => {
    const c = needCode(code, lang)
    return memPut(figPage(c.lang, c.code, figTitle(c.code) ?? ''))
  })

  // 「保存到库」、拖进笔记、拖上白板：存好、提交，返回库里的路径
  ipcMain.handle('fig:save', async (_e, code: unknown, lang: unknown, near: unknown) => {
    const c = needCode(code, lang)
    const v = needVault()
    const r = await save(c.code, c.lang, typeof near === 'string' && near ? near : null, t('AI 画的图'))
    await git.commitPaths(v.root, [r.path], `AI 的图：${r.title}`) // 不翻：提交说明
    send('files:changed')
    return r
  })

  /** 「AI 图」里已经有的同一张图（库里的路径）；没有是 null */
  async function sameIn(folder: string, page: string): Promise<string | null> {
    const v = needVault()
    let names: string[]
    try {
      names = await readdir(v.abs(folder))
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === 'ENOENT') return null
      throw e
    }
    const key = figKey(page)
    for (const n of names.filter((x) => /\.html?$/i.test(x)).sort()) if (figKey(await readFile(v.abs(`${folder}/${n}`), 'utf8')) === key) return `${folder}/${n}`
    return null
  }

  // 「在中间打开」还没存的图：存进「AI 图」（那里已经有同一张就用那一份）、提交；created：这次新存的
  ipcMain.handle('fig:keep', async (_e, code: unknown, lang: unknown, near: unknown) => {
    const c = needCode(code, lang)
    const v = needVault()
    const title = figTitle(c.code) ?? t('AI 画的图')
    const had = await sameIn(FIG_FOLDER, figPage(c.lang, c.code, title))
    if (had) return { path: had, title, created: false }
    const r = await save(c.code, c.lang, typeof near === 'string' && near ? near : null, t('AI 画的图'), FIG_FOLDER)
    await git.commitPaths(v.root, [r.path], `AI 的图：${r.title}`) // 不翻：提交说明
    send('files:changed')
    return { ...r, created: true }
  })

  // 「存储为…」：系统存储面板，默认「下载」里的「标题.html」
  ipcMain.handle('fig:export', async (_e, code: unknown, lang: unknown) => {
    const c = needCode(code, lang)
    const title = figTitle(c.code) ?? t('AI 画的图')
    const win = deps.win()
    const opts = { defaultPath: join(app.getPath('downloads'), `${figStem(title) || 'figure'}.html`), filters: [{ name: 'HTML', extensions: ['html'] }] }
    const r = win ? await dialog.showSaveDialog(win, opts) : await dialog.showSaveDialog(opts)
    if (r.canceled || !r.filePath) return null
    await atomicWrite(r.filePath, figPage(c.lang, c.code, title))
    return r.filePath
  })

  // 「拷贝为图片」：截窗口里那一块（界面给的矩形，CSS 像素）放进剪贴板
  ipcMain.handle('fig:copyImage', async (_e, rect: unknown) => {
    const r = rect as { x?: unknown; y?: unknown; width?: unknown; height?: unknown } | null
    const n = (x: unknown) => (typeof x === 'number' && Number.isFinite(x) ? Math.round(x) : NaN)
    const box = { x: n(r?.x), y: n(r?.y), width: n(r?.width), height: n(r?.height) }
    if (Object.values(box).some((x) => Number.isNaN(x)) || box.width < 1 || box.height < 1) throw new Error(t('图的参数不对'))
    const win = deps.win()
    if (!win) return false
    const img = await win.webContents.capturePage(box)
    // 同右键「拷贝图片」（ctx-menu.ts）
    await clipboard.write([new ClipboardItem({ 'image/png': new Blob([new Uint8Array(img.toPNG())], { type: 'image/png' }) })])
    return true
  })
}
