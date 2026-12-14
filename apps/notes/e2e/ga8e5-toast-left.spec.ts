/**
 * 提示的那一叠怎么摆（2026-12-10 task-ga8e5 定在左栏底部；2026-12-14 用户定「提示按四类放」，task-vv9nd：在哪一栏点的弹在哪一栏底部）。
 * 真点：白板上改一张卡（白板的提示，带「撤销」）、关掉后面一个标签（「已关闭「住宿」· 撤销」）：都是中间栏的操作，叠在中间栏底部正中；
 * 外面同时改了同一张卡（冲突）：在那块白板顶上一条，带「打开」。
 * 左栏的操作照旧在左栏最下面；左栏收起时贴着左图标栏右边、在底栏上面，不盖底栏。
 */
import { expect, type Locator, type Page, test } from '@playwright/test'
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { acts, launch, leftView, pane, tabOn } from './app'
import { board, col, FILES, openBoard } from './fixtures/board-doc'
import { bigGif } from './fixtures/gif'

type Box = { x: number; y: number; width: number; height: number }
const box = async (l: Locator): Promise<Box> => (await l.boundingBox())!
const inside = (a: Box, b: Box) => a.x >= b.x - 0.5 && a.y >= b.y - 0.5 && a.x + a.width <= b.x + b.width + 0.5 && a.y + a.height <= b.y + b.height + 0.5
const apart = (a: Box, b: Box) => a.x + a.width <= b.x + 0.5 || b.x + b.width <= a.x + 0.5 || a.y + a.height <= b.y + 0.5 || b.y + b.height <= a.y + 0.5

const side = (page: Page) => page.locator('aside.side')
const stack = (page: Page) => page.getByTestId('toast-stack')
async function closeBehind(page: Page, name: string) {
  const tab = page.getByRole('tab').filter({ hasText: new RegExp(`^${name}$`) }).first()
  await tab.hover()
  await tab.getByRole('button', { name: '关闭标签页' }).click()
}
async function editCard(page: Page, add: string) {
  const card = col(page, '出发前').locator('.db-card', { hasText: '11 月白天' })
  await card.dblclick()
  await expect(card.getByRole('textbox', { name: '卡片内容' })).toBeFocused()
  await page.keyboard.press('Meta+ArrowDown')
  await page.keyboard.type(add)
  await page.keyboard.press('Escape')
}

test('中间栏的操作：白板的提示和关标签的提示叠在中间栏底部正中，不进左栏；撤销真撤销', async () => {
  const run = await launch(FILES)
  const { page } = run
  try {
    await run.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setContentSize(1440, 887))
    await openBoard(page, '住宿')
    await openBoard(page, '冰岛十天环岛')
    await leftView(page, '项目')
    await page.keyboard.press('Meta+w')
    await expect(tabOn(page)).toHaveText('冰岛十天环岛')
    await expect(stack(page)).toHaveCount(0, { timeout: 15_000 })

    await editCard(page, '冬天轮胎要带钉。')
    const boardToast = page.getByTestId('board-toast')
    await expect(boardToast).toContainText('已修改：文档中已同步此段')
    await closeBehind(page, '住宿')
    const notice = page.getByTestId('toast')
    await expect(notice).toContainText('已关闭「住宿」')

    const s = await box(side(page))
    const center = await box(page.locator('main.center'))
    await page.waitForTimeout(400) // 进场动画走完
    const b1 = await box(boardToast)
    const b2 = await box(notice)
    await expect(stack(page).filter({ has: notice })).toHaveAttribute('data-at', 'center')
    for (const b of [b1, b2]) {
      expect(inside(b, center)).toBe(true)
      expect(apart(b, s)).toBe(true)
      // 底部正中：左右留的一样宽
      expect(Math.abs(b.x - center.x - (center.x + center.width - b.x - b.width))).toBeLessThanOrEqual(2)
    }
    // 往上叠：后来的（关标签）在下面、离中间这一块的底 12；先来的（白板）在它上面
    expect(b2.y).toBeGreaterThanOrEqual(b1.y + b1.height)
    expect(Math.abs(center.y + center.height - 12 - (b2.y + b2.height))).toBeLessThanOrEqual(1)
    // 读屏：都是 status
    await expect(notice).toHaveAttribute('role', 'status')
    await expect(boardToast).toHaveAttribute('role', 'status')

    // 撤销真撤销：标签回来了
    await notice.getByRole('button', { name: '撤销' }).click()
    await expect(page.getByRole('tab').filter({ hasText: /^住宿$/ })).toHaveCount(1)
    await expect(notice).toHaveCount(0)
    // 白板那条的撤销：卡上加的字没了
    await boardToast.getByRole('button', { name: '撤销' }).click()
    await expect(page.getByRole('tab').filter({ hasText: /^冰岛十天环岛$/ }).first()).toBeVisible()
    await page.getByRole('tab').filter({ hasText: /^冰岛十天环岛$/ }).locator('.tl').click()
    await expect(col(page, '出发前').locator('.db-card', { hasText: '11 月白天' })).not.toContainText('冬天轮胎要带钉。')
  } finally {
    await run.close()
  }
})

