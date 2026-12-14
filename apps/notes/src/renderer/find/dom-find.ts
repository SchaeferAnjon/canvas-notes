/**
 * 在画出来的页面里找字（白板卡片、PDF 的文字层）：每一处一个 Range（可能跨好几个字节点），用 CSS 高亮（::highlight）画淡底，
 * 不改页面的 DOM（卡片、文字层自己重画时不打架）。
 */

import { findRanges as rangesIn } from '@cn/pdf-view'

/** 按钮、输入框、找的条自己里面的字不算 */
const SKIP = 'button, input, textarea, select, .cn-findbar, [aria-hidden="true"]'

/**
 * 这几块里找 q（caseSens 不给时不分大小写）：每一处是哪一块、哪一段。找法和 ParaRead 顶部搜索同一份（@cn/pdf-view 的 find.ts）：
 * 一处可跨好几个字节点，连字、软连字符、行尾断词、多打的空格都对得上。skip 是不算的元素，PDF 文字层传空（和 pdf.js 读出的一页的字一样多）
 */
export function findRanges(blocks: readonly Element[], q: string, caseSens = false, skip = SKIP): { block: Element; range: Range }[] {
  return blocks.flatMap((block) => rangesIn(block, q, { caseSens, skip }).map((range) => ({ block, range })))
}

type HighlightCtor = new (...ranges: Range[]) => object
const registry = () => (globalThis as unknown as { CSS?: { highlights?: Map<string, object> } }).CSS?.highlights
const Highlight = (globalThis as unknown as { Highlight?: HighlightCtor }).Highlight

/** 画淡底：全部是 cn-find，当前那一处再叠一层 cn-find-cur（find.css）；ranges 空就清掉 */
export function paint(ranges: Range[], cur: Range | null) {
  const reg = registry()
  if (!reg || !Highlight) return
  if (ranges.length) reg.set('cn-find', new Highlight(...ranges))
  else reg.delete('cn-find')
  if (cur) reg.set('cn-find-cur', new Highlight(cur))
  else reg.delete('cn-find-cur')
  // 高亮规则只在找着的时候生效（find.css）
  document.documentElement.classList.toggle('cn-finding', ranges.length > 0 || !!cur)
}

/** 跳到的那一块闪一下（强调色外圈，约 2 秒后没了） */
export function flash(el: Element) {
  el.classList.remove('cn-find-flash')
  void (el as HTMLElement).offsetWidth
  el.classList.add('cn-find-flash')
  setTimeout(() => el.classList.remove('cn-find-flash'), 2100)
}
