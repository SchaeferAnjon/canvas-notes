/**
 * 整页剪藏抽正文那一段（从 webview-page.ts 拆出来，task-katl3）：Readability（Apache-2.0）抽正文、Turndown（MIT）转成 md。
 * 不碰 Electron：右栏网页的预加载（webview-page.ts）、官方 Chrome 扩展程序的网页脚本（apps/notes/chrome-ext）、
 * iPhone 分享扩展和画布订阅的对照测试都跑这同一份，剪出来的字一样。
 */
import { Readability } from '@mozilla/readability'
import TurndownService from 'turndown'
import { mdUrl } from '../shared/layout'
import { codeLang, prepareMath } from './webview-md'

/**
 * 剪藏设置 › 正文和图片（task-m73jf）：公式写成 TeX、代码块带语言（关了写成公式的字、不带语言的围栏）、整页还是只取正文。
 * 剪藏插件的网页那半（preload/plugins/clip.ts）登记进来；这个文件不直接读插件状态（iPhone 分享扩展、画布订阅的对照测试单独跑它）
 */
let clipOpt = (): { math: boolean; code: boolean; whole: boolean } => ({ math: true, code: true, whole: false })
export const setClipOpt = (f: typeof clipOpt) => void (clipOpt = f)

/** 双语翻译插进去的译文怎么处理（preload/plugins/translate.ts 的 prepareClip，webview-page.ts 交进来）；别处什么也不做 */
let prepareClip: (doc: Document) => void = () => {}
export const setPrepareClip = (f: (doc: Document) => void) => void (prepareClip = f)

/** 直接转 DOM 节点，不拼 HTML 字符串（有的网站开了 Trusted Types，innerHTML 会被拦） */
function toMarkdown(node: Node): string {
  const opt = clipOpt()
  const td = new TurndownService({ headingStyle: 'atx', codeBlockStyle: 'fenced', bulletListMarker: '-', emDelimiter: '*' })
  td.remove(['script', 'style', 'noscript', 'iframe', 'form', 'button'])
  // 公式（prepareMath 换好的小块）：行内 $…$，块级单独几行 $$ … $$（文档里照 LaTeX 画）
  td.addRule('cnTex', {
    // Readability 会把只有字的 div 换成 p（属性跟着走）：按属性认，不管是什么标签
    filter: (n) => n.nodeType === 1 && (n as Element).hasAttribute('data-cn-tex'),
    replacement: (_c, node) => {
      const tex = ((node as Element).getAttribute('data-cn-tex') ?? '').trim()
      if (!tex) return ''
      if (!opt.math) return (node as Element).hasAttribute('data-cn-display') ? `\n\n${tex}\n\n` : tex
      return (node as Element).hasAttribute('data-cn-display') ? `\n\n$$\n${tex}\n$$\n\n` : `$${tex}$`
    },
  })
  // 代码块：没套 <code> 的 <pre>（Sphinx、d2l）也写成围栏，语言从 class 认（highlight-python）
  td.addRule('cnPre', {
    filter: (n) => n.nodeName === 'PRE' && !(n.firstChild && n.firstChild.nodeName === 'CODE'),
    replacement: (_c, node) => `\n\n\`\`\`${opt.code ? (node as Element).getAttribute('data-cn-lang') || codeLang(node as Element) : ''}\n${(node.textContent ?? '').replace(/\n+$/, '')}\n\`\`\`\n\n`,
  })
  // 链接：不带 title（「"珍珠楼"」这种重复的字），网址里的 %E7%8F%8D 还原成能读的字
  td.addRule('link', {
    filter: (n) => n.nodeName === 'A' && !!(n as HTMLAnchorElement).getAttribute('href'),
    replacement: (content, node) => {
      const text = content.trim()
      const href = (node as HTMLAnchorElement).href
      if (!text) return ''
      // 只套着一张图的链接（维基百科的图都链到「File:」页）：只留图，文档里才画得成图（第 8 轮）
      if (/^!\[[^\]\n]*\]\([^)\s]*\)$/.test(text)) return text
      if (!/^https?:/.test(href)) return text
      return `[${text}](${mdUrl(readableUrl(href))})`
    },
  })
  // 表格：只有字的数据表一行一行写成「a · b · c」；套着图、套着表的排版用表（维基百科的信息框）整个不要
  td.addRule('table', {
    filter: 'table',
    replacement: (_c, node) => {
      const t = node as HTMLTableElement
      if (t.querySelector('table, img')) return ''
      const rows = Array.from(t.rows)
        .map((r) =>
          Array.from(r.cells)
            .map((c) => (c.textContent ?? '').replace(/\s+/g, ' ').trim())
            .filter(Boolean)
            .join(' · '),
        )
        .filter(Boolean)
      return rows.length ? '\n\n' + rows.join('\n\n') + '\n\n' : ''
    },
  })
  // 带图注的一张图（维基百科的 <figure><a><img></a><figcaption>）：图注写成这张图的说明，文档里显示在图下面（第 8 轮设计复审：以前图注成了图下面一段正文）
  td.addRule('figure', {
    filter: (n) => n.nodeName === 'FIGURE' && (n as Element).querySelectorAll('img').length === 1 && !!(n as Element).querySelector('figcaption'),
    replacement: (_c, node) => {
      const f = node as HTMLElement
      const img = f.querySelector('img')!
      const src = img.getAttribute('src') ? img.src : ''
      let cap = (f.querySelector('figcaption')!.textContent ?? '').replace(/[[\]|\n]/g, ' ').replace(/\s+/g, ' ').trim()
      if (!src || src.startsWith('data:')) return cap ? `\n\n${cap}\n\n` : ''
      if (cap.length > 120) cap = cap.slice(0, 120) + '…'
      return `\n\n![${cap}](${mdUrl(src)})\n\n`
    },
  })
  // 图片：没有地址的（懒加载占位）不要
  td.addRule('img', {
    filter: 'img',
    replacement: (_c, node) => {
      const img = node as HTMLImageElement
      // 写成完整网址（「//upload.wikimedia.org/…」「/pic.png」这种在笔记里打不开）
      const src = img.getAttribute('src') ? img.src : ''
      if (!src || src.startsWith('data:')) return ''
      // 说明只留短的：维基百科的图说明常是一整段，和下面的图注重复
      let alt = (img.getAttribute('alt') ?? '').replace(/[\[\]\n]/g, ' ').trim()
      if (alt.length > 40) alt = alt.slice(0, 40) + '…'
      return `![${alt}](${mdUrl(src)})`
    },
  })
  return td.turndown(node as HTMLElement)
}

