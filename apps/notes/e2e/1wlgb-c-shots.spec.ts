// 图片原比例最高 400 的交付截图（task-1wlgb）：CN_SHOTS=<目录> CN_IMG_DIR=<五张测试图> 时才跑；CN_TAG=before|after 写进文件名，
// 修前用开发版编好的那一份（CN_E2E_MAIN）。薄荷（浅）、墨夜（深）各一套，窗口 1440 × 900：打开的文档、链接预览浮窗、白板，
// 导出的 PDF 另存一份（纸一律浅色，只印一次）。
import { expect, test } from '@playwright/test'
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { acts, launch, openNote, pane, type Running } from './app'
import { armMenus, pickMenu } from './menu'

const DIR = process.env.CN_SHOTS
const TAG = process.env.CN_TAG ?? 'after'
const IMGS = process.env.CN_IMG_DIR ?? ''
test.skip(!DIR, '只在截交付图时跑（CN_SHOTS）')

const img = (n: string) => (IMGS ? readFileSync(join(IMGS, n)) : '')
const NOTE = ['# 图片显示', '', '一张手机长截图（1:4）。', '', '![长截图](附件/图片显示/long-1x4.png)', '', '一张横图（16:9）。', '', '![横图](附件/图片显示/wide-16x9.png)', '', '一个图标（64 × 64）。', '', '![图标](附件/图片显示/icon-64.png)', '', '一张正方形的图。', '', '![正方形](附件/图片显示/square-1x1.png)', '', '结尾。', ''].join('\n')
const VAULT = {
  '图片显示.md': NOTE,
  '链接.md': '# 链接\n\n看 [[图片显示]] 这篇。\n',
  '截图如下.md': '# 截图如下\n\n聊天记录截图如下：\n\n![长截图](附件/图片显示/long-1x4.png)\n\n结尾。\n',
  '写了宽.md': '# 写了宽\n\n一张写了 300 宽的竖图。\n\n![竖图|300](附件/图片显示/long-1x4.png)\n\n结尾。\n',
  '附件/图片显示/long-1x4.png': img('long-1x4.png'),
  '附件/图片显示/wide-16x9.png': img('wide-16x9.png'),
  '附件/图片显示/icon-64.png': img('icon-64.png'),
  '附件/图片显示/square-1x1.png': img('square-1x1.png'),
}

const NUM: Record<string, number> = { 长截图: 1, 横图: 2, 图标: 3, 正方形: 4, 竖图: 1 }
const WHAT: Record<string, string> = { 长截图: '1:4 的手机长截图', 横图: '16:9 的横图', 图标: '64 × 64 的小图标', 正方形: '正方形的图', 竖图: '写了 300 宽的竖图' }

/** 截一张整窗，另写 <名>.png.boxes.json：看得见的每张图一个框（同一张图修前修后同一个号），交付页拿它对照 */
async function shot(run: Running, name: string, imgSel?: string) {
  mkdirSync(DIR!, { recursive: true })
  await run.page.waitForTimeout(600)
  if (imgSel) {
    const items = await run.page.locator(imgSel).evaluateAll((els) =>
      els.flatMap((e) => {
        // 只框看得见的那一截：裁到它所在那一栏（文档栏、白板、浮窗正文）里
        const r = e.getBoundingClientRect()
        const c = e.closest('.pk-body, .board-wrap, .pane')!.getBoundingClientRect()
        const x = Math.max(0, c.left, r.left), y = Math.max(0, c.top, r.top), x2 = Math.min(innerWidth, c.right, r.right), y2 = Math.min(innerHeight, c.bottom, r.bottom)
        return x2 - x > 8 && y2 - y > 30 ? [{ alt: (e as HTMLImageElement).alt, box: [x, y, x2 - x, y2 - y].map((v) => Math.round(v * devicePixelRatio)) }] : []
      }),
    )
    const dpr = await run.page.evaluate(() => devicePixelRatio)
    const boxes = items.filter((i) => NUM[i.alt]).map((i) => ({ n: NUM[i.alt], box: i.box, what: WHAT[i.alt] }))
    writeFileSync(join(DIR!, `${name}.png.boxes.json`), JSON.stringify({ size: [1440 * dpr, 900 * dpr], items: boxes }, null, 1))
  }
  const b64 = await run.app.evaluate(async ({ BrowserWindow }) => (await BrowserWindow.getAllWindows()[0]!.webContents.capturePage()).toPNG().toString('base64'))
  writeFileSync(join(DIR!, `${name}.png`), Buffer.from(b64, 'base64'))
}

