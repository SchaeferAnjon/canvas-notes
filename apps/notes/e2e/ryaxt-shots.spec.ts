// 交付图（task-ryaxt）：右栏 AI 问一句（带一句引用、一张图），点「插进文档」，拍整个窗口。浅色天青、深色石油蓝各一张。
// 只拍不查（修前那一版也用这一份拍）：CN_SHOTS=目录 CN_SHOT_TAG=before|after。无头、假 AI、临时库。
import { expect, test, type Locator, type Page } from '@playwright/test'
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { launch, openAi, openNote, pane, sendButton, waitSaved, widenRight } from './app'
import { solidPng } from './fixtures/png'

const SHOTS = process.env.CN_SHOTS
const TAG = process.env.CN_SHOT_TAG ?? 'after'
const PNG = [...solidPng(240, 120, [70, 150, 200])]
const AI_BOX = 'aside [data-testid="ai-input"] textarea'
const NOTE = '# 跑步计划\n\n这周想把早上跑步固定下来，先记下 AI 怎么说。\n\n## 其他\n\n周末去图书馆。\n'
const chat = (page: Page) => page.getByRole('complementary', { name: 'AI 对话' })

async function drag(page: Page, scope: Locator, from: string, to: string) {
  const pts = await scope.evaluate(
    (root, [a, b]) => {
      const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
      const at = (s: string, end: boolean) => {
        w.currentNode = root
        while (w.nextNode()) {
          const n = w.currentNode as Text
          const i = n.data.indexOf(s)
          if (i < 0) continue
          const r = document.createRange()
          const k = end ? i + s.length - 1 : i
          r.setStart(n, k)
          r.setEnd(n, k + 1)
          const q = r.getBoundingClientRect()
          return end ? { x: q.right - 1, y: q.top + q.height / 2 } : { x: q.left + 1, y: q.top + q.height / 2 }
        }
        throw new Error('没有这句：' + s)
      }
      return [at(a!, false), at(b!, true)]
    },
    [from, to],
  )
  await page.mouse.move(pts[0]!.x, pts[0]!.y)
  await page.mouse.down()
  await page.mouse.move(pts[1]!.x, pts[1]!.y, { steps: 8 })
  await page.mouse.up()
}

for (const look of [
  { name: 'light', skin: 'sky' },
  { name: 'dark', skin: 'petrol' },
]) {
  test(`插进文档交付图（${look.name}）`, async () => {
    test.skip(!SHOTS, '只在拍交付图时跑')
    test.setTimeout(180_000)
    const run = await launch({ '跑步计划.md': NOTE }, { CN_AI_FAKE: '1' }, (v) => {
      const ud = join(dirname(v), 'user-data')
      mkdirSync(ud, { recursive: true })
      writeFileSync(join(ud, 'settings.json'), JSON.stringify({ appearance: { followSystem: false, skin: look.skin, frame: 'b', winBg: 'aurora' } }))
    })
    const { page } = run
    try {
      await run.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setContentSize(1440, 900))
      await expect.poll(() => page.evaluate(() => innerHeight)).toBe(900)
      await openNote(page, '跑步计划')
      await openAi(page)
      await widenRight(page, 80)
      const box = chat(page).getByRole('textbox', { name: '问 AI' })
      await box.fill('把这周总结成三句话')
      await box.press('Enter')
      await expect(sendButton(chat(page))).toBeVisible({ timeout: 30_000 })
      const first = chat(page).getByTestId('ai-msg').last()
      await expect(first.locator('.txt')).toContainText('下周要把论文计划')
      // 引用回答里的一句、贴一张图，再问
      await drag(page, first.locator('.txt'), '周三', '下来了。')
      await page.getByRole('toolbar', { name: '选中内容' }).getByRole('button', { name: /^引用/ }).click()
      await page.evaluate(
        ([sel, bytes]) => {
          const el = document.querySelector(sel as string) as HTMLElement
          el.focus()
          const dt = new DataTransfer()
          dt.items.add(new File([new Uint8Array(bytes as number[])], 'image.png', { type: 'image/png' }))
          el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }))
        },
        [AI_BOX, PNG] as const,
      )
      await expect(chat(page).getByTestId('ai-mat')).toHaveCount(2)
      await box.press('End')
      await page.keyboard.type('这两样有什么关系？')
      await box.press('Enter')
      await expect(chat(page).getByTestId('ai-msg')).toHaveCount(2)
      await expect(sendButton(chat(page))).toBeVisible({ timeout: 30_000 })
      const second = chat(page).getByTestId('ai-msg').last()
      await expect(second.locator('.txt')).toContainText('这是测试回答')
      // 光标放在第一段末尾，点「插进文档」
      await pane(page).locator('.cm-content').getByText('先记下 AI 怎么说。').click()
      await page.keyboard.press('End')
      await second.hover()
      await second.getByTestId('ai-ans-acts').getByRole('button', { name: '插进文档' }).click()
      await expect(page.getByText(/已插入《跑步计划》/).first()).toBeVisible()
      await waitSaved(page)
      await page.mouse.move(5, 5)
      await page.waitForTimeout(1500)
      await pane(page).locator('.cm-scroller').evaluate((el) => el.scrollTo({ top: 0 }))
      await page.waitForTimeout(500)
      mkdirSync(SHOTS!, { recursive: true })
      writeFileSync(join(SHOTS!, `${TAG}-${look.name}.png`), await page.screenshot())
    } finally {
      await run.close()
    }
  })
}
