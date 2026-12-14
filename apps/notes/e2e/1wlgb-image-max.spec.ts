/**
 * 图片原比例最高 400（task-1wlgb，2026-12-14 用户在「两件要你看」选 C，偏好「图片原比例最高400」）：
 * 文档里的图按原比例整张显示、不裁、不放大小图、不宽过这一栏、最高 400（太高的宽跟着缩），点一下看大图。
 * 打开的文档、链接预览浮窗、白板上的图卡、导出 PDF 各一条，同一篇四张图（1:4 长截图、16:9 横图、64 × 64 小图标、正方形）在各处一样大；
 * 打开、预览、切白板、导出都不改文件。都是真按键、真点，CN_E2E=1 窗口不上屏。
 */
import { execFileSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, type Locator, type Page, test } from '@playwright/test'
import { acts, launch, openNote, pane, type Running } from './app'
import { solidPng } from './fixtures/png'
import { armMenus, pickMenu } from './menu'

const MAX = 400
const IMGS = {
  长截图: [400, 1600],
  横图: [1600, 900],
  图标: [64, 64],
  正方形: [800, 800],
} as const
type Name = keyof typeof IMGS
const NOTE = [
  '# 图片显示',
  '',
  '一张手机长截图。',
  '',
  '![长截图](附件/图片显示/long.png)',
  '',
  '一张横图。',
  '',
  '![横图](附件/图片显示/wide.png)',
  '',
  '一个图标。',
  '',
  '![图标](附件/图片显示/icon.png)',
  '',
  '一张正方形的图。',
  '',
  '![正方形](附件/图片显示/square.png)',
  '',
  '结尾。',
  '',
].join('\n')
const FILES = {
  '图片显示.md': NOTE,
  '链接.md': '# 链接\n\n看 [[图片显示]] 这篇。\n',
  // 冒号结尾的一句带上下一段的一张图（白板上并成一张卡）
  '截图如下.md': '# 截图如下\n\n聊天记录截图如下：\n\n![长截图](附件/图片显示/long.png)\n\n结尾。\n',
  // 写了宽的图：很高的竖图写 300 宽、横图写 300 宽
  '写了宽.md': '# 写了宽\n\n![竖图|300](附件/图片显示/long.png)\n\n![[wide.png|300]]\n\n结尾。\n',
  '附件/图片显示/long.png': solidPng(400, 1600, [220, 80, 20]),
  '附件/图片显示/wide.png': solidPng(1600, 900, [40, 120, 200]),
  '附件/图片显示/icon.png': solidPng(64, 64, [120, 80, 220]),
  '附件/图片显示/square.png': solidPng(800, 800, [60, 170, 90]),
}

/** 一张图画出来的样子：排版上的宽高（不受白板缩放、浮窗缩放影响）、原图宽高、能放多宽 */
type Box = { alt: string; w: number; h: number; nw: number; nh: number; room: number; fit: string }
const boxOf = (img: Locator, room: string) =>
  img.evaluate(
    (e, room) => {
      const i = e as HTMLImageElement
      return { alt: i.alt, w: i.offsetWidth, h: i.offsetHeight, nw: i.naturalWidth, nh: i.naturalHeight, room: (i.closest(room) as HTMLElement).clientWidth, fit: getComputedStyle(i).objectFit }
    },
    room,
  )

/** 同一条规则：原比例（差不到 1.5%）、不放大、不宽过能放的宽、最高 400，不裁 */
function sameRule(b: Box, name: Name) {
  const [nw, nh] = IMGS[name]
  expect([b.nw, b.nh], `${name} 原图`).toEqual([nw, nh])
  expect(b.fit, `${name} 不裁`).not.toBe('cover')
  expect(Math.abs(b.w / b.h / (nw / nh) - 1), `${name} 原比例：${b.w}×${b.h}`).toBeLessThan(0.015)
  expect(b.w, `${name} 不放大`).toBeLessThanOrEqual(nw + 0.5)
  expect(b.w, `${name} 不宽过能放的宽 ${b.room}`).toBeLessThanOrEqual(b.room + 0.5)
  expect(b.h, `${name} 最高 400`).toBeLessThanOrEqual(MAX + 0.5)
  // 该多大就多大：宽、高两个上限里先碰到哪个就停在哪个
  const want = Math.min(1, b.room / nw, MAX / nh)
  expect(Math.abs(b.h - nh * want), `${name} 高 ${b.h}，应为 ${Math.round(nh * want)}`).toBeLessThan(1.5)
}

