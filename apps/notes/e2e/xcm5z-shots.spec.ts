// 交付截图（task-xcm5z）：读 PDF 问过的地方，修前（纸内竖条）修后（纸里的小框）同一个脚本。真软件、临时库、假 AI；
// 仓库自带的样本论文两种边距（54 点、24 点），第 1 页问四处（问整页、选一行字、框两块），四档缩放，天青、深湖。
// CN_SHOTS=<目录> CN_TAG=前|后 CN_E2E=1 npx playwright test e2e/xcm5z-shots.spec.ts
import { expect, test, type Page } from '@playwright/test'
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { launch, type Running } from './app'

const DIR = process.env.CN_SHOTS
const TAG = process.env.CN_TAG ?? '后'
test.skip(!DIR, '交付截图：CN_SHOTS 才跑')
test.setTimeout(600_000)

const PDF = '论文/demo-paper.pdf'
const pane = (page: Page) => page.locator('.pdfpane:not([hidden])')
const pdfPage = (page: Page, n: number) => pane(page).locator(`.pdfpage[data-page="${n}"]`)
const ai = (page: Page) => page.getByRole('complementary', { name: '边读边问 AI' })

async function paper(margin: number): Promise<Uint8Array> {
  const url = pathToFileURL(join(__dirname, '../../pararead/scripts/e2e/sample/make.mjs')).href
  const { makeA } = (await import(url)) as { makeA(o?: { margin?: number }): Uint8Array }
  return makeA({ margin })
}

async function shot(run: Running, name: string) {
  await run.page.waitForTimeout(600)
  const b64 = await run.app.evaluate(async ({ BrowserWindow }) => (await BrowserWindow.getAllWindows()[0]!.webContents.capturePage()).toPNG().toString('base64'))
  writeFileSync(join(DIR!, `${name}.png`), Buffer.from(b64, 'base64'))
  // 交付页画框用：小框、竖条、列表、纸在截图上的位置（截图像素）
  const rects = await run.page.evaluate(() => {
    const k = window.devicePixelRatio
    const r = (el: Element) => {
      const b = el.getBoundingClientRect()
      return [b.left, b.top, b.width, b.height].map((v) => Math.round(v * k))
    }
    const vis = (el: Element) => {
      const b = el.getBoundingClientRect()
      return b.width > 0 && b.right > 0 && b.left < innerWidth && b.bottom > 0 && b.top < innerHeight
    }
    const pick = (sel: string) => [...document.querySelectorAll(`.pdfpane:not([hidden]) ${sel}`)].filter(vis).map((el) => ({ cls: el.className, label: el.getAttribute('aria-label'), box: r(el) }))
    return { mk: pick('.mk'), col: pick('.mkcol'), tick: pick('.mkcol .tick'), card: pick('.mkcard'), page: pick('.pdfslot'), view: pick('[data-testid="pdf-view"]') }
  })
  writeFileSync(join(DIR!, `${name}.rects.json`), JSON.stringify(rects))
}

async function openPdf(page: Page) {
  await page.keyboard.press('Meta+k')
  await page.getByRole('textbox', { name: '搜索笔记、输入网址或命令' }).fill('demo-paper')
  await page.locator('.pal-row', { hasText: 'demo-paper' }).first().click()
  await expect(pdfPage(page, 1).locator('canvas[data-ready="1"]')).toBeAttached({ timeout: 30_000 })
  await expect(pdfPage(page, 1).locator('.textLayer span').first()).toBeAttached()
  await page.waitForTimeout(600)
}

async function settle(page: Page, n: number) {
  await expect(ai(page).getByTestId('reading-msg')).toHaveCount(n + 1)
  await expect(ai(page).getByTestId('reading-msg').last().getByTestId('ai-noted')).toHaveAttribute('data-state', 'done', { timeout: 30_000 })
}
const toTop = (page: Page) => pane(page).getByTestId('pdf-view').evaluate((el) => (el.scrollTop = 0))

