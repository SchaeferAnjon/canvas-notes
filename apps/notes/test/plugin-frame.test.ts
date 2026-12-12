import { describe, expect, it } from 'vitest'
import { keyDef } from '../src/shared/cmd-table'
import { badgeCount, checkPlugins, keyClashes, keyCommands, popupPlace, POPUP_W } from '../src/renderer/plugins/frame'
import type { RendererPlugin, WebPage } from '../src/renderer/plugins/types'

const Logo = () => null
const Body = () => null
const plug = (id: string, more: Partial<RendererPlugin> = {}): RendererPlugin => ({ id, icon: 'extensions', ...more })
const key = (id: string, keys?: string, more: Partial<NonNullable<RendererPlugin['keys']>[number]> = {}) => ({ id, name: id, icon: 'extensions' as const, keys, run: () => undefined, ...more })

describe('插件登记', () => {
  it('写对了的没有问题：彩色图标 + 一排里的一颗 + 小窗 + 设置整页 + 快捷键', () => {
    const ok = plug('clip', {
      logo: Logo,
      action: {},
      popup: { Body },
      settingsPages: [{ name: '基本', pages: [{ id: 'general', name: '常规', icon: 'settings-gear', Body }] }, { pages: [{ id: 'about', name: '关于', icon: 'info', Body }] }],
      keys: [key('clip-open-popup', '⌥⌘S'), key('clip-highlight', '⌥⇧H', { fixed: true })],
    })
    expect(checkPlugins([ok, plug('weread')])).toEqual([])
  })

  it('id 重了、一排里的一颗没有彩色图标、设置整页的页 id 重了或一页都没有，都报出来', () => {
    const bad = checkPlugins([
      plug('a', { action: {} }),
      plug('a'),
      plug('b', { settingsPages: [{ pages: [{ id: 'x', name: 'x', icon: 'info', Body }, { id: 'x', name: 'y', icon: 'info', Body }] }] }),
      plug('c', { settingsPages: [{ pages: [] }] }),
    ])
    expect(bad).toEqual(['a：网页栏那一排的一颗要有彩色图标（logo）', '插件 id 重了：a', 'b：设置整页的页 id 重了：x', 'c：设置整页一页都没有'])
  })

  it('快捷键的命令 id 不能和命令表、别的插件同名；默认键要带 ⌘ 或 ⌃（⌥ 加字母的要写 fixed、自己在网页里接）', () => {
    expect(keyDef('translate')).toBeTruthy()
    const bad = checkPlugins([plug('p1', { keys: [key('translate'), key('p-dup', '⌥⌘1')] }), plug('p2', { keys: [key('p-dup'), key('alt-only', '⌥V')] })])
    expect(bad).toEqual(['p1：快捷键 translate 和命令表里的命令同名', 'p2：快捷键 p-dup 和别的插件的同名', 'p2：快捷键 alt-only 的默认键 ⌥V 要带 ⌘ 或 ⌃（⌥ 加字母的给 fixed，自己在网页里接）'])
  })
})

describe('角标', () => {
  it('0、负数、不是数的不写；整数照写；过千写 999+（角标只放得下四个字）', () => {
    expect(badgeCount(0)).toBe('')
    expect(badgeCount(-3)).toBe('')
    expect(badgeCount(Number.NaN)).toBe('')
    expect(badgeCount(null)).toBe('')
    expect(badgeCount(12)).toBe('12')
    expect(badgeCount(12.7)).toBe('12')
    expect(badgeCount(999)).toBe('999')
    expect(badgeCount(1000)).toBe('999+')
  })
})

describe('小窗放哪', () => {
  const rect = (left: number, top: number, width: number, height: number) => ({ left, top, width, height, right: left + width, bottom: top + height })
  it('右栏 380 宽：右边和图标对齐会出左边，就往右挪到离左边 8，340 宽照样放得下、不出右边', () => {
    const box = rect(1000, 40, 380, 700)
    const icon = rect(1292, 80, 28, 26)
    const at = popupPlace(icon, box)
    expect(at).toEqual({ left: 8, top: 80 + 26 - 40 + 4, width: POPUP_W })
    expect(at.left + at.width).toBeLessThanOrEqual(380 - 8)
  })
  it('网页占满（1100 宽）：右边和图标右边对齐，挂在图标下面 4', () => {
    const box = rect(100, 0, 1100, 800)
    const icon = rect(100 + 900, 40, 28, 26)
    expect(popupPlace(icon, box)).toEqual({ left: 928 - 340, top: 70, width: 340 })
  })
  it('右栏比小窗还窄：两边各留 8、小窗变窄；图标贴着右边时也不出右栏', () => {
    expect(popupPlace(rect(290, 70, 28, 26), rect(0, 0, 300, 600))).toEqual({ left: 8, top: 100, width: 284 })
    expect(popupPlace(rect(980, 70, 28, 26), rect(0, 0, 1000, 600))).toEqual({ left: 992 - 340, top: 100, width: 340 })
  })
})

describe('插件的快捷键', () => {
  const page: WebPage = { wcId: 7, url: 'https://deeplearn.example/a', title: 'A' }
  it('变成 ⌘K 的命令：默认键交进命令表（能改），自己接的是 fixedKeys；按下时 run 拿到当前网页', () => {
    const got: (WebPage | null)[] = []
    const p = plug('clip', { keys: [key('clip-open-popup', '⌥⌘S', { run: (pg) => got.push(pg), hint: '剪藏' }), key('clip-highlight', '⌥⇧H', { fixed: true }), key('clip-pair')] })
    const cmds = keyCommands(p, () => page)
    expect(cmds.map((c) => [c.id, c.keys, c.fixedKeys ?? false, c.home])).toEqual([
      ['clip-open-popup', '⌥⌘S', false, 'web'],
      ['clip-highlight', '⌥⇧H', true, 'web'],
      ['clip-pair', undefined, false, 'web'],
    ])
    cmds[0]!.run()
    expect(got).toEqual([page])
  })

  it('默认键撞了命令表里软件里能按的、撞了别的插件的，都列出来；自己接的（fixed）不算', () => {
    const settingsKey = keyDef('settings')!.keys![0]!
    const list = [plug('a', { keys: [key('a-open', settingsKey), key('a-x', '⌥⌘9')] }), plug('b', { keys: [key('b-y', '⌥⌘9'), key('b-alt', '⌥A', { fixed: true })] })]
    expect(keyClashes(list)).toEqual([
      { id: 'a-open', combo: settingsKey, with: 'settings' },
      { id: 'a-x', combo: '⌥⌘9', with: 'b-y' },
      { id: 'b-y', combo: '⌥⌘9', with: 'a-x' },
    ])
    expect(keyClashes([plug('c', { keys: [key('c-open', '⌥⌘9')] })])).toEqual([])
  })
})
