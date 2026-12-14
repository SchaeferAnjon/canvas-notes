/**
 * 文档表格一格里的写法（用户选 B「表格编辑不露记号」）：平时和改字时同一套认法；光标停在记号边上挑哪一边；
 * 删除不剩半个记号、一处字删光记号跟着走；⌘B ⌘I ⇧⌘M 的加和取消。真点真打在 e2e/table-cell-rich.spec.ts。
 */
import { EditorSelection, EditorState } from '@codemirror/state'
import { describe, expect, it } from 'vitest'
import { atVisibleEdge, cellGuard, cellTokens, settle, toggleCellMark } from '../src/renderer/table-cell'

const kinds = (t: string) => cellTokens(t).map((x) => [x.kind, t.slice(x.inFrom, x.inTo)])

describe('cellTokens', () => {
  it('认出加粗、斜体、删除线、代码、链接、双链、高亮、公式，看得见的字是记号中间那段', () => {
    expect(kinds('先读 [第三章](https://e.com/3) 的前半，**周五前**读完')).toEqual([
      ['link', '第三章'],
      ['bold', '周五前'],
    ])
    expect(kinds('*可选*、~~线上~~、`notes.md`、==重点==')).toEqual([
      ['italic', '可选'],
      ['strike', '线上'],
      ['code', 'notes.md'],
      ['hl', '重点'],
    ])
    // 双链只露别名或笔记名（和正文一样）
    expect(kinds('放在 [[读书会/第三次讨论]] 和 [[a/b|别名]]')).toEqual([
      ['wiki', '第三次讨论'],
      ['wiki', '别名'],
    ])
    expect(kinds('面积 $x^2$ 平方米')).toEqual([['math', 'x^2']])
  })
  it('格里的换行 <br>（<br/>、<BR />）认成一整颗，前后照常认记号；公式里的不算（task-oc3qr）', () => {
    const t = '摘要第一段<br>**引言**<br/>表 2<BR />图 4'
    expect(cellTokens(t).map((x) => [x.kind, t.slice(x.from, x.to)])).toEqual([
      ['br', '<br>'],
      ['bold', '**引言**'],
      ['br', '<br/>'],
      ['br', '<BR />'],
    ])
    expect(cellTokens('$a<br>b$').map((x) => x.kind)).toEqual(['math'])
  })
  it('同一格里既有 <br> 又有中文标点挨着 ** 的加粗、删除线：换行和加粗、删除线都认（task-oc3qr 和 task-87ztb 合在一起）', () => {
    const t = '先读**第三章（前半）。**再说<br>~~线上，~~改到**图书馆**<BR/>**结论：**看表 2'
    expect(cellTokens(t).map((x) => [x.kind, t.slice(x.inFrom, x.inTo) || t.slice(x.from, x.to)])).toEqual([
      ['bold', '第三章（前半）。'],
      ['br', '<br>'],
      ['strike', '线上，'],
      ['bold', '图书馆'],
      ['br', '<BR/>'],
      ['bold', '结论：'],
    ])
  })
  it('没有写法的字没有记号', () => {
    expect(cellTokens('早上 9 点')).toEqual([])
    // 没收尾的不算
    expect(cellTokens('**还没打完')).toEqual([])
  })
})

describe('settle：光标在记号边上停哪一边', () => {
  const at = (t: string, raw: number) => settle(cellTokens(t), raw)
  const T = '前**粗**后'
  it('加粗字后面：停在加粗里面（接着打的字还是加粗）', () => {
    // 「前**粗**|后」和「前**粗|**后」是屏上同一处
    expect(at(T, T.indexOf('后'))).toBe(T.indexOf('粗') + 1)
    expect(at(T, T.indexOf('粗') + 1)).toBe(T.indexOf('粗') + 1)
  })
  it('加粗字前面：停在记号前面（接着打的是普通字）', () => {
    expect(at(T, T.indexOf('粗'))).toBe(1)
    expect(at(T, 1)).toBe(1)
  })
  it('链接、双链、代码后面：停在外面（打的字不并进链接）', () => {
    const L = '前[字](https://e.com)后'
    expect(at(L, L.indexOf(']('))).toBe(L.indexOf('后'))
    const W = '看[[笔记]]再说'
    expect(at(W, W.indexOf(']]'))).toBe(W.indexOf('再'))
    const C = '带`a.md`走'
    expect(at(C, C.indexOf('走') - 1)).toBe(C.indexOf('走'))
  })
  it('两处挨着：左边是加粗跟加粗走，左边是链接就停在链接外、下一处的记号前', () => {
    const A = '**粗**[链](u)'
    expect(at(A, A.indexOf('['))).toBe(A.indexOf('粗') + 1)
    const B = '[链](u)**粗**'
    expect(at(B, B.indexOf('粗'))).toBe(B.indexOf('**'))
  })
  it('格子开头、结尾', () => {
    expect(at('**粗**', 2)).toBe(0)
    expect(at('**粗**', 5)).toBe(3)
  })
  it('前后还有没有看得见的字（←→ 到头跨格）', () => {
    expect(atVisibleEdge('**粗**', 0, false)).toBe(true)
    expect(atVisibleEdge('**粗**', 3, true)).toBe(true)
    expect(atVisibleEdge('**粗**后', 3, true)).toBe(false)
  })
})

