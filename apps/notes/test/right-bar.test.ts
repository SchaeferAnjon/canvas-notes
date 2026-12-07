import { describe, expect, it } from 'vitest'
import { DEFAULT_SETTINGS, normalizeSettings } from '../src/shared/appearance'
import { arrangeRight, isDefaultRight, moveRight, normalizeRightBar, shownRight, toggleRight } from '../src/shared/right-bar'

// 右侧图标栏显示哪几格、什么顺序（2026-11-27 用户选「右图标栏」方案二「右键就地改」，设置里同一张表）
const ITEMS = ['outline', 'related', 'web', 'plugin:weread', 'record', 'auto', 'history'].map((id) => ({ id }))
const ids = (xs: { id: string }[]) => xs.map((x) => x.id)

describe('右侧图标栏', () => {
  it('没设过：默认先后、一个不藏', () => {
    expect(ids(shownRight(ITEMS, DEFAULT_SETTINGS.appearance.rightBar))).toEqual(ids(ITEMS))
    expect(isDefaultRight(DEFAULT_SETTINGS.appearance.rightBar)).toBe(true)
  })

  it('藏一格、再显示回来', () => {
    const c = toggleRight(DEFAULT_SETTINGS.appearance.rightBar, 'outline', false)
    expect(ids(shownRight(ITEMS, c))).toEqual(['related', 'web', 'plugin:weread', 'record', 'auto', 'history'])
    expect(ids(shownRight(ITEMS, toggleRight(c, 'outline', true)))).toEqual(ids(ITEMS))
  })

  it('拖「历史」到「网页」前面；拖到最后', () => {
    const c = moveRight(DEFAULT_SETTINGS.appearance.rightBar, ids(ITEMS), 'history', 'web')
    expect(ids(arrangeRight(ITEMS, c))).toEqual(['outline', 'related', 'history', 'web', 'plugin:weread', 'record', 'auto'])
    const d = moveRight(c, ids(arrangeRight(ITEMS, c)), 'outline', null)
    expect(ids(arrangeRight(ITEMS, d))).toEqual(['related', 'history', 'web', 'plugin:weread', 'record', 'auto', 'outline'])
  })

  it('排过以后新装的插件那一格：接在它默认前面那一格后面，不跑到最后', () => {
    const c = { order: ['history', 'outline', 'related', 'web', 'record', 'auto'], hidden: [] }
    expect(ids(arrangeRight(ITEMS, c))).toEqual(['history', 'outline', 'related', 'web', 'plugin:weread', 'record', 'auto'])
    // 卸掉的插件记在 order 里也不画
    expect(ids(arrangeRight(ITEMS.filter((x) => x.id !== 'plugin:weread'), { order: ['plugin:weread', 'history'], hidden: [] }))).toEqual(['outline', 'related', 'web', 'record', 'auto', 'history'])
  })

  it('读设置：坏的、旧的都回到默认，重复的去掉', () => {
    expect(normalizeRightBar(undefined)).toEqual({ order: [], hidden: [] })
    expect(normalizeRightBar({ order: ['a', 'a', 3, ''], hidden: 'x' })).toEqual({ order: ['a'], hidden: [] })
    expect(normalizeSettings({ appearance: { rightBar: { hidden: ['record'] } } }).appearance.rightBar).toEqual({ order: [], hidden: ['record'] })
    expect(normalizeSettings({}).appearance.rightBar).toEqual({ order: [], hidden: [] })
  })
})
