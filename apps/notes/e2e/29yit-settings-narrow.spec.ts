// 插件设置整页右栏的字一个字一行竖着折（用户 0.5.21 报的，task-29yit）：A 里设置是中间的标签，右栏网页开着时中间只剩四百来宽，
// 右边那一页一行照旧「左边名字和说明、右边 220 一列控件」，字那一栏被挤到 0。修在共用的设置框架（@cn/design 的 settings.css：
// 这一页窄时一行改成上下排、侧栏让到 36%）。
// 这里真点：A、B 两种界面风格，窗口 1440、1000、800 宽，右栏网页关着、开着、占满（B），开每颗有设置整页的插件的每一页和设置 › 插件，
// 量右边这一页里每段字：折成两行以上的，每行都要比两个字宽；右边这一页不横着滚。
import { expect, test, type Page } from '@playwright/test'
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { launch, rail } from './app'

/** 右边这一页里折成两行以上、又窄过两个字的字（「名字 宽 行数 开头几个字」）；微信读书老的那一块（.wr-acct）微信读书那条线在换成设置整页，不量 */
const squeezed = (page: Page) =>
  page.evaluate(() => {
    const bad: string[] = []
    const body = document.querySelector('.set .set-body') as HTMLElement
    const walker = document.createTreeWalker(body, NodeFilter.SHOW_TEXT)
    while (walker.nextNode()) {
      const n = walker.currentNode as Text
      const s = (n.textContent ?? '').trim()
      const el = n.parentElement!
      if (s.length < 3 || el.closest('.wr-acct')) continue
      const r = document.createRange()
      r.selectNodeContents(n)
      const lines = [...r.getClientRects()].filter((x) => x.width > 0)
      if (lines.length < 2) continue
      const fs = parseFloat(getComputedStyle(el).fontSize)
      const w = Math.max(...lines.map((x) => x.width))
      if (w <= fs * 2) bad.push(`${el.className || el.tagName} 宽 ${Math.round(w)} ${lines.length} 行「${s.slice(0, 12)}」`)
    }
    if (body.scrollWidth > body.clientWidth + 1) {
      const edge = body.getBoundingClientRect().right
      const wide = [...body.querySelectorAll('*')].filter((e) => e.getBoundingClientRect().right > edge + 1).map((e) => `${e.tagName}.${(e as HTMLElement).className}`).slice(0, 4)
      bad.push(`横着滚：${body.scrollWidth} > ${body.clientWidth}（${wide.join('、')}）`)
    }
    return bad
  })

const PLUGINS = ['剪藏', '视频', '翻译', '拦广告', '课程笔记']
/** 右栏网页占满 / 还原（网页标签头上那颗） */
const full = async (page: Page) => {
  await page.locator('.dhead:has([data-testid="dtab-web"]) .maxbtn').click()
  await page.waitForTimeout(400)
}

for (const frame of ['a', 'b'] as const) {
  test(`界面风格 ${frame.toUpperCase()}：各种窗口宽度、右栏开关和占满下，插件设置整页每一页、设置 › 插件的字都不竖着折`, async () => {
    test.setTimeout(240_000)
    const run = await launch({ 'a.md': '# a\n' }, {}, (vault) => {
      const ud = join(dirname(vault), 'user-data')
      mkdirSync(ud, { recursive: true })
      writeFileSync(join(ud, 'settings.json'), JSON.stringify({ appearance: { followSystem: false, skin: 'sakura', frame } }))
    })
    const { page, app } = run
    const bad: string[] = []
    const close = async () => {
      // B 的 ×（网页占满时 Esc 先退出占满）；A 里设置是中间的标签，⌘W 关
      if (frame === 'b') await page.locator('.set .set-x').click()
      else await page.keyboard.press('Meta+w')
      await expect(page.locator('.set')).toHaveCount(0)
    }
    try {
      for (const [w, h] of [
        [1440, 900],
        [1000, 700],
        [800, 600],
      ] as const) {
        await app.evaluate(({ BrowserWindow }, s) => BrowserWindow.getAllWindows()[0]!.setContentSize(s.w, s.h), { w, h })
        // A 里设置是中间的标签，网页占满时中间整个让给网页，没有「占满时开设置」这回事
        for (const web of frame === 'a' ? (['关', '开'] as const) : (['关', '开', '占满'] as const)) {
          if (web === '开') await rail(page).getByRole('button', { name: '网页', exact: true }).click()
          if (web === '占满') await full(page)
          for (const name of [...PLUGINS, null]) {
            await page.keyboard.press('Meta+,')
            const set = page.locator('.set')
            await expect(set).toBeVisible()
            await set.getByRole('navigation').getByRole('button', { name: '插件', exact: true }).click()
            const pages = name ? null : ['插件']
            if (name) await set.getByRole('button', { name: `${name} 设置`, exact: true }).click()
            for (const pg of pages ?? await set.locator('.set-nav .si').allTextContents()) {
              if (name) await set.locator('.set-nav .si').filter({ hasText: pg }).first().click()
              await expect(set.getByTestId('settings-head').first()).toBeVisible()
              for (const b of await squeezed(page)) bad.push(`${w}×${h} 网页${web} ${name ?? '设置'} › ${pg}：${b}`)
            }
            await close()
          }
          if (web === '占满') {
            await full(page)
            await rail(page).getByRole('button', { name: '网页', exact: true }).click()
          }
        }
      }
      expect(bad).toEqual([])
    } finally {
      await run.close()
    }
  })
}
