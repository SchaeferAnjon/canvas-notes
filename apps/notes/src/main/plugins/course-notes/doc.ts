/**
 * 阅读和 Jupyter Notebook 分成一节一节（task-29yit，设计页「Jupyter Notebook 怎么放进笔记」）：
 * Notebook 按它自己的小标题（markdown 单元格里的 # / ## / ###）分节，每节记下说明文字、代码（照原样）、运行出来的图（PNG）、
 * 跑没跑过（代码单元格都没有输出就是「未运行」）；阅读按正文里的 h1–h3 分节。AI 只写每节一句话、术语、挑哪几行代码，
 * 代码由这里照原样取（不让 AI 抄，抄错了也查得出）。只有字符串进出，单元测试 test/course-notes-note.test.ts。
 */
export interface DocSection {
  title: string
  /** 说明文字（纯文本） */
  text: string
  /** 这一节的代码（几个单元格接在一起） */
  code?: string
  /** 运行出来的图（base64 PNG） */
  images?: string[]
  /** 代码跑过没有 */
  ran?: boolean
}

interface Cell {
  cell_type: string
  source: string | string[]
  outputs?: { output_type?: string; data?: Record<string, string | string[]> }[]
}

const src = (s: string | string[]) => (Array.isArray(s) ? s.join('') : s)

/** .ipynb 的 JSON → 一节一节；不是 Notebook 是 null */
export function notebookSections(nb: unknown, fallbackTitle: string): DocSection[] | null {
  const cells = (nb as { cells?: Cell[] } | null)?.cells
  if (!Array.isArray(cells)) return null
  const out: DocSection[] = []
  let cur: DocSection | null = null
  const open = (title: string) => {
    cur = { title, text: '' }
    out.push(cur)
    return cur
  }
  for (const c of cells) {
    const s = src(c.source)
    if (c.cell_type === 'markdown') {
      const h = /^#{1,3}\s+(.+)$/m.exec(s)
      const sec: DocSection = h ? open(h[1]!.replace(/[*_`]/g, '').trim()) : (cur ?? open(fallbackTitle))
      const body = (h ? s.replace(h[0], '') : s).trim()
      if (body) sec.text = [sec.text, body].filter(Boolean).join('\n')
    } else if (c.cell_type === 'code' && s.trim()) {
      const sec: DocSection = cur ?? open(fallbackTitle)
      sec.code = [sec.code, s.replace(/\n+$/, '')].filter(Boolean).join('\n\n')
      const outs = c.outputs ?? []
      sec.ran = (sec.ran ?? false) || outs.length > 0
      for (const o of outs) {
        const png = o.data?.['image/png']
        if (png) (sec.images ??= []).push(src(png).replace(/\s/g, ''))
      }
    }
  }
  return out.filter((x) => x.text || x.code)
}

/** 阅读的 HTML → 按 h1–h3 一节一节（纯文本） */
export function htmlSections(html: string, fallbackTitle: string): DocSection[] {
  const text = (h: string) =>
    h
      .replace(/<(script|style)[\s\S]*?<\/\1>/gi, '')
      .replace(/<br\s*\/?>|<\/(p|li|div|tr)>/gi, '\n')
      .replace(/<[^>]+>/g, '')
      .replace(/&nbsp;/g, ' ')
      .replace(/&amp;/g, '&')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&#39;|&apos;/g, "'")
      .replace(/&quot;/g, '"')
      .replace(/[ \t]+/g, ' ')
      .replace(/\n\s*\n+/g, '\n')
      .trim()
  const parts = html.split(/(<h[1-3][^>]*>[\s\S]*?<\/h[1-3]>)/i)
  const out: DocSection[] = []
  let cur: DocSection | null = null
  for (const p of parts) {
    const h = /^<h[1-3][^>]*>([\s\S]*?)<\/h[1-3]>$/i.exec(p)
    if (h) {
      cur = { title: text(h[1]!), text: '' }
      out.push(cur)
      continue
    }
    const t = text(p)
    if (!t) continue
    if (!cur) {
      cur = { title: fallbackTitle, text: '' }
      out.push(cur)
    }
    cur.text = [cur.text, t].filter(Boolean).join('\n')
  }
  return out.filter((x) => x.text)
}

// ui-text-keep-start：写给 AI 的话（不翻）
/** 让 AI 给每一节写一句话、列术语、挑关键的几行代码（行号照下面标的） */
export function docPrompt(course: string, title: string, kind: 'reading' | 'lab', secs: DocSection[]): string {
  const body = secs
    .map((s, i) => {
      const code = s.code ? `\n代码（行号: 内容）：\n${s.code.split('\n').map((l, k) => `${k + 1}: ${l}`).join('\n')}` : ''
      return `### 第 ${i + 1} 节 · ${s.title}\n${s.text.slice(0, 3000)}${code}`
    })
    .join('\n\n')
  return `课程：${course}\n这一${kind === 'lab' ? '个 Jupyter Notebook' : '篇阅读'}：${title}\n\n下面已经按它自己的小节分好。照写作规范给每一节写一句话（这一节在做什么）和这一节的术语${kind === 'lab' ? '，并挑出这一节最关键的连续几行代码（给起止行号，没有代码写 null）' : ''}。\n只输出 JSON：{"summary": "一句话说这一${kind === 'lab' ? '个 Notebook' : '篇'}讲什么", "sections": [{"n": 节号, "say": "一句话", "terms": ["英文原词（中文）"], "lines": [起, 止] 或 null}]}\n\n${body}`
}
// ui-text-keep-end

/** AI 的回答 → 开头一句、每节的一句话、术语、挑的行；读不出来是 null */
export function parseDoc(out: string): { summary: string; sections: { n: number; say: string; terms: string[]; lines: [number, number] | null }[] } | null {
  const m = /\{[\s\S]*\}/.exec(out)
  if (!m) return null
  try {
    const j = JSON.parse(m[0]) as { summary?: unknown; sections?: { n?: unknown; say?: unknown; terms?: unknown; lines?: unknown }[] }
    if (!Array.isArray(j.sections)) return null
    return {
      summary: typeof j.summary === 'string' ? j.summary : '',
      sections: j.sections
        .filter((s) => typeof s.n === 'number')
        .map((s) => ({
          n: s.n as number,
          say: typeof s.say === 'string' ? s.say : '',
          terms: Array.isArray(s.terms) ? s.terms.filter((x): x is string => typeof x === 'string') : [],
          lines: Array.isArray(s.lines) && s.lines.length === 2 && s.lines.every((x) => typeof x === 'number') ? (s.lines as [number, number]) : null,
        })),
    }
  } catch {
    return null
  }
}

/** 挑出来的那几行（照原样）；行号不对就整段（最多 12 行） */
export function keyLines(code: string, lines: [number, number] | null): string {
  const all = code.split('\n')
  if (!lines) return all.slice(0, 12).join('\n')
  const [a, b] = lines
  if (a < 1 || b < a || a > all.length) return all.slice(0, 12).join('\n')
  return all.slice(a - 1, Math.min(b, all.length)).join('\n')
}
