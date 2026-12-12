/**
 * 剪藏（内置插件，task-m73jf，设计页「网页栏自己的插件」剪藏一节做法 1「小窗」）：网页栏彩色那一排一颗绿色剪刀，点开小窗，
 * 先看清剪进哪篇、剪什么，再按大按钮。剪进哪篇就是这个网站配对的那篇（笔记属性 read-along，一处都没新存）。
 * 这里只放纯函数和类型：设置、新建那篇的名字和开头（主进程写、设置页「笔记开头和来源」画预览，同一份）。
 */
import type { PluginManifest } from '../plugins'

export const CLIP: PluginManifest = {
  id: 'clip',
  name: '剪藏',
  description: '将右栏网页剪藏到这个网站配对的笔记：正文、选中的内容、截图、链接；视频页可剪藏字幕全文。',
  permissions: ['notes:read', 'notes:write', 'net', 'page'],
}

/** 剪什么：正文、选中的内容、截图、链接；视频页上是链接、字幕全文、截图 */
export type ClipMode = 'text' | 'sel' | 'shot' | 'link' | 'subs'
export const PAGE_MODES: readonly ClipMode[] = ['text', 'sel', 'shot', 'link']
export const VIDEO_MODES: readonly ClipMode[] = ['link', 'subs', 'shot']

/** 截哪一块：可见区域、整页、框选 */
export type ShotRange = 'visible' | 'full' | 'box'

/** 新建那篇写哪些属性（默认勾来源、剪藏时间） */
export interface ClipProps {
  source: boolean
  author: boolean
  published: boolean
  clipped: boolean
  tags: boolean
  summary: boolean
}

/** 新建那篇的名字 */
export type NameTpl = 'title' | 'title-date' | 'date-title'

export interface ClipSettings {
  /** 点网页栏上的图标：打开剪藏窗口（默认）/ 直接剪藏这一页 */
  click: 'popup' | 'page'
  /** 小窗打开时选着哪种：上次用的（默认）/ 固定一种 */
  defMode: 'last' | 'text' | 'sel' | 'shot' | 'link'
  /** 上次用的那种（文章页、视频页各记一个） */
  lastMode: ClipMode
  lastVideoMode: ClipMode
  /** 配过对的网站剪正文：另建一篇 + 那篇末尾加链接（默认）/ 接在那篇末尾 */
  paired: 'new' | 'append'
  /** 没配过对的网站：先问（默认）/ 放进收件箱 */
  unpaired: 'ask' | 'inbox'
  /** 收件箱：没选笔记时放进的文件夹（空是默认的收件箱） */
  inbox: string
  /** 正文里网上的图存进附件 */
  images: boolean
  /** 正文、链接上面写一句 AI 摘要 */
  ai: boolean
  /** 照库里已有的标签挑几个写进属性 tags */
  tags: boolean
  /** 高亮模式：网页上选一段直接剪进配对那篇，那段铺黄 */
  hl: boolean
  /** 新配对的范围：整个网站（默认）/ 只这一页 */
  scope: 'site' | 'page'
  /** 打开配对的笔记时，网页跟着打开到上次读到的那段 */
  follow: boolean
  /** 网页标签上的配对记号 */
  mark: boolean
  /** 取正文：去掉导航、广告、评论（article）/ 整页 */
  extract: 'article' | 'page'
  /** 公式写成 TeX */
  math: boolean
  /** 代码块带语言 */
  code: boolean
  name: NameTpl
  props: ClipProps
  /** 截图默认截哪一块 */
  shot: ShotRange
  /** 截图存成 PNG / JPEG */
  shotFormat: 'png' | 'jpeg'
  /** 视频页的链接写成视频卡（带封面）/ 一行链接 */
  videoCard: boolean
  /** 按网站：这个网站默认剪什么（网站根 → 剪什么） */
  sites: Record<string, ClipMode>
}

/**
 * 默认勾来源、剪藏时间（设计页默认还勾着作者、发布日期；那两项默认关：整页剪藏写出来的字要和画布订阅「存进画布笔记」、
 * iPhone / iPad 分享扩展一字不差，packages/feeds/test/clip-parity.test.ts、apps/apple/test/clip-fixtures.test.ts 查）
 */
export const DEFAULT_PROPS: ClipProps = { source: true, author: false, published: false, clipped: true, tags: false, summary: false }

export const DEFAULT_CLIP: ClipSettings = {
  click: 'popup',
  defMode: 'last',
  lastMode: 'text',
  lastVideoMode: 'link',
  paired: 'new',
  unpaired: 'ask',
  inbox: '',
  images: true,
  ai: false,
  tags: false,
  hl: false,
  scope: 'site',
  follow: true,
  mark: true,
  extract: 'article',
  math: true,
  code: true,
  name: 'title',
  props: DEFAULT_PROPS,
  shot: 'visible',
  shotFormat: 'png',
  videoCard: true,
  sites: {},
}

