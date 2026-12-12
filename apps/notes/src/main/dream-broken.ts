/**
 * 梦游找失效链接（梦游预览和失效链接一轮，2026-11-26 用户：「像这里这种失效链接，按理说应该会被找到」）：
 * 一篇里指着库里没有的东西的链接。以前梦游根本没有这一步，所以「![[Geography of Iceland]]」这种从来不报。
 * 认哪些链接和右栏「相关」同一份（related.ts 的 parseLinks）：[[x]]、![[x]]、[[x|别名]]、[[x#标题]]、[[x#^块]]、[字](路径.md)，
 * 代码块、行内代码里的不算；另外认 [[x^块]]（少写了 #）。
 * 找不找得到照点链接时的认法放宽一点（宁可少报，不报错的）：整条路径、去掉 .md、文件名、路径后面几截，不分大小写，
 * 中文、韩文名字按 NFC 比（Mac 上有的文件名是拆开的 NFD 写法，看着一样、字节不一样）；别名也算找到。
 * 纯函数，不碰 Electron。只是提醒，不改任何文件。
 */
import { isAppFile } from '@cn/format'
import { titleOf } from '../shared/layout'
import { aliasesOf, parseLinks } from './related'

export interface BrokenLink {
  /** 第几行（1 起，和编辑器的行号一样） */
  line: number
  /** 链接原样（「![[Geography of Iceland]]」） */
  text: string
  /** 指着的名字（「Geography of Iceland」） */
  name: string
}

const norm = (s: string) => s.normalize('NFC').trim().toLowerCase()
const noMd = (s: string) => s.replace(/\.md$/i, '')

/** 库里的东西能被哪些写法认到：整条路径、去掉 .md 的、路径后面每一截（文件名就是最后一截），笔记的别名 */
export function linkKeys(files: Iterable<string>, texts?: ReadonlyMap<string, string>): Set<string> {
  const keys = new Set<string>()
  for (const f of files) {
    const parts = norm(f).split('/')
    for (let i = 0; i < parts.length; i++) {
      const tail = parts.slice(i).join('/')
      keys.add(tail)
      keys.add(noMd(tail))
    }
  }
  for (const text of texts?.values() ?? []) for (const a of aliasesOf(text)) keys.add(norm(a))
  return keys
}

/** 这一行里 `行内代码` 占的几段 */
function codeSpans(line: string): [number, number][] {
  const out: [number, number][] = []
  for (const m of line.matchAll(/(`+)[^`]*?\1/g)) out.push([m.index!, m.index! + m[0].length])
  return out
}

/** 一篇里的失效链接，按在文里的先后 */
export function brokenLinks(path: string, text: string, keys: ReadonlySet<string>): BrokenLink[] {
  const lines = text.split('\n')
  const out: BrokenLink[] = []
  for (const r of parseLinks(path, text)) {
    const line = lines[r.line] ?? ''
    if (codeSpans(line).some(([a, b]) => r.start >= a && r.start < b)) continue
    const raw = line.slice(r.start, r.end)
    const key = norm(r.key)
    if (!key || /^[a-z][a-z0-9+.-]*:\/\//i.test(key)) continue
    // 指着软件自己的文件（.canvas-notes/对话/… 读 PDF 的完整对话）：不是笔记，名单里也没有，不算
    if (isAppFile(key) || isAppFile(key + '.md')) continue
    if (keys.has(key) || keys.has(noMd(key))) continue
    // [字](路径.md) 按库根认得到的（AI 照以前的规矩从库根写，task-r79us）、按文件名在全库找得到的（点开时也这样找，note-link.ts 的 findLinked）
    const alt = r.alt ? norm(r.alt) : ''
    if (alt && (keys.has(alt) || keys.has(noMd(alt)))) continue
    if (!/^!?\[\[/.test(raw) && keys.has(noMd(key.slice(key.lastIndexOf('/') + 1)))) continue
    // [[x^块]]：少写了 #，^ 后面是块编号
    const caret = key.indexOf('^')
    if (caret > 0 && keys.has(noMd(key.slice(0, caret).trim()))) continue
    const name = (/^!?\[\[/.test(raw) ? raw.replace(/^!?\[\[/, '').split(/[|#^\]]/)[0]! : decodeSafe(r.key)).trim()
    out.push({ line: r.line + 1, text: raw.normalize('NFC'), name: name.normalize('NFC') })
  }
  return out
}

function decodeSafe(s: string): string {
  try {
    return decodeURIComponent(s)
  } catch {
    return s
  }
}

/** 全库：有失效链接的每一篇和它的那几处（按路径排） */
export function brokenInVault(texts: ReadonlyMap<string, string>, files: Iterable<string>): { path: string; links: BrokenLink[] }[] {
  const keys = linkKeys(files, texts)
  const out: { path: string; links: BrokenLink[] }[] = []
  for (const [path, text] of texts) {
    const links = brokenLinks(path, text, keys)
    if (links.length) out.push({ path, links })
  }
  return out.sort((a, b) => a.path.localeCompare(b.path))
}

/** 报告里这一条怎么写：标题是哪篇，第二行是前两个名字和一共几处（个数放在后面「· 5」），为什么写原因和能怎么改 */
export function brokenItem(path: string, links: BrokenLink[]) {
  const names = [...new Set(links.map((l) => l.name))]
  const head = names.slice(0, 2).map((n) => `「${n}」`).join('')
  return {
    title: titleOf(path),
    sub: links.length > 1 ? `${head} · ${links.length}` : head,
    why: `${links.length} 处链接找不到对应的笔记或附件`,
    commit: null,
    files: [path],
    broken: links,
  }
}
