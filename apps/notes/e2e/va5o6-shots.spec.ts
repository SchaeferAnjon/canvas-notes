/**
 * task-va5o6 交付页的修前修后截图（文档、白板、大 GIF 提示、设置里的大文件）：同一份脚本在修前、修后的代码上各跑一次，
 * CN_SHOTS=<目录>，CN_SHOT_TAG=before|after 写进文件名，CN_SHOT_TONE=dark 换深色。每张图旁边写一份 <图>.boxes.json（交付页圈哪一块）。平时跳过。
 * 样本全是编的：脚本画的 GIF、测试用的两段短片。
 */
import { expect, test, type Locator, type Page } from '@playwright/test'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { acts, launch, openNote, pane, type Running } from './app'
import { bigGif } from './fixtures/gif'
import { shotTone } from './shots'

test.skip(!process.env.CN_SHOTS, '只在截交付图时跑（CN_SHOTS=目录）')

const FIX = join(__dirname, 'fixtures')
const NOTE = '# 产品演示\n\n登录流程的录屏，没有声音，十秒以内。\n\n![登录流程](附件/产品演示/登录流程.mp4)\n\n新功能讲解，有声音。\n\n![[讲解.mp4]]\n\n下面放刚录的动图。\n'
const tag = process.env.CN_SHOT_TAG ?? 'after'
const dark = process.env.CN_SHOT_TONE === 'dark'
const file = (name: string) => `${name}-${tag}${dark ? '-dark' : ''}.png`

/** 截整个窗口，旁边写圈的框（窗口像素换成图上的像素） */
async function shot(run: Running, name: string, boxes: { what: string; el: Locator }[]) {
  await run.page.waitForTimeout(600)
  const b64 = await run.app.evaluate(async ({ BrowserWindow }) => (await BrowserWindow.getAllWindows()[0]!.webContents.capturePage()).toPNG().toString('base64'))
  const png = Buffer.from(b64, 'base64')
  const w = png.readUInt32BE(16)
  const h = png.readUInt32BE(20)
  const k = w / (await run.page.evaluate(() => window.innerWidth))
  const items: { n: number; box: number[]; color: string; what: string }[] = []
  for (const b of boxes) {
    if (!(await b.el.count())) continue
    const r = await b.el.first().boundingBox()
    if (!r) continue
    items.push({ n: items.length + 1, box: [r.x, r.y, r.width, r.height].map((v) => Math.round(v * k)), color: 'red', what: b.what })
  }
  writeFileSync(join(process.env.CN_SHOTS!, file(name)), png)
  writeFileSync(join(process.env.CN_SHOTS!, file(name).replace(/\.png$/, '.boxes.json')), JSON.stringify({ size: [w, h], items }, null, 1))
}

/** 访达里拖进来一张 25 MB 的 GIF（字节用 base64 交给页面，修前的代码也能用） */
async function dropGif(page: Page, gif: Buffer, name: string) {
  const end = (await pane(page).locator('.cm-content .cm-line').last().boundingBox())!
  await page.evaluate(
    ({ b64, name, x, y }) => {
      const bin = atob(b64)
      const bytes = new Uint8Array(bin.length)
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i)
      const dt = new DataTransfer()
      dt.items.add(new File([bytes], name, { type: 'image/gif' }))
      const at = document.elementFromPoint(x, y)!
      at.dispatchEvent(new DragEvent('dragover', { dataTransfer: dt, clientX: x, clientY: y, bubbles: true, cancelable: true }))
      at.dispatchEvent(new DragEvent('drop', { dataTransfer: dt, clientX: x, clientY: y, bubbles: true, cancelable: true }))
    },
    { b64: gif.toString('base64'), name, x: end.x + 20, y: end.y + end.height / 2 },
  )
}

test('文档、白板、大 GIF 提示、设置里的大文件', async () => {
  test.setTimeout(120_000)
  const run = await launch(
    {
      '产品演示.md': NOTE,
      '附件/产品演示/登录流程.mp4': readFileSync(join(FIX, 'clip-silent.mp4')),
      '附件/产品演示/讲解.mp4': readFileSync(join(FIX, 'clip-sound.mp4')),
    },
    { CN_GIF_FIRST_MS: '600000' },
  )
  const { page } = run
  try {
    await run.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setSize(1440, 900))
    await shotTone(page)
    await openNote(page, '产品演示')
    const figs = pane(page).locator('.cm-content .cm-image')
    // 修前 ![[讲解.mp4]] 不认，画成一行字
    await expect(figs.first()).toBeVisible()
    await page.waitForTimeout(1500)
    const second = tag === 'after' ? figs.nth(1) : pane(page).locator('.cm-content .cm-line', { hasText: '讲解.mp4' })
    await shot(run, 'doc', [
      { what: '没有声音、十秒以内的短片：自己循环放，静音，平时没有控制条', el: figs.nth(0) },
      { what: '有声音的视频（![[讲解.mp4]] 写法）：露控制条，点了才放', el: second },
    ])

    await acts(page).getByRole('tab', { name: '白板' }).click()
    const board = pane(page).getByTestId('doc-board')
    await expect(board).toBeVisible()
    await page.waitForTimeout(1500)
    const cards = board.locator('.db-card').filter({ has: page.locator('.db-img, .db-lnk') })
    await shot(run, 'board', [
      { what: '白板上的短片卡：自己循环放', el: cards.nth(0) },
      { what: '白板上的讲解视频卡：露控制条，点了才放', el: cards.nth(1) },
    ])

    await acts(page).getByRole('tab', { name: '文档' }).click()
    await expect(pane(page).locator('.cm-content')).toBeVisible()
    await dropGif(page, bigGif({ frames: 76 }), '新录的动图.gif')
    const ask = page.getByTestId('toast').filter({ hasText: '转成视频约' })
    // 修后：几秒内出提示；修前没有提示，等 6 秒照样截（图已经放进文档）
    await ask.waitFor({ timeout: tag === 'after' ? 20_000 : 6000 }).catch(() => undefined)
    await pane(page).locator('.cm-content .cm-image').last().scrollIntoViewIfNeeded()
    await shot(run, 'toast', [
      { what: '拖进一张 25 MB 的 GIF：底栏的提示写大小和转成视频约多大，带「不用」「转换」', el: ask },
      { what: '刚拖进来的 GIF', el: pane(page).locator('.cm-content .cm-image').last() },
    ])

    if (tag === 'after') {
      await page.getByTestId('toast').getByRole('button', { name: '不用', exact: true }).click()
      await page.keyboard.press('Meta+,')
      await page.getByRole('navigation', { name: '设置分页' }).getByRole('button', { name: 'Git 和同步', exact: true }).click()
      const row = page.locator('[data-row="largeFiles"]')
      await expect(row.locator('li')).toHaveCount(1)
      await row.scrollIntoViewIfNeeded()
      await shot(run, 'settings', [{ what: '设置 › Git 和同步「大文件」：库里大于 20 MB 的文件，GIF 右边「转换」', el: row }])
    }
  } finally {
    await run.close()
  }
})