const MODES: readonly ClipMode[] = ['text', 'sel', 'shot', 'link', 'subs']
const isMode = (v: unknown): v is ClipMode => typeof v === 'string' && (MODES as readonly string[]).includes(v)
const one = <T extends string>(v: unknown, ok: readonly T[], d: T): T => (typeof v === 'string' && (ok as readonly string[]).includes(v) ? (v as T) : d)
const bool = (v: unknown, d: boolean) => (typeof v === 'boolean' ? v : d)

/** 读出来的设置可能是旧的或手改坏的：一项一项检查，不对的用默认值 */
export function normalizeClip(raw: unknown): ClipSettings {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  const d = DEFAULT_CLIP
  const p = (r.props && typeof r.props === 'object' ? r.props : {}) as Record<string, unknown>
  const sites: Record<string, ClipMode> = {}
  if (r.sites && typeof r.sites === 'object')
    for (const [k, v] of Object.entries(r.sites as Record<string, unknown>)) if (/^https?:\/\/[^\s/]+\/?$/.test(k) && isMode(v)) sites[k.replace(/\/$/, '')] = v
  return {
    click: one(r.click, ['popup', 'page'], d.click),
    defMode: one(r.defMode, ['last', 'text', 'sel', 'shot', 'link'], d.defMode),
    lastMode: isMode(r.lastMode) && r.lastMode !== 'subs' ? r.lastMode : d.lastMode,
    lastVideoMode: one(r.lastVideoMode, VIDEO_MODES, d.lastVideoMode),
    paired: one(r.paired, ['new', 'append'], d.paired),
    unpaired: one(r.unpaired, ['ask', 'inbox'], d.unpaired),
    inbox: typeof r.inbox === 'string' && !r.inbox.includes('..') ? r.inbox : d.inbox,
    images: bool(r.images, d.images),
    ai: bool(r.ai, d.ai),
    tags: bool(r.tags, d.tags),
    hl: bool(r.hl, d.hl),
    scope: one(r.scope, ['site', 'page'], d.scope),
    follow: bool(r.follow, d.follow),
    mark: bool(r.mark, d.mark),
    extract: one(r.extract, ['article', 'page'], d.extract),
    math: bool(r.math, d.math),
    code: bool(r.code, d.code),
    name: one(r.name, ['title', 'title-date', 'date-title'], d.name),
    props: {
      source: bool(p.source, d.props.source),
      author: bool(p.author, d.props.author),
      published: bool(p.published, d.props.published),
      clipped: bool(p.clipped, d.props.clipped),
      tags: bool(p.tags, d.props.tags),
      summary: bool(p.summary, d.props.summary),
    },
    shot: one(r.shot, ['visible', 'full', 'box'], d.shot),
    shotFormat: one(r.shotFormat, ['png', 'jpeg'], d.shotFormat),
    videoCard: bool(r.videoCard, d.videoCard),
    sites,
  }
}

/** 网站根（按网站记默认剪什么用的键）：https://deeplearn.example */
export function siteRoot(url: string): string {
  try {
    const u = new URL(url)
    return /^https?:$/.test(u.protocol) ? u.origin : ''
  } catch {
    return ''
  }
}

/**
 * 小窗打开时选着哪种：这个网站在「按网站」里定了的 → 设置里固定的一种 → 上次用的；视频页只在链接、字幕全文、截图里挑。
 * sel：网页上选着字（「选中的内容」能点）；没选着字时落到正文
 */
export function startMode(s: ClipSettings, url: string, video: boolean, sel: boolean): ClipMode {
  const ok = video ? VIDEO_MODES : PAGE_MODES
  const site = s.sites[siteRoot(url)]
  const want = site && ok.includes(site) ? site : s.defMode !== 'last' && ok.includes(s.defMode) ? s.defMode : video ? s.lastVideoMode : s.lastMode
  const m = ok.includes(want) ? want : ok[0]!
  return m === 'sel' && !sel ? 'text' : m
}

/** 2026-12-11 这样的日期 */
export const ymd = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
/** 2026-12-11 14:32 */
export const ymdhm = (d: Date) => `${ymd(d)} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`

/** 新建那篇叫什么：网页标题 / 标题 · 日期 / 日期 标题（文件名里不能有的字由建文件那一步换掉） */
export function clipName(tpl: NameTpl, title: string, now: Date): string {
  const t = title.trim()
  if (tpl === 'title-date') return `${t} · ${ymd(now)}`
  if (tpl === 'date-title') return `${ymd(now)} ${t}`
  return t
}