test('几条一起来、矮窗口放不下时旧的藏起来，看得见的都在中间栏里；左栏的操作在左栏收起时贴在左图标栏右边、底栏上面', async () => {
  const run = await launch(FILES)
  const { page } = run
  try {
    // 窗口矮一点：左栏放不下所有的提示时，最旧的藏起来，看得见的都在左栏里
    await openBoard(page, '住宿')
    await openBoard(page, '周记')
    await openBoard(page, '冰岛十天环岛')
    await leftView(page, '项目')
    await page.keyboard.press('Meta+w')
    await expect(tabOn(page)).toHaveText('冰岛十天环岛')
    await run.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setContentSize(1200, 520))
    await expect(stack(page)).toHaveCount(0, { timeout: 15_000 })
    await editCard(page, '一')
    await closeBehind(page, '住宿')
    await expect(page.getByTestId('toast')).toContainText('已关闭「住宿」')
    const s = await box(side(page))
    const center = await box(page.locator('main.center'))
    for (const el of await stack(page).locator('.cn-toast:not(.cut)').all()) expect(inside(await box(el), center)).toBe(true)
    const shown = await stack(page).locator('.cn-toast:not(.cut)').count()
    expect(shown).toBeGreaterThanOrEqual(1)

    // 先点一下左栏（当前栏是左栏），收起左栏，再从标签上关一个：当前栏还是左栏，提示照左栏收起的摆法
    await page.waitForTimeout(10_500)
    // 左栏里按一下（不点到哪一行，免得开了东西）：和点左栏一样，当前栏换成左栏
    await side(page).dispatchEvent('pointerdown')
    await page.keyboard.press('Meta+\\')
    await expect(page.locator('.win')).toHaveClass(/side-hidden/)
    await page.keyboard.press('Meta+w')
    const notice = page.getByTestId('toast')
    await expect(notice).toContainText('已关闭「冰岛十天环岛」')
    // 等进场动画（往上 6 淡入）走完再量
    await expect.poll(async () => Math.round((await box(notice)).y), { intervals: [100] }).toBe(Math.round((await page.locator('footer.status').boundingBox())!.y - 8 - (await box(notice)).height))
    const n = await box(notice)
    const rail = await box(page.locator('nav.abar.left'))
    const bar = await box(page.locator('footer.status'))
    expect(n.x).toBeGreaterThanOrEqual(rail.x + rail.width)
    expect(Math.abs(n.x - (rail.x + rail.width + 8))).toBeLessThanOrEqual(1)
    expect(apart(n, bar)).toBe(true)
    expect(Math.abs(bar.y - 8 - (n.y + n.height))).toBeLessThanOrEqual(1)
    // 宽和收起前的左栏一样
    expect(Math.abs(n.width - (s.width - 16))).toBeLessThanOrEqual(1)
    await notice.getByRole('button', { name: '撤销' }).click()
    await expect(page.getByRole('tab').filter({ hasText: /^冰岛十天环岛$/ })).toHaveCount(1)
  } finally {
    await run.close()
  }
})

/** 白板：空白处三张卡，前面各一行位置 */
const BOARD = (c1: string) => `---\ntype: board\n---\n<!-- card id=c0 x=0 y=80 -->\n十一月\n\n<!-- card id=c1 x=300 y=80 -->\n${c1}\n\n<!-- card id=c2 x=600 y=80 -->\n想写的\n`

test('冲突（出错挡住这一篇的）：在那块白板顶上一条（警告样子、带「打开」），不弹在角落；点「打开」开冲突副本', async () => {
  const run = await launch({ '写作/写作计划.md': BOARD('十二月') }, { CN_WATCH_LATE_MS: '20000' })
  const { page, vault } = run
  const copies = () => readdirSync(join(vault, '写作')).filter((f) => f.includes('冲突'))
  try {
    await page.keyboard.press('Meta+o')
    const quick = page.getByRole('dialog', { name: '快速打开' })
    await quick.getByRole('textbox', { name: '快速打开文件' }).fill('写作计划')
    await quick.getByRole('option').filter({ hasText: '写作计划' }).first().click()
    await expect(tabOn(page)).toHaveText('写作计划')
    if ((await acts(page).getByRole('tab', { name: '白板' }).getAttribute('aria-selected')) !== 'true') await acts(page).getByRole('tab', { name: '白板' }).click()
    const b = pane(page).getByTestId('doc-board')
    await b.locator('.db-card[data-id="c1"]').dblclick()
    const ed = pane(page).getByRole('textbox', { name: '卡片内容' })
    await expect(ed).toBeFocused()
    await page.keyboard.press('End')
    await page.keyboard.type('我的')
    writeFileSync(join(vault, '写作/写作计划.md'), BOARD('十二月外面的'))
    await page.keyboard.press('Escape')
    await expect.poll(copies).toHaveLength(1)
    const copy = copies()[0]!.replace(/\.md$/, '')
    const alert = page.getByTestId('pane-alert')
    await expect(alert).toContainText('在外部被修改')
    await expect(alert).toHaveAttribute('data-tone', 'warn')
    await expect(page.locator('.cn-toast', { hasText: '在外部被修改' })).toHaveCount(0)
    expect(inside(await box(alert), await box(page.locator('main.center')))).toBe(true)
    await alert.getByRole('button', { name: '打开' }).click()
    await expect(tabOn(page)).toHaveText(copy)
  } finally {
    await run.close()
  }
})

