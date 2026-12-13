import { describe, expect, it } from 'vitest'
import { DEFAULT_SETTINGS, normalizeSettings } from '../src/shared/appearance'
import { DEFAULT_PLUGIN_BAR, inTop, inWeb, isDefaultPlaces, normalizePluginBar, pinPlace, placeOf, railFit, resetPlaces, setPlace, topFit, topLeftFolds } from '../src/shared/plugin-place'

// 插件放在哪（2026-12-12 设计页「插件放哪和插件规范」分工 A，补充「用户能改每一个插件放哪」）
describe('插件放在哪', () => {
  it('没设过：顶栏右边，一个都没改过', () => {
    expect(DEFAULT_SETTINGS.appearance.pluginBar).toEqual({ where: 'top-right', place: {} })
  })

  it('改过的记住；改回和默认一样就不记（插件换了默认跟着新的走）', () => {
    let c = setPlace(DEFAULT_PLUGIN_BAR, 'clip', 'top', 'web')
    expect(placeOf(c, 'clip', 'web')).toBe('top')
    // 插件更新后默认变了：改过的不被盖掉
    expect(placeOf(c, 'clip', 'both')).toBe('top')
    c = setPlace(c, 'clip', 'web', 'web')
    expect(c.place).toEqual({})
    expect(isDefaultPlaces(c)).toBe(true)
    expect(isDefaultPlaces(setPlace(c, 'video', 'hidden', 'web'))).toBe(false)
  })

  it('恢复默认位置：改过的都清掉，顶栏放哪不动', () => {
    const c = { where: 'rail' as const, place: { clip: 'top' as const, video: 'hidden' as const } }
    expect(resetPlaces(c)).toEqual({ where: 'rail', place: {} })
  })

  it('拼图里的图钉：固定到这一处，另一处原来放着的不动', () => {
    expect(pinPlace('top', 'web', true)).toBe('both')
    expect(pinPlace('both', 'top', false)).toBe('web')
    expect(pinPlace('web', 'web', false)).toBe('puzzle')
    expect(pinPlace('puzzle', 'top', true)).toBe('top')
    expect(pinPlace('hidden', 'web', true)).toBe('web')
    expect([inWeb('both'), inTop('both'), inWeb('top'), inTop('puzzle'), inWeb('hidden')]).toEqual([true, true, false, false, false])
  })

  it('读设置：坏的回到默认，不认识的放法丢掉', () => {
    expect(normalizePluginBar(undefined)).toEqual(DEFAULT_PLUGIN_BAR)
    expect(normalizePluginBar({ where: 'bottom', place: { clip: 'top', video: 'sky', '': 'web', n: 3 } })).toEqual({ where: 'top-right', place: { clip: 'top' } })
    expect(normalizeSettings({ appearance: { pluginBar: { where: 'rail', place: { translate: 'web' } } } }).appearance.pluginBar).toEqual({ where: 'rail', place: { translate: 'web' } })
    expect(normalizeSettings({}).appearance.pluginBar).toEqual(DEFAULT_PLUGIN_BAR)
  })

  it('顶栏右边放得下几颗：照设计页量的 1440、1200、960 宽是 11、9、6 颗', () => {
    // 搜索框右边到「隐藏右栏」：422、334、259 像素
    expect(topFit('top-right', 422, 20)).toBe(11)
    expect(topFit('top-right', 334, 20)).toBe(9)
    expect(topFit('top-right', 259, 20)).toBe(6)
    expect(topFit('top-right', 259, 2)).toBe(2)
  })

  it('顶栏左边：1440 宽 3 颗、1200 宽一颗都放不下只有拼图、960 宽「+ 新建」收成「+」', () => {
    // 「+ 新建」右边到搜索框：178、90、16 像素
    expect(topFit('top-left', 178, 5)).toBe(3)
    expect(topFit('top-left', 90, 5)).toBe(0)
    expect(topLeftFolds(90)).toBe(false)
    expect(topLeftFolds(16)).toBe(true)
  })

  it('最右一列：一格 38，拼图那格也算', () => {
    // 900 高的窗口：「历史」下面到 AI 圆钮上面 12 之间约 465
    expect(railFit(465, 20)).toBe(11)
    expect(railFit(33, 3)).toBe(0)
  })
})
