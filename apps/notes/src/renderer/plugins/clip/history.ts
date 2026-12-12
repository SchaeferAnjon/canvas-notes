/**
 * 小窗「这个网站」那几条和右上「已剪藏 · 14:32」（task-m73jf）：从这个网站配对的那篇里认回来，不另存一份。
 * 那篇里来自这个网站的：剪的一段（引文 + 「—— [来源](网址)」）、截图（图 + 来源一行）、保存的链接（单独一行 [标题](网址) 或视频卡）、
 * 整页剪藏留下的一行 [[那篇]]（读那篇的属性 source、created 认是不是这个网站、哪天剪的）、字幕全文那一行；视频页再加上记下的时刻。
 * 在那篇里越往下越新，最多给三条。时间：剪的那一下记在本机的（web-notes/times.ts）优先；整页那篇照它的 created。
 */
import { useEffect, useState } from 'react'
import { prop } from '@cn/format'
import { stripHash } from '../../../shared/read-along'
import { titleOf } from '../../../shared/layout'
import { t } from '../../../shared/i18n'
import { fmtTime, videoOf } from '../../../shared/video'
import { NoteDoc } from '../../note-doc'
import { CLIPPED } from '../../web-notes/flow'
import { keyLine, timeOf, WEB_NOTES_CHANGED } from '../../web-notes/times'

export interface HistItem {
  kind: 'page' | 'clip' | 'shot' | 'link' | 'subs' | 'moment'
  title: string
  /** 什么时候剪的；不知道是 null */
  at: number | null
  /** 点了打开哪篇 */
  path: string
  /** 在 path 里亮哪几行（剪的一段、截图、链接）；整页那篇是 null */
  md: string | null
  /** 整页剪藏那篇的来源（认「这一页剪过了」） */
  source?: string
  /** 视频的时刻（秒） */
  t?: number
}

const LINK_LINE = /^\[([^\]\n]+)\]\((\S+?)\)\s*$/
const SRC_LINE = /^——\s*\[([^\]\n]*)\]\((\S+?)\)/
const WIKI_LINE = /^\[\[([^\]|#\n]+)(?:[#|][^\]\n]*)?\]\]\s*$/
const IMG_LINE = /^!\[[^\]\n]*\]\([^)\n]+\)\s*$/

const originOf = (u: string) => {
  try {
    return new URL(u.replace(/^<|>$/g, '')).origin
  } catch {
    return ''
  }
}

/** 那篇的字：编辑器里开着读编辑器的（没存的也算），不然读文件 */
async function textOf(path: string): Promise<string> {
  const d = [...NoteDoc.open].find((x) => x.path === path)
  if (d) return d.text
  return (await window.cn.readNote(path)).text
}

/** stem（[[…]] 里写的名字）→ 库里那篇：同名的取离配对那篇最近的（同一个文件夹优先） */
function resolve(stem: string, near: string, notes: readonly string[]): string | null {
  const hits = notes.filter((p) => titleOf(p) === stem || p === stem || p === `${stem}.md`)
  if (!hits.length) return null
  const dir = near.includes('/') ? near.slice(0, near.lastIndexOf('/')) : ''
  return hits.find((p) => (p.includes('/') ? p.slice(0, p.lastIndexOf('/')) : '') === dir) ?? hits[0]!
}

/**
 * 从配对那篇的字里认出来自这个网站的几条（纯函数，读整页那篇的属性交给 readMeta）。返回在那篇里的先后（旧的在前）
 */
export async function siteItems(path: string, text: string, url: string, notes: readonly string[], readMeta: (p: string) => Promise<{ source?: string; created?: string } | null>): Promise<HistItem[]> {
  const site = originOf(url)
  if (!site) return []
  const lines = text.split('\n')
  const out: HistItem[] = []
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i]!
    const src = SRC_LINE.exec(l)
    if (src && originOf(src[2]!) === site) {
      // 截图：上面一行（或空一行）是图；剪的一段：上面是引文
      const img = IMG_LINE.test(lines[i - 1] ?? '') || (!(lines[i - 1] ?? '').trim() && IMG_LINE.test(lines[i - 2] ?? ''))
      let from = i - 1
      while (from > 0 && /^\s*>/.test(lines[from - 1]!)) from--
      const quote = img ? '' : (lines.slice(from, i).find((x) => /^\s*>\s*\S/.test(x)) ?? '').replace(/^\s*>\s?/, '').trim()
      if (!img && !quote) continue
      const md = lines.slice(img ? (IMG_LINE.test(lines[i - 1] ?? '') ? i - 1 : i - 2) : from, i + 1).join('\n')
      out.push({ kind: img ? 'shot' : 'clip', title: img ? t('截图 · {name}', { name: src[1]! }) : `“${quote.length > 40 ? quote.slice(0, 40) + '…' : quote}”`, at: timeOf(path, keyLine(md)), path, md })
      continue
    }
    const link = LINK_LINE.exec(l)
    if (link && originOf(link[2]!) === site) {
      out.push({ kind: 'link', title: link[1]!.replace(/[［］]/g, ''), at: timeOf(path, keyLine(l)), path, md: l })
      continue
    }
    const wiki = WIKI_LINE.exec(l)
    if (wiki) {
      const to = resolve(wiki[1]!.trim(), path, notes)
      if (!to) continue
      const meta = await readMeta(to)
      if (!meta?.source || originOf(meta.source) !== site) continue
      const at = meta.created ? Date.parse(meta.created.replace(' ', 'T')) : NaN
      const subs = !!videoOf(meta.source) && !meta.created
      out.push({ kind: subs ? 'subs' : 'page', title: titleOf(to), at: Number.isFinite(at) ? at : timeOf(path, keyLine(l)), path: to, md: null, source: stripHash(meta.source) })
    }
  }
  return out
}

