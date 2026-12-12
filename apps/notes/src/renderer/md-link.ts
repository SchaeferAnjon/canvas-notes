/**
 * 文档里的一段 [字](网址)：在哪、字和网址各在哪（链接卡的改链接、去掉链接，右键菜单用）；卡上那一行网址怎么写。
 * 纯函数，不碰 DOM（右键菜单的单元测试也载它）。
 */
import { mdLinks } from '@cn/format'
import { t } from '../shared/i18n'

export interface MdLink {
  /** 整段 [字](网址) 在文档里的位置 */
  from: number
  to: number
  text: string
  url: string
  /** 网址那几个字的位置（改链接只换它） */
  urlFrom: number
  urlTo: number
}

/** 文档里 pos 这个位置上的 [字](网址)；不在链接上给 null */
export function mdLinkAt(doc: { lineAt(pos: number): { from: number; text: string } }, pos: number): MdLink | null {
  const line = doc.lineAt(pos)
  const at = pos - line.from
  // 认法和全软件同一份（@cn/format note-link.ts，照 CommonMark：目标里成对的括号、<尖括号>，task-r79us）；! 开头的是图，不算
  const m = mdLinks(line.text).find((x) => !x.image && at >= x.from && at <= x.to)
  if (!m) return null
  return { from: line.from + m.from, to: line.from + m.to, text: m.text, url: m.dest, urlFrom: line.from + m.destFrom, urlTo: line.from + m.destTo }
}

/** 卡上那一行网址：不写 https:// 和 www.，中文解码，去掉末尾的 /；微信读书的书写「微信读书」 */
export function prettyUrl(url: string): string {
  if (/^weread:/i.test(url)) return t('微信读书')
  let s = url
  try {
    s = decodeURI(url)
  } catch {
    // 解不开就照原样
  }
  return s.replace(/^https?:\/\/(www\.)?/i, '').replace(/\/$/, '')
}
