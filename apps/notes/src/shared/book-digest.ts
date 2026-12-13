/**
 * 书摘（微信读书同步来的「阅读/<书名>.md」）在软件里的样子：是不是书摘、标题下一行的摘要、放在哪个文件夹。
 * 写书摘、合并书摘是微信读书插件的事（apps/notes/plugins/weread/）；软件只认它（编辑器画法、周记「这周读过的书」、搜索、整理）。
 */
import { readProps } from '@cn/format'
import { catName } from './categories'
import { onVaultLang } from './i18n/vault'
import { when } from './when'

/** 书摘放在库最外层的「阅读」；英文库是 Reading，跟着开着的库换（ES 模块的导出是活的） */
export let WEREAD_FOLDER = catName('阅读')
onVaultLang(() => (WEREAD_FOLDER = catName('阅读')))

export { isBookDigest } from '@cn/format'

const unstamp = (s: string) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})/.exec(s.trim())
  return m ? new Date(+m[1]!, +m[2]! - 1, +m[3]!, +m[4]!, +m[5]!).getTime() : NaN
}

/**
 * 书摘标题下一行的摘要（CN-122，代替正文里的属性表）：「书摘 · 关丁 · 微信读书 8 条划线 · 同步于今天 21:25」。
 * 不是微信读书同步来的书摘是 null；旧书摘（type: weread、英文键）也认
 */
export function bookMeta(text: string, now = Date.now()): string | null {
  const p = new Map(readProps(text).map((x) => [x.key, x.value]))
  if (!p.get('bookId')) return null
  const type = p.get('类型') || (p.get('type') === 'weread' ? '书摘' : '')
  const author = p.get('作者') || p.get('author') || ''
  const n = p.get('划线') || p.get('marks') || ''
  const at = unstamp(p.get('updated') ?? '')
  return [type, author, n ? `微信读书 ${n} 条划线` : '微信读书', Number.isNaN(at) ? '' : `同步于${when(at, { now, time: true })}`].filter(Boolean).join(' · ')
}
