/**
 * 微信读书主进程这半：右栏开着微信读书的阅读页时，网页预加载报来是哪本书；
 * 用户用微信读书自带的划线划了一段（我们拦到它「划线」的请求，或者网页里松开鼠标后过一会儿），
 * 就去微信读书网页版的接口（weread.qq.com，带着右栏网页里的登录，和 obsidian-weread-plugin 一样）取这本书的划线，和上次见过的比，新的那一段交给界面插进中间开着的文档；
 * 每本书的划线、想法、书评在后台同步进它的书摘「阅读/<书名>.md」（以前的「素材/微信读书/」里的照样认），只往里加不重写（CN-130），一本一次提交。
 * 只读微信读书，不往它那边写任何东西。窗口那半在 ../app/，网页里那半在 ../page/；只引 @cn/plugin-api（2026-12-12 照插件规范改，task-ubzwo）。
 * 以前问的是手机 App 的接口 i.weread.qq.com：网页里登录拿到的 cookie 它不认（回 -2012 登录超时），划线不插、设置里一直「没登录」（CN-37、CN-53）。
 * 登录：右栏 persist:web 里的 wr_vid、wr_skey；接口前先 HEAD 一次网站续 cookie（十分钟一次），说登录超时就再续一次重试。
 * 测试：CN_WEREAD_ORIGIN（假的微信读书网站，网页和接口都在它上面），CN_WEREAD_API 只换接口；CN_WEREAD_MERGE_HOLD_MS 让界面晚这么久才合并书摘，CN_WEREAD_MERGE_WAIT_MS 改主进程最多等多久（都只在 CN_E2E=1 时认）。
 */