/** 四张图都等加载完、一张张滚到眼前量（CodeMirror 只画看得见的那一截） */
async function measureAll(scope: Locator, sel: string, room: string): Promise<Record<Name, Box>> {
  const out = {} as Record<Name, Box>
  for (const name of Object.keys(IMGS) as Name[]) {
    const img = scope.locator(`${sel}[alt="${name}"]`).first()
    for (let i = 0; i < 30 && !(await img.count()); i++) {
      // 往下滚一截（真滚轮：文档、浮窗、白板各自怎么滚都一样认）
      const r = (await scope.boundingBox())!
      await scope.page().mouse.move(r.x + r.width / 2, r.y + Math.min(r.height / 2, 300))
      await scope.page().mouse.wheel(0, 300)
      await scope.page().waitForTimeout(100)
    }
    await img.scrollIntoViewIfNeeded()
    await expect.poll(() => img.evaluate((e: HTMLImageElement) => e.complete && e.naturalWidth)).toBeTruthy()
    out[name] = await boxOf(img, room)
  }
  return out
}

const filesSame = (run: Running) => {
  for (const [p, c] of Object.entries(FILES)) expect(readFileSync(join(run.vault, p)).equals(Buffer.from(c)), `${p} 没变`).toBe(true)
  expect(execFileSync('git', ['-C', run.vault, 'status', '--porcelain'], { encoding: 'utf8' }).trim()).toBe('')
}

const bigView = (page: Page) => page.getByRole('dialog', { name: '查看大图' })

test('打开的文档：四张图原比例、不放大、最高 400；点长截图看大图（比文中大），Esc 关；打开再存、关掉文件不变', async () => {
  const run = await launch(FILES)
  const { page } = run
  try {
    await openNote(page, '图片显示')
    const doc = pane(page)
    const b = await measureAll(doc, '.cm-content .cm-image img', '.cm-content')
    for (const n of Object.keys(IMGS) as Name[]) sameRule(b[n], n)
    // 长截图被 400 卡住、宽跟着缩到 100；图标 64 × 64 不放大；正方形 400 × 400
    expect([b.长截图.w, b.长截图.h]).toEqual([100, 400])
    expect([b.图标.w, b.图标.h]).toEqual([64, 64])
    expect([b.正方形.w, b.正方形.h]).toEqual([400, 400])
    // 点长截图：看大图，比文中的大，写第几张
    const long = doc.locator('.cm-content .cm-image img[alt="长截图"]')
    await long.scrollIntoViewIfNeeded()
    await long.click()
    await expect(bigView(page).locator('img')).toHaveAttribute('src', /long\.png$/)
    await expect(bigView(page).locator('p')).toHaveText('long.png · 第 1 张，共 4 张')
    expect(await bigView(page).locator('img').evaluate((e) => e.getBoundingClientRect().height)).toBeGreaterThan(MAX)
    await page.keyboard.press('Escape')
    await expect(bigView(page)).toHaveCount(0)
    // 存一次（⌘S）、关掉这一篇：文件一个字节不变
    await doc.locator('.cm-content .cm-line').last().click()
    await page.keyboard.press('Meta+s')
    await page.keyboard.press('Meta+w')
    await page.waitForTimeout(800)
    filesSame(run)
  } finally {
    await run.close()
  }
})

test('链接预览浮窗：和打开时同一条（原比例、不放大、最高 400），点长截图看大图；文件不变', async () => {
  const run = await launch(FILES)
  const { page } = run
  try {
    await openNote(page, '链接')
    await pane(page).locator('.cm-wikilink', { hasText: /^图片显示$/ }).hover()
    await page.keyboard.down('Meta')
    const pk = page.locator('.pk[data-depth="0"]')
    await expect(pk.locator('.pk-t')).toHaveText('图片显示')
    await page.keyboard.up('Meta')
    const b = await measureAll(pk, '.cm-content .cm-image img', '.cm-content')
    for (const n of Object.keys(IMGS) as Name[]) sameRule(b[n], n)
    expect([b.长截图.w, b.长截图.h]).toEqual([100, 400])
    expect([b.图标.w, b.图标.h]).toEqual([64, 64])
    const long = pk.locator('.cm-content .cm-image img[alt="长截图"]')
    await long.scrollIntoViewIfNeeded()
    await long.click()
    await expect(bigView(page).locator('img')).toHaveAttribute('src', /long\.png$/)
    await page.keyboard.press('Escape')
    await expect(bigView(page)).toHaveCount(0)
    filesSame(run)
  } finally {
    await run.close()
  }
})

