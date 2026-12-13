/**
 * 清单里另外两处出现位置（右键菜单、选中工具条）和命令的默认快捷键（task-ubzwo A 线）：读、查、换成软件的键写法。
 */
import { describe, expect, it } from 'vitest'
import { readManifest } from '../src/manifest'
import { keyText } from '../src/places'
import { fmtTime, relLink, safeTitle, timeSlug, attachDir } from '../src/video'

const base = (contributes: unknown) => ({ manifest_version: 3, name: '位置探针', version: '0.1.0', canvas_notes: { acts_on: 'web', contributes } })
const read = (contributes: unknown) => readManifest(base(contributes))

describe('keyText', () => {
  it('Chrome 的写法换成 ⌃⌥⇧⌘ 的先后', () => {
    expect(keyText('Alt+Cmd+S')).toBe('⌥⌘S')
    expect(keyText('Ctrl+Alt+Y')).toBe('⌃⌥Y')
    expect(keyText('Command+Shift+comma')).toBe('⇧⌘,')
    expect(keyText('MacCtrl+F5')).toBe('⌃F5')
  })
  it('没带 Cmd、Ctrl 的、写错的不收', () => {
    expect(keyText('Alt+Shift+H')).toBeNull()
    expect(keyText('S')).toBeNull()
    expect(keyText('Cmd+Cmd+S')).toBeNull()
    expect(keyText('Cmd+Hyper+S')).toBeNull()
    expect(keyText('Cmd+')).toBeNull()
  })
})

describe('contributes.menus、contributes.selection', () => {
  it('读出来：contexts 不写是 page，icon 不写是 extensions', () => {
    const r = read({ menus: [{ id: 'a', title: '引到探针', contexts: ['selection', 'link', 'selection'] }, { id: 'b', title: '看这一页' }], selection: [{ id: 'look', title: '查一下' }] })
    if (!r.ok) throw new Error(r.errors.join('；'))
    expect(r.spec.contributes.menus).toEqual([
      { id: 'a', title: '引到探针', contexts: ['selection', 'link'] },
      { id: 'b', title: '看这一页', contexts: ['page'] },
    ])
    expect(r.spec.contributes.selection).toEqual([{ id: 'look', title: '查一下', icon: 'extensions' }])
    // 不再提醒「这一版还不认」
    expect(r.warnings.some((w) => w.includes('menus') || w.includes('selection'))).toBe(false)
  })
  it('写错的一条一条说出来', () => {
    const r = read({ menus: [{ id: 'a', title: 'x', contexts: ['editor'] }, { id: 'a b', title: 'y' }, { id: 'c' }], selection: [{ id: 's', title: 't', icon: 'Bad Icon' }], commands: [{ id: 'k', title: '键', keys: 'Alt+K' }] })
    expect(r.ok).toBe(false)
    if (r.ok) return
    expect(r.errors).toEqual([
      '右键菜单 a 的 contexts 只能写 page、selection、link、image',
      'menus 的 id 只能用字母、数字、- 和 _',
      'menus c 缺 title',
      '选中工具栏 s 的 icon 要是 Codicons 的名字',
      '命令 k 的 keys「Alt+K」写不对：要带 Cmd 或 Ctrl，写成 Alt+Cmd+L 这样',
    ])
  })
  it('没写这两样时是空的', () => {
    const r = read({})
    if (!r.ok) throw new Error(r.errors.join('；'))
    expect(r.spec.contributes.menus).toEqual([])
    expect(r.spec.contributes.selection).toEqual([])
  })
})

describe('视频资料的纯函数（软件 shared/video.ts 转出同一份）', () => {
  it('时间、文件名、附件放哪、相对链接', () => {
    expect(fmtTime(222)).toBe('03:42')
    expect(fmtTime(3822)).toBe('1:03:42')
    expect(timeSlug(222)).toBe('03-42')
    expect(safeTitle('a/b:c?')).toBe('a b c')
    expect(safeTitle('')).toBe('视频')
    expect(attachDir({ site: 'bilibili', id: 'BV1', p: 2 })).toBe('附件/视频/bilibili-BV1-p2')
    expect(relLink('课程/Week 1/01 a.md', '附件/视频/x/03-42.jpg')).toBe('../../附件/视频/x/03-42.jpg')
    expect(relLink('a.md', '附件/a b(1).png')).toBe('附件/a%20b%281%29.png')
  })
})