/** 视频记下的时刻（视频那边记着的），新的在后 */
async function moments(wcId: number): Promise<HistItem[]> {
  const st = await window.cnVideo.state(wcId).catch(() => null)
  if (!st) return []
  return [...st.moments]
    .filter((m) => m.path)
    .sort((a, b) => a.t - b.t)
    .map((m) => ({ kind: 'moment' as const, title: `${fmtTime(m.t)} · ${m.text ?? m.note}`, at: null, path: m.path!, md: null, t: m.t }))
}

/**
 * 这个网站剪过的（最多三条，新的在上）和这一页整页剪过没有（右上「已剪藏 · 时间」）：配对那篇换了、写进去了、撤了都重读
 */
export function useSiteHistory(page: { url: string; wcId: number } | null, note: string | null, notes: () => readonly string[]): { items: HistItem[]; clipped: HistItem | null } {
  const [r, setR] = useState<{ items: HistItem[]; clipped: HistItem | null }>({ items: [], clipped: null })
  const url = page?.url ?? ''
  const wcId = page?.wcId
  useEffect(() => {
    let alive = true
    const read = async () => {
      if (!note || !url) return setR({ items: [], clipped: null })
      const text = await textOf(note).catch(() => '')
      const meta = async (p: string) => {
        const t = await textOf(p).catch(() => null)
        return t === null ? null : { source: prop(t, 'source'), created: prop(t, 'created') }
      }
      let all = await siteItems(note, text, url, notes(), meta)
      if (videoOf(url) && wcId !== undefined) all = [...all, ...(await moments(wcId))]
      const page = stripHash(url)
      const clipped = [...all].reverse().find((x) => x.kind === 'page' && x.source === page) ?? null
      if (alive) setR({ items: all.slice(-3).reverse(), clipped })
    }
    void read()
    const on = () => void read()
    window.addEventListener(WEB_NOTES_CHANGED, on)
    window.addEventListener(CLIPPED, on)
    return () => {
      alive = false
      window.removeEventListener(WEB_NOTES_CHANGED, on)
      window.removeEventListener(CLIPPED, on)
    }
  }, [note, url, wcId])
  return r
}
