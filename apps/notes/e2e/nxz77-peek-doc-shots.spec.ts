/**
 * 交付图（task-nxz77：链接预览和打开文档同一套显示）。只在截图时跑：CN_SHOTS=目录，CN_SHOT_TONE=dark 截深色（不给是浅色）。平时跳过。
 * 修前图拿开发版编好的那一份跑同一个脚本（CN_E2E_MAIN，见 e2e/app.ts）。只认修前也有的类名（.pk、.pk-body），不认新加的。
 * 右栏 AI 380 宽；三处各弹一次：AI 回答里的链接（单点）、文档里 ⌘ 悬停双链、白板卡里的双链；再开这篇本身，和浮窗同宽对照。
 * 每处存一张整窗（<名>-<主题>.png）和一张只有浮窗的（<名>-pop-<主题>.png）。
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, type Locator, type Page, test } from '@playwright/test'
import { acts, launch, openAi, openNote, pane, type Running, widenRight } from './app'
import { ASK, SCRIPT, svmFiles } from './fixtures/svm-note'

const DIR = process.env.CN_SHOTS
const DARK = process.env.CN_SHOT_TONE === 'dark'
test.skip(!DIR, '只在截交付图时跑（CN_SHOTS=目录）')
const tone = DARK ? 'dark' : 'light'
/** 窗口大小（CN_SHOT_SIZE=1280x800 查小窗口），默认 1440×900 */
const [WW, WH] = (process.env.CN_SHOT_SIZE ?? '1440x900').split('x').map(Number) as [number, number]

const layer = (page: Page, d: number) => page.locator(`.pk[data-depth="${d}"]`)

async function whole(run: Running, name: string) {
  await run.page.waitForTimeout(600)
  const b64 = await run.app.evaluate(async ({ BrowserWindow }) => (await BrowserWindow.getAllWindows()[0]!.webContents.capturePage()).toPNG().toString('base64'))
  writeFileSync(join(DIR!, `${name}-${tone}.png`), Buffer.from(b64, 'base64'))
}

/** 浮窗那一块（连投影外 12） */
async function pop(run: Running, name: string) {
  const b = (await layer(run.page, 0).boundingBox())!
  await run.page.screenshot({ path: join(DIR!, `${name}-pop-${tone}.png`), clip: { x: b.x - 12, y: b.y - 12, width: b.width + 24, height: b.height + 24 } })
}

/** 浮窗里的图都加载完（修前没有图，不等） */
async function settle(page: Page) {
  await expect(layer(page, 0)).toBeVisible()
  await page.waitForTimeout(400)
  await layer(page, 0)
    .locator('img')
    .evaluateAll((imgs) => Promise.all(imgs.map((i) => ((i as HTMLImageElement).complete ? null : new Promise((r) => i.addEventListener('load', r, { once: true }))))))
  await page.waitForTimeout(300)
}