import { prop } from '@cn/plugin-api/format'
import { atomicWriteSync, defineMain, type MainContext } from '@cn/plugin-api/main'
import type { Cookie, WebContents } from 'electron'
import { mkdirSync, readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { join } from 'node:path'
import {
  apiError,
  type BookInfo,
  bookIdOfReader,
  bookFile,
  type BookMerge,
  type BookSync,
  ID,
  isReader,
  loginOf,
  type Mark,
  marksToInsert,
  mergeBook,
  normalizeWeread,
  oldBookFile,
  parseBookmarks,
  parseNotebooks,
  parseReviews,
  setWereadFolder,
  setWereadOrigin,
  WEREAD_FOLDER,
  type WereadLogin,
  type WereadPageBook,
  wereadOrigin,
  type WereadSettings,
  type WereadStatus,
} from '../shared'

const API = () => process.env.CN_WEREAD_API || wereadOrigin()
const md5 = (t: string) => createHash('md5').update(t).digest('hex')
/** 右栏网页的分区（同一份 cookie）：activate 时接上 */
let ctxNow: MainContext<WereadSettings> | null = null
const web = () => ctxNow!.web.session()

class NotLoggedIn extends Error {
  constructor() {
    super('没登录微信读书：在右栏打开微信读书扫码登录')
  }
}

/** 右栏网页里微信读书的 cookie */
const wereadCookies = () => web().cookies.get({ url: wereadOrigin() })

/** HEAD 一次网站：微信读书在回答里换新的 wr_skey，存进右栏的分区（隔几天不用重新扫码） */
let refreshedAt = 0
async function refreshCookie(force = false): Promise<void> {
  if (!force && Date.now() - refreshedAt < 10 * 60_000) return
  refreshedAt = Date.now()
  try {
    await web().fetch(wereadOrigin() + '/', { method: 'HEAD', credentials: 'include', signal: AbortSignal.timeout(10_000) })
  } catch (e) {
    console.warn('[weread] 续登录没成', (e as Error).message)
  }
}

/** 问微信读书网页版的接口：带着右栏网页的登录（同一个分区的 cookie），15 秒没回就算了；说登录超时就续一次 cookie 再问一次 */
async function api(path: string, params: Record<string, string>, retried = false): Promise<unknown> {
  if (!loginOf(await wereadCookies())) throw new NotLoggedIn()
  await refreshCookie()
  const u = new URL(API() + path)
  for (const [k, v] of Object.entries(params)) u.searchParams.set(k, v)
  const res = await web().fetch(u.toString(), { credentials: 'include', signal: AbortSignal.timeout(15_000) })
  const j = (await res.json().catch(() => null)) as unknown
  const err = apiError(j)
  if (res.status === 401 || err?.login) {
    if (retried) throw new NotLoggedIn()
    await refreshCookie(true)
    return api(path, params, true)
  }
  if (!res.ok) throw new Error(`微信读书回了 ${res.status}`)
  if (err) throw new Error(err.message)
  return j
}

interface Saved {
  /** 每本书见过的划线编号 */
  seen: Record<string, string[]>
  /** 每本书上次同步的时候它在笔记本里的更新时间 */
  synced: Record<string, number>
  /** 每本书写进过书摘的划线、想法编号：书摘里没有了就是用户删的，不再加回来（CN-130） */
  written: Record<string, string[]>
  /** 每本书的书摘写在哪（用户挪了、改了名，下次先看这里） */
  files: Record<string, string>
  /** 每本书上次同步完的时间（毫秒，内容没变也算）：小窗里「这本书」那一行 */
  at: Record<string, number>
  lastSync: number
  books: number
  marks: number
  state: WereadStatus['state']
  error?: string
}

/** 网页报来的：这个网页在读哪本书 */
interface PageBook extends BookInfo {
  url: string
  chapter: string
}

/** 编辑器合并完回的话（和 mergeBook 的结果一样） */
type EditorMerge = BookMerge
/** 问编辑器合并的结果：合好存好了、这篇没开着（主进程写）、开着但合不了、开着但一直没回话 */
type EditorReply = EditorMerge | 'closed' | 'failed' | 'waited'

export const wereadMain = defineMain<WereadSettings>({
  id: ID,
  normalizeSettings: normalizeWeread,
  activate(host) {
    ctxNow = host
    setWereadOrigin(process.env.CN_WEREAD_ORIGIN || null)
    // 最右一列那一格开书架（测试时是本机的假网站）
    if (process.env.CN_WEREAD_ORIGIN) host.rail.setUrl('shelf', wereadOrigin() + '/web/shelf')
    // 书摘的文件夹跟着库的语言（中文库「阅读」，英文库 Reading）
    setWereadFolder(host.vault.folder('阅读'))
    host.vault.onLangChanged(() => setWereadFolder(host.vault.folder('阅读')))
    // 读阅读页「划线」的请求：划完马上去取新的那一段
    host.intercept.watch(['*/web/book/addBookmark*', '*/web/review/add*'])
    const file = join(host.dir, 'state.json')
    let saved: Saved = { seen: {}, synced: {}, written: {}, files: {}, at: {}, lastSync: 0, books: 0, marks: 0, state: 'never' }
    try {
      saved = { ...saved, ...(JSON.parse(readFileSync(file, 'utf8')) as Partial<Saved>) }
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'ENOENT') console.warn('[weread] 本机记录读不出来，重新记', (e as Error).message)
    }
    const save = () => {
      mkdirSync(host.dir, { recursive: true })
      atomicWriteSync(file, JSON.stringify(saved))
    }
    let syncing = false
    /** 登录：看右栏的 cookie；昵称和头像问一次 /web/user，记住 */
    let login: WereadLogin = { state: 'out' }
    let who: { vid: string; name?: string; avatar?: string } | null = null
    const status = (): WereadStatus => ({ state: saved.state, login, lastSync: saved.lastSync, books: saved.books, marks: saved.marks, syncing, ...(saved.error ? { error: saved.error } : {}) })
    const withWho = (state: WereadLogin['state']): WereadLogin => ({ state, ...(who?.name ? { name: who.name } : {}), ...(who?.avatar ? { avatar: who.avatar } : {}) })
    async function readLogin(): Promise<WereadLogin> {
      const me = loginOf(await wereadCookies())
      if (!me) {
        who = null
        return (login = { state: 'out' })
      }
      // 刚登录（cookie 变了）：上次「没登录」那句不再算数
      if (login.state !== 'in' && saved.state === 'login') {
        saved.state = saved.lastSync ? 'ok' : 'never'
        delete saved.error
        save()
      }
      if (who?.vid !== me.vid) {
        who = { vid: me.vid }
        void api('/web/user', { userVid: me.vid }).then(
          (u) => {
            const j = (u ?? {}) as { name?: unknown; avatar?: unknown }
            if (who?.vid !== me.vid) return
            who = { vid: me.vid, ...(typeof j.name === 'string' && j.name ? { name: j.name.slice(0, 40) } : {}), ...(typeof j.avatar === 'string' && /^https:\/\//.test(j.avatar) ? { avatar: j.avatar } : {}) }
            if (login.state === 'in') login = withWho('in')
            host.emit('status', status())
          },
          () => undefined,
        )
      }
      return (login = withWho(saved.state === 'login' ? 'expired' : 'in'))
    }
    const failed = (e: unknown) => {
      saved.state = e instanceof NotLoggedIn ? 'login' : 'error'
      saved.error = (e as Error).message
      if (e instanceof NotLoggedIn && login.state === 'in') login = { ...login, state: 'expired' }
      save()
      host.emit('status', status())
    }
    // 右栏网页里登录、退出（wr_ 开头的 cookie 变了）：马上重查，设置页不用点「现在同步」就变
    let cookieTimer: ReturnType<typeof setTimeout> | undefined
    const siteHost = new URL(wereadOrigin()).hostname
    web().cookies.on('changed', (_e, c: Cookie) => {
      if (!c.name.startsWith('wr_') || !siteHost.endsWith((c.domain ?? '').replace(/^\./, ''))) return
      clearTimeout(cookieTimer)
      cookieTimer = setTimeout(() => void readLogin().then(() => host.emit('status', status())), 300)
    })
    // 打开软件时：登录过的话续一次 cookie（没登录过不联网）
    void readLogin().then((l) => {
      if (l.state !== 'out') void refreshCookie()
    })

    const pages = new Map<number, PageBook>()
    /** 每本书从接口拿到的书名、作者（小窗用） */
    const named = new Map<string, { title: string; author: string }>()
    const files = host.vault

    // ------------------------------------------------------------ 一本书：取划线和想法、合并进书摘

    async function fetchBook(bookId: string) {
      const list = parseBookmarks(await api('/web/book/bookmarklist', { bookId }), bookId)
      return list
    }

    /**
     * 这本书的书摘在哪：上次写的那篇、「阅读/<书名>.md」、以前的「素材/微信读书/<书名>.md」，开头的书的编号对得上才算；
     * 都不是（用户挪走了、改了名）就在库里按书的编号找。text 是现在的字，还没有书摘是 null（path 是要新建的位置）
     */
    async function findBook(book: BookInfo): Promise<{ path: string; text: string | null }> {
      const idOf = (t: string) => prop(t, 'bookId')?.trim()
      const read = (p: string) => files.read(p).then((t) => t, () => null)
      const tried = new Set<string>()
      for (const p of [saved.files[book.bookId], bookFile(book.title), oldBookFile(book.title)]) {
        if (!p || tried.has(p)) continue
        tried.add(p)
        const t = await read(p)
        if (t !== null && idOf(t) === book.bookId) return { path: p, text: t }
      }
      for (const hit of await files.search(book.bookId, 20)) {
        if (tried.has(hit.path)) continue
        const t = await read(hit.path)
        if (t !== null && idOf(t) === book.bookId) return { path: hit.path, text: t }
      }
      return { path: bookFile(book.title), text: null }
    }

    /** 等界面回话的合并：编号 → 收到回话 */
    const asking = new Map<number, (r: EditorReply) => void>()
    let askSeq = 0
    /** 只给测试：界面收到合并请求后先停这么久再合（机器忙、界面卡住）；主进程最多等多久 */
    const mergeHold = process.env.CN_E2E === '1' ? Number(process.env.CN_WEREAD_MERGE_HOLD_MS) || 0 : 0
    const mergeWait = (process.env.CN_E2E === '1' && Number(process.env.CN_WEREAD_MERGE_WAIT_MS)) || 60_000
    /**
     * 一篇书摘只有一个写的人：开着（哪个标签都算）就由那个编辑器合并、存盘（和剪进文档同一条路，正在打的字不丢、不出冲突副本），
     * 主进程不碰文件；界面说没开着（closed）、窗口没了，才由主进程写。
     * 以前等 5 秒没回话主进程就自己写：机器忙时界面还没处理到，主进程先把划线写进文件（插在用户正在写的那段前面），
     * 编辑器接着存打的字时和它撞在相邻几行，三方合并留了编辑器那版，划线进了冲突副本、书摘里没了（weread-sync:154 偶发）。
     * 开着却 mergeWait 还没回话、或者界面合不了：这次不同步（不写），抛错，下次划线、「现在同步」再来
     */
    function askEditor(path: string, input: BookSync, title: string): Promise<EditorMerge | 'closed'> {
      const id = ++askSeq
      return new Promise((resolve, reject) => {
        const finish = (r: EditorReply) => {
          clearTimeout(timer)
          clearInterval(alive)
          asking.delete(id)
          if (r === 'failed') reject(new Error(`《${title}》的书摘开着，编辑器这次没合并上，下次再同步`))
          else if (r === 'waited') reject(new Error(`《${title}》的书摘开着，编辑器 ${Math.round(mergeWait / 1000)} 秒没回话，这次没同步，下次再同步`))
          else resolve(r)
        }
        const timer = setTimeout(() => finish('waited'), mergeWait)
        // 窗口关了、界面进程没了：没有编辑器了，主进程写
        const alive = setInterval(() => host.appAlive() || finish('closed'), 500)
        asking.set(id, finish)
        if (!host.appAlive()) return finish('closed')
        host.emit('merge', { id, path, input, ...(mergeHold ? { hold: mergeHold } : {}) })
      })
    }
    host.handle('merged', (_ctx, arg) => {
      const a = (arg ?? {}) as { id?: unknown; handled?: unknown; open?: unknown; text?: unknown; written?: unknown; added?: unknown }
      const done = asking.get(Number(a.id))
      if (!done) return
      if (a.handled === true && typeof a.text === 'string' && Array.isArray(a.written) && Array.isArray(a.added))
        return done({ text: a.text, written: a.written.filter((x): x is string => typeof x === 'string'), added: a.added as Mark[] })
      done(a.open === false ? 'closed' : 'failed')
    })

    let writing: Promise<unknown> = Promise.resolve()
    /**
     * 同步一本书进它的书摘（CN-130）：只往里加新划线、新想法（mergeBook），用户写的不动；内容没变不写不提交。
     * 开着的书摘只交给编辑器合并（askEditor），没开着才在这里写；用户在这篇里还没提交的字先单独提交，同步的提交里只有同步加的。
     * 有新加的划线就告诉界面（提示「已同步到《书名》· 章节」）
     */
    function writeBook(book: BookInfo, marks: Mark[], url: string, why: string): Promise<boolean> {
      const run = async () => {
        if (!files.isOpen() || !host.settings().sync) return false
        const thoughts = parseReviews(await api('/web/review/list', { bookId: book.bookId, listType: '11', mine: '1', synckey: '0' }).catch((e) => (e instanceof NotLoggedIn ? Promise.reject(e) : { reviews: [] })))
        const found = await findBook(book)
        let path = found.path
        const input: BookSync = { book, marks, thoughts, url, written: saved.written[book.bookId] ?? [], now: Date.now() }
        if (found.text !== null) {
          await files.commitPending([path])
        }
        const viaEditor = found.text === null ? 'closed' : await askEditor(path, input, book.title)
        let r: EditorMerge
        let changed: boolean
        if (viaEditor !== 'closed') {
          r = viaEditor
          changed = r.text !== found.text
        } else {
          r = mergeBook(found.text, input)
          changed = r.text !== found.text
          // 新书：「阅读」里新建（同名的已经有了、又不是这本书的书摘，加「 2」）
          if (found.text === null) path = await files.create(WEREAD_FOLDER, path.slice(WEREAD_FOLDER.length + 1, -3), r.text)
          else if (changed) {
            const w = await files.write(path, r.text, found.text)
            // 读和写之间文件又变了：照新的再合一次
            if (!w.ok) {
              r = mergeBook(w.diskText, input)
              changed = r.text !== w.diskText
              if (changed && !(await files.write(path, r.text, w.diskText)).ok) throw new Error(`《${book.title}》的书摘正被改着，这次没同步上，下次再同步`)
            }
          }
          // 说没开着以后刚好又打开了（或者界面进程重来过）：那个编辑器照外部改动合进来，不留旧字
          if (changed) files.noteChanged(path, r.text)
        }
        saved.written[book.bookId] = r.written
        saved.files[book.bookId] = path
        saved.at[book.bookId] = Date.now()
        save()
        host.emit('book', { bookId: book.bookId })
        if (!changed) return false
        await files.commit([path], `微信读书：同步《${book.title.slice(0, 40)}》${marks.length} 条划线`)
        files.filesChanged()
        saved.lastSync = Date.now()
        save()
        host.emit('status', status())
        if (r.added.length) host.emit('synced', { path, bookId: book.bookId, title: book.title, added: r.added.map((m) => ({ text: m.text, chapter: m.chapter })), why })
        return true
      }
      const p = writing.then(run, run)
      writing = p.catch(() => undefined)
      return p
    }

    /**
     * 这本书现在的划线：没见过的交给界面插进左边文档。打开书那一次（why = open）只记下来，不插；
     * 打开那次没取成时不记「见过的」，下一次划线时 2 分钟内新建的当成新的（marksToInsert）。
     * 划线触发的（不是打开书）没成：右下角说原因。
     */
    async function check(wcId: number, why: string) {
      const page = pages.get(wcId)
      if (!page) return
      try {
        const { marks, book } = await fetchBook(page.bookId)
        // 划线接口没带书名、网页报的又不可靠时，问一次书的信息
        const meta = book?.title || page.title ? null : ((await api('/web/book/info', { bookId: page.bookId }).catch(() => null)) as { title?: unknown; author?: unknown } | null)
        const info: BookInfo = {
          bookId: page.bookId,
          title: book?.title || page.title || (typeof meta?.title === 'string' ? meta.title.slice(0, 200) : '') || page.bookId,
          author: book?.author || page.author || (typeof meta?.author === 'string' ? meta.author.slice(0, 100) : ''),
        }
        // 记下接口给的书名、作者：网页没报（真网站上阅读页报的常是别的书，按地址认书时书名是空的）时小窗「这本书」写书名不写编号
        named.set(page.bookId, { title: info.title, author: info.author })
        const seenList = saved.seen[page.bookId]
        const fresh = marksToInsert(marks, seenList, why, Math.floor(Date.now() / 1000))
        saved.seen[page.bookId] = marks.map((m) => m.id)
        saved.state = 'ok'
        delete saved.error
        save()
        host.emit('book', { wcId })
        // 插不插进中间的文档由界面看（中间开的是不是普通文档、设置里开没开）；插不了的等同步完说「已同步到《书名》· 章节」
        if (fresh.length) host.emit('highlight', { book: info, url: page.url, marks: fresh, why, insert: host.settings().insert, sync: host.settings().sync })
        if (fresh.length || !seenList) void writeBook(info, marks, page.url, why).catch(failed)
      } catch (e) {
        failed(e)
        if (why !== 'open') host.emit('problem', { kind: e instanceof NotLoggedIn ? 'login' : 'error', message: (e as Error).message })
      }
    }

    /** 阅读页上读不到书的编号（微信读书改版了）：划线时说一声 */
    const unknown = new Set<number>()

    // 阅读页「划线」的请求：划完马上去取
    host.intercept.onResponse((t) => {
      if (!/\/web\/book\/addBookmark|\/web\/review\/add/.test(t.url)) return
      if (pages.has(t.wc.id)) void check(t.wc.id, 'tap')
      else if (unknown.has(t.wc.id)) host.emit('problem', { kind: 'book' })
    })

    // ------------------------------------------------------------ 网页里调的

    host.handle(
      'page',
      async ({ sender }, arg) => {
        const a = (arg ?? {}) as Partial<PageBook>
        const url = sender.getURL()
        // 书的编号先从阅读页的地址拆（真网站上 __INITIAL_STATE__ 里的编号会是别的书），拆不出再用网页报的
        const fromUrl = bookIdOfReader(url, md5)
        const reported = typeof a.bookId === 'string' && /^\w{1,40}$/.test(a.bookId) ? a.bookId : null
        const bookId = fromUrl ?? reported
        if (!isReader(url) || !bookId) {
          if (pages.delete(sender.id)) host.emit('book', { wcId: sender.id })
          // 阅读页却读不到书的编号：记下来，划线时好告诉用户
          if (isReader(url) && !unknown.has(sender.id)) {
            unknown.add(sender.id)
            sender.once('destroyed', () => unknown.delete(sender.id))
            void host.intercept.attach(sender as WebContents)
          }
          return
        }
        unknown.delete(sender.id)
        const was = pages.get(sender.id)
        // 网页报的书名、作者是它那本的：和地址上的不是同一本就不用
        const sameBook = bookId === reported
        pages.set(sender.id, {
          bookId,
          title: sameBook ? String(a.title ?? '').slice(0, 200) : '',
          author: sameBook ? String(a.author ?? '').slice(0, 100) : '',
          chapter: sameBook ? String(a.chapter ?? '').slice(0, 200) : '',
          url,
        })
        host.emit('book', { wcId: sender.id })
        if (was?.bookId === bookId) return
        sender.once('destroyed', () => pages.delete(sender.id))
        void host.intercept.attach(sender as WebContents)
        await check(sender.id, 'open')
      },
      { page: true },
    )
    // 网页里松开鼠标（可能刚划完一段）：过一会儿去看有没有新的
    host.handle('check', ({ sender }) => check(sender.id, 'mouseup'), { page: true })

    // ------------------------------------------------------------ 界面调的

    host.handle('status', async () => (await readLogin(), status()))

    /**
     * 小窗里「这本书」：这个网页在读哪本书（不是阅读页是 null）、见过几条划线、书摘在哪（还没有是 null）、上次同步完的时间。
     * 网页换了书、同步完一本，主进程发 'book' 让小窗重问
     */
    const bookOf = async (wcId: number): Promise<WereadPageBook | null> => {
      const p = pages.get(wcId)
      if (!p) return null
      const path = saved.files[p.bookId] ?? bookFile(p.title)
      const has = files.isOpen() ? await files.read(path).then(() => true, () => false) : false
      const n = named.get(p.bookId)
      return { bookId: p.bookId, title: p.title || n?.title || p.bookId, author: p.author || n?.author || '', chapter: p.chapter, marks: saved.seen[p.bookId]?.length ?? 0, path: has ? path : null, at: saved.at[p.bookId] ?? 0 }
    }
    host.handle('book', (_ctx, arg) => bookOf(Number((arg as { wcId?: unknown } | undefined)?.wcId)))

    /** 小窗「同步这本书」：取这本书现在的划线和想法，合并进书摘（没变不写），回这本书的新样子；没成抛错（小窗底栏说原因） */
    host.handle('syncBook', async (_ctx, arg) => {
      const wcId = Number((arg as { wcId?: unknown } | undefined)?.wcId)
      const page = pages.get(wcId)
      if (!page) throw new Error('这一页不是微信读书的书')
      if (!host.settings().sync) throw new Error(`「同步到${WEREAD_FOLDER}」已关闭`)
      syncing = true
      host.emit('status', status())
      try {
        const { marks, book } = await fetchBook(page.bookId)
        const info: BookInfo = { bookId: page.bookId, title: book?.title || page.title || page.bookId, author: book?.author || page.author }
        saved.seen[page.bookId] = marks.map((m) => m.id)
        await writeBook(info, marks, page.url, 'sync')
        saved.state = 'ok'
        delete saved.error
        save()
      } catch (e) {
        failed(e)
        throw e
      } finally {
        syncing = false
        host.emit('status', status())
      }
      return bookOf(wcId)
    })

    // 只给测试实例：把这本书「见过的」里最新的一条忘掉，下一次检查就当它是新划的、插进左边文档。
    // 真账号验证（e2e/real-weread.spec.ts）靠它走一遍插入，不用在用户的微信读书里新划线
    if (process.env.CN_E2E === '1')
      host.handle('forgetNewest', async (_ctx, arg) => {
        const bookId = String((arg as { bookId?: unknown } | undefined)?.bookId ?? '')
        const { marks } = await fetchBook(bookId)
        const newest = [...marks].sort((a, b) => b.created - a.created)[0]
        if (!newest || !saved.seen[bookId]) return null
        saved.seen[bookId] = saved.seen[bookId]!.filter((id) => id !== newest.id)
        return { text: newest.text }
      })

    // 给 AI 加一个工具：问「我在微信读书读了哪些书、划了多少」时，AI 看这里同步进库的书摘在哪（只读，不联网）
    host.aiTools.add({
      name: 'weread_books',
      description: '列出微信读书同步进库的书摘：书名、书摘在库里的路径、见过几条划线、上次同步的时间。用户问读过哪些书、某本书的划线在哪时先调它，再用 notes 工具读那一篇。',
      inputSchema: { type: 'object', properties: {}, additionalProperties: false },
      label: () => '看微信读书同步了哪些书',
      async run() {
        const ids = Object.keys(saved.files)
        if (!ids.length) return '还没有同步进库的微信读书书摘。'
        // 不翻：回给 AI 的工具结果
        return ids
          .map((id) => {
            const path = saved.files[id]!
            const at = saved.at[id] ? new Date(saved.at[id]!).toISOString().slice(0, 16).replace('T', ' ') : '未知'
            return `《${path.split('/').pop()!.replace(/\.md$/, '')}》 ${path} · ${saved.seen[id]?.length ?? 0} 条划线 · 上次同步 ${at}`
          })
          .join('\n')
      },
    })

    /** 现在同步：有笔记的书里，上次同步以后动过的一本本写进素材 */
    host.handle('syncAll', async () => {
      if (syncing) return status()
      syncing = true
      host.emit('status', status())
      try {
        const books = parseNotebooks(await api('/api/user/notebook', {}))
        let marks = 0
        for (const b of books) {
          marks += b.marks
          if (saved.synced[b.bookId] === b.updated && saved.seen[b.bookId]) continue
          const list = await fetchBook(b.bookId)
          saved.seen[b.bookId] = list.marks.map((m) => m.id)
          await writeBook({ bookId: b.bookId, title: list.book?.title || b.title, author: list.book?.author || b.author }, list.marks, `${wereadOrigin()}/web/bookDetail/${b.bookId}`, 'sync')
          saved.synced[b.bookId] = b.updated
        }
        saved.books = books.length
        saved.marks = marks
        saved.lastSync = Date.now()
        saved.state = 'ok'
        delete saved.error
        save()
      } catch (e) {
        failed(e)
      } finally {
        syncing = false
        host.emit('status', status())
      }
      return status()
    })
  },
})
