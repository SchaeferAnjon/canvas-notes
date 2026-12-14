/**
 * 编辑器认 Markdown 用的语言：GFM（markdownLanguage）加上中文友好的加粗、斜体、删除线（task-87ztb）。
 * 打开的文档、白板上的文档块、梦游、版本对比都用这一个，认法一样。
 *
 * Lezer 自带的 Emphasis 照 CommonMark 判断 `*` / `_` 能不能开、能不能关：「**下一步：**读」结束的 `**` 前面是标点、后面紧跟汉字，
 * 不算右边界，加粗关不上。这里换成同名的行内解析器，开关交给 @cn/format 的 emphasisFlags（全家族同一份规则），其余照 Lezer 原样。
 * GFM 的删除线（Strikethrough，只认两个 ~）同样换掉：「~~删掉。~~后面」照样出删除线。
 */
import { markdown, markdownLanguage } from '@codemirror/lang-markdown'
import { InlineContext, type MarkdownConfig } from '@lezer/markdown'
import { emphasisFlags } from '@cn/format'

/** 删除线的那一对记号（Lezer 没导出它自己的那个；按名字 Strikethrough / StrikethroughMark 出节点，同一个对象才配成对） */
const STRIKE = { resolve: 'Strikethrough', mark: 'StrikethroughMark' }

export const cjkEmphasis: MarkdownConfig = {
  parseInline: [
    {
      name: 'Emphasis',
      parse(cx, next, start) {
        if (next !== 95 && next !== 42) return -1
        let pos = start + 1
        while (cx.char(pos) === next) pos++
        const f = emphasisFlags(cx.slice(Math.max(cx.offset, start - 4), start), cx.slice(pos, pos + 2), next === 42 ? '*' : '_')
        return cx.addDelimiter(next === 95 ? InlineContext.emphasisUnderscore : InlineContext.emphasisAsterisk, start, pos, f.open, f.close)
      },
    },
    {
      name: 'Strikethrough',
      parse(cx, next, start) {
        if (next !== 126 || cx.char(start + 1) !== 126 || cx.char(start + 2) === 126) return -1
        const f = emphasisFlags(cx.slice(Math.max(cx.offset, start - 4), start), cx.slice(start + 2, start + 4), '~')
        return cx.addDelimiter(STRIKE, start, start + 2, f.open, f.close)
      },
    },
  ],
}

/** 编辑器的 Markdown 支持：markdown({ base: markdownLanguage }) 加上 cjkEmphasis */
export const mdLang = () => markdown({ base: markdownLanguage, extensions: [cjkEmphasis] })