for (const tone of ['light', 'dark'] as const)
  test(`图片原比例最高 400 · ${TAG} · ${tone}`, async () => {
    test.setTimeout(240_000)
    const run = await launch(VAULT, {}, (vault) => {
      const ud = join(dirname(vault), 'user-data')
      mkdirSync(ud, { recursive: true })
      writeFileSync(join(ud, 'settings.json'), JSON.stringify({ appearance: { followSystem: false, skin: tone === 'light' ? 'mint' : 'ink' } }))
    })
    const { page, app } = run
    try {
      await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setContentSize(1440, 900))
      // 打开的文档：篇首（长截图、横图）
      await openNote(page, '图片显示')
      const imgs = pane(page).locator('.cm-content .cm-image img')
      await expect(imgs.first()).toBeVisible()
      await expect.poll(() => imgs.first().evaluate((e: HTMLImageElement) => e.complete && e.naturalWidth)).toBeTruthy()
      await shot(run, `doc-${TAG}-${tone}`, '.pane:not([hidden]) .cm-content .cm-image img')
      // 篇尾（图标、正方形）：图标那一段停在上面
      await pane(page).locator('.cm-content').evaluate((c) => {
        let s: Element | null = c
        while (s && !(s.scrollHeight > s.clientHeight + 2 && /auto|scroll/.test(getComputedStyle(s).overflowY))) s = s.parentElement
        if (s) s.scrollTop = s.scrollHeight
      })
      await page.waitForTimeout(300)
      await pane(page).locator('.cm-content .cm-image img[alt="图标"]').evaluate((img) => {
        let s: Element | null = img
        while (s && !(s.scrollHeight > s.clientHeight + 2 && /auto|scroll/.test(getComputedStyle(s).overflowY))) s = s.parentElement
        if (s) s.scrollTop += img.getBoundingClientRect().top - s.getBoundingClientRect().top - 90
      })
      await shot(run, `doc-end-${TAG}-${tone}`, '.pane:not([hidden]) .cm-content .cm-image img')
      // 点长截图看大图
      if (TAG === 'after' && tone === 'light') {
        await pane(page).locator('.cm-content').evaluate((c) => {
          let s: Element | null = c
          while (s && !(s.scrollHeight > s.clientHeight + 2 && /auto|scroll/.test(getComputedStyle(s).overflowY))) s = s.parentElement
          if (s) s.scrollTop = 0
        })
        await page.waitForTimeout(300)
        await imgs.first().click()
        await expect(page.getByRole('dialog', { name: '查看大图' }).locator('img')).toBeVisible()
        await shot(run, `bigview-${TAG}-${tone}`)
        await page.keyboard.press('Escape')
      }
      // 链接预览浮窗
      await openNote(page, '链接')
      await pane(page).locator('.cm-wikilink', { hasText: /^图片显示$/ }).hover()
      await page.keyboard.down('Meta')
      const pk = page.locator('.pk[data-depth="0"]')
      await expect(pk.locator('.pk-t')).toHaveText('图片显示')
      await page.keyboard.up('Meta')
      await expect.poll(() => pk.locator('.cm-image img').first().evaluate((e: HTMLImageElement) => e.complete && e.naturalWidth)).toBeTruthy()
      await shot(run, `peek-${TAG}-${tone}`, '.pk .cm-image img')
      await page.keyboard.press('Escape')
      // 白板
      await openNote(page, '图片显示')
      await acts(page).getByRole('tab', { name: '白板' }).click()
      const board = pane(page).getByTestId('doc-board')
      await expect(board.locator('.db-img img').first()).toBeVisible()
      await page.waitForTimeout(800)
      await shot(run, `board-${TAG}-${tone}`, '.db-img img')
      await acts(page).getByRole('tab', { name: '文档' }).click()
      // 导出 PDF（纸一律浅色，只印浅色那一次）
      if (tone === 'light') {
        const out = mkdtempSync(join(tmpdir(), 'cn-export-'))
        await app.evaluate(({ dialog }, out) => {
          dialog.showSaveDialog = (async (...args: unknown[]) => {
            const opts = args.find((a): a is Electron.SaveDialogOptions => !!a && typeof a === 'object' && 'defaultPath' in a)!
            return { canceled: false, filePath: `${out}/${opts.defaultPath!.split('/').pop()}` }
          }) as typeof dialog.showSaveDialog
        }, out)
        await armMenus(run)
        await acts(page).getByRole('button', { name: '更多' }).click()
        await pickMenu(run, '导出 PDF…')
        const pdf = join(out, '图片显示.pdf')
        await expect.poll(() => existsSync(pdf), { timeout: 60_000 }).toBe(true)
        copyFileSync(pdf, join(DIR!, `pdf-${TAG}.pdf`))
      }
    } finally {
      await run.close()
    }
  })

