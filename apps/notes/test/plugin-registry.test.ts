// @vitest-environment jsdom
// 软件里真的插件表：插件的界面代码只在软件里跑，要有 window、document（jsdom 给），preload 交的 window.cn、cnPlugins 这里没有，各模块加载时只看一眼在不在
import { describe, expect, it } from 'vitest'
import { checkPlugins, keyClashes } from '../src/renderer/plugins/frame'

describe('软件里现在的插件表', () => {
  it('登记得对，默认键谁也不撞；双语翻译、拦广告已经挪到新外壳（彩色图标、一排里的一颗、小窗、设置整页都有）', async () => {
    const { PLUGINS } = await import('../src/renderer/plugins/index')
    expect(checkPlugins(PLUGINS)).toEqual([])
    expect(keyClashes(PLUGINS)).toEqual([])
    for (const id of ['translate', 'adblock']) {
      const p = PLUGINS.find((x) => x.id === id)!
      expect(p.logo && p.action && p.popup && p.settingsPages?.[0]?.pages.length).toBeTruthy()
    }
  })
})
