/**
 * 一行字里点着的是哪个链接：文档的右键菜单、正文 ⌘点（note-doc.ts）、表格格子里 ⌘点（table-edit.ts）都按这一个认。
 * 单放一个文件、只依赖 @cn/format：表格那边引它不带进右键菜单那一大串（引了会和 block-flow 绕成一圈）
 */
import { BARE_URL, mdLinkAt } from '@cn/format'

export type LinkHit =
  /** target：笔记名（# | 前面那截）；inner：[[ ]] 里的整截（带 #标题、|别名：⌘点时滚到那一节） */
  | { kind: 'wiki'; target: string; inner?: string }
  | { kind: 'url'; url: string; text: string }
  | { kind: 'image'; url: string }

const WIKI = /\[\[([^\]|#^\n]+)(?:[#^][^\]|\n]*)?(?:\|[^\]\n]*)?\]\]/g
const AUTOLINK = /<(https?:\/\/[^>\s]+)>/g
/** 光秃秃的网址：和 AI 回答里画成链接的是同一个认法（@cn/format bare-url.ts） */
const BARE = new RegExp(BARE_URL.source, 'g')

/** [文字](目标)、![图](地址)：照 CommonMark 认（目标里成对的括号、<尖括号>，task-r79us；以前一条正则在第一个「)」就断了） */
function md(line: string, at: number): LinkHit | null {
  const m = mdLinkAt(line, at)
  if (!m) return null
  return m.image ? { kind: 'image', url: m.dest } : { kind: 'url', url: m.dest, text: m.text }
}

/** 一行字里第 at 个字符上是哪个链接（双链、[文字](网址)、![图](地址)、<网址>、光秃秃的网址） */
export function linkAt(line: string, at: number): LinkHit | null {
  const inside = (re: RegExp, f: (m: RegExpExecArray) => LinkHit | null): LinkHit | null => {
    re.lastIndex = 0
    for (let m = re.exec(line); m; m = re.exec(line)) if (at >= m.index && at <= m.index + m[0].length) return f(m)
    return null
  }
  return (
    inside(WIKI, (m) => ({ kind: 'wiki', target: m[1]!.trim(), inner: m[0].slice(2, -2) })) ??
    md(line, at) ??
    inside(AUTOLINK, (m) => ({ kind: 'url', url: m[1]!, text: m[1]! })) ??
    inside(BARE, (m) => ({ kind: 'url', url: m[0], text: m[0] }))
  )
}
