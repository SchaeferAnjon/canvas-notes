/**
 * 读 Chrome 用户资料里的书签、历史和已装的插件。只读：数据库和插件都先拷一份出来再读，Chrome 那边一个字节不动。
 * flattenBookmarks、historyRowsToEntries 的写法来自用户自己在 Dispatch IDE 里的实现（patches/browser-import-chrome.patch，MIT）。
 */
import { readFileSync } from 'node:fs'
import { copyFile, cp, mkdtemp, readdir, readFile, rename, rm, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { defaultChromeRoot } from '@cn/web-session'
import { type Lang, uiLang } from '../../shared/i18n'

/** Chrome 的用户数据目录；测试时用 CN_CHROME_ROOT 指向一个假的 */
export const chromeRoot = () => process.env.CN_CHROME_ROOT ?? defaultChromeRoot()

export interface ChromeBookmark {
  title: string
  url: string
  /** 「书签栏 / 工作」 */
  folder: string
}

export interface ChromeHistoryRow {
  url: string
  title: string | null
  visit_count: number | bigint
  last_visit_time: number | bigint
}

export interface ChromeHistoryEntry {
  url: string
  title: string
  visits: number
  lastVisit: number
}

interface BookmarkNode {
  type?: string
  name?: string
  url?: string
  children?: BookmarkNode[]
}

/** Chrome 的根文件夹换成中文名（和中文 Chrome 里显示的一样） */
export const ROOT_NAMES: Record<string, string> = { bookmark_bar: '书签栏', other: '其他书签', synced: '移动设备书签' }

/** Bookmarks 文件里所有 http(s) 书签和它所在的文件夹，同一个网址只留一个，顺序和 Chrome 一样 */
export function flattenBookmarks(file: unknown): ChromeBookmark[] {
  const roots = (file as { roots?: Record<string, BookmarkNode> } | undefined)?.roots
  if (!roots || typeof roots !== 'object') return []
  const out: ChromeBookmark[] = []
  const seen = new Set<string>()
  const walk = (node: BookmarkNode, folder: string, depth: number) => {
    if (depth > 64 || !node || typeof node !== 'object') return
    if (node.type === 'url' && typeof node.url === 'string') {
      if (/^https?:\/\//i.test(node.url) && !seen.has(node.url)) {
        seen.add(node.url)
        out.push({ title: typeof node.name === 'string' && node.name ? node.name : node.url, url: node.url, folder })
      }
      return
    }
    if (!Array.isArray(node.children)) return
    for (const child of node.children) {
      const sub = child?.type === 'folder' ? `${folder} / ${String(child.name ?? '').replace(/\s*\/\s*/g, '／')}` : folder
      walk(child, sub, depth + 1)
    }
  }
  for (const key of ['bookmark_bar', 'other', 'synced']) {
    const root = roots[key]
    if (root) walk(root, ROOT_NAMES[key]!, 0)
  }
  return out
}

const EPOCH_OFFSET_S = 11644473600

export function historyRowsToEntries(rows: readonly ChromeHistoryRow[], max: number): ChromeHistoryEntry[] {
  const out: ChromeHistoryEntry[] = []
  const seen = new Set<string>()
  for (const row of rows) {
    if (out.length >= max) break
    if (typeof row.url !== 'string' || !/^https?:\/\//i.test(row.url) || seen.has(row.url)) continue
    seen.add(row.url)
    const t = BigInt(row.last_visit_time)
    out.push({
      url: row.url,
      title: row.title ?? '',
      visits: Number(row.visit_count) || 0,
      lastVisit: t > 0n ? Math.round((Number(t / 1000n) / 1000 - EPOCH_OFFSET_S) * 1000) : 0,
    })
  }
  return out
}

function profileDir(profileId: string): string {
  if (!/^[\w .-]+$/.test(profileId) || profileId.includes('..')) throw new Error('Chrome 用户名不对')
  return join(chromeRoot(), profileId)
}

export async function readChromeBookmarks(profileId: string): Promise<ChromeBookmark[]> {
  try {
    return flattenBookmarks(JSON.parse(await readFile(join(profileDir(profileId), 'Bookmarks'), 'utf8')))
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return []
    throw new Error('Chrome 的书签文件读不了')
  }
}

export const MAX_HISTORY = 5000

export async function readChromeHistory(profileId: string): Promise<ChromeHistoryEntry[]> {
  const db = join(profileDir(profileId), 'History')
  try {
    await stat(db)
  } catch {
    return []
  }
  // Chrome 开着时库是锁着的：拷一份出来读
  const work = await mkdtemp(join(tmpdir(), 'cn-chrome-history-'))
  try {
    const copy = join(work, 'History')
    await copyFile(db, copy)
    for (const suffix of ['-wal', '-journal']) await copyFile(db + suffix, copy + suffix).catch(() => undefined)
    const { DatabaseSync } = await import('node:sqlite')
    const sql = new DatabaseSync(copy, { readOnly: true })
    try {
      const stmt = sql.prepare(
        `SELECT url, title, visit_count, last_visit_time FROM urls WHERE hidden = 0 AND (url LIKE 'http://%' OR url LIKE 'https://%') ORDER BY last_visit_time DESC LIMIT ${MAX_HISTORY * 2}`,
      )
      stmt.setReadBigInts(true)
      return historyRowsToEntries(stmt.all() as unknown as ChromeHistoryRow[], MAX_HISTORY)
    } finally {
      sql.close()
    }
  } finally {
    await rm(work, { recursive: true, force: true })
  }
}

// ---------- 插件 ----------

export interface ChromeExtension {
  id: string
  version: string
  /** 解压好的插件文件夹（Chrome 那边的，只读） */
  dir: string
  manifest: Manifest
  name: string
  /** Chrome 里是关着的 */
  disabledInChrome: boolean
}

export interface Manifest {
  name?: string
  version?: string
  manifest_version?: number
  default_locale?: string
  permissions?: unknown[]
  optional_permissions?: unknown[]
  action?: unknown
  browser_action?: unknown
  page_action?: unknown
  theme?: unknown
  app?: unknown
  side_panel?: unknown
  chrome_url_overrides?: unknown
  [k: string]: unknown
}

/** 版本号按数字比：1.10 比 1.9 新 */
export function compareVersions(a: string, b: string): number {
  const pa = a.split(/[._]/).map((x) => Number(x) || 0)
  const pb = b.split(/[._]/).map((x) => Number(x) || 0)
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0)
    if (d) return d
  }
  return 0
}