// 后来补的三处（CN_EXTRA=1）：白板上冒号那句带上的图、白板双击看大图、写了宽的竖图。修前用上一版（CN_E2E_MAIN）
for (const tone of ['light', 'dark'] as const)
  test(`三处补齐 · ${TAG} · ${tone}`, async () => {
    test.skip(!process.env.CN_EXTRA, '只在 CN_EXTRA=1 时拍')
    test.setTimeout(240_000)
    const run = await launch(VAULT, {}, (vault) => {
      const ud = join(dirname(vault), 'user-data')
      mkdirSync(ud, { recursive: true })
      writeFileSync(join(ud, 'settings.json'), JSON.stringify({ appearance: { followSystem: false, skin: tone === 'light' ? 'mint' : 'ink' } }))
    })
    const { page, app } = run
    try {
      await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setContentSize(1440, 900))
      // 白板上冒号那句带上的图
      await openNote(page, '截图如下')
      await acts(page).getByRole('tab', { name: '白板' }).click()
      const board = pane(page).getByTestId('doc-board')
      await expect(board.locator('.db-card').first()).toBeVisible()
      await page.waitForTimeout(800)
      await shot(run, `lead-${TAG}-${tone}`, '.db-img img')
      // 修前那一版卡上只有说明：框那张卡
      const card = board.locator('.db-card', { hasText: '聊天记录截图如下' })
      const r = await card.evaluate((e) => { const b = e.getBoundingClientRect(); return [b.left, b.top, b.width, b.height].map((v) => Math.round(v * devicePixelRatio)) })
      writeFileSync(join(DIR!, `lead-${TAG}-${tone}.boxes.json`), JSON.stringify({ size: [2880, 1800], items: [{ n: 1, box: r, what: '「聊天记录截图如下：」和下面那张长截图并成的一张卡' }] }, null, 1))
      // 白板上双击图卡：看大图
      if (TAG === 'after') {
        await openNote(page, '图片显示')
        await acts(page).getByRole('tab', { name: '白板' }).click()
        const b2 = pane(page).getByTestId('doc-board')
        await b2.locator('.db-img img').first().dblclick()
        await expect(page.getByRole('dialog', { name: '查看大图' }).locator('img')).toBeVisible()
        await shot(run, `board-bigview-${TAG}-${tone}`)
        await page.keyboard.press('Escape')
      }
      // 写了宽的竖图
      await acts(page).getByRole('tab', { name: '文档' }).click().catch(() => undefined)
      await openNote(page, '写了宽')
      await expect(pane(page).locator('.cm-content .cm-image img').first()).toBeVisible()
      await page.waitForTimeout(500)
      await shot(run, `width-${TAG}-${tone}`, '.pane:not([hidden]) .cm-content .cm-image img')
    } finally {
      await run.close()
    }
  })