async function asks(page: Page) {
  let n = await ai(page).getByTestId('reading-msg').count()
  await toTop(page)
  await pane(page).getByTestId('pdf-view').click({ position: { x: 5, y: 5 } })
  await page.keyboard.press('Meta+Enter')
  await settle(page, n++)
  // 选右栏中间一行
  await toTop(page)
  const pb = (await pdfPage(page, 1).boundingBox())!
  const spans = pdfPage(page, 1).locator('.textLayer span:not(.tf)')
  let sb: { x: number; y: number; width: number; height: number } | null = null
  for (let i = 0, c = await spans.count(); i < c && !sb; i++) {
    const b = await spans.nth(i).boundingBox()
    if (b && b.x > pb.x + pb.width * 0.5 && b.y > pb.y + pb.height * 0.5 && b.width > pb.width * 0.3) sb = b
  }
  await page.mouse.move(sb!.x + 2, sb!.y + sb!.height / 2)
  await page.mouse.down()
  await page.mouse.move(sb!.x + sb!.width - 2, sb!.y + sb!.height / 2, { steps: 8 })
  await page.mouse.up()
  await pane(page).getByRole('toolbar', { name: '框好的这块' }).getByRole('button', { name: /^讲解/ }).click()
  await settle(page, n++)
  for (const [a, b] of [
    [[0.06, 0.62], [0.48, 0.74]],
    [[0.52, 0.66], [0.94, 0.78]],
  ] as const) {
    await toTop(page)
    const p = (await pdfPage(page, 1).boundingBox())!
    await page.keyboard.down('Meta')
    await page.mouse.move(p.x + p.width * a[0], p.y + p.height * a[1])
    await page.mouse.down()
    await page.mouse.move(p.x + p.width * b[0], p.y + p.height * b[1], { steps: 8 })
    await page.mouse.up()
    await page.keyboard.up('Meta')
    await expect(ai(page).getByTestId('reading-att')).toHaveCount(1)
    await ai(page).getByRole('textbox', { name: '问 AI' }).press('Enter')
    await settle(page, n++)
  }
}

async function zoomTo(page: Page, z: number) {
  await page.evaluate(({ k, v }) => localStorage.setItem(k, v), { k: `cn.pdfScale:${PDF}`, v: String(z) })
  await pane(page).getByTestId('pdf-view').focus()
  await page.keyboard.press('Meta+w')
  await expect(pane(page)).toHaveCount(0)
  await openPdf(page)
  await toTop(page)
  await page.mouse.move(10, 450)
  // 「已关闭…」那条提示自己收了再拍
  await expect(page.getByTestId('toast')).toHaveCount(0, { timeout: 15_000 })
}

for (const [pname, margin] of [
  ['窄边距', 24],
  ['正常边距', 54],
] as const)
  for (const skin of ['sky', 'petrol'] as const)
    test(`问过的地方交付图：${pname} ${skin}`, async () => {
      mkdirSync(DIR!, { recursive: true })
      const run = await launch({ [PDF]: await paper(margin) }, { CN_AI_FAKE: '1' }, (vault) => {
        const ud = join(dirname(vault), 'user-data')
        mkdirSync(ud, { recursive: true })
        writeFileSync(join(ud, 'settings.json'), JSON.stringify({ appearance: { followSystem: false, skin, frame: 'b', winBg: 'aurora' } }))
      })
      const { page } = run
      const name = (s: string) => `${TAG}-${pname}-${skin}-${s}`
      try {
        await run.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setContentSize(1440, 900))
        await openPdf(page)
        if (!(await ai(page).isVisible())) await page.getByRole('button', { name: '打开 AI' }).first().click()
        await expect(ai(page)).toBeVisible()
        await asks(page)
        await zoomTo(page, 1)
        await shot(run, name('100'))
        // 指着选字问的那一处（修后：第 2 个小框；修前：竖条上最短那段）
        const more = pane(page).getByTestId('pdf-mark-more')
        if (await more.count()) {
          await pane(page).locator('.pdfslot').first().locator('.mk').nth(1).hover()
          await shot(run, name('悬停'))
          await more.click()
          await expect(pane(page).getByRole('menu')).toBeVisible()
          await shot(run, name('列表'))
          await page.keyboard.press('Escape')
        } else {
          const ticks = pane(page).locator('.mkcol').first().locator('.tick')
          let best = 1e9
          let target = ticks.first()
          for (let i = 0, c = await ticks.count(); i < c; i++) {
            const b = (await ticks.nth(i).boundingBox())!
            if (b.height < best) (best = b.height), (target = ticks.nth(i))
          }
          const b = (await target.boundingBox())!
          await page.mouse.move(b.x + b.width / 2, b.y + Math.min(6, b.height / 2))
          await expect(pane(page).getByRole('menu')).toBeVisible()
          await shot(run, name('悬停'))
        }
        await page.mouse.move(10, 450)
        if (skin === 'sky')
          for (const z of [0.5, 0.85, 1.5]) {
            await zoomTo(page, z)
            await shot(run, name(String(Math.round(z * 100))))
            // 纸比栏宽：横着滚到纸的右边
            if (z === 1.5) {
              await pane(page).getByTestId('pdf-view').evaluate((el) => (el.scrollLeft = el.scrollWidth))
              await shot(run, name('150-右'))
            }
          }
      } finally {
        await run.close()
      }
    })
