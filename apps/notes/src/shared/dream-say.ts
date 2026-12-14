/**
 * 梦游里 AI 的一句话（task-k0v8u，用户定「AI 的说明压成一句」）：每个问 AI 的提示词都要它另给一句 20 字以内的短话（say），
 * 报告右边只画这一句（前面是星光图标），长的说明（why）照留着。超长的软件截掉，截了几条记进统计（stats.cut）。
 * 纯函数，不依赖 Electron 和 Node。
 */

/** 一句最多几个字（按字数，不按字节） */
export const SAY_MAX = 20

/** 给 AI 的那一行要求（各提示词共用，字一样） */
export const SAY_RULE = `say：一句 ${SAY_MAX} 字以内的短话，只说结论（如「就是这篇」「这一节专讲它」），不写主语、不写「AI」、不加句号；宁可短，不要写半句。`

/**
 * 读 AI 给的那句：去掉引号、句末的句号和空白；超过 SAY_MAX 个字截掉（cut 是 true）。不是字符串、空的给 null
 */
export function shortSay(x: unknown): { say: string; cut: boolean } | null {
  if (typeof x !== 'string') return null
  let s = x.replace(/\s+/g, ' ').trim()
  // 整句套着引号（「就是这篇」）才去掉；「留一站点验证」专讲它 这种不动
  const wrap = /^(["“「『'])(.*)(["”」』'])$/u.exec(s)
  if (wrap && !/["“”「」『』]/u.test(wrap[2]!)) s = wrap[2]!
  s = s.replace(/[。.！!；;，,\s]+$/u, '').trim()
  if (!s) return null
  if ([...s].length <= SAY_MAX) return { say: s, cut: false }
  return { say: cutAt(s, SAY_MAX), cut: true }
}

/** 截字时能停的标点（停在它前面）；空格不算（「第 5 行」里的空格） */
const STOP = /[，,、；;：:。.！!？?·—（(《「【]/u
const PAIRS: [string, string][] = [['（', '）'], ['(', ')'], ['《', '》'], ['「', '」'], ['【', '】'], ['“', '”']]
/** 括号、书名号没收尾的话，退到开的那个前面 */
function balanced(s: string): string {
  for (const [o, c] of PAIRS) {
    const open = s.lastIndexOf(o)
    if (open >= 0 && s.indexOf(c, open) < 0) s = s.slice(0, open)
  }
  return s
}
const tidy = (s: string) => s.replace(/[，,、；;：:·\s—（(《「【]+$/u, '').trim()

/**
 * 超过 n 个字时截短（task-k0v8u：真 AI 的「站点跑基线，留一验证」被截成「站点跑基线，留一」）：先停在 n 字以内最后一个标点前，
 * 没有标点照词（Intl.Segmenter）停在词边界，都不行才硬截；括号、书名号成对；截了的结尾加「…」（连它一起 n 个字以内）。n 个字以内原样
 */
export function cutAt(x: string, n: number): string {
  const s = x.trim()
  if ([...s].length <= n) return s
  // 真截掉了字：结尾加「…」让人看得出是截的（designer 复审），连「…」一起不超过 n 个字
  return cutBody(s, n - 1) + '…'
}

/** 截到 m 个字以内：停在标点前（至少留三分之一），没有标点按词边界，都不行硬截；括号成对 */
function cutBody(s: string, m: number): string {
  const chars = [...s]
  const head = chars.slice(0, m + 1)
  for (let i = m; i >= Math.ceil(m / 3); i--) if (STOP.test(head[i] ?? '')) return tidy(balanced(head.slice(0, i).join('')))
  const Seg = (Intl as unknown as { Segmenter?: new (l: string, o: { granularity: 'word' }) => { segment(s: string): Iterable<{ segment: string }> } }).Segmenter
  if (Seg) {
    let out = ''
    for (const { segment } of new Seg('zh', { granularity: 'word' }).segment(s)) {
      if ([...out].length + [...segment].length > m) break
      out += segment
    }
    if ([...out].length >= Math.ceil(m / 3)) return tidy(balanced(out))
  }
  return tidy(balanced(chars.slice(0, m).join('')))
}
