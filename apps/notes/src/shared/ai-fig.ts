/**
 * AI 回答里的图（task-5rk3i，设计页「AI 回答排版和出图」方向 A）：回答里的 ```svg、```html 代码块不当字显示，就地画成图。
 * 这里是两边（主进程存文件、界面画图）共用的认法：哪几块是图、存成什么样的 HTML、叫什么名字。
 * 一律存成 .html（用户定「一律存成 .html」）：静态的 SVG 也包进一页 HTML，一种文件、一种嵌法。
 */

export type FigLang = 'svg' | 'html'

/** 回答里的一块图：从第 start 行（```svg 那行）到第 end 行（收尾的 ```），代码 */
export interface FigBlock {
  start: number
  end: number
  lang: FigLang
  code: string
}

const OPEN = /^(`{3,}|~{3,})[ \t]*(svg|html)[ \t]*$/i

/** 收了尾的 ```svg / ```html 块（顶格的；还在出字、没写到收尾的那块不算，照代码显示） */
export function figBlocks(md: string): FigBlock[] {
  const lines = md.replace(/\r\n/g, '\n').split('\n')
  const out: FigBlock[] = []
  for (let i = 0; i < lines.length; i++) {
    const m = OPEN.exec(lines[i]!)
    if (!m) {
      // 别的代码块整块跳过（里面写的 ```svg 是代码里的字）
      const other = /^(`{3,}|~{3,})/.exec(lines[i]!)
      if (other) {
        let j = i + 1
        while (j < lines.length && !lines[j]!.trim().startsWith(other[1]!)) j++
        i = j
      }
      continue
    }
    const fence = m[1]!
    let j = i + 1
    while (j < lines.length && !(lines[j]!.trim().startsWith(fence) && lines[j]!.trim().replace(/[`~]/g, '') === '')) j++
    if (j >= lines.length) break
    const code = lines.slice(i + 1, j).join('\n').trim()
    if (code && isFig(m[2]!.toLowerCase() as FigLang, code)) out.push({ start: i, end: j, lang: m[2]!.toLowerCase() as FigLang, code })
    i = j
  }
  return out
}

/**
 * 这条回答里已经就地画出了图（收了尾的 ```svg、```html 块）：回答下面那排就不再出「做个可视化」（2026-12-12 用户定，
 * 读 PDF、AI 对话都是 renderer/answer-row.tsx 这一处判断）
 */
export const hasFig = (md: string) => figBlocks(md).length > 0

/** 像不像一张图：svg 块里得有 <svg；html 块里得有标签 */
export function isFig(lang: FigLang, code: string): boolean {
  return lang === 'svg' ? /<svg[\s>]/i.test(code) : /<[a-z!][^>]*>/i.test(code)
}

/** 整页 HTML（自己带 <html> 或 <!doctype>）：预览框多一颗「在中间打开」 */
export const isPage = (lang: FigLang, code: string) => lang === 'html' && /<!doctype html|<html[\s>]/i.test(code)

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

/**
 * SVG 自己画布的宽：<svg> 上写了数字的 width（不带单位或 px）用它，不然用 viewBox 的宽；都没有（或 width 写的是百分比、别的单位
 * 又没有 viewBox）是 null
 */
export function svgWidth(code: string): number | null {
  const tag = /<svg\b[^>]*>/i.exec(code)?.[0]
  if (!tag) return null
  const w = /\swidth\s*=\s*["']\s*(\d+(?:\.\d+)?)\s*(?:px)?\s*["']/i.exec(tag)
  const vb = /\sviewBox\s*=\s*["']\s*-?[\d.]+(?:e-?\d+)?[\s,]+-?[\d.]+(?:e-?\d+)?[\s,]+(\d+(?:\.\d+)?)/i.exec(tag)
  const n = Number(w?.[1] ?? vb?.[1])
  return n > 0 ? n : null
}

/**
 * 存成文件、交给小框的那一页：整页 HTML 原样；HTML 片段、SVG 包进一页（字跟软件的正文色、不设底色）。HTML 片段占满宽；
 * SVG 最宽到自己画布的宽（svgWidth），栏比它宽就居中、两边留白，栏比它窄照样缩小（task-9pkxa：视频问框比右栏宽，图被放大、图里的字比正文还大）。
 * 包的那一层只用 --cn-* 颜色（小框里由软件送进来，html-frame.ts）
 */
export function figPage(lang: FigLang, code: string, title: string): string {
  if (isPage(lang, code)) return code
  const w = lang === 'svg' ? svgWidth(code) : null
  const style =
    'html,body{margin:0;color:var(--cn-text);font:13px/1.5 -apple-system,"PingFang SC",sans-serif;-webkit-font-smoothing:antialiased}' +
    (lang === 'svg' ? 'svg{display:block;max-width:100%;height:auto;margin:0 auto}' + (w ? `body>svg{max-width:min(100%,${w}px)}` : '') : '')
  return `<!doctype html>\n<html lang="zh-CN"><head><meta charset="utf-8"><title>${esc(title)}</title>\n<style>${style}</style></head><body>\n${code}\n</body></html>\n`
}

/** 这张图的名字：<title>（「SVM 的马路 · 拖 C 看路宽」取点前面那截）、SVG 的 <title> 或 aria-label；都没有是 null */
export function figTitle(code: string): string | null {
  const raw = /<title>([^<]*)<\/title>/i.exec(code)?.[1] ?? /<svg[^>]*\saria-label="([^"]*)"/i.exec(code)?.[1]
  const t = raw?.replace(/\s+/g, ' ').split('·')[0]!.trim()
  return t ? t.slice(0, 30) : null
}

/** 文件名能用的那几个字（去掉 / : * ? 这些） */
export const figStem = (title: string) => title.replace(/[\\/:*?"<>|#%\n]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 30)

/** 拖着一张图时 DataTransfer 里的类型：{ lang, code, title } 或 { path, title }（AI 写进库里的那份） */
export const FIG_MIME = 'application/x-cn-fig'
export type FigDrag = { lang: FigLang; code: string; title: string } | { path: string; title: string }

/** 主进程交给界面的几样（preload 的 window.cnFig，main/ai-fig.ts） */
export interface CnFigApi {
  /** 还没存的图放进内存，返回号（小框地址 cn-file://mem/<号>.html） */
  mem(code: string, lang: FigLang): Promise<string>
  /** 存进库（挨着 near 那篇，没有放收件箱）、提交 */
  save(code: string, lang: FigLang, near: string | null): Promise<{ path: string; title: string }>
  /** 「在中间打开」：存进库里的「AI 图」文件夹（那里已经有同一张就用那一份，created 是 false）、提交 */
  keep(code: string, lang: FigLang, near: string | null): Promise<{ path: string; title: string; created: boolean }>
  /** 「存储为…」：返回存到哪（取消是 null） */
  exportAs(code: string, lang: FigLang): Promise<string | null>
  /** 「拷贝为图片」：截窗口里这一块放进剪贴板 */
  copyImage(rect: { x: number; y: number; width: number; height: number }): Promise<boolean>
}