test('交付图', async () => {
  test.setTimeout(180_000)
  mkdirSync(DIR!, { recursive: true })
  const script = join(DIR!, `script-${tone}.json`)
  writeFileSync(script, JSON.stringify(SCRIPT))
  const run = await launch(svmFiles(), { CN_AI_FAKE: '1', CN_FAKE_SCRIPT: script, CN_FAKE_SAY_MS: '0' }, (vault) => {
    const ud = join(vault, '..', 'user-data')
    mkdirSync(ud, { recursive: true })
    writeFileSync(join(ud, 'settings.json'), JSON.stringify({ appearance: { followSystem: false, skin: DARK ? 'petrol' : 'sky', frame: 'b', winBg: 'aurora' } }))
  })
  const { page } = run
  try {
    await run.app.evaluate(({ BrowserWindow }, [w, h]) => BrowserWindow.getAllWindows()[0]!.setContentSize(w!, h!), [WW, WH])
    await expect.poll(() => page.evaluate(() => innerHeight)).toBe(WH)

    // 1 AI 回答里的链接：单点弹预览（右栏 380 宽）
    await openNote(page, '随手')
    await openAi(page)
    const chat = page.getByRole('complementary', { name: 'AI 对话' })
    const w = (await chat.boundingBox())!.width
    if (Math.abs(w - 380) > 2) await widenRight(page, 380 - w)
    const ta = chat.getByRole('textbox', { name: '问 AI' })
    await ta.fill(ASK)
    await ta.press('Enter')
    const link = chat.getByTestId('ai-msg').last().locator('a.cite', { hasText: 'SVM 问答' })
    await expect(link).toBeVisible({ timeout: 15_000 })
    await link.click()
    await settle(page)
    await whole(run, '1-ai')
    await pop(run, '1-ai')
    // 浮窗正文多宽、视频卡离浮窗顶多远、浮窗多高：第 4 张照这个截打开的这篇
    const popText = (await layer(page, 0).locator('.cm-content').boundingBox())!.width
    const popBox = (await layer(page, 0).boundingBox())!
    // 修前浮窗里没有视频卡（不等）
    const vcard = layer(page, 0).locator('[data-part="视频卡"]')
    const popTop = (await vcard.count()) ? (await vcard.boundingBox())!.y - popBox.y : 100
    const popH = popBox.height
    /** 视频卡、时刻块、提示块、表格的宽高：和第 4 张打开的这篇比（修前浮窗里没有的记 null） */
    const sizes = async (root: Locator) => {
      const out: Record<string, number[] | null> = {}
      for (const [k, sel] of [['视频卡', '[data-part="视频卡"]'], ['时刻块', '[data-part="时刻块"]'], ['提示块', '.cm-callout'], ['标题', '.cm-line:has-text("间隔是什么")']] as const) {
        const l = root.locator(sel).first()
        const b = (await l.count()) ? await l.boundingBox() : null
        out[k] = b ? [Math.round(b.width), Math.round(b.height)] : null
      }
      return out
    }
    const popSizes = await sizes(layer(page, 0))
    await page.keyboard.press('Escape')
    await expect(page.getByTestId('peek')).toHaveCount(0)

    // 1b 浮窗滚到底（看得到表格、普通图片、双链；右下角那一块）
    await link.click()
    await settle(page)
    await layer(page, 0).locator('.pk-body').evaluate((el) => (el.scrollTop = el.scrollHeight))
    await settle(page)
    await pop(run, '1b-ai-end')
    // 1c 指着浮窗里的链接：变强调色（点一下再套一层）
    await layer(page, 0).locator('.cm-link', { hasText: '逻辑回归' }).hover()
    await page.waitForTimeout(300)
    await pop(run, '1c-ai-hover')
    await page.keyboard.press('Escape')

    // 2 文档里 ⌘ 悬停双链
    await openNote(page, '机器学习目录')
    const wiki = pane(page).locator('.cm-wikilink', { hasText: /^SVM 问答$/ })
    await wiki.hover()
    await page.keyboard.down('Meta')
    await settle(page)
    await whole(run, '2-hover')
    await pop(run, '2-hover')
    await page.keyboard.up('Meta')
    await page.keyboard.press('Escape')
    await expect(page.getByTestId('peek')).toHaveCount(0)

    // 3 白板卡里的双链
    await openNote(page, '复习白板')
    await acts(page).getByRole('tab', { name: '白板' }).click()
    const bl = pane(page).getByTestId('doc-board').locator('a.cite', { hasText: 'SVM 问答' })
    await bl.hover()
    await page.keyboard.down('Meta')
    await settle(page)
    await whole(run, '3-board')
    await pop(run, '3-board')
    await page.keyboard.up('Meta')
    await page.keyboard.press('Escape')
    await expect(page.getByTestId('peek')).toHaveCount(0)

    // 4 打开这篇本身：中间栏的正文收到和浮窗正文一样宽，截浮窗那么大的一块（正文左右各留浮窗的 30），和 1-ai-pop 并排比
    await openNote(page, 'SVM 问答')
    const doc = pane(page).locator('.cm-content').first()
    await expect(pane(page).locator('[data-part="时刻块"]').first()).toBeVisible()
    for (let i = 0; i < 4; i++) {
      const cw = (await doc.boundingBox())!.width
      if (Math.abs(cw - popText) < 1) break
      const size = await run.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.getContentSize())
      await run.app.evaluate(({ BrowserWindow }, [wd, h]) => BrowserWindow.getAllWindows()[0]!.setContentSize(wd!, h!), [Math.round(size[0]! - (cw - popText)), WH])
      await page.waitForTimeout(500)
    }
    // 标题下面那一行和浮窗头上一行对齐：从视频卡往上 popTop 处起截
    const card = (await pane(page).locator('[data-part="视频卡"]').boundingBox())!
    const cb = (await doc.boundingBox())!
    await page.waitForTimeout(400)
    writeFileSync(join(DIR!, `sizes-${tone}.json`), JSON.stringify({ 浮窗: popSizes, 打开: await sizes(pane(page)) }, null, 1))
    await page.screenshot({ path: join(DIR!, `4-open-${tone}.png`), clip: { x: cb.x - 30 - 12, y: card.y - popTop - 12, width: popText + 60 + 24, height: popH + 24 } })
  } finally {
    await run.close()
  }
})