/** 像从访达里拖一个文件到文档最后（同 va5o6-big-gif.spec.ts）：源文件放在库里 . 开头的文件夹，用 cnGif.read 取字节，造一个 File 松在文末 */
async function dropGif(page: Page, src: string, name: string) {
  const last = pane(page).locator('.cm-content .cm-line').last()
  await last.scrollIntoViewIfNeeded()
  const end = (await last.boundingBox())!
  await page.evaluate(
    async ({ src, name, x, y }) => {
      const bytes = await window.cnGif.read(src)
      const dt = new DataTransfer()
      dt.items.add(new File([new Uint8Array(bytes)], name, { type: 'image/gif' }))
      const at = document.elementFromPoint(x, y)!
      at.dispatchEvent(new DragEvent('dragover', { dataTransfer: dt, clientX: x, clientY: y, bubbles: true, cancelable: true }))
      at.dispatchEvent(new DragEvent('drop', { dataTransfer: dt, clientX: x, clientY: y, bubbles: true, cancelable: true }))
    },
    { src, name, x: end.x + 20, y: end.y + end.height / 2 },
  )
}

test('带两颗按钮的提示（大 GIF：「这张图 25 MB，转成视频约 … KB」「不用」「转换」）：拖进中间这一篇，在中间栏底部、两颗都在框里、「转换」是主按钮；被别的提示盖住，那条收起后回来；点「不用」生效', async () => {
  test.setTimeout(120_000)
  const run = await launch({ ...FILES, '.素材/大动图.gif': bigGif({ frames: 76 }) }, { CN_GIF_FIRST_MS: '600000' })
  const { page, vault, userData } = run
  try {
    await run.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setContentSize(1440, 887))
    await openBoard(page, '2026-W47')
    await leftView(page, '项目')
    await page.keyboard.press('Meta+w')
    await expect(tabOn(page)).toHaveText('2026-W47')
    await expect(pane(page).locator('.cm-content')).toBeVisible()
    await dropGif(page, '.素材/大动图.gif', '大动图.gif')
    const toast = page.getByTestId('toast')
    const ask = /^这张图 25 MB，转成视频约 \d+ KB$/
    await expect(toast.getByTestId('toast-text')).toHaveText(ask, { timeout: 20_000 })
    const no = toast.getByRole('button', { name: '不用', exact: true })
    const yes = toast.getByRole('button', { name: '转换', exact: true })
    await expect(no).toBeVisible()
    await expect(yes).toBeVisible()
    await expect(yes).toHaveClass(/\bprimary\b/)
    await expect(no).not.toHaveClass(/\bprimary\b/)
    await page.waitForTimeout(300)
    const t = await box(toast)
    expect(inside(t, await box(page.locator('main.center')))).toBe(true)
    expect(apart(t, await box(side(page)))).toBe(true)
    for (const b of [no, yes]) expect(inside(await box(b), t)).toBe(true)

    // 被别的提示盖住（关掉这一篇：「已关闭「2026-W47」· 撤销」），那条收起（点它的「撤销」）后大 GIF 那句回来
    await page.keyboard.press('Meta+w')
    await expect(toast.getByTestId('toast-text')).toHaveText('已关闭「2026-W47」')
    await toast.getByRole('button', { name: '撤销' }).click()
    await expect(tabOn(page)).toHaveText('2026-W47')
    await expect(toast.getByTestId('toast-text')).toHaveText(ask)
    await expect(toast.getByRole('button', { name: '转换', exact: true })).toBeVisible()

    // 「不用」：提示收起，GIF 照旧在，本机记下这张不再问
    await toast.getByRole('button', { name: '不用', exact: true }).click()
    await expect(toast).toHaveCount(0)
    expect(existsSync(join(vault, '附件/2026-W47/大动图.gif')) || readdirSync(join(vault, '附件'), { recursive: true }).some((f) => String(f).endsWith('大动图.gif'))).toBe(true)
    await expect.poll(() => (existsSync(join(userData, 'big-gif.json')) ? readFileSync(join(userData, 'big-gif.json'), 'utf8') : '')).toContain('大动图.gif')
  } finally {
    await run.close()
  }
})
