/**
 * 官方「画布笔记」Chrome 扩展程序和软件之间说的话（task-katl3，设计页「学习流程」第 10 节「画布笔记官方 Chrome 插件」）。
 * 扩展程序装在用户的 Chrome 里，往本机 127.0.0.1 上软件开的口发请求；软件只认这个扩展程序的来源（固定的编号）和配对拿到的令牌。
 * 这里只放双方都要的常量、类型和检查（纯函数，不碰 Electron，扩展程序那边也打包它）。
 */

/** 软件听的口（只听 127.0.0.1）：不用 8765（AnkiConnect），不和 ParaRead 的 27485 撞 */
export const CHROME_EXT_PORT = 27491

/**
 * 扩展程序的编号：manifest.json 里写死了公钥（key），「加载已解压的扩展程序」从哪个文件夹装都是这一个编号；
 * 软件只认 Origin 是 chrome-extension://<这个编号> 的请求（别的网页、别的扩展程序发不进来）
 */
export const CHROME_EXT_ID = 'eaofdififedbgmjgeohjijcacdnaefil'
export const CHROME_EXT_ORIGIN = `chrome-extension://${CHROME_EXT_ID}`

/** 设置 › Chrome 扩展程序的三种状态：没敲过门 / 敲过门没配对 / 配好了 */
export type ChromeExtState = 'none' | 'knocked' | 'paired'

export interface ChromeExtView {
  state: ChromeExtState
  /** 扩展程序文件夹（软件自己的数据目录里，「在 Finder 中显示」那一个） */
  dir: string
  port: number
  /** 口没开起来的原因（被别的程序占着） */
  error: string
  /** 扩展程序上次来的时间（毫秒） */
  lastSeen: number | null
  /** 扩展程序的版本（上次来时报的） */
  version: string | null
}

export interface CnChromeExtApi {
  get(): Promise<ChromeExtView>
  /** 「在 Finder 中显示」扩展程序文件夹（先拷好） */
  reveal(): Promise<void>
  /** chrome://extensions 拷贝到剪贴板（Chrome 不让别的应用打开 chrome:// 网址） */
  copyUrl(): Promise<void>
  /** 取消配对：令牌作废 */
  unpair(): Promise<ChromeExtView>
  onChanged(f: (v: ChromeExtView) => void): () => void
}

/** 剪藏去哪：不给是照内置剪藏（配了对进配对的那篇，没配对在收件箱新建一篇）；note 是库里一篇（笔记或白板）；dir 是在那个文件夹新建一篇 */
export type ChromeDest = { note: string } | { dir: string } | null

/** 网页上选中的一段（webview-md.ts 的 rangeToMd、webview-head.ts 的 headAbove 算的，和右栏网页 ⌘S 剪的一样） */
export interface ChromeSel {
  text: string
  md?: string
  head?: string
}

/** 扩展程序交来的一条（暂存队列里也是这样存的） */
export type ChromeItem =
  /** 整页剪藏：网页里 page-extract.ts 的 extract() 抽好的 */
  | { kind: 'page'; url: string; title: string; byline?: string; published?: string; markdown: string; dest: ChromeDest }
  /** 剪藏选中的内容 */
  | { kind: 'sel'; url: string; title: string; sel: ChromeSel; dest: ChromeDest }
  /** 划线：选中的一段 + 一句想法 */
  | { kind: 'line'; url: string; title: string; sel: ChromeSel; note?: string; dest: ChromeDest }
  /** 截图（可见区域、框选）：PNG 的 base64 */
  | { kind: 'shot'; url: string; title: string; png: string; dest: ChromeDest }
  /** 视频「记下这一刻」：第几秒、那一帧（JPEG 的 base64）、视频多长 */
  | { kind: 'moment'; url: string; title: string; t: number; jpeg: string; duration: number; dest: ChromeDest }

export type ChromeKind = ChromeItem['kind']

/** 一条最大多少（框选截图、整页正文都在里面）：32 MB */
export const CHROME_MAX_BODY = 32 * 1024 * 1024