/** 照小编辑器的看守走一下：from..to 换成 insert，userEvent 照真按键 */
function edit(doc: string, from: number, to: number, insert: string, userEvent: string, sel?: number) {
  const s = EditorState.create({ doc, selection: EditorSelection.cursor(sel ?? to), extensions: [cellGuard] })
  const tr = s.update({ changes: { from, to, insert }, userEvent })
  return { text: tr.state.doc.toString(), head: tr.state.selection.main.head }
}

describe('看守', () => {
  it('在加粗字中间打字：记号位置照旧', () => {
    const t = '**周五前**读完'
    expect(edit(t, 4, 4, '六', 'input.type').text).toBe('**周五六前**读完')
  })
  it('删掉加粗里最后一个字：两边的记号一起拿掉，不剩「****」', () => {
    expect(edit('前**粗**后', 3, 4, '', 'delete.backward').text).toBe('前后')
  })
  it('跨着记号的删除只删看得见的字', () => {
    // 选中「粗后」（从加粗里面到外面）删掉：剩下的「粗」前半截……这里只有一个字，整处拿掉
    expect(edit('前**粗啊**后', 4, 8, '', 'delete.backward', 4).text).toBe('前**粗**')
    // 选中「前粗」打一个字：打的字在前面，加粗的记号还在
    expect(edit('前**粗啊**后', 0, 4, '新', 'input.type', 0).text).toBe('新**啊**后')
  })
  it('整处选中删掉：记号一起删', () => {
    expect(edit('前**粗**后', 1, 6, '', 'delete.backward', 1).text).toBe('前后')
  })
  it('贴进来的换行当空格', () => {
    expect(edit('a', 1, 1, '一\n二\r\n三', 'input.paste').text).toBe('a一 二 三')
  })
  it('只挪光标：落在加粗字后面停进加粗里', () => {
    const s = EditorState.create({ doc: '前**粗**后', extensions: [cellGuard] })
    const tr = s.update({ selection: { anchor: 6 }, userEvent: 'select.pointer' })
    expect(tr.state.selection.main.head).toBe(4)
  })
  it('没碰到记号的改动原样放过', () => {
    const s = EditorState.create({ doc: '早上 9 点', extensions: [cellGuard] })
    const tr = s.update({ changes: { from: 2, insert: '大约' }, userEvent: 'input.type' })
    expect(tr.state.doc.toString()).toBe('早上大约 9 点')
  })
})

describe('⌘B ⌘I ⇧⌘M', () => {
  const none = () => null
  it('选中的字加粗；再按一次取消', () => {
    const a = toggleCellMark('周五前读完', 0, 3, 'bold', none)!
    expect(a).toEqual({ text: '**周五前**读完', from: 2, to: 5 })
    expect(toggleCellMark(a.text, a.from, a.to, 'bold', none)).toEqual({ text: '周五前读完', from: 0, to: 3 })
  })
  it('只取消选中的那几个字，两边的还是加粗', () => {
    expect(toggleCellMark('**甲乙丙**', 3, 4, 'bold', none)!.text).toBe('**甲**乙**丙**')
  })
  it('选中一段盖着一处加粗：并成一处', () => {
    expect(toggleCellMark('前**粗**后', 0, 7, 'bold', none)!.text).toBe('**前粗后**')
  })
  it('链接、代码整颗不动，只给普通字加', () => {
    expect(toggleCellMark('读[第三章](u)前半', 0, 11, 'bold', none)!.text).toBe('**读**[第三章](u)**前半**')
  })
  it('两头的空格留在记号外面', () => {
    expect(toggleCellMark('a b c', 1, 4, 'italic', none)!.text).toBe('a *b* c')
  })
  it('没选字：在一处里面整处取消，不然是光标所在的词', () => {
    expect(toggleCellMark('前==亮==后', 4, 4, 'hl', none)!.text).toBe('前亮后')
    expect(toggleCellMark('hello world', 2, 2, 'bold', () => ({ from: 0, to: 5 }))!.text).toBe('**hello** world')
    expect(toggleCellMark('   ', 1, 1, 'bold', none)).toBeNull()
  })
})

describe('撤回不过看守', () => {
  it('⌘B 加的记号撤回时照原样拿掉', () => {
    const s = EditorState.create({ doc: '**周五前**读完', extensions: [cellGuard] })
    const tr = s.update({ changes: [{ from: 0, to: 2 }, { from: 5, to: 7 }], userEvent: 'undo' })
    expect(tr.state.doc.toString()).toBe('周五前读完')
  })
})