/**
 * 插件名字常是 __MSG_appName__，要到 _locales 里查。照 Chrome：先界面语言（软件是中文就 zh_CN、zh，英文就 en_US、en），再插件的 default_locale，再英文。
 * 插件面板、网页栏那排按钮、拼图、右键菜单都用这一个名字（插件面板的 ExtensionInfo.name）。
 */
export async function localizedName(dir: string, manifest: Manifest, lang: Lang = uiLang()): Promise<string> {
  const raw = typeof manifest.name === 'string' ? manifest.name : ''
  const m = /^__MSG_(.+)__$/.exec(raw)
  if (!m) return raw
  for (const loc of localeOrder(manifest, lang)) {
    try {
      const hit = findMessage(JSON.parse(stripBom(await readFile(join(dir, '_locales', loc, 'messages.json'), 'utf8'))), m[1]!)
      if (hit) return hit
    } catch {
      // 这个语言没有，换下一个
    }
  }
  return raw
}

/** 先界面语言，再插件的 default_locale，再英文 */
const localeOrder = (manifest: Manifest, lang: Lang) => [...(lang === 'zh' ? ['zh_CN', 'zh'] : ['en_US', 'en']), manifest.default_locale, 'en', 'en_US'].filter((x): x is string => !!x)

const findMessage = (messages: unknown, key: string): string | null => {
  const hit = Object.entries((messages ?? {}) as Record<string, { message?: string }>).find(([k]) => k.toLowerCase() === key.toLowerCase())
  return hit?.[1]?.message ?? null
}

/** manifest 里别的字（命令的说明这类）是 __MSG_x__ 时：同 localizedName 的找法，同步读（插件加载着时用，文件都在本机） */
export function localizedMessageSync(dir: string, manifest: Manifest, raw: string, lang: Lang = uiLang()): string {
  const m = /^__MSG_(.+)__$/.exec(raw)
  if (!m) return raw
  for (const loc of localeOrder(manifest, lang)) {
    try {
      const hit = findMessage(JSON.parse(stripBom(readFileSync(join(dir, '_locales', loc, 'messages.json'), 'utf8'))), m[1]!)
      if (hit) return hit
    } catch {
      // 这个语言没有，换下一个
    }
  }
  return raw
}

const stripBom = (s: string) => (s.charCodeAt(0) === 0xfeff ? s.slice(1) : s)

export async function readManifest(dir: string): Promise<Manifest> {
  return JSON.parse(stripBom(await readFile(join(dir, 'manifest.json'), 'utf8'))) as Manifest
}

/** Chrome 某个用户装的插件：每个插件取最新的版本文件夹；主题和老式应用不算 */
export async function listChromeExtensions(profileId: string): Promise<ChromeExtension[]> {
  const base = join(profileDir(profileId), 'Extensions')
  let ids: string[]
  try {
    ids = await readdir(base)
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return []
    throw e
  }
  const disabled = await disabledInChrome(profileId)
  const out: ChromeExtension[] = []
  for (const id of ids) {
    if (!/^[a-p]{32}$/.test(id)) continue
    let versions: string[]
    try {
      versions = (await readdir(join(base, id))).filter((v) => !v.startsWith('.'))
    } catch {
      continue
    }
    const version = versions.sort(compareVersions).pop()
    if (!version) continue
    const dir = join(base, id, version)
    let manifest: Manifest
    try {
      manifest = await readManifest(dir)
    } catch {
      continue
    }
    if (manifest.theme || manifest.app) continue
    out.push({ id, version: String(manifest.version ?? version), dir, manifest, name: (await localizedName(dir, manifest)) || id, disabledInChrome: disabled.has(id) })
  }
  return out.sort((a, b) => a.name.localeCompare(b.name, 'zh'))
}

