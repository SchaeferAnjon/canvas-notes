/**
 * 网页阅读视图抽正文：Readability 抽正文，拆成一块块（标题、段落、列表项、公式、图），交给中间栏的对照读（spec 2.4）。
 * 不碰 Electron：电脑版右栏网页的预加载（webview-reader.ts）和 iPad、iPhone 的网页脚本
 * （apps/apple/CanvasNotes/Web/js/reader.ts，打成 cn-reader.js；改了这里跑 node apps/apple/scripts/build-reader-js.mjs）都跑这同一份。
 */
import { Readability } from '@mozilla/readability'
import type { ReaderBlock, ReaderPage } from '../shared/web-reader'
import { fixLazyImages, stripNoise } from './page-extract'
import { restoreWikiMath, sourceTex } from './webview-md'

export const norm = (s: string) => s.replace(/\s+/g, ' ').trim()

/** 公式：MathML、KaTeX、MathJax；网页上有图的（维基百科以前的后备图）用图，没有图的带上 LaTeX 原文 */
function formulaOf(el: Element): ReaderBlock {
  const img = el.querySelector('img.mwe-math-fallback-image-display, img.mwe-math-fallback-image-inline, img')
  const tex = sourceTex(el)?.tex
  const src = img?.getAttribute('src')
  return { kind: 'formula', text: norm(tex ?? img?.getAttribute('alt') ?? el.textContent ?? ''), ...(src ? { src: new URL(src, document.baseURI).href } : tex ? { tex: norm(tex) } : {}) }
}

const MATH = '.mwe-math-element, math, .katex-display, .MathJax_Display, mjx-container[display="true"]'
/** 单独成行的公式 */
const BLOCK_MATH = '.mwe-math-element:has(.mwe-math-fallback-image-display), math[display="block"], .katex-display, .MathJax_Display, mjx-container[display="true"]'

/**
 * Readability 会把只有公式的小容器（维基百科的 <dl><dd>）当杂物删掉：先把块级公式换成一段
 * 一段「⟦公式 图片网址⟧ 公式的字⟦/⟧」，照 LaTeX 排的写「⟦公式 tex⟧ 原文⟦/⟧」（Readability 会去掉属性，只好写在字里），它当正文留着，拆块时再认回公式
 */
function keepMath(doc: Document) {
  for (const el of Array.from(doc.querySelectorAll(BLOCK_MATH))) {
    if (!el.isConnected) continue
    const f = formulaOf(el)
    const p = doc.createElement('p')
    p.textContent = `⟦公式 ${f.src ?? (f.tex ? 'tex' : '')}⟧ ${f.text || '公式'}⟦/⟧`
    el.replaceWith(p)
  }
}

/** keepMath 写下的记号；字里剩下的（表格里的公式）去掉记号 */
const MARK = '⟦公式 ([^⟧]*)⟧\\s*([^⟦]*)⟦/⟧'
const ONLY = new RegExp(`^\\s*${MARK}\\s*$`)
const marked = (how: string, t: string): ReaderBlock => {
  const text = norm(t)
  return { kind: 'formula', text, ...(how === 'tex' ? { tex: text } : how ? { src: how } : {}) }
}
const plain = (t: string) => t.replace(new RegExp(MARK, 'g'), '$2')

/** 一段字：里面夹着单独成行的公式时，公式前后的字各成一段（公式后面跟着的标点不要） */
function pushText(t: string, out: ReaderBlock[]) {
  const parts = t.split(new RegExp(MARK))
  for (let i = 0; i < parts.length; i += 3) {
    const text = i ? norm(parts[i]!).replace(/^[.,;:。，；：]+\s*/, '') : norm(parts[i]!)
    if (text) out.push({ kind: 'text', text })
    if (i + 2 < parts.length) out.push(marked(parts[i + 1]!, parts[i + 2]!))
  }
}

function walk(node: Element, out: ReaderBlock[]) {
  for (const el of Array.from(node.children)) {
    const tag = el.tagName.toUpperCase()
    const math = /^(P|DD|DIV|LI|DL)$/.test(tag) ? ONLY.exec(el.textContent ?? '') : null
    if (math) {
      out.push(marked(math[1]!, math[2]!))
    } else if (el.matches(MATH) && (tag !== 'MATH' || el.getAttribute('display') === 'block' || !el.parentElement?.closest('p, li'))) {
      out.push(formulaOf(el))
    } else if (/^H[1-6]$/.test(tag)) {
      const t = norm(plain(el.textContent ?? ''))
      if (t) out.push({ kind: 'heading', text: t })
    } else if (tag === 'P' || tag === 'LI' || tag === 'BLOCKQUOTE' || tag === 'DD' || tag === 'DT' || tag === 'FIGCAPTION') {
      pushText(el.textContent ?? '', out)
      if (tag === 'LI' && el.querySelector('ul, ol')) walk(el.querySelector('ul, ol')!, out)
    } else if (tag === 'IMG') {
      const src = el.getAttribute('src')
      if (src && !src.startsWith('data:')) out.push({ kind: 'figure', text: norm(el.getAttribute('alt') ?? ''), src: new URL(src, document.baseURI).href })
    } else if (tag === 'PRE' || tag === 'TABLE') {
      // 代码和表格不翻译，原样当一段字放着（不送去翻）
      const t = plain(el.textContent ?? '').trim()
      if (t) out.push({ kind: 'formula', text: t.slice(0, 2000) })
    } else walk(el, out)
  }
}

export function readerPage(): ReaderPage {
  const clone = document.cloneNode(true) as Document
  for (const o of Array.from(clone.querySelectorAll('cn-orig'))) o.replaceWith(...Array.from(o.childNodes))
  for (const t of Array.from(clone.querySelectorAll('cn-tr, font.cn-tr'))) t.remove()
  fixLazyImages(clone)
  stripNoise(clone)
  restoreWikiMath(clone)
  keepMath(clone)
  const article = new Readability<Node>(clone, { charThreshold: 200, serializer: (n) => n }).parse()
  const root = (article?.content as Element | null | undefined) ?? clone.querySelector('main, article, [role=main]') ?? clone.body
  const blocks: ReaderBlock[] = []
  if (root) walk(root, blocks)
  return {
    url: location.href,
    title: norm(article?.title || document.title || location.hostname),
    site: location.hostname.replace(/^www\./, ''),
    blocks: blocks.slice(0, 3000),
  }
}
