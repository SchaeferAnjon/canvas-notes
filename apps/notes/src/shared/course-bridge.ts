/**
 * 课件桥（task-1n6dq 第二期 A 路，设计页「技能联动」第 4 节）：技能做的 HTML 课件在中间一栏打开时（沙箱 iframe，reading/HtmlTab.tsx），
 * 卡片上「问 AI」把问题连同课件路径、第几步、那一步的标题和内容送进右栏 AI；回答能记录到课件对应的那篇笔记、那一步对应的地方。
 * 能力照插件授权那一套（docs/plugins.md），只有三样：问 AI、记录到笔记（只限对应的那一篇）、读所在的文件夹。
 * 沙箱和外面之间只有三种消息（页面发：hi、ask、read），没写进能力的一律回 error（同插件「没写进清单就调的接口一律报错」）。
 * 页面那一半是 shared/bridge.js（技能模板里的 templates/bridge.js，存储为技能时开着「课件桥」就放进去）。
 * 纯函数，主进程、界面、测试都用；不依赖 Electron。
 */
import { t } from './i18n'

export type BridgeCap = 'ask' | 'note' | 'folder'
export const BRIDGE_CAPS: readonly BridgeCap[] = ['ask', 'note', 'folder']

/** 课件 <head> 里写着是哪个技能做的：<meta name="canvas-notes-skill" content="lab-courseware@3"> */
export const SKILL_META = 'canvas-notes-skill'
/** 不是技能做的 HTML，「允许 / 拒绝」记在库里这一份（库里的路径 → allow / deny），跟 Git 走 */
export const BRIDGE_FILE = '.canvas-notes/课件桥.json' // 不翻：库里的文件名

/** 这一份 HTML 能用哪几样、为什么：skill 技能做的（保存时开了课件桥）；allow / deny 问过；ask 还没问过（页顶那一条）；none 页面没要 */
export type BridgeWhy = 'skill' | 'allow' | 'deny' | 'ask'
export interface BridgeStatus {
  caps: BridgeCap[]
  why: BridgeWhy
  /** 对应的那篇笔记（<head> 里的「来源」认出来的，库里的路径）；认不出是 null */
  note: string | null
  /** 所在的文件夹（库里的路径，最外层是 ''） */
  folder: string
  /** 哪个技能做的（技能做的才有） */
  skill?: { slug: string; name: string; version: number }
}

/** 页面发来的三种 */
export type FromPage =
  | { cn: 'hi' }
  | { cn: 'ask'; q: string; n: number; title: string; card: string; text: string }
  | { cn: 'read'; id: number; name?: string }
  /** 认不出的（不是三种之一、字段不对）：回 error */
  | { cn: 'bad'; id?: number; what: string }

const str = (x: unknown, max: number) => typeof x === 'string' && x.length <= max

/** 读页面发来的一条；不是课件桥的（别的 postMessage，比如 cnNavReply）是 null */
export function pageMsg(d: unknown): FromPage | null {
  if (!d || typeof d !== 'object' || typeof (d as { cn?: unknown }).cn !== 'string') return null
  const m = d as Record<string, unknown>
  const id = typeof m.id === 'number' && Number.isInteger(m.id) ? m.id : undefined
  const bad = (): FromPage => ({ cn: 'bad', ...(id !== undefined ? { id } : {}), what: String(m.cn).slice(0, 40) })
  switch (m.cn) {
    case 'hi':
      return { cn: 'hi' }
    case 'ask':
      if (!str(m.q, 4000) || !(m.q as string).trim() || typeof m.n !== 'number' || !Number.isInteger(m.n) || m.n < 1 || m.n > 999) return bad()
      if (!str(m.title, 200) || !str(m.card, 100) || !/^[\w-]+$/.test(m.card as string) || !str(m.text, 8000)) return bad()
      return { cn: 'ask', q: (m.q as string).trim(), n: m.n, title: (m.title as string).trim(), card: m.card as string, text: (m.text as string).trim() }
    case 'read':
      if (id === undefined || (m.name !== undefined && (!str(m.name, 300) || !safeName(m.name as string)))) return bad()
      return { cn: 'read', id, ...(m.name !== undefined ? { name: m.name as string } : {}) }
    default:
      return bad()
  }
}

/** 这一条要哪一样能力（hi 不要） */
export function capOf(m: FromPage): BridgeCap | null {
  return m.cn === 'ask' ? 'ask' : m.cn === 'read' ? 'folder' : null
}

/** 读所在文件夹里的一个文件：相对那个文件夹，不许 ..、不许 . 开头（.git、.canvas-notes）、不许绝对路径 */
export function safeName(name: string): boolean {
  if (!name || name.startsWith('/') || name.includes('\\') || name.includes('\0')) return false
  return name.split('/').every((x) => x && x !== '..' && !x.startsWith('.'))
}

/** 「lab-courseware@3」→ 技能的正式名字和版本 */
export function skillTag(v: string | undefined): { slug: string; version: number } | null {
  const m = /^\s*([a-z0-9]+(?:-[a-z0-9]+)*)(?:@(\d+))?\s*$/.exec(v ?? '')
  return m ? { slug: m[1]!, version: Number(m[2] ?? 0) } : null
}