/** 懒加载的图：真地址在 data-src 之类的属性里 */
export function fixLazyImages(root: Document) {
  for (const img of Array.from(root.querySelectorAll('img'))) {
    const real = img.getAttribute('data-src') || img.getAttribute('data-original') || img.getAttribute('data-lazy-src') || img.getAttribute('data-actualsrc')
    const src = img.getAttribute('src') ?? ''
    if (real && (!src || src.startsWith('data:'))) img.setAttribute('src', new URL(real, document.baseURI).href)
  }
}

/** 网址里的 %xx 还原成字（维基百科的中文链接整串都是 %E7%8F%8D…）；还原不了就原样 */
function readableUrl(href: string): string {
  try {
    return decodeURI(href)
  } catch {
    return href
  }
}

/**
 * 剪之前先去掉正文里的杂物：信息框、导航框、目录、「[编辑]」、脚注角标 [1]、参考文献、分类、
 * 隐藏的和只给读屏的元素。各网站常见的类名，没有的就什么也不做。
 */
const NOISE = [
  '.infobox', '.navbox', '.vertical-navbox', '.sidebar', '.metadata', '.ambox', '.hatnote', '.noprint', '.mw-editsection',
  '.mw-jump-link', '#toc', '.toc', 'sup.reference', '.reference', '.references', '.reflist', '.refbegin', '.catlinks',
  '.printfooter', '.mw-cite-backlink', '.navigation-not-searchable', '.shortdescription', '[role=navigation]', '[aria-hidden=true]',
  '[hidden]', '.sr-only', '.visually-hidden', 'nav', 'aside', 'footer',
].join(',')

export function stripNoise(root: Document) {
  for (const el of Array.from(root.querySelectorAll(NOISE))) el.remove()
}

/** 网页写的发布日期（文章的 meta、<time>）：剪藏属性 published */
function publishedOf(): string {
  const m = document.querySelector<HTMLMetaElement>('meta[property="article:published_time"], meta[name="date"], meta[name="pubdate"], meta[itemprop="datePublished"]')?.content
  const t = m || document.querySelector('time[datetime]')?.getAttribute('datetime') || ''
  return /^\d{4}-\d{2}-\d{2}/.test(t) ? t.slice(0, 10) : ''
}

export function extract(): { url: string; title: string; byline?: string; published?: string; markdown: string } {
  const clone = document.cloneNode(true) as Document
  // 公式写成 TeX、没显示的页签拿掉（要和原网页按先后对上，先做）
  prepareMath(document, clone)
  // 双语翻译插进去的译文：按「整页剪藏带上译文」开关拿掉或写成引用（右栏网页里由 webview-page.ts 交进来；Chrome 里没有译文）
  prepareClip(clone)
  fixLazyImages(clone)
  stripNoise(clone)
  const published = publishedOf()
  // 剪藏设置「取正文：整页」：不用 Readability 挑正文，整个正文区原样转（导航、页脚这些杂物照样去掉）
  const article = clipOpt().whole ? null : new Readability<Node>(clone, { charThreshold: 200, serializer: (n) => n }).parse()
  if (article?.content) {
    const pub = published || (article.publishedTime && /^\d{4}-\d{2}-\d{2}/.test(article.publishedTime) ? article.publishedTime.slice(0, 10) : '')
    return {
      url: location.href,
      title: (article.title || document.title || '').trim(),
      ...(article.byline ? { byline: article.byline.trim() } : {}),
      ...(pub ? { published: pub } : {}),
      markdown: toMarkdown(article.content),
    }
  }
  // 不像文章的网页：整个正文区原样转
  const body = clone.querySelector('main, article, [role=main]') ?? clone.body
  return { url: location.href, title: document.title.trim(), ...(published ? { published } : {}), markdown: body ? toMarkdown(body) : '' }
}
