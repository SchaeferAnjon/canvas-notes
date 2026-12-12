/**
 * 官方「画布笔记」Chrome 扩展程序的软件这一边（task-katl3）：
 * - 本机口：只听 127.0.0.1:27491（CHROME_EXT_PORT），Host 只认本机（防别的域名解析到 127.0.0.1），Origin 只认这个扩展程序的编号；
 *   第一次来先 /hello 敲门（设置里从「未安装」变「已安装未配对」），点「配对」时 /pair 在软件里问一次「允许 / 拒绝」，允许了给一个令牌，
 *   之后每个请求都要带它（Authorization: Bearer）。软件里只存令牌的 SHA-256（userData/chrome-ext.json），令牌本身不写日志。
 * - 收到的东西都交给软件里现成的那一套写进库（同一功能只写一套）：整页剪藏 clipExtracted（main/web）、选中的一段 / 划线 / 截图走界面
 *   web-notes/flow.ts 的剪藏（clipExternal，和 ⌘S、剪藏小窗同一条路）、视频时刻 externalMoment（main/video）；去哪篇由界面按配对定。
 * - 「这页记过没有」：shared/page-notes.ts 的 pageNotes（配对的那篇 + 剪藏来的），网页上要标的几段是那几篇里的 webEntries。
 * - 扩展程序文件夹随软件打包（resources/chrome-ext），要用时拷到 userData/Canvas Notes Web Clipper（软件更新了、文件变了就重拷）。
 * 测试模式：不开口，除非给了 CN_CHROME_EXT_PORT（测试用别的口，免得撞上正在用的画布笔记）；「允许」照 CN_CHROME_EXT_ALLOW（默认允许）；
 * 拷贝、在 Finder 中显示、打开笔记都只记下来（globalThis.cnScreen）。
 */
import { app, type BrowserWindow, clipboard, dialog, ipcMain, shell } from 'electron'
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http'
import { join } from 'node:path'
import { writeQueued } from '@cn/atomic'
import { CHROME_EXT_ORIGIN, CHROME_EXT_PORT, CHROME_MAX_BODY, type ChromeExtView, type ChromeItem, type ChromePageInfo, checkItem } from '../shared/chrome-ext'
import { t, uiLang } from '../shared/i18n'
import { titleOf } from '../shared/layout'
import { pageNotes } from '../shared/page-notes'
import { videoOf, watchUrl } from '../shared/video'
import { webEntries } from '../shared/web-notes'
import { E2E } from './test-mode'
import type { Vault } from './vault'
import { clipExtracted, pageDestArg } from './web'
import { externalMoment } from './video'

export interface ChromeExtDeps {
  userData: string
  vault(): Vault | null
  win(): BrowserWindow | null
  /** 库开着、界面听上了 */
  ready(): boolean
}

/** 本机记的：令牌的 SHA-256、敲门、配对、上次来的时间、扩展程序的版本 */
interface Local {
  hash?: string
  knockedAt?: number
  pairedAt?: number
  lastSeen?: number
  version?: string
}

/** 交给界面去做的那几样（renderer/chrome-ext.ts 接） */
type UiOp = 'pageDest' | 'pageClipped' | 'clip' | 'noteFor' | 'dests' | 'courseOn' | 'course' | 'settings'

class HttpError extends Error {
  constructor(
    readonly code: number,
    message: string,
  ) {
    super(message)
  }
}

const sha = (s: string) => createHash('sha256').update(s).digest()
const screen = (what: string) => (globalThis as unknown as { cnScreen?: string[] }).cnScreen?.push(what)

/** 打包里的扩展程序文件夹（开发、测试时是 apps/notes/resources/chrome-ext） */
const bundledDir = () => (app.isPackaged ? join(process.resourcesPath, 'chrome-ext') : join(__dirname, '../../resources/chrome-ext'))

