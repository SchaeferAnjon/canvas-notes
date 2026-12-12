// @vitest-environment jsdom
// 软件里真的插件表：插件的界面代码只在软件里跑，要有 window、document（jsdom 给），preload 交的 window.cn、cnPlugins 这里没有，各模块加载时只看一眼在不在
import { describe, expect, it } from 'vitest'
import { checkPlugins, keyClashes } from '../src/renderer/plugins/frame'

describe('软件里现在的插件表', () => {
  it('登记得对，默认键谁也不撞；视频、翻译、拦广告、书签管家已经挪到新外壳（彩色图标、一排里的一颗、小窗、设置整页都有）；顺序是剪藏、视频、翻译、拦广告、微信读书、书签管家、课程笔记（task-29yit，暂排最后，等插件位置那件统一定）', async () => {
    const { PLUGINS } = await import('../src/renderer/plugins/index')
    expect(checkPlugins(PLUGINS)).toEqual([])
    expect(keyClashes(PLUGINS)).toEqual([])
    expect(PLUGINS.map((p) => p.id)).toEqual(['clip', 'video', 'translate', 'adblock', 'weread', 'bookmarks', 'course-notes'])
    for (const id of ['video', 'translate', 'adblock', 'bookmarks', 'course-notes']) {
      const p = PLUGINS.find((x) => x.id === id)!
      expect(p.logo && p.action && p.popup && p.settingsPages?.[0]?.pages.length).toBeTruthy()
    }
  })
})
