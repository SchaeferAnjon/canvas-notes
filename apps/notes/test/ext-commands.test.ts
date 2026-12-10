/**
 * 插件快捷键（task-d0gek）：manifest 里 Chrome 写法的键换成软件的写法；软件用着的键归软件；两个插件抢同一个键先装的生效；
 * 插件按钮的颜色写法（[r,g,b,a] 和 CSS 颜色）。
 */
import { describe, expect, it, vi } from 'vitest'

vi.mock('electron', () => ({ ipcMain: { handle: () => undefined, on: () => undefined }, webContents: { getAllWebContents: () => [] } }))

const { comboOfSuggested, CommandsApi } = await import('../src/main/web/ext-api/commands')
const { appKeyOwner } = await import('../src/main/commands')
const { colorOf, rgbaOf } = await import('../src/main/web/ext-api/action')

describe('插件建议的键', () => {
  it('Chrome 的写法换成软件的写法；Mac 上 Ctrl 当 ⌘，MacCtrl 才是 ⌃', () => {
    expect(comboOfSuggested('Alt+Shift+P')).toBe('⌥⇧P')
    expect(comboOfSuggested('Command+Shift+Y')).toBe('⇧⌘Y')
    expect(comboOfSuggested('Ctrl+Shift+0')).toBe('⇧⌘0')
    expect(comboOfSuggested('MacCtrl+E')).toBe('⌃E')
    expect(comboOfSuggested('Alt+Comma')).toBe('⌥,')
    expect(comboOfSuggested('Command+Shift+Period')).toBe('⇧⌘.')
    expect(comboOfSuggested('Alt+Up')).toBe('⌥↑')
    expect(comboOfSuggested('MediaPlayPause')).toBeNull()
    expect(comboOfSuggested('Alt+Shift+')).toBeNull()
  })

  it('软件用着的键归软件：⌥A 是双语翻译，⌘C 是系统的拷贝；没人用的键给 null', () => {
    expect(appKeyOwner('⌥A')).toBe('双语翻译')
    expect(appKeyOwner('⌘C')).toBeTruthy()
    expect(appKeyOwner('⌥⇧K')).toBeNull()
  })

  it('两个插件要同一个键先装的生效，后面的写着撞了谁；软件的键谁也拿不到；getAll 回生效的键', () => {
    const exts = [
      { id: 'a', name: 'A', manifest: { commands: { one: { suggested_key: { default: 'Alt+Shift+K' }, description: '一' }, two: { suggested_key: { default: 'Alt+A' } } } } },
      { id: 'b', name: 'B', manifest: { commands: { _execute_action: { suggested_key: { default: 'Ctrl+Shift+S', mac: 'Alt+Shift+K' } } } } },
    ]
    const ses = { extensions: { getAllExtensions: () => exts } } as never
    const woke: unknown[] = []
    const ran: string[] = []
    const api = new CommandsApi(ses, appKeyOwner, (id) => exts.find((x) => x.id === id)!.name, (_id, raw) => raw, (...a) => woke.push(a), () => ({ id: 7 }), (id) => ran.push(id))
    expect(api.list('a')).toEqual([
      { name: 'one', description: '一', key: '⌥⇧K' },
      { name: 'two', description: '', key: '⌥A', takenBy: '双语翻译' },
    ])
    expect(api.list('b')).toEqual([{ name: '_execute_action', description: '', key: '⌥⇧K', takenBy: 'A' }])
    let got: unknown
    api.register(((name: string, fn: (ctx: { extId: string }) => unknown) => name === 'commands.getAll' && (got = fn({ extId: 'a' }))) as never)
    expect(got).toEqual([
      { name: 'one', description: '一', shortcut: '⌥⇧K' },
      { name: 'two', description: '', shortcut: '' },
    ])
    expect(api.press('⌥⇧K', {} as never)).toBe(true)
    expect(woke).toEqual([['a', 'commands.onCommand', 'one', { id: 7 }]])
    expect(ran).toEqual([])
    expect(api.press('⌥A', {} as never)).toBe(false)
  })
})

describe('插件按钮的颜色', () => {
  it('[r,g,b,a] 和 CSS 颜色都认', () => {
    expect(colorOf([200, 0, 0, 255])).toBe('rgba(200, 0, 0, 1)')
    expect(colorOf('#ffff00')).toBe('#ffff00')
    expect(rgbaOf('#ffff00')).toEqual([255, 255, 0, 255])
    expect(rgbaOf('rgba(200, 0, 0, 0.5)')).toEqual([200, 0, 0, 128])
  })
})