/** <head> 里的「来源」写的是哪篇：[[名字]]（存 AI 图的写法）、库里的路径；认不出是 null */
export function sourceName(v: string | undefined): { name: string } | { path: string } | null {
  const s = (v ?? '').trim()
  const wiki = /\[\[([^\]|#]+)(?:[#|][^\]]*)?\]\]/.exec(s)
  if (wiki) return { name: wiki[1]!.trim().replace(/\.md$/i, '') }
  if (/\.md$/i.test(s) && !s.startsWith('/') && !s.split('/').includes('..')) return { path: s }
  return null
}

/** 问的那句下面挂的来源（也是交给 AI 的那块引文的来源）：「线性回归实验课件 · 第 2 步「先猜再跑」」 */
export const stepSrc = (course: string, n: number, title: string) => (title ? t('{course} · 第 {n} 步「{title}」', { course, n, title }) : t('{course} · 第 {n} 步', { course, n }))

/**
 * 记在那一步对应的地方：笔记里标题写着这一步标题的那一节的末尾（下一个同级或更高一级的标题前面）；
 * 没有这样的一节是 null（接在末尾）
 */
export function placeUnder(text: string, title: string, md: string): string | null {
  const key = norm(title)
  if (!key) return null
  const lines = text.split('\n')
  let fence = false
  let at = -1
  let level = 0
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i]!
    if (/^\s*(```|~~~)/.test(l)) fence = !fence
    if (fence) continue
    const h = /^(#{1,6})\s+(.*)$/.exec(l)
    if (!h) continue
    if (at >= 0 && h[1]!.length <= level) {
      return join(lines.slice(0, i), md, lines.slice(i))
    }
    if (at < 0 && norm(h[2]!).includes(key)) {
      at = i
      level = h[1]!.length
    }
  }
  return at >= 0 ? join(lines, md, []) : null
}
const norm = (s: string) => s.replace(/[\s#*_`「」“”"'：:]/g, '').toLowerCase()
function join(before: string[], md: string, after: string[]): string {
  const b = before.join('\n').replace(/\s+$/, '')
  const a = after.join('\n')
  return `${b}\n\n${md.trim()}\n${a ? `\n${a}` : ''}`
}

// ---------------------------------------------------------------- 写进技能

/** SKILL.md 里「课件桥」那一节的标题（不翻：写进文件的格式，读的时候认它） */
export const BRIDGE_HEAD = '## 课件桥'

/**
 * 开着「课件桥」的技能，SKILL.md 末尾这一节：产出放哪（照 figHome）、<head> 写什么、卡片怎么写、bridge.js 原样放进去。
 * 技能是交给 AI 照着做的，所以写成给 AI 的话
 */
export function bridgeSection(o: { slug: string; name: string; version: number }): string {
  // ui-text-keep：写进 SKILL.md、给 AI 照着做的话（不翻：跟库语言）
  return `${BRIDGE_HEAD}

做出来的 HTML 在画布笔记里打开时，每张卡片底下能「问 AI」、记录到笔记、读所在文件夹里的文件；在浏览器里打开退成「拷贝问题」。照下面写：
- 放哪：用在哪篇笔记上，就放在那篇所在的文件夹；没有对应的笔记、或那篇在「收件箱」里，放进库最外层的「AI 图」文件夹。
- \`<head>\` 里写三行：\`<meta name="类型" content="${o.name}">\`、\`<meta name="来源" content="[[那篇笔记的名字]]">\`、\`<meta name="${SKILL_META}" content="${o.slug}@${o.version}">\`。
- 每一步是一张卡片：\`<section class="step" data-step="2" data-title="这一步的标题">\`，卡片最后放一个 \`<div data-ask></div>\`（按钮放在这里）。
- 把 \`templates/bridge.js\` 的全文原样放进页面末尾的 \`<script>\` 里，不要用 src 引用，不要改。`
}

/** 技能正文里原样留着的那几节（Skill.rest）：开着课件桥就换上新的这一节（版本跟着变），关了拿掉 */
export function withBridgeSection(rest: readonly string[], on: boolean, o: { slug: string; name: string; version: number }): string[] {
  const kept = rest.filter((r) => !r.startsWith(BRIDGE_HEAD))
  return on ? [...kept, bridgeSection(o)] : kept
}

/** 技能文件夹里放 bridge.js 的地方 */
export const BRIDGE_TEMPLATE = 'templates/bridge.js'

/** 主进程交给界面的几样（preload 的 window.cnBridge，main/course-bridge.ts） */
export interface CnBridgeApi {
  /** 这一份 HTML 能用哪几样、对应哪篇笔记 */
  status(html: string): Promise<BridgeStatus>
  /** 页顶「允许 / 拒绝」：记进库里 */
  decide(html: string, allow: boolean): Promise<BridgeStatus>
  /** 读所在文件夹里的一个文件；不给名字是列出文件 */
  read(html: string, name?: string): Promise<string | string[]>
}
