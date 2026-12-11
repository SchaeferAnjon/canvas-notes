/** 卡片类的块（画成一整张卡、光标不进去改字）：视频卡、时刻、问答（<!-- … -->）、图、表格、数据库和代码块、嵌入的白板和笔记、分隔线 */
const CARD = /^(<!--|!\[|\||```|~~~|!?\[\[[^\]]*\]\]\s*$|(\*\*\*|---|___)\s*$)/
/** 这一块（看第一行）是卡片：插进来以后选中它，不放光标 */
export const isCardText = (block: string) => CARD.test(block.replace(/^\s+/, ''))
/** 这一行开头的块和卡片一样占一整块、有自己的底：卡片，或引用、提示块（AI 回答、剪藏的一段） */
const boxed = (line: string) => CARD.test(line) || line.startsWith('>')

/** at 后面（跳过空行）紧挨着的那一块是卡片类的（卡片、引用、提示块）；后面没有了是 false */
export function nextIsCard(doc: string, at: number): boolean {
  let i = at
  while (doc[i] === '\n') i++
  if (i >= doc.length) return false
  const nl = doc.indexOf('\n', i)
  return boxed(doc.slice(i, nl < 0 ? doc.length : nl).replace(/^\s+/, ''))
}

/**
 * 在 pos 所在这一行后面插一块 text：前面和上一段隔一个空行，再和下一段隔一个空行。
 * pos 由调用的地方先挪到块和块之间（编辑器里是 renderer/insert-point.ts 的 blockInsertPos，不拆开引用、列表、表格这些块）。
 * para（前台插的，光标交回文档）：下面接着的是正文或文末时，补一个空段落放光标；下面紧挨着的是卡片、引用、提示块时不补
 * （两张卡中间不出空行、光标不停在缝里，task-b9xuk 调度定）：插进来的是有字能写的（AI 回答、剪藏的一段）光标停在它末尾，
 * 是卡片（图、数据库、白板卡、分隔线）就选中这张卡（select，和点一下卡片一样：接着打字、回车落在它下面新起的一段）。
 * para: false（后台插的：AI 工具、微信读书划线、PDF 笔记、记下这一刻）不补空段落，文件里不多空行。
 * 返回改动、插入的范围和光标位置。纯函数：编辑器（note-doc insertAtCursor）、「/」插块和主进程直接写文件（视频记进没开着的那篇）共用这一份，
 * 单元测试在 test/insert-block.test.ts。
 */
export function insertBlockAt(
  doc: string,
  pos: number,
  text: string,
  para = true,
): { from: number; to: number; insert: string; range: { from: number; to: number }; cursor: number; select?: { from: number; to: number } } {
  const lineEnd = doc.indexOf('\n', pos)
  const at = lineEnd === -1 ? doc.length : lineEnd
  let nl = 0
  while (nl < 2 && at - nl - 1 >= 0 && doc[at - nl - 1] === '\n') nl++
  const before = at === 0 ? '' : '\n'.repeat(Math.max(0, 2 - nl))
  let end = at
  while (doc[end] === '\n') end++
  const rest = end < doc.length
  // 下面的空段落是一个空块（gap-lines.ts 的数法：一串空行第一行是缝、后面每一行一个空块，task-axoxy）
  const room = para && !(rest && nextIsCard(doc, end))
  const insert = room ? before + text + '\n\n' + (rest ? '\n' : '') : before + text + (rest ? '\n\n' : '\n')
  const from = at + before.length
  const range = { from, to: from + text.length }
  const select = para && !room && isCardText(text) ? range : undefined
  return { from: at, to: end, insert, range, cursor: from + text.length + (room ? 2 : 0), ...(select ? { select } : {}) }
}
