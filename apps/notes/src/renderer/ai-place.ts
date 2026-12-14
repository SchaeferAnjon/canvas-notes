/**
 * AI 对话跟着地方走（D 组 CN-132）：每个文件、文件夹、首页、收件箱各是一个地方，各存各的对话；
 * 读 PDF / HTML、右栏网页上框着问的对话本来就按来源存（userData/reading/），在菜单里的 key 是「read:<来源>」。
 */
import { hostOf, readKey } from '../shared/ai-chats'
import { buildTree, type FileEntry, subtree } from '../shared/files'
import { CLIPS, INBOX, titleOf } from '../shared/layout'
import type { Tab } from './tabs'
import { getProposal } from './commands/proposals'
import { t } from '../shared/i18n'

/** 一个地方：存对话用的 key，头上胶囊、菜单里写的名字 */
export interface Place {
  key: string
  label: string
}

const lastSeg = (p: string) => p.split('/').pop() || p
/** 去掉 .pdf / .html 后缀（同读 PDF 那一格的 stemOf） */
const stem = (name: string) => name.replace(/\.(pdf|html?)$/i, '') || name

/** 书摘的书名：去掉「（微信读书出品）」这类尾巴（D 组小样「书摘：趣说明朝276年」）；整个名字就是括号的照旧 */
export const bookName = (title: string) => title.replace(/\s*[（(][^（）()]*[）)]$/, '') || title

/**
 * 记进笔记的 AI 回答链回的那段对话（「回到 AI 对话」链接里的 key）是哪个地方、叫什么（笔记里展开旁支时读那段对话，task-63npl）。
 * 只认 AI 对话按地方存的那几种（文档、文件夹、首页、收件箱）；读 PDF、网页、视频的对话存在别处，是 null
 */
export function placeOfKey(key: string): Place | null {
  if (key.startsWith('file:')) return { key, label: titleOf(key.slice(5)) }
  if (key.startsWith('folder:')) return { key, label: lastSeg(key.slice(7)) }
  if (key === 'home') return { key, label: t('首页') }
  if (key === 'inbox') return { key, label: INBOX }
  return null
}

/** 当前标签是哪个地方；digest：开着的这篇是书摘（头上胶囊写短书名） */
export function placeOf(tab: Tab | null, digest = false): Place {
  if (!tab) return { key: 'none', label: t('空白页') }
  switch (tab.type) {
    case 'note':
      return { key: `file:${tab.path}`, label: digest ? bookName(titleOf(tab.path)) : titleOf(tab.path) }
    case 'folder':
    // 文件夹里那一类的列表：和这个文件夹的首页同一段对话
    case 'flist':
      return { key: `folder:${tab.folder}`, label: lastSeg(tab.folder) }
    case 'home':
      return { key: 'home', label: t('首页') }
    case 'inbox':
      return { key: 'inbox', label: INBOX }
    // 剪藏的一个主题就是那个文件夹（剪藏/<主题>，CLIPS）：和它的首页同一段对话
    case 'topic':
      return { key: `folder:${CLIPS}/${tab.topic}`, label: tab.topic }
    case 'recent':
      return { key: 'recent', label: t('最近') }
    case 'archive':
      return { key: 'archive', label: t('归档') }
    case 'web':
      return { key: `page:${tab.url}`, label: tab.title || hostOf(tab.url) }
    case 'webread':
      return { key: `page:${tab.url}`, label: tab.title || hostOf(tab.url) }
    case 'diff':
      // AI 命令「先给你看」的对比标签：还是跑命令的那段对话（task-9womr）
      if (tab.src.kind === 'proposal') {
        const p = getProposal(tab.src.id)
        if (p) return p.place
      }
      return { key: `diff:${tab.title}`, label: tab.title }
    case 'oldimages':
      return { key: 'dream', label: t('梦游预览') }
    case 'trash':
      return { key: 'trash', label: t('最近删除') }
    case 'todo':
      return { key: 'todo', label: t('待办') }
    case 'calendar':
      return { key: 'calendar', label: t('日历') }
    case 'growth':
      return { key: 'growth', label: t('生长') }
    case 'timeline':
      return { key: 'growth', label: t('时间线') }
    case 'pdf':
    case 'html':
      return { key: readKey(tab.path), label: lastSeg(tab.path) }
  }
}

/**
 * 「看得到」那一行最左那一句（这一页）和「操作」那颗（2026-11-27 看得到区方案 2，@cn/ai-chat 的 SeenStrip）：
 * 类型图标 + 名字（+ 不截的尾巴「 · 12 篇」），全称写「文档 · 随手记」「文件夹 · 周记 · 12 篇」；文件夹页认得出、首页写「首页」，不写「没打开笔记」
 */
export interface Seen {
  main: { icon: string; swatch?: string; label: string; tail?: string; full: string }
  /** 它在这一页能替你做的；null：这一页没有能动手的 */
  hands: string | null
}

