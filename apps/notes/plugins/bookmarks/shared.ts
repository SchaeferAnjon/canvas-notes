/** 书签管家插件：说明、标签和备注的整理、排序、搜索、存进库的那一篇（纯函数，主进程和界面都用） */
import { type Bookmark, normalizeTags } from '@cn/plugin-api'

/** 插件编号 */
export const ID = 'bookmarks'

/** 标签、备注怎么整理：和内置浏览器的书签库同一份（@cn/plugin-api 的 browser.ts） */
export { normalizeNote, normalizeTags } from '@cn/plugin-api'

/**
 * 整理书签页「AI 整理」能选的服务商：和 BookmarkKeeper 自己的那张表（resources/bookmarkkeeper/shared/api.js 的 PROVIDERS）同一份，
 * 设置整页「AI 整理」那一页用；test/bookmarks-plugin.test.ts 查两边对得上
 */
export const AI_PROVIDERS: { id: string; name: string; baseUrl: string; defaultModel: string; keyUrl: string }[] = [
  { id: 'zhipu', name: '智谱 GLM', baseUrl: 'https://open.bigmodel.cn/api/paas/v4', defaultModel: 'glm-5.3-flash', keyUrl: 'https://open.bigmodel.cn/usercenter/apikeys' },
  { id: 'zhipu-coding', name: '智谱 Coding Plan（订阅套餐）', baseUrl: 'https://open.bigmodel.cn/api/coding/paas/v4', defaultModel: 'glm-5.3', keyUrl: 'https://bigmodel.cn/claude-code' },
  { id: 'deepseek', name: 'DeepSeek', baseUrl: 'https://api.deepseek.com', defaultModel: 'deepseek-chat', keyUrl: 'https://platform.deepseek.com/api_keys' },
  { id: 'custom', name: '自定义（OpenAI 兼容）', baseUrl: '', defaultModel: '', keyUrl: '' },
]

/** BookmarkKeeper 存的 AI 设置（storage.local 的 aiConfig，它的整理书签页读这一份） */
export interface BkAiConfig {
  provider: string
  baseUrl: string
  model: string
  apiKey: string
}

/** 给设置整页看的 AI 设置：Key 只给最后 4 位 */
export interface BkAiInfo {
  provider: string
  baseUrl: string
  model: string
  keyTail: string | null
}

/** 没存过时的样子（同 api.js 的 DEFAULT_CONFIG） */
export function aiConfigOf(raw: unknown): BkAiConfig {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  const str = (v: unknown, d: string) => (typeof v === 'string' ? v : d)
  const z = AI_PROVIDERS[0]!
  return { provider: str(r.provider, z.id), baseUrl: str(r.baseUrl, z.baseUrl), model: str(r.model, z.defaultModel), apiKey: str(r.apiKey, '') }
}

/** 测试连接的结果 */
export type BkAiTest = { ok: true; ms: number; text: string } | { ok: false; error: string }

/** 弹窗里的一行：书签 + 上次访问（从历史里查） */
export interface BookmarkRow extends Bookmark {
  lastVisit: number
}

export type SortKey = 'added' | 'title' | 'visited'

export const SORTS: { id: SortKey; name: string }[] = [
  { id: 'added', name: '按添加时间' },
  { id: 'title', name: '按标题' },
  { id: 'visited', name: '按上次访问' },
]

/** 输入框里打的标签：逗号、顿号、空格分开 */
export const splitTags = (s: string): string[] => normalizeTags(s.split(/[,，、\s]+/))

/** 每个词都要出现在标题、网址、标签或备注里 */
export function matchBookmark(b: Bookmark, query: string): boolean {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean)
  if (!words.length) return true
  let url = b.url
  try {
    url = decodeURI(b.url)
  } catch {
    // 网址里有坏的 %xx：用原样
  }
  const hay = [b.title, url, ...(b.tags ?? []).map((t) => '#' + t), b.note ?? ''].join(' ').toLowerCase()
  return words.every((w) => hay.includes(w))
}

export function sortBookmarks(list: BookmarkRow[], key: SortKey): BookmarkRow[] {
  const out = [...list]
  if (key === 'title') out.sort((a, b) => a.title.localeCompare(b.title, 'zh'))
  else if (key === 'visited') out.sort((a, b) => b.lastVisit - a.lastVisit || b.addedMs - a.addedMs)
  else out.sort((a, b) => b.addedMs - a.addedMs)
  return out
}

/** 所有用过的标签，用得多的在前 */
export function allTags(list: Bookmark[]): string[] {
  const n = new Map<string, number>()
  for (const b of list) for (const t of b.tags ?? []) n.set(t, (n.get(t) ?? 0) + 1)
  return [...n].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'zh')).map(([t]) => t)
}

/** 存进库的那一篇：frontmatter（created、source、tags）+ 标题 + 来源行 + 备注 */
export function bookmarkNote(b: Bookmark, stamp: string, mdUrl: (u: string) => string): string {
  const title = b.title.trim() || b.url
  const tags = b.tags?.length ? `tags: [${b.tags.map((t) => JSON.stringify(t)).join(', ')}]\n` : ''
  const note = b.note?.trim() ? `\n${b.note.trim()}\n` : ''
  return `---\ncreated: ${stamp}\nsource: ${b.url}\n${tags}---\n# ${title}\n\n—— [${title.replace(/[\[\]]/g, '')}](${mdUrl(b.url)})\n${note}`
}

/** 几天前（书签管家里用） */
export function ago(ms: number, now = Date.now()): string {
  if (!ms) return ''
  const d = Math.floor((now - ms) / 86400_000)
  if (d <= 0) return '今天'
  if (d === 1) return '昨天'
  if (d < 30) return `${d} 天前`
  const t = new Date(ms)
  return `${t.getFullYear()}-${t.getMonth() + 1}-${t.getDate()}`
}