const str = (v: unknown, max: number): v is string => typeof v === 'string' && v.length <= max
const httpUrl = (v: unknown): v is string => str(v, 8000) && /^https?:\/\/\S+$/i.test(v)
const b64 = (v: unknown): v is string => typeof v === 'string' && v.length > 0 && v.length <= CHROME_MAX_BODY && /^[A-Za-z0-9+/]+=*$/.test(v)
const relMd = (v: unknown): v is string => str(v, 1000) && /\.md$/i.test(v) && !v.startsWith('/') && !v.split('/').includes('..')
const relDir = (v: unknown): v is string => str(v, 1000) && !v.startsWith('/') && !v.split('/').includes('..')

function destOf(raw: unknown): ChromeDest {
  if (raw === null || raw === undefined) return null
  const d = raw as { note?: unknown; dir?: unknown }
  if (relMd(d.note)) return { note: d.note }
  if (relDir(d.dir)) return { dir: d.dir }
  throw new Error('去处不对')
}

function selOf(raw: unknown): ChromeSel {
  const s = (raw ?? {}) as Partial<ChromeSel>
  if (!str(s.text, 40_000) || !s.text.trim()) throw new Error('选中的内容是空的')
  return { text: s.text, ...(str(s.md, 80_000) && s.md.trim() ? { md: s.md } : {}), ...(str(s.head, 300) && s.head.trim() ? { head: s.head } : {}) }
}

/** 扩展程序交来的一条：一样一样查过（网页能改网页脚本读到的东西，软件不信它） */
export function checkItem(raw: unknown): ChromeItem {
  const o = (raw ?? {}) as Record<string, unknown>
  if (!httpUrl(o.url)) throw new Error('只收 http(s) 网页')
  const url = o.url
  const title = str(o.title, 1000) ? o.title.trim().slice(0, 300) : ''
  const dest = destOf(o.dest)
  switch (o.kind) {
    case 'page': {
      if (!str(o.markdown, 8_000_000)) throw new Error('网页正文不对')
      return {
        kind: 'page',
        url,
        title,
        markdown: o.markdown,
        ...(str(o.byline, 300) && o.byline.trim() ? { byline: o.byline } : {}),
        ...(str(o.published, 40) && o.published.trim() ? { published: o.published } : {}),
        dest,
      }
    }
    case 'sel':
      return { kind: 'sel', url, title, sel: selOf(o.sel), dest }
    case 'line':
      return { kind: 'line', url, title, sel: selOf(o.sel), ...(str(o.note, 4000) && o.note.trim() ? { note: o.note.trim() } : {}), dest }
    case 'shot':
      if (!b64(o.png)) throw new Error('截图不对')
      return { kind: 'shot', url, title, png: o.png, dest }
    case 'moment': {
      const t = o.t
      const duration = typeof o.duration === 'number' && Number.isFinite(o.duration) && o.duration >= 0 ? o.duration : 0
      if (typeof t !== 'number' || !Number.isFinite(t) || t < 0) throw new Error('时间不对')
      if (!b64(o.jpeg)) throw new Error('画面不对')
      return { kind: 'moment', url, title, t, jpeg: o.jpeg, duration, dest }
    }
  }
  throw new Error('不认识的类型')
}

/** 划线那一块：剪下的一段（clipMarkdown）下面空一行写想法 */
export const lineMd = (clip: string, note?: string) => (note?.trim() ? `${clip}\n\n${note.trim()}` : clip)

/** 这一页对应的笔记（「这页记过没有」）：库里的路径和名字；marks 是网页上要标出的那几段（webview-marks.ts 认的样子），id 是序号 */
export interface ChromePageInfo {
  notes: { path: string; title: string }[]
  marks: { id: string; quote: string; text: string; img?: true }[]
}

/** 小窗「保存到」能选的：配对的那篇、收件箱、文件夹、白板；clip 是剪藏设置里抽正文的选项 */
export interface ChromeDests {
  paired: string | null
  inbox: string
  folders: string[]
  boards: string[]
  clip: { math: boolean; code: boolean; whole: boolean }
}
