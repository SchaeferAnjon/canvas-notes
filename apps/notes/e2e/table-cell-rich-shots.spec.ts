/**
 * 表格格子编辑时不露记号（用户选 B）的修前修后对照图：一张自造的读书会安排表，格子里有加粗、链接、双链、斜体、删除线、行内代码；
 * 点进带加粗和链接的一格、在加粗字中间打字，点带双链的、带删除线和代码的，深色主题再点一次。截表格那一块。
 * 只在截图时跑：CN_SHOTS=目录。修前修后各用对应的构建跑一次。
 */
import { expect, type Page, test } from '@playwright/test'
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { launch, openNote, pane } from './app'

const DIR = process.env.CN_SHOTS
test.skip(!DIR, '只在截对照图时跑（CN_SHOTS=目录）')
test.setTimeout(150_000)

const NOTE = `# 读书会安排

这学期每周读一章，下面是分工。

| 周次 | 读什么 | 谁带 | 备注 |
|---|---|---|---|
| 第 1 周 | 先读 [第三章](https://example.com/ch3) 的前半，**周五前**读完 | 小林 | 讨论记录放在 [[读书会/第三次讨论]] |
| 第 2 周 | 第四章，*可选*看附录 B | 阿哲 | ~~线上~~改到图书馆二楼，带上 \`notes.md\` |
| 第 3 周 | 第五章 | 小林 | **待定** |

最后一段。
`

const table = (page: Page) => pane(page).locator('[data-part="表格"]').first()

async function shot(page: Page, name: string) {
  await page.mouse.move(5, 5)
  await page.waitForTimeout(250)
  const b = (await table(page).boundingBox())!
  await page.screenshot({ path: join(DIR!, name), clip: { x: b.x - 24, y: b.y - 16, width: b.width + 48, height: b.height + 32 } })
}

/** 点格子里某串字的第 nth 个字右半边 */
async function clickAt(page: Page, row: number, col: number, needle: string, nth: number) {
  const p = await table(page)
    .locator(`[data-row="${row}"][data-col="${col}"]`)
    .evaluate(
      (el, [needle, nth]) => {
        const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT)
        for (let n = walk.nextNode(); n; n = walk.nextNode()) {
          const at = n.textContent!.indexOf(needle as string)
          if (at < 0) continue
          const r = document.createRange()
          r.setStart(n, at + (nth as number))
          r.setEnd(n, at + (nth as number) + 1)
          const b = r.getBoundingClientRect()
          return { x: b.left + b.width * 0.75, y: b.top + b.height / 2 }
        }
        throw new Error('没找到 ' + needle)
      },
      [needle, nth] as const,
    )
  await page.mouse.click(p.x, p.y)
  await expect.poll(() => page.evaluate(() => !!document.activeElement?.closest('.cm-cellin'))).toBe(true)
}

async function open(dark: boolean) {
  const run = await launch({ '读书会安排.md': NOTE }, {}, (vault) => {
    if (!dark) return
    const ud = join(dirname(vault), 'user-data')
    mkdirSync(ud, { recursive: true })
    writeFileSync(join(ud, 'settings.json'), JSON.stringify({ appearance: { followSystem: false, skin: 'petrol', frame: 'b', winBg: 'aurora' } }))
  })
  await run.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setSize(1440, 887))
  await openNote(run.page, '读书会安排')
  await expect(table(run.page).locator('tbody tr')).toHaveCount(3)
  return run
}

test('读书会表：点带加粗和链接的格子、在加粗字中间打字，点带双链的、带删除线和代码的，截表格', async () => {
  mkdirSync(DIR!, { recursive: true })
  const run = await open(false)
  const { page } = run
  try {
    await shot(page, '1-平时.png')
    await clickAt(page, 0, 1, '前半', 0)
    await shot(page, '2-点进加粗和链接.png')
    await page.keyboard.press('Escape')
    // 点「周五前」的「五」右半边，打「六」
    await clickAt(page, 0, 1, '周五前', 1)
    await page.keyboard.type('六')
    await shot(page, '3-加粗中间打字.png')
    await page.keyboard.press('Escape')
    await clickAt(page, 0, 3, '讨论记录', 1)
    await shot(page, '4-点进双链.png')
    await page.keyboard.press('Escape')
    await clickAt(page, 1, 3, '图书馆', 1)
    await shot(page, '5-点进删除线和代码.png')
  } finally {
    await run.close()
  }
})

test('深色主题：点带加粗和链接的格子，截表格', async () => {
  mkdirSync(DIR!, { recursive: true })
  const run = await open(true)
  const { page } = run
  try {
    await shot(page, '6-深色-平时.png')
    await clickAt(page, 0, 1, '前半', 0)
    await shot(page, '7-深色-点进去.png')
  } finally {
    await run.close()
  }
})