// 不翻：键，画的地方翻（AiPanel 里「能动手」那颗 t(hands)）
export const HANDS = {
  web: '点、填表、剪藏网页', // 不翻
  board: '移动卡片、排列成列、合并', // 不翻
  doc: '改写、插入、移动块', // 不翻
  folder: '整理、归类、写小结', // 不翻
  desk: '整理收件箱、开白板', // 不翻
} as const

/** 一个文件夹里有几篇（和文件夹首页头上「周记 · 1篇」同一个数：里面所有的 md、PDF、HTML，子文件夹里的也算） */
export function folderCount(folder: string, files: readonly FileEntry[]): number {
  return subtree(buildTree([...files]), folder).reduce((s, x) => s + x.count, 0)
}

/**
 * 这一页在「看得到」里怎么写、能动手做什么；board：这篇是白板（或正在白板看法，boardColor 是它的颜色），digest：这篇是书摘，inbox：收件箱几条，count：文件夹里几篇；
 * pdfAt：中间开着的 PDF 正翻到第几页、一共几页（读进来了才有）。PDF、HTML 和读 PDF 那一格写法一样（名字不带后缀，全称带、带页码）：
 * 看着别处的对话、中间换成一份 PDF 时（偏好「AI 看得到跟着眼前文档」）两边写的是同一句
 */
export function seenOf(tab: Tab | null, o: { board: boolean; boardColor?: string; digest?: boolean; inbox: number; count(folder: string): number; pdfAt?: { page: number; pages: number } | null }): Seen {
  const one = (icon: string, label: string, full = label) => ({ icon, label, full })
  const folder = (icon: string, name: string, n: number) => ({ icon, label: name, tail: ` · ${t('{n} 篇', { n })}`, full: t('文件夹 · {name} · {n} 篇', { name, n }) })
  if (!tab) return { main: one('file', t('空白页')), hands: null }
  switch (tab.type) {
    case 'note': {
      const name = titleOf(tab.path)
      if (o.board) return { main: { icon: 'layout', ...(o.boardColor ? { swatch: o.boardColor } : {}), label: name, full: t('白板 · {name}', { name }) }, hands: HANDS.board }
      if (o.digest) return { main: one('quote', bookName(name), t('书摘 · {name}', { name: bookName(name) })), hands: HANDS.doc }
      return { main: one('file-text', name, t('文档 · {name}', { name })), hands: HANDS.doc }
    }
    case 'folder':
      return { main: folder('folder', lastSeg(tab.folder), o.count(tab.folder)), hands: HANDS.folder }
    case 'flist':
      return { main: folder('list-unordered', lastSeg(tab.folder), o.count(tab.folder)), hands: null }
    case 'topic':
      return { main: folder('folder', tab.topic, o.count(`${CLIPS}/${tab.topic}`)), hands: HANDS.folder }
    case 'home':
      return { main: one('home', t('首页')), hands: HANDS.desk }
    case 'inbox':
      return { main: { icon: 'inbox', label: t('收件箱'), tail: ` · ${o.inbox}`, full: t('收件箱 · {n}', { n: o.inbox }) }, hands: HANDS.desk }
    case 'recent':
      return { main: one('clockface', t('最近')), hands: null }
    case 'archive':
      return { main: one('archive', t('归档')), hands: null }
    case 'web':
      return { main: one('globe', hostOf(tab.url), t('网页 · {host}', { host: hostOf(tab.url) })), hands: null }
    case 'webread': {
      const name = tab.title || hostOf(tab.url)
      return { main: one('globe', name, t('阅读视图 · {name}', { name })), hands: null }
    }
    case 'diff':
      return { main: one('git-compare', tab.title, t('对比 · {name}', { name: tab.title })), hands: null }
    case 'oldimages':
      return { main: one('history', t('梦游预览')), hands: null }
    case 'trash':
      return { main: one('trash', t('最近删除')), hands: null }
    case 'todo':
      return { main: one('checklist', t('待办首页')), hands: null }
    case 'calendar':
      return { main: one('calendar', t('日历')), hands: null }
    case 'growth':
      return { main: one('graph', t('生长图')), hands: null }
    case 'timeline':
      return { main: one('history', t('时间线 · {name}', { name: tab.name })), hands: null }
    case 'pdf': {
      const at = o.pdfAt ? ` · ${o.pdfAt.pages ? t('第 {p} / {n} 页', { p: o.pdfAt.page, n: o.pdfAt.pages }) : t('第 {p} 页', { p: o.pdfAt.page })}` : ''
      return { main: { icon: 'file-pdf', label: stem(lastSeg(tab.path)), ...(at ? { tail: at } : {}), full: lastSeg(tab.path) + at }, hands: null }
    }
    case 'html':
      return { main: one('file-code', stem(lastSeg(tab.path)), lastSeg(tab.path)), hands: null }
  }
}

export { readKey, readLabel, readSrc } from '../shared/ai-chats'