/** Preferences 里 state 为 0、或有 disable_reasons 的是在 Chrome 里关着的 */
async function disabledInChrome(profileId: string): Promise<Set<string>> {
  const out = new Set<string>()
  for (const f of ['Secure Preferences', 'Preferences']) {
    try {
      const prefs = JSON.parse(await readFile(join(profileDir(profileId), f), 'utf8')) as { extensions?: { settings?: Record<string, { state?: number; disable_reasons?: unknown }> } }
      for (const [id, s] of Object.entries(prefs.extensions?.settings ?? {})) {
        const reasons = s.disable_reasons
        if (s.state === 0 || (Array.isArray(reasons) ? reasons.length > 0 : typeof reasons === 'number' && reasons > 0)) out.add(id)
      }
    } catch {
      // 没有这个文件或读不懂：当作都开着
    }
  }
  return out
}

/** 把插件文件夹拷到 dest（先拷到旁边再换名，拷一半不会留下坏的） */
export async function copyExtension(src: string, dest: string): Promise<void> {
  const tmp = `${dest}.copying-${process.pid}`
  await rm(tmp, { recursive: true, force: true })
  await cp(src, tmp, { recursive: true, dereference: false, errorOnExist: false })
  await rm(dest, { recursive: true, force: true })
  await rename(tmp, dest)
}

/**
 * 插件在 Chrome 里存的东西（chrome.storage.local / sync、IndexedDB）拷进内置浏览器分区（storagePath，Electron 和 Chrome 放的位置、格式一样），
 * 从 Chrome 搬过来就像 Chrome 重开一次、插件本来就装着：设置、油猴的脚本、AdBlock 的允许名单都在，插件也不把自己当成刚装上。
 * 不拷的话插件看存储是空的：油猴开「已更新」页，PrintFriendly 开注册页（它们看的是自己存的版本号、AlreadyShownIntro，task-16jb3）。
 * 分区里已经有这个插件的存储（导入过、在软件里用过）就不动，再导入不把软件里改过的盖掉。Chrome 开着时拷的是那一刻的样子，LevelDB 下次打开时会把没写完的日志补上
 */
export async function copyExtensionStorage(profileId: string, id: string, storagePath: string): Promise<string[]> {
  const from = profileDir(profileId)
  const copied: string[] = []
  for (const rel of [join('Local Extension Settings', id), join('Sync Extension Settings', id), join('IndexedDB', `chrome-extension_${id}_0.indexeddb.leveldb`), join('IndexedDB', `chrome-extension_${id}_0.indexeddb.blob`)]) {
    const src = join(from, rel)
    const dest = join(storagePath, rel)
    try {
      await stat(dest)
      continue
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e
    }
    try {
      await stat(src)
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === 'ENOENT') continue
      throw e
    }
    // LOCK 是 Chrome 开着时占着的锁，不拷
    await cp(src, dest, { recursive: true, errorOnExist: false, filter: (f) => !f.endsWith('/LOCK') })
    copied.push(rel)
  }
  return copied
}

const icons = new Map<string, Promise<string | undefined>>()

/**
 * 插件的图标（manifest 的 icons，没有就用按钮的 default_icon），取 32 以上最小的那张，做成 data: 网址：
 * 还没导入（在 Chrome 的文件夹里）、或关着没加载（crx:// 取不到）的插件，在清单和插件面板里也画得出自己的图标
 */
export function iconDataUrl(dir: string, manifest: Manifest): Promise<string | undefined> {
  const key = `${dir}\u0000${String(manifest.version ?? '')}`
  let p = icons.get(key)
  if (!p) {
    p = (async () => {
      const act = (manifest.action ?? manifest.browser_action ?? manifest.page_action) as { default_icon?: unknown } | undefined
      const raw = manifest.icons ?? act?.default_icon
      const set: [number, string][] =
        typeof raw === 'string' ? [[16, raw]] : Object.entries((raw ?? {}) as Record<string, unknown>).flatMap(([k, v]) => (typeof v === 'string' && Number(k) > 0 ? [[Number(k), v] as [number, string]] : []))
      set.sort((a, b) => a[0] - b[0])
      const pick = set.find(([n]) => n >= 32) ?? set.at(-1)
      if (!pick) return undefined
      const rel = pick[1].replace(/^\//, '')
      const file = join(dir, rel)
      if (!file.startsWith(join(dir, '/'))) return undefined
      const type = /\.svg$/i.test(rel) ? 'image/svg+xml' : /\.jpe?g$/i.test(rel) ? 'image/jpeg' : /\.webp$/i.test(rel) ? 'image/webp' : 'image/png'
      try {
        return `data:${type};base64,${(await readFile(file)).toString('base64')}`
      } catch {
        return undefined
      }
    })()
    icons.set(key, p)
  }
  return p
}