test('白板上的图卡：和文档里同一条（原比例、不放大、最高 400、不宽过卡）；双击图卡放大看（比卡里大）；切白板不改文件', async () => {
  const run = await launch(FILES)
  const { page } = run
  try {
    await openNote(page, '图片显示')
    await acts(page).getByRole('tab', { name: '白板' }).click()
    const board = pane(page).getByTestId('doc-board')
    await expect(board).toBeVisible()
    // 一列超过六张折着：点「还有 N 张，点开」
    await board.locator('.db-more').click()
    const b = await measureAll(board, '.db-img img', '.db-img')
    for (const n of Object.keys(IMGS) as Name[]) sameRule(b[n], n)
    // 和文档里一样大：长截图 100 × 400、图标 64 × 64（白板一列 400 宽，正方形 400 以内照卡宽）
    expect([b.长截图.w, b.长截图.h]).toEqual([100, 400])
    expect([b.图标.w, b.图标.h]).toEqual([64, 64])
    // 双击长截图那张卡：看大图，和文档里同一个查看器（比卡里的高），→ 切到这块白板上的下一张图，Esc 关
    await board.locator('.db-img img[alt="长截图"]').dblclick()
    await expect(bigView(page).locator('img')).toHaveAttribute('src', /long\.png$/)
    await expect(bigView(page).locator('p')).toHaveText('long.png · 第 1 张，共 4 张')
    expect(await bigView(page).locator('img').evaluate((e) => e.getBoundingClientRect().height)).toBeGreaterThan(MAX)
    // 双击的第一下选中了这张卡：选中条不盖在大图上面
    for (const bar of await page.locator('.selbar').all()) await expect(bar).toBeHidden()
    await page.keyboard.press('ArrowRight')
    await expect(bigView(page).locator('p')).toHaveText('wide.png · 第 2 张，共 4 张')
    await page.keyboard.press('Escape')
    await expect(bigView(page)).toHaveCount(0)
    await expect(page.locator('.db-full')).toHaveCount(0)
    // 单击照旧是选中卡片，不出看大图
    await board.locator('.db-img img[alt="图标"]').click()
    await expect(board.locator('.db-card.sel', { has: page.locator('img[alt="图标"]') })).toBeVisible()
    await expect(bigView(page)).toHaveCount(0)
    filesSame(run)
  } finally {
    await run.close()
  }
})

test('白板上冒号结尾的一句带上的一张图：卡上照样画出这张图（原比例、最高 400），那句话写在图上面；双击看大图；文件不变', async () => {
  const run = await launch(FILES)
  const { page } = run
  try {
    await openNote(page, '截图如下')
    await acts(page).getByRole('tab', { name: '白板' }).click()
    const board = pane(page).getByTestId('doc-board')
    await expect(board).toBeVisible()
    const card = board.locator('.db-card', { hasText: '聊天记录截图如下' })
    await expect(card.locator('.db-lead')).toContainText('聊天记录截图如下：')
    // 那句照文字卡的内边距，不贴着卡边
    expect(await card.locator('.db-lead').evaluate((e) => [getComputedStyle(e).paddingTop, getComputedStyle(e).paddingLeft])).toEqual(['14px', '16px'])
    const img = card.locator('.db-img img[alt="长截图"]')
    await expect(img).toBeVisible()
    await expect.poll(() => img.evaluate((e: HTMLImageElement) => e.complete && e.naturalWidth)).toBeTruthy()
    const b = await boxOf(img, '.db-img')
    sameRule(b, '长截图')
    expect([b.w, b.h]).toEqual([100, 400])
    // 卡上不再只写图的说明
    await expect(card.locator('.img-alt')).toHaveCount(0)
    await img.dblclick()
    await expect(bigView(page).locator('img')).toHaveAttribute('src', /long\.png$/)
    await page.keyboard.press('Escape')
    await expect(bigView(page)).toHaveCount(0)
    filesSame(run)
  } finally {
    await run.close()
  }
})

test('写了宽的很高的竖图（![竖图|300]）：被 400 卡住时宽跟着按比例缩到 100，不在两边留空；横图 ![[wide.png|300]] 照写的 300 宽；文件不变', async () => {
  const run = await launch(FILES)
  const { page } = run
  try {
    await openNote(page, '写了宽')
    const tall = pane(page).locator('.cm-content .cm-image img[alt="竖图"]')
    await expect.poll(() => tall.evaluate((e: HTMLImageElement) => e.complete && e.naturalWidth)).toBeTruthy()
    // 画出来的框就是图本身：宽高比 1:4、高 400、宽 100（以前框 300 宽、图缩在正中、两边空着）
    const t = await tall.evaluate((e) => ({ w: (e as HTMLImageElement).offsetWidth, h: (e as HTMLImageElement).offsetHeight }))
    expect(t).toEqual({ w: 100, h: 400 })
    const wide = pane(page).locator('.cm-content .cm-image img').nth(1)
    await expect.poll(() => wide.evaluate((e: HTMLImageElement) => e.complete && e.naturalWidth)).toBeTruthy()
    const w = await wide.evaluate((e) => ({ w: (e as HTMLImageElement).offsetWidth, h: (e as HTMLImageElement).offsetHeight }))
    expect(w).toEqual({ w: 300, h: 169 })
    filesSame(run)
  } finally {
    await run.close()
  }
})

