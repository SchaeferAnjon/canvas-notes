// 文档里的图两种显示并排对比的截图（task-1wlgb）：CN_SHOTS=<目录> CN_IMG_DIR=<五张测试图> CN_VARIANT=A|B|C 时才跑。
// A 用开发版编好的那份（CN_E2E_MAIN）；B 是这条分支；C 在 B 上把最高改成 400（和文档里视频的最高一样），只为拍样子。
// 薄荷（浅）、墨夜（深）各一套，窗口 1440 × 900；普通宽（左栏开、右栏关）、窄（左右栏都开）。
import { expect, type Page, test } from '@playwright/test'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { launch, openAi, openNote, pane, type Running } from './app'

const DIR = process.env.CN_SHOTS
const V = process.env.CN_VARIANT ?? 'B'
const IMGS = process.env.CN_IMG_DIR ?? ''
test.skip(!DIR, '只在截对比图时跑（CN_SHOTS）')

const img = (n: string) => (IMGS ? readFileSync(join(IMGS, n)) : '')
const VAULT = {
  '图片显示.md': [
    '# 图片显示',
    '',
    '一张手机长截图（1:4）：',
    '',
    '![长截图](附件/图片显示/long-1x4.png)',
    '',
    '一张横图（16:9）：',
    '',
    '![横图](附件/图片显示/wide-16x9.png)',
    '',
    '一张照片（4:3）：',
    '',
    '![照片](附件/图片显示/photo-4x3.png)',
    '',
    '一个图标（64 × 64）：',
    '',
    '![图标](附件/图片显示/icon-64.png)',
    '',
    '一张正方形的图：',
    '',
    '![正方形](附件/图片显示/square-1x1.png)',
    '',
    '结尾。',
    '',
  ].join('\n'),
  '附件/图片显示/long-1x4.png': img('long-1x4.png'),
  '附件/图片显示/wide-16x9.png': img('wide-16x9.png'),
  '附件/图片显示/photo-4x3.png': img('photo-4x3.png'),
  '附件/图片显示/icon-64.png': img('icon-64.png'),
  '附件/图片显示/square-1x1.png': img('square-1x1.png'),
}

async function shot(run: Running, name: string) {
  mkdirSync(DIR!, { recursive: true })
  await run.page.waitForTimeout(500)
  const b64 = await run.app.evaluate(async ({ BrowserWindow }) => (await BrowserWindow.getAllWindows()[0]!.webContents.capturePage()).toPNG().toString('base64'))
  writeFileSync(join(DIR!, `${name}.png`), Buffer.from(b64, 'base64'))
}

// 文档滚的那一层：从正文往上找第一个真能滚的
const scroller = (page: Page) => pane(page).locator('.cm-content')
const scrollTo = (page: Page, end: boolean) =>
  scroller(page).evaluate((c, end) => {
    let e: Element | null = c
    while (e && !(e.scrollHeight > e.clientHeight + 2 && /auto|scroll/.test(getComputedStyle(e).overflowY))) e = e.parentElement
    if (e) e.scrollTop = end ? e.scrollHeight : 0
  }, end)
const measure = (page: Page) =>
  scroller(page).evaluate((c) => {
    let s: Element | null = c
    while (s && !(s.scrollHeight > s.clientHeight + 2 && /auto|scroll/.test(getComputedStyle(s).overflowY))) s = s.parentElement
    s = s ?? c
    const col = s.querySelector('.cm-content')!.getBoundingClientRect().width
    const imgs = [...s.querySelectorAll('.cm-image img')].map((e) => {
      const r = e.getBoundingClientRect()
      const i = e as HTMLImageElement
      return { alt: i.alt, x: Math.round(r.left), y: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height), nw: i.naturalWidth, nh: i.naturalHeight, fit: getComputedStyle(i).objectFit }
    })
    return { col: Math.round(col), colX: Math.round(s.querySelector('.cm-content')!.getBoundingClientRect().left), view: s.clientHeight, total: s.scrollHeight, imgs }
  })

for (const tone of ['light', 'dark'] as const)
  test(`图片显示 ${V} · ${tone}`, async () => {
    test.setTimeout(120_000)
    const run = await launch(VAULT, {}, (vault) => {
      const ud = join(dirname(vault), 'user-data')
      mkdirSync(ud, { recursive: true })
      writeFileSync(join(ud, 'settings.json'), JSON.stringify({ appearance: { followSystem: false, skin: tone === 'light' ? 'mint' : 'ink' } }))
    })
    const { page, app } = run
    const metrics: Record<string, unknown> = {}
    try {
      await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setContentSize(1440, 900))
      if (V === 'C') await page.addStyleTag({ content: '.doc .cm-image img:not(.framed):not(.keyframe){max-height:400px !important}' })
      await openNote(page, '图片显示')
      const imgs = pane(page).locator('.cm-content .cm-image img')
      await expect(imgs.first()).toBeVisible()
      for (const width of ['normal', 'narrow'] as const) {
        if (width === 'narrow') await openAi(page)
        await page.waitForTimeout(600)
        // 整篇滚一遍让每张图都读进来
        await scrollTo(page, true)
        await page.waitForTimeout(400)
        await scrollTo(page, false)
        await page.waitForTimeout(400)
        await shot(run, `${V}-${width}-${tone}-top`)
        metrics[width] = await measure(page)
        await scrollTo(page, true)
        await shot(run, `${V}-${width}-${tone}-end`)
        metrics[`${width}-end`] = await measure(page)
      }
      // 点长截图看大图（照用户的路：真点那张图）
      if (tone === 'light') {
        await scrollTo(page, false)
        await page.waitForTimeout(300)
        await imgs.first().click()
        const big = page.getByRole('dialog', { name: '查看大图' })
        await expect(big.locator('img')).toBeVisible()
        await shot(run, `${V}-bigview-${tone}`)
        metrics.big = await big.locator('img').evaluate((e) => {
          const r = e.getBoundingClientRect()
          return { w: Math.round(r.width), h: Math.round(r.height), winH: window.innerHeight, caption: e.parentElement?.querySelector('p')?.textContent }
        })
        await page.keyboard.press('Escape')
        await expect(big).toHaveCount(0)
      }
      writeFileSync(join(DIR!, `${V}-${tone}.json`), JSON.stringify(metrics, null, 1))
    } finally {
      await run.close()
    }
  })