/**
 * 整页剪藏去哪、怎么写（界面定好交给主进程 web:clip-page）：folder 整页那篇建在哪（'' 是库最外层）、name 叫什么（不给照 nameTpl 写网页标题）；
 * link 配对的那篇（末尾加一行链接到整页那篇）；pair 整页那篇自己和网站配对时写的 read-along；append 接在配对那篇末尾、不另建；
 * images 网上的图存进附件（默认存）、summary 标题下写一句 AI 摘要、tags 照库里已有的标签挑几个、props 属性写哪些
 */
export type PageDest = { folder: string; name?: string; link?: string; pair?: string; append?: string; images?: boolean; summary?: boolean; tags?: boolean; props?: ClipProps; nameTpl?: NameTpl }

/** 剪下来的一页（网页预加载抽的） */
export interface ClipPage {
  url: string
  title: string
  byline?: string
  published?: string
  markdown: string
}

/** 新建那篇写的东西：属性勾了哪些、AI 摘要、标签 */
export interface ClipHead {
  props: ClipProps
  /** 剪藏时间（2026-12-11 14:32） */
  stamp: string
  summary?: string
  tags?: string[]
}

/** 写在属性里的一个值：有冒号、引号、# 开头的加引号 */
const yamlVal = (v: string) => (/^[\w一-鿿][^:#"'\n]*$/u.test(v) && !/:\s/.test(v) ? v : JSON.stringify(v))

/**
 * 整页剪藏那篇：属性（照勾的：剪藏时间 created、来源 source、作者 author、发布日期 published、标签 tags、摘要 summary）+ 一级标题 +
 * AI 摘要（开着时，标题下面一句）+ 来源行 + 正文。主进程写文件、设置页「笔记开头和来源」画预览都用这一份
 */
export function clipPageText(page: ClipPage, head: ClipHead, mdUrl: (u: string) => string): string {
  const title = page.title.trim() || page.url
  const safeTitle = title.replace(/[[\]]/g, '')
  let body = page.markdown.replace(/\r\n?/g, '\n').replace(/\n{3,}/g, '\n\n').trim()
  // 正文开头常是文章自己的标题（和上面的一级标题重复）：去掉
  const first = /^#{1,6}\s+(.+)\n*/.exec(body)
  if (first && title.includes(first[1]!.trim())) body = body.slice(first[0].length)
  const p = head.props
  const fm: string[] = []
  // 剪藏时间写 created（软件别处按它认这篇哪天建的）
  if (p.clipped) fm.push(`created: ${head.stamp}`)
  if (p.source) fm.push(`source: ${page.url}`)
  if (p.author && page.byline?.trim()) fm.push(`author: ${yamlVal(page.byline.trim())}`)
  if (p.published && page.published?.trim()) fm.push(`published: ${yamlVal(page.published.trim().slice(0, 10))}`)
  if (p.tags && head.tags?.length) fm.push('tags:', ...head.tags.map((x) => `  - ${yamlVal(x)}`))
  if (p.summary && head.summary) fm.push(`summary: ${yamlVal(head.summary)}`)
  const by = page.byline ? ` · ${page.byline.trim()}` : ''
  const sum = head.summary ? `> ${head.summary.replace(/\n+/g, ' ').trim()}\n\n` : ''
  return `${fm.length ? `---\n${fm.join('\n')}\n---\n` : ''}# ${title}\n\n${sum}—— [${safeTitle}](${mdUrl(page.url)})${by}\n\n${body}\n`
}

/** AI 摘要问的话（不翻：给 AI 的提示词） */
export const SUMMARY_SYSTEM = '你给网页写一句话摘要：只写一句中文，不超过 60 个字，不加引号和前缀。'
export const summaryPrompt = (title: string, text: string) => `命令：剪藏摘要\n标题：${title}\n正文：\n${text.slice(0, 12_000)}`

/** 自动添加标签问的话：只能从库里已有的标签里挑（不翻） */
export const TAGS_SYSTEM = '你从给的标签里挑出和这篇网页相关的，最多 3 个，一行一个，原样写；一个都不相关就什么都不写。'
export const tagsPrompt = (title: string, text: string, tags: readonly string[]) => `命令：剪藏标签\n标题：${title}\n能用的标签：${tags.join('、')}\n正文：\n${text.slice(0, 6000)}`

/** AI 挑回来的标签：只留库里已有的，最多 3 个 */
export function pickTags(out: string, tags: readonly string[]): string[] {
  const have = new Set(tags)
  return [...new Set(out.split(/[\n,，、]+/).map((x) => x.replace(/^[-*#\s]+/, '').trim()))].filter((x) => have.has(x)).slice(0, 3)
}

/** AI 写回来的摘要：一行、去掉引号和「摘要：」 */
export const cleanSummary = (s: string) =>
  s
    .replace(/^\s*(摘要|AI 摘要)[:：]\s*/, '')
    .replace(/^["「“]|["」”]$/g, '')
    .replace(/\s*\n+\s*/g, ' ')
    .trim()
    .slice(0, 200)
