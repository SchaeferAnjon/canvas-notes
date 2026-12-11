/**
 * 往光标处插一块落在哪（task-b9xuk）：不拆开任何一块。光标在块和块之间就在那里，在一块开头插在它前面，在块里别处插在这块后面。
 * 用户 1209 的视频笔记：光标停在 AI 回答的 [!ai] 提示块里，记下 01:47 把提示块劈成了两半。
 */
import { markdown, markdownLanguage } from '@codemirror/lang-markdown'
import { EditorState } from '@codemirror/state'
import { describe, expect, it } from 'vitest'
import { blockInsertPos } from '../src/renderer/insert-point'
import { insertBlockAt } from '../src/shared/insert-block'

/** 光标在 ‸ 处插 T（后台插的，不补空段落），返回插完的全文 */
function put(marked: string, text = 'T', from: 'caret' | 'drop' = 'caret'): string {
  const at = marked.indexOf('‸')
  const doc = marked.slice(0, at) + marked.slice(at + 1)
  const state = EditorState.create({ doc, extensions: [markdown({ base: markdownLanguage })] })
  const r = insertBlockAt(doc, blockInsertPos(state, at, from), text, false)
  return doc.slice(0, r.from) + r.insert + doc.slice(r.to)
}

const AI = '## 逻辑回归\n\n![曲线](附件/curve.png)\n\n> [!ai] Claude Code\n> 第一句。\n> 第二句。\n> 第三句。\n\n后面一段。\n'

describe('插一块落在哪：不拆开光标所在的那一块', () => {
  it('光标在 AI 回答的提示块中间：插在整个提示块后面', () => {
    const out = put(AI.replace('第二句', '第二‸句'))
    expect(out).toBe(AI.replace('> 第三句。\n\n', '> 第三句。\n\nT\n\n'))
  })

  it('引用、列表（含隔空行的松散列表）、代码块（含空行）、表格：都插在整块后面', () => {
    expect(put('> 引一‸句\n> 再一句\n\n下文\n')).toBe('> 引一句\n> 再一句\n\nT\n\n下文\n')
    expect(put('- 一‸项\n\n- 二项\n\n下文\n')).toBe('- 一项\n\n- 二项\n\nT\n\n下文\n')
    expect(put('```js\nlet a = 1‸\n\nlet b = 2\n```\n\n下文\n')).toBe('```js\nlet a = 1\n\nlet b = 2\n```\n\nT\n\n下文\n')
    expect(put('| a | b |\n| - | - |\n| 1‸ | 2 |\n\n下文\n')).toBe('| a | b |\n| - | - |\n| 1 | 2 |\n\nT\n\n下文\n')
  })

  it('视频卡、时刻块（注释、图片、链接、引文几块不隔空行拼成一块）：插在整块后面', () => {
    const doc = '<!-- moment video=youtube:abc t=7 -->\n![00:07](a.jpg)\n[▶ 00:07 · V](https://x)\n> 00:06 一‸句\n> **00:07 两句**\n\n下文\n'
    expect(put(doc)).toBe(doc.replace('‸', '').replace('**\n\n', '**\n\nT\n\n'))
  })

  it('光标在一块开头：插在这块前面；在块和块之间的空行上：就在那里', () => {
    expect(put('上一段\n\n‸下一段\n')).toBe('上一段\n\nT\n\n下一段\n')
    expect(put('上一段\n\n## ‸标题\n')).toBe('上一段\n\nT\n\n## 标题\n')
    expect(put('上一段\n‸\n下一段\n')).toBe('上一段\n\nT\n\n下一段\n')
    // 文首那一块没有上一行：照旧插在它后面
    expect(put('‸第一段\n\n第二段\n')).toBe('第一段\n\nT\n\n第二段\n')
  })

  it('段落里、段末：插在这一段后面；文末接着插', () => {
    expect(put('第一段‸\n\n第二段\n')).toBe('第一段\n\nT\n\n第二段\n')
    expect(put('只有一‸段\n')).toBe('只有一段\n\nT\n')
    expect(put('一段\n‸')).toBe('一段\n\nT\n')
  })

  it('拖进来（‸ 是松手处）：松在一块开头也落在这一块后面，不插到它前面；松在空行上、块里同光标', () => {
    expect(put('上一段\n\n‸下一段\n\n末段\n', 'T', 'drop')).toBe('上一段\n\n下一段\n\nT\n\n末段\n')
    expect(put('上一段\n\n## ‸标题\n', 'T', 'drop')).toBe('上一段\n\n## 标题\n\nT\n')
    expect(put('上一段\n‸\n下一段\n', 'T', 'drop')).toBe('上一段\n\nT\n\n下一段\n')
    // 松在 AI 回答第一行最左边：落在整块回答后面（同一处是光标的话插在回答前面）
    expect(put(AI.replace('> [!ai]', '‸> [!ai]'), 'T', 'drop')).toBe(AI.replace('> 第三句。\n\n', '> 第三句。\n\nT\n\n'))
    expect(put(AI.replace('> [!ai]', '‸> [!ai]'))).toBe(AI.replace('> [!ai]', 'T\n\n> [!ai]'))
  })
})