/** PDF 里每张图印多大（点，1 点 = 1/72 英寸）：跟着 pdf.js 的画图指令算当时的变换 */
async function pdfImages(file: string): Promise<{ w: number; h: number }[]> {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs')
  const doc = await pdfjs.getDocument({ data: new Uint8Array(readFileSync(file)), useSystemFonts: false }).promise
  const out: { w: number; h: number }[] = []
  const mul = (a: number[], b: number[]) => [a[0]! * b[0]! + a[2]! * b[1]!, a[1]! * b[0]! + a[3]! * b[1]!, a[0]! * b[2]! + a[2]! * b[3]!, a[1]! * b[2]! + a[3]! * b[3]!, a[0]! * b[4]! + a[2]! * b[5]! + a[4]!, a[1]! * b[4]! + a[3]! * b[5]! + a[5]!]
  for (let p = 1; p <= doc.numPages; p++) {
    const ops = await (await doc.getPage(p)).getOperatorList()
    let m = [1, 0, 0, 1, 0, 0]
    const stack: number[][] = []
    ops.fnArray.forEach((fn, i) => {
      if (fn === pdfjs.OPS.save) stack.push(m)
      else if (fn === pdfjs.OPS.restore) m = stack.pop() ?? [1, 0, 0, 1, 0, 0]
      else if (fn === pdfjs.OPS.transform) m = mul(m, ops.argsArray[i] as number[])
      else if (fn === pdfjs.OPS.paintImageXObject || fn === pdfjs.OPS.paintInlineImageXObject) out.push({ w: Math.hypot(m[0]!, m[1]!), h: Math.hypot(m[2]!, m[3]!) })
    })
  }
  return out
}

test('导出 PDF：四张图和文档里同一条，按纸面换算（1 个 CSS 像素印 0.75 点）：长截图 75 × 300 点、图标 48 × 48 点、正方形 300 × 300 点、横图照纸宽缩；文件不变', async () => {
  const run = await launch(FILES)
  const { page } = run
  const out = mkdtempSync(join(tmpdir(), 'cn-export-'))
  try {
    await openNote(page, '图片显示')
    await run.app.evaluate(({ dialog }, out) => {
      dialog.showSaveDialog = (async (...args: unknown[]) => {
        const opts = args.find((a): a is Electron.SaveDialogOptions => !!a && typeof a === 'object' && 'defaultPath' in a)!
        return { canceled: false, filePath: `${out}/${opts.defaultPath!.split('/').pop()}` }
      }) as typeof dialog.showSaveDialog
    }, out)
    await armMenus(run)
    await acts(page).getByRole('button', { name: '更多' }).click()
    await pickMenu(run, '导出 PDF…')
    const pdf = join(out, '图片显示.pdf')
    await expect.poll(() => existsSync(pdf), { timeout: 30_000 }).toBe(true)
    await expect(page.locator('#cn-print')).toHaveCount(0)
    const imgs = await pdfImages(pdf)
    expect(imgs.length, JSON.stringify(imgs)).toBe(4)
    const pt = (px: number) => px * 0.75
    const near = (got: { w: number; h: number }, w: number, h: number, what: string) => {
      expect(Math.abs(got.w - w), `${what} 宽 ${got.w.toFixed(1)} 点，应为 ${w.toFixed(1)}`).toBeLessThan(1.5)
      expect(Math.abs(got.h - h), `${what} 高 ${got.h.toFixed(1)} 点，应为 ${h.toFixed(1)}`).toBeLessThan(1.5)
    }
    // A4 宽 595.3 点，左右页边距各 18 毫米（51 点），能放 493.2 点（约 657 像素）
    const room = 595.28 - 2 * (18 / 25.4) * 72
    near(imgs[0]!, pt(100), pt(MAX), '长截图')
    near(imgs[1]!, room, (room * 900) / 1600, '横图')
    near(imgs[2]!, pt(64), pt(64), '图标')
    near(imgs[3]!, pt(MAX), pt(MAX), '正方形')
    // 写了宽的那篇：![[wide.png|300]] 照 300 宽印；竖图那张写在 ![竖图|300](…) 里，导出时说明里的宽不认，照普通图（宽 100、高 400）
    await openNote(page, '写了宽')
    await armMenus(run)
    await acts(page).getByRole('button', { name: '更多' }).click()
    await pickMenu(run, '导出 PDF…')
    const pdf2 = join(out, '写了宽.pdf')
    await expect.poll(() => existsSync(pdf2), { timeout: 30_000 }).toBe(true)
    const imgs2 = await pdfImages(pdf2)
    expect(imgs2.length, JSON.stringify(imgs2)).toBe(2)
    near(imgs2[0]!, pt(100), pt(MAX), '写了宽的竖图')
    near(imgs2[1]!, pt(300), pt((300 * 900) / 1600), '写了宽的横图')
    filesSame(run)
  } finally {
    await run.close()
  }
})