export function setupChromeExt(d: ChromeExtDeps) {
  const file = join(d.userData, 'chrome-ext.json')
  // 文件夹名照扩展程序在 Chrome 里的名字（Chrome 的扩展程序页上写的就是它），中英文界面都一样
  const extDir = join(d.userData, 'Canvas Notes Web Clipper')
  let local: Local = {}
  try {
    local = JSON.parse(readFileSync(file, 'utf8')) as Local
  } catch {
    // 没有、坏了：当作没来过（最多要重新配对一次）
  }
  const save = () => void writeQueued(file, JSON.stringify(local, null, 2), { mkdir: true }).catch((e) => console.error('[chrome-ext] 存不下', (e as Error).message))
  const envPort = process.env.CN_CHROME_EXT_PORT
  const port = envPort ? Number(envPort) : CHROME_EXT_PORT
  let server: Server | null = null
  let error = ''
  let asking = false

  const view = (): ChromeExtView => ({
    state: local.hash ? 'paired' : local.knockedAt ? 'knocked' : 'none',
    dir: extDir,
    port,
    error,
    lastSeen: local.lastSeen ?? null,
    version: local.version ?? null,
  })
  const changed = () => {
    const w = d.win()
    if (w && !w.isDestroyed()) w.webContents.send('chromeExt:changed', view())
  }

  // ---------------------------------------------------------------- 扩展程序文件夹

  /** 拷到 userData 里那个固定的文件夹；打包里的变了（软件更新了）就重拷 */
  function ensureDir(): string {
    const src = bundledDir()
    if (!existsSync(join(src, 'manifest.json'))) throw new Error('安装包里缺少扩展程序文件夹')
    const fresh = readFileSync(join(src, 'manifest.json'), 'utf8')
    const same = existsSync(join(extDir, 'manifest.json')) && readFileSync(join(extDir, 'manifest.json'), 'utf8') === fresh && sameFiles(src, extDir)
    if (!same) {
      mkdirSync(extDir, { recursive: true })
      cpSync(src, extDir, { recursive: true, force: true })
    }
    return extDir
  }
  // 拷过的（用户装过）：软件更新后打开时跟着更新
  if (existsSync(extDir)) {
    try {
      ensureDir()
    } catch (e) {
      console.warn('[chrome-ext] 扩展程序文件夹没更新', (e as Error).message)
    }
  }

  // ---------------------------------------------------------------- 交给界面做的事

  let seq = 0
  const waiting = new Map<number, { resolve(v: unknown): void; reject(e: Error): void; timer: NodeJS.Timeout }>()
  ipcMain.on('chromeExt:reply', (e, id: unknown, ok: unknown, value: unknown) => {
    const w = typeof id === 'number' ? waiting.get(id) : undefined
    if (!w || e.sender.id !== d.win()?.webContents.id) return
    waiting.delete(id as number)
    clearTimeout(w.timer)
    if (ok === true) w.resolve(value)
    else w.reject(new HttpError(500, typeof value === 'string' ? value : '保存失败'))
  })
  function ui<T>(op: UiOp, arg: unknown): Promise<T> {
    const w = d.win()
    if (!w || w.isDestroyed() || !d.ready()) return Promise.reject(new HttpError(503, '画布笔记未打开库'))
    const id = ++seq
    return new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => {
        waiting.delete(id)
        reject(new HttpError(503, '画布笔记没有响应'))
      }, 120_000)
      waiting.set(id, { resolve: resolve as (v: unknown) => void, reject, timer })
      w.webContents.send('chromeExt:call', id, op, arg)
    })
  }

  // ---------------------------------------------------------------- 这一页对应哪篇

  function needVault(): Vault {
    const v = d.vault()
    if (!v || !d.ready()) throw new HttpError(503, '画布笔记未打开库')
    return v
  }

  async function pageInfo(url: string): Promise<ChromePageInfo> {
    const v = needVault()
    const list = await v.list()
    const pairs = list.flatMap((n) => (n.readAlong ? [[n.path, n.readAlong] as const] : []))
    const clipped = (await v.cardsOf(url)).map((c) => c.path)
    const paths = pageNotes(url, pairs, clipped)
    const marks: ChromePageInfo['marks'] = []
    for (const [i, path] of paths.entries()) {
      const text = await v.peek(path)
      if (text === null) continue
      // id 是「第几篇:第几条」：点了网页上的小标，扩展程序按第几篇找回路径（路径不进网页那边）
      webEntries(text, url).forEach((e, k) => marks.push({ id: `${i}:${k}`, quote: e.quote, text: e.text, ...(e.img ? { img: true as const } : {}) }))
    }
    return { notes: paths.map((path) => ({ path, title: titleOf(path) })), marks }
  }

  // ---------------------------------------------------------------- 存进库（一条一条排队做：同一个网站连着几条时配对只建一次）

  let turn: Promise<unknown> = Promise.resolve()
  function inTurn<T>(f: () => Promise<T>): Promise<T> {
    const run = turn.then(f, f)
    turn = run.catch(() => undefined)
    return run
  }

  async function saveItem(item: ChromeItem): Promise<{ path: string; title: string }> {
    needVault()
    if (item.kind === 'page') {
      const dest = pageDestArg(await ui('pageDest', { url: item.url, title: item.title, dest: item.dest }))
      const { path } = await clipExtracted({ url: item.url, title: item.title, markdown: item.markdown, ...(item.byline ? { byline: item.byline } : {}), ...(item.published ? { published: item.published } : {}) }, dest)
      await ui('pageClipped', { path, dest }).catch(() => undefined)
      return { path, title: titleOf(path) }
    }
    if (item.kind === 'moment') {
      if (!videoOf(item.url)) throw new HttpError(400, '不是视频网页')
      const path = await ui<string>('noteFor', { url: watchUrl(videoOf(item.url)!), title: item.title, dest: item.dest, video: true })
      const r = await externalMoment({ url: item.url, title: item.title, duration: item.duration, t: item.t, jpeg: Buffer.from(item.jpeg, 'base64') }, path)
      d.win()?.webContents.send('app:notice', t('已记录到《{title}》 · {time}', { title: titleOf(path), time: r.time }))
      return { path, title: titleOf(path) }
    }
    const path = await ui<string>('clip', item)
    return { path, title: titleOf(path) }
  }

  // ---------------------------------------------------------------- 打开那篇

  async function openNote(path: string) {
    const v = needVault()
    if (!/\.md$/i.test(path) || (await v.peek(path)) === null) throw new HttpError(404, '库里没有这篇')
    const w = d.win()!
    w.webContents.send('note:openAt', { file: path })
    if (E2E) return void screen(`Chrome 扩展程序打开 ${path}`)
    w.show()
    app.focus({ steal: true })
  }

  // ---------------------------------------------------------------- 配对

  async function pair(): Promise<string> {
    if (asking) throw new HttpError(409, '正在等待允许')
    asking = true
    try {
      const w = d.win()
      const opts = {
        type: 'question' as const,
        buttons: [t('允许'), t('不允许')],
        defaultId: 0,
        cancelId: 1,
        message: t('允许「画布笔记」Chrome 扩展程序连接？'),
        detail: t('允许后，在 Chrome 中剪藏、划线和记下的视频时刻会保存到这个库。'),
      }
      let allow: boolean
      if (E2E) {
        screen(`提示框：${opts.message}`)
        allow = process.env.CN_CHROME_EXT_ALLOW !== '0'
      } else {
        if (w && !w.isDestroyed()) {
          w.show()
          app.focus({ steal: true })
        }
        allow = (w && !w.isDestroyed() ? await dialog.showMessageBox(w, opts) : await dialog.showMessageBox(opts)).response === 0
      }
      if (!allow) throw new HttpError(403, t('未允许连接'))
      const token = randomBytes(32).toString('base64url')
      local.hash = sha(token).toString('hex')
      local.pairedAt = Date.now()
      local.knockedAt ??= Date.now()
      save()
      changed()
      return token
    } finally {
      asking = false
    }
  }

  const tokenOk = (req: IncomingMessage): boolean => {
    const m = /^Bearer ([\w-]{20,200})$/.exec(req.headers.authorization ?? '')
    if (!m || !local.hash) return false
    const want = Buffer.from(local.hash, 'hex')
    const got = sha(m[1]!)
    return want.length === got.length && timingSafeEqual(want, got)
  }

  // ---------------------------------------------------------------- 本机口

  const json = (res: ServerResponse, code: number, body: unknown) => {
    res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Access-Control-Allow-Origin': CHROME_EXT_ORIGIN, 'Access-Control-Allow-Headers': 'Authorization, Content-Type', 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS', Vary: 'Origin' })
    res.end(JSON.stringify(body))
  }

  async function body(req: IncomingMessage): Promise<unknown> {
    const chunks: Buffer[] = []
    let size = 0
    for await (const c of req) {
      size += (c as Buffer).length
      if (size > CHROME_MAX_BODY) throw new HttpError(413, '太大了')
      chunks.push(c as Buffer)
    }
    try {
      return JSON.parse(Buffer.concat(chunks).toString('utf8'))
    } catch {
      throw new HttpError(400, '请求不对')
    }
  }

  async function handle(req: IncomingMessage, res: ServerResponse) {
    // 只认本机地址（别的域名解析到 127.0.0.1 的网页进不来）、只认这个扩展程序（网页、别的扩展程序的 Origin 不是它）
    if (req.headers.host !== `127.0.0.1:${port}` && req.headers.host !== `localhost:${port}`) return json(res, 403, { error: 'host' })
    if (req.headers.origin !== CHROME_EXT_ORIGIN) return json(res, 403, { error: 'origin' })
    if (req.method === 'OPTIONS') return json(res, 204, {})
    // 都用 POST：Chrome 给扩展程序发的 GET 不带 Origin，POST 才带，带了才认得出是不是这个扩展程序
    if (req.method !== 'POST') return json(res, 405, { error: 'POST only' })
    const u = new URL(req.url ?? '/', `http://127.0.0.1:${port}`)
    if (u.pathname === '/hello') {
      const b = (await body(req)) as { v?: unknown }
      const ver = typeof b?.v === 'string' && /^[\d.]{1,20}$/.test(b.v) ? b.v : local.version
      // 每次换网页都会敲一次门：第一次、换了版本、隔了一分钟以上才写盘、告诉设置页
      const fresh = !local.knockedAt || ver !== local.version || Date.now() - (local.lastSeen ?? 0) > 60_000
      local.knockedAt ??= Date.now()
      local.lastSeen = Date.now()
      if (ver) local.version = ver
      if (fresh) {
        save()
        changed()
      }
      const paired = tokenOk(req)
      // 课程笔记插件接上了没有（Chrome 小窗里画不画课程那一块）：配好对、界面开着才问
      const course = paired && d.ready() ? await ui<boolean>('courseOn', null).catch(() => false) : false
      return json(res, 200, { app: 'Canvas Notes', version: app.getVersion(), paired, ready: d.ready(), course, lang: uiLang() })
    }
    if (u.pathname === '/pair') return json(res, 200, { token: await pair() })
    if (!tokenOk(req)) return json(res, 401, { error: '未配对' })
    local.lastSeen = Date.now()
    if (u.pathname === '/page') {
      const url = String(((await body(req)) as { url?: unknown })?.url ?? '')
      if (!/^https?:\/\//i.test(url)) return json(res, 200, { notes: [], marks: [] })
      return json(res, 200, await pageInfo(url))
    }
    if (u.pathname === '/dests') {
      const url = String(((await body(req)) as { url?: unknown })?.url ?? '')
      return json(res, 200, await ui('dests', /^https?:\/\//i.test(url) ? url : ''))
    }
    if (u.pathname === '/save') {
      let item: ChromeItem
      try {
        item = checkItem(await body(req))
      } catch (e) {
        throw e instanceof HttpError ? e : new HttpError(400, (e as Error).message)
      }
      return json(res, 200, await inTurn(() => saveItem(item)))
    }
    if (u.pathname === '/course') {
      const b = (await body(req)) as { method?: unknown; args?: unknown }
      if (typeof b?.method !== 'string' || !Array.isArray(b.args)) throw new HttpError(400, '请求不对')
      return json(res, 200, { value: (await ui('course', { method: b.method, args: b.args })) ?? null })
    }
    if (u.pathname === '/settings') {
      await ui('settings', null)
      const w = d.win()
      if (E2E) screen('Chrome 扩展程序打开设置')
      else if (w && !w.isDestroyed()) {
        w.show()
        app.focus({ steal: true })
      }
      return json(res, 200, { ok: true })
    }
    if (u.pathname === '/open') {
      const b = (await body(req)) as { path?: unknown }
      if (typeof b?.path !== 'string') throw new HttpError(400, '请求不对')
      await openNote(b.path)
      return json(res, 200, { ok: true })
    }
    json(res, 404, { error: 'not found' })
  }

  function start() {
    if (server || (E2E && !envPort)) return
    const s = createServer((req, res) =>
      void handle(req, res).catch((e: unknown) => {
        const code = e instanceof HttpError ? e.code : 500
        json(res, code, { error: String((e as Error)?.message ?? e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '') })
      }),
    )
    s.on('error', (e: Error) => {
      error = e.message
      console.warn('[chrome-ext] 本机口没开起来', e.message)
      changed()
    })
    s.listen(port, '127.0.0.1')
    server = s
  }
  start()
  app.on('will-quit', () => server?.close())

  // ---------------------------------------------------------------- 设置 › Chrome 扩展程序

  ipcMain.handle('chromeExt:get', () => view())
  ipcMain.handle('chromeExt:reveal', () => {
    const dir = ensureDir()
    // 选中文件夹里的 manifest.json：Finder 打开的就是扩展程序文件夹，「加载已解压的扩展程序」选它
    shell.showItemInFolder(join(dir, 'manifest.json'))
  })
  // Chrome 只让用户自己在地址栏打开 chrome:// 网址（从别的应用、命令行交给它的会被拦下，Chromium startup/url_util.cc 的 ValidateLaunchUrl）：拷贝到剪贴板
  ipcMain.handle('chromeExt:copyUrl', () => {
    if (E2E) screen('拷贝 chrome://extensions')
    else clipboard.writeText('chrome://extensions')
  })
  ipcMain.handle('chromeExt:unpair', () => {
    delete local.hash
    delete local.pairedAt
    save()
    changed()
    return view()
  })

  return { view, ensureDir }
}

/** 两个文件夹里同名文件内容都一样（扩展程序文件夹要不要重拷） */
function sameFiles(a: string, b: string): boolean {
  for (const name of readdirSync(a)) {
    const pa = join(a, name)
    const pb = join(b, name)
    if (!existsSync(pb)) return false
    if (statSync(pa).isDirectory()) {
      if (!sameFiles(pa, pb)) return false
    } else if (!readFileSync(pa).equals(readFileSync(pb))) return false
  }
  return true
}
