/**
 * 剪藏去处重新设计施工的对照图和交付页动图：真软件（产品代码，不是原型）在设计页同一个场景、同尺寸（1440 × 900，存 2 倍图）、同主题里截。
 * 只在截图时跑：CN_SHOTS=<目录> [CN_SKIN=lilac|petrol]。指针、点一下的圈、顶上的步骤说明、键帽借设计稿的 design/clip-redesign/overlay.js 画（只画标注，界面是真的）。
 */
import { expect, test, type Page } from '@playwright/test'
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { CODICONS } from '../../../packages/design/src/codicons.gen'
import { launch, leftView, openNote, type Running } from './app'
import { guest, openWeb, pressInPage, SR, toast, web } from './clip-web'
import { PAGE, PAIRED, pairedText, SITE, startFieldwiki, VAULT } from './fixtures/fieldwiki'

const SHOTS = process.env.CN_SHOTS
const SKIN = process.env.CN_SKIN ?? 'lilac'
test.skip(!SHOTS, '截对照图才跑：CN_SHOTS=<目录>')
test.setTimeout(600_000)

const OVERLAY = readFileSync(join(__dirname, 'fixtures/clip-overlay.js'), 'utf8')
const ICONS = Object.fromEntries(['check'].map((n) => [n, CODICONS[n as keyof typeof CODICONS]]))

let site: Awaited<ReturnType<typeof startFieldwiki>>
test.beforeAll(async () => {
  site = await startFieldwiki()
  process.env.CN_E2E_ARGS = `--proxy-server=${site.proxy}`
})
test.afterAll(() => site.close())

const settings = (v: string) => {
  const ud = join(v, '..', 'user-data')
  mkdirSync(ud, { recursive: true })
  writeFileSync(join(ud, 'settings.json'), JSON.stringify({ appearance: { followSystem: false, skin: SKIN, frame: 'b', winBg: 'wall', wallMove: false } }))
}

async function start(extra: Record<string, string> = {}, local: Record<string, string> = {}): Promise<Running> {
  const run = await launch({ ...VAULT, ...extra }, {}, settings)
  await run.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setContentSize(1440, 900))
  if (Object.keys(local).length) {
    await run.page.evaluate((kv) => {
      for (const [k, v] of Object.entries(kv)) localStorage.setItem(k, v)
    }, local)
    await run.page.reload()
  }
  await leftView(run.page, '文件')
  return run
}

async function open(page: Page, title: string) {
  await openNote(page, title)
  await leftView(page, '文件')
}

async function png(run: Running, file: string) {
  const b64 = await run.app.evaluate(async ({ BrowserWindow }) => (await BrowserWindow.getAllWindows()[0]!.webContents.capturePage()).toPNG().toString('base64'))
  writeFileSync(file, Buffer.from(b64, 'base64'))
}

type P = { x: number; y: number }
/** 录一段动图的帧：每帧一张 png，frames.json 记每帧停多久（design/clip-redesign/make-gif.mjs 合成） */
class Rec {
  dir: string
  list: { f: string; ms: number }[] = []
  cur: P = { x: 760, y: 520 }
  constructor(
    readonly run: Running,
    name: string,
  ) {
    this.dir = join(SHOTS!, SKIN, name)
    rmSync(this.dir, { recursive: true, force: true })
    mkdirSync(this.dir, { recursive: true })
  }
  get page() {
    return this.run.page
  }
  cr(code: string, arg?: unknown) {
    return this.page.evaluate(`((a) => (${code}))(${JSON.stringify(arg ?? null)})`)
  }
  async frame(ms: number) {
    await this.page.evaluate(() => new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r()))))
    const f = `${String(this.list.length + 1).padStart(4, '0')}.png`
    await png(this.run, join(this.dir, f))
    this.list.push({ f, ms })
  }
  async move(to: P, steps = 9) {
    const from = this.cur
    for (let i = 1; i <= steps; i++) {
      const k = i / steps
      const e = k < 0.5 ? 2 * k * k : 1 - (-2 * k + 2) ** 2 / 2
      const p = { x: from.x + (to.x - from.x) * e, y: from.y + (to.y - from.y) * e }
      await this.page.mouse.move(p.x, p.y)
      await this.cr('CR.cursor(a.x, a.y)', p)
      await this.frame(i === steps ? 120 : 40)
    }
    this.cur = to
  }
  /** 点一下：指针按下、圈散开，then 里真点 */
  async click(to: P, then: () => Promise<void>) {
    await this.move(to)
    await this.cr('CR.cursor(a.x, a.y, true)', to)
    await this.cr('CR.ring(a.x, a.y, 0)', to)
    await this.frame(70)
    await this.cr('CR.ring(a.x, a.y, 0.5)', to)
    await this.frame(70)
    await this.cr('(CR.ring(a.x, a.y, 1), CR.cursor(a.x, a.y))', to)
    await this.cr('CR.ring(0, 0, null)')
    await then()
    await this.page.waitForTimeout(250)
    await this.frame(120)
  }
  async caption(no: string | number, html: string | null) {
    await this.cr('CR.caption(a[0], a[1])', [String(no), html])
  }
  async key(keys: string[], then: () => Promise<void>) {
    const p = { x: this.cur.x, y: this.cur.y + 30 }
    await this.cr('CR.key(a.x, a.y, a.k)', { ...p, k: keys })
    await this.frame(260)
    await this.cr('CR.key(a.x, a.y, a.k, true)', { ...p, k: keys })
    await this.frame(160)
    await then()
    await this.page.waitForTimeout(300)
    await this.cr('CR.key(a.x, a.y, a.k)', { ...p, k: keys })
    await this.frame(220)
    await this.cr('CR.key(0, 0, null)')
  }
  async hold(ms: number) {
    await this.frame(ms)
  }
  async at(sel: string): Promise<P> {
    const b = (await this.page.locator(sel).first().boundingBox())!
    return { x: b.x + b.width / 2, y: b.y + b.height / 2 }
  }
  done() {
    writeFileSync(join(this.dir, 'frames.json'), JSON.stringify(this.list))
  }
}

async function overlay(page: Page) {
  await page.evaluate(OVERLAY)
  await page.evaluate((icons) => (window as unknown as { CR: { init(i: unknown): void } }).CR.init(icons), ICONS)
}

/** 真拖选 #id 那一段（指针跟着画），等小条出来 */
async function dragSelect(rec: Rec, id: string) {
  const page = rec.page
  await guest(page, 'getSelection().removeAllRanges()')
  await guest(page, `document.getElementById(${JSON.stringify(id)}).scrollIntoView({ block: 'center' })`)
  await page.waitForTimeout(250)
  const w = (await web(page).locator('webview.on').boundingBox())!
  const p = await guest<number[]>(
    page,
    `(() => { const el = document.getElementById(${JSON.stringify(id)}); const a = el.firstChild;
      const f = document.createRange(); f.setStart(a, 0); f.setEnd(a, 1); const l = document.createRange(); l.setStart(a, a.data.length - 1); l.setEnd(a, a.data.length);
      const r1 = f.getClientRects()[0], r2 = l.getClientRects()[0]; return [r1.left + 1, r1.top + r1.height / 2, r2.right - 1, r2.top + r2.height / 2] })()`,
  )
  const a = { x: w.x + p[0]!, y: w.y + p[1]! }
  const b = { x: w.x + p[2]!, y: w.y + p[3]! }
  await rec.move(a)
  await page.mouse.move(a.x, a.y)
  await page.mouse.down()
  for (let i = 1; i <= 10; i++) {
    const q = { x: a.x + ((b.x - a.x) * i) / 10, y: a.y + ((b.y - a.y) * i) / 10 }
    await page.mouse.move(q.x, q.y)
    await rec.cr('CR.cursor(a.x, a.y)', q)
    rec.cur = q
    await rec.frame(45)
  }
  await page.mouse.up()
  await expect.poll(() => guest(page, `document.getElementById('cn-clip-host')?.style.display`)).toBe('block')
  await page.waitForTimeout(250)
  void SR
}

const RECENT = { 'cn.clipRecent': JSON.stringify(['阅读/学习方法', '课程/认知心理学']) }

// ---------------------------------------------------------------- 对照图（设计页同场景的静图）

test('对照静图：小菜单、选择框、小牌菜单', async () => {
  const dir = join(SHOTS!, SKIN, 'still')
  mkdirSync(dir, { recursive: true })
  // 选择框：中间是首页，最近剪进去过学习方法、认知心理学；选第二段按 ⌘S（同设计页「修后-选择框」）
  {
    const run = await start({}, RECENT)
    try {
      await openWeb(run.page, PAGE)
      await overlay(run.page)
      const rec = new Rec(run, 'tmp')
      await dragSelect(rec, 'p2')
      await pressInPage(run, 'S', ['meta'])
      await expect(run.page.getByTestId('clip-pick')).toBeVisible()
      await run.page.mouse.move(1200, 560)
      await rec.cr("CR.drop('cur')")
      await run.page.waitForTimeout(400)
      await png(run, join(dir, 'pick.png'))
    } finally {
      await run.close()
    }
  }
  // 小菜单：中间开着《第 3 讲》，选第三段按 ⌘S（同「修后-第一次问」）
  {
    const run = await start()
    try {
      await open(run.page, '第 3 讲 记忆的三个阶段')
      await openWeb(run.page, PAGE)
      await overlay(run.page)
      const rec = new Rec(run, 'tmp')
      await dragSelect(rec, 'p3')
      await pressInPage(run, 'S', ['meta'])
      await expect(run.page.getByTestId('clip-ask')).toBeVisible()
      await run.page.mouse.move(1200, 300)
      await rec.cr("CR.drop('cur')")
      await run.page.waitForTimeout(400)
      await png(run, join(dir, 'ask.png'))
    } finally {
      await run.close()
    }
  }
  // 小牌菜单：网站配好《间隔效应》、中间开着《第 3 讲》，点小牌（同「修后-小牌菜单」）
  {
    const run = await start({ [PAIRED]: pairedText })
    try {
      await open(run.page, '第 3 讲 记忆的三个阶段')
      await openWeb(run.page, PAGE)
      await run.page.getByTestId('clip-chip').click()
      await run.page.mouse.move(1200, 600)
      await run.page.waitForTimeout(400)
      await png(run, join(dir, 'chip.png'))
    } finally {
      await run.close()
    }
  }
})

// ---------------------------------------------------------------- 交付页动图（真软件真点）

test('动图 1 已配对直接进', async () => {
  const run = await start({ [PAIRED]: pairedText })
  const { page } = run
  try {
    await open(page, '第 3 讲 记忆的三个阶段')
    await openWeb(page, PAGE)
    await overlay(page)
    const rec = new Rec(run, '1-已配对直接进')
    await rec.caption(1, '这个网站早就和《间隔效应》配好对；中间开着的是另一篇')
    await rec.cr('CR.cursor(a.x, a.y)', rec.cur)
    await rec.hold(1500)
    await dragSelect(rec, 'p3')
    await rec.caption(2, '选中一段，按 <kbd>⌘S</kbd>')
    await rec.key(['⌘', 'S'], async () => {
      await pressInPage(run, 'S', ['meta'])
      await expect(toast(page)).toContainText('剪藏到《间隔效应》末尾')
    })
    await rec.caption(3, '不问，直接剪进配好对的那篇；底栏「查看 · 换一篇 · 撤销」')
    await rec.hold(2200)
    await rec.click(await rec.at('[data-testid="toast"] button:has-text("查看")'), async () => {
      await toast(page).getByRole('button', { name: '查看' }).click()
    })
    await rec.move({ x: 700, y: 560 })
    await rec.caption(4, '点「查看」打开那篇，刚剪的那段亮一下')
    await rec.hold(3000)
    rec.done()
  } finally {
    await run.close()
  }
})

test('动图 2 什么都没开先问', async () => {
  const run = await start({}, RECENT)
  const { page } = run
  try {
    await openWeb(page, PAGE)
    await overlay(page)
    const rec = new Rec(run, '2-什么都没开先问')
    await rec.caption(1, '中间什么都没开，这个网站也没配过')
    await rec.cr('CR.cursor(a.x, a.y)', rec.cur)
    await rec.hold(1400)
    await dragSelect(rec, 'p2')
    await rec.caption(2, '按 <kbd>⌘S</kbd>：选择框在窗口上方正中')
    await rec.key(['⌘', 'S'], async () => {
      await pressInPage(run, 'S', ['meta'])
      await expect(page.getByTestId('clip-pick')).toBeVisible()
    })
    await rec.hold(1600)
    await rec.caption(3, '左边挑文件夹，右边挑那里的一篇')
    await rec.click(await rec.at('[data-testid="clip-pick"] [role="listbox"][aria-label="文件夹"] [role="option"]:has-text("认知心理学")'), async () => {
      await page.getByTestId('clip-pick').getByRole('listbox', { name: '文件夹' }).getByRole('option', { name: '认知心理学', exact: true }).first().click()
    })
    await rec.hold(600)
    await rec.click(await rec.at('[data-testid="clip-pick"] [role="option"]:has-text("第 4 讲 遗忘曲线")'), async () => {
      await page.getByTestId('clip-pick').getByRole('option', { name: /^第 4 讲 遗忘曲线/ }).click()
    })
    await rec.hold(800)
    await rec.click(await rec.at('[data-testid="clip-pick-go"]'), async () => {
      await page.getByTestId('clip-pick-go').click()
      await expect(toast(page)).toContainText('已配对')
    })
    await rec.move({ x: 760, y: 600 })
    await rec.caption(4, '中间本来空着，就把那篇打开；配成一对，小牌变强调色')
    await rec.hold(3200)
    rec.done()
  } finally {
    await run.close()
  }
})

test('动图 3 开着文档第一次问', async () => {
  const run = await start()
  const { page } = run
  const center = '第 3 讲 记忆的三个阶段'
  try {
    await open(page, center)
    await openWeb(page, PAGE)
    await overlay(page)
    const rec = new Rec(run, '3-开着文档第一次问')
    await rec.caption(1, `中间开着《${center}》，这个网站第一次剪`)
    await rec.cr('CR.cursor(a.x, a.y)', rec.cur)
    await rec.hold(1400)
    await dragSelect(rec, 'p3')
    await rec.caption(2, '按 <kbd>⌘S</kbd>：小条下面问一次')
    await rec.key(['⌘', 'S'], async () => {
      await pressInPage(run, 'S', ['meta'])
      await expect(page.getByTestId('clip-ask')).toBeVisible()
    })
    await rec.move({ x: rec.cur.x + 260, y: rec.cur.y - 60 }, 6)
    await rec.hold(2200)
    await rec.click(await rec.at('[data-testid="clip-ask"] [data-k="center"]'), async () => {
      await page.getByTestId('clip-ask').getByRole('menuitem', { name: /保存到当前笔记/ }).click()
      await expect(toast(page)).toContainText('已配对')
    })
    await rec.move({ x: 700, y: 640 })
    await rec.caption(3, '剪在光标处，配成一对')
    await rec.hold(2600)
    await dragSelect(rec, 'p4')
    await rec.caption(4, '再剪一段，按 <kbd>⌘S</kbd> 直接进，不再问')
    await rec.key(['⌘', 'S'], async () => {
      await pressInPage(run, 'S', ['meta'])
      await expect(toast(page)).not.toContainText('已配对')
    })
    await rec.move({ x: 700, y: 640 })
    await rec.hold(2800)
    rec.done()
  } finally {
    await run.close()
  }
})

test('动图 4 选文件夹后新建一篇 + 6 撤销', async () => {
  const run = await start()
  const { page } = run
  try {
    await openWeb(page, PAGE)
    await overlay(page)
    const rec = new Rec(run, '4-选文件夹后新建一篇')
    await rec.caption(1, '中间什么都没开，这个网站第一次剪')
    await rec.cr('CR.cursor(a.x, a.y)', rec.cur)
    await rec.hold(1300)
    await dragSelect(rec, 'p1')
    await rec.caption(2, '按 <kbd>⌘S</kbd>：从没剪过，停在收件箱')
    await rec.key(['⌘', 'S'], async () => {
      await pressInPage(run, 'S', ['meta'])
      await expect(page.getByTestId('clip-pick')).toBeVisible()
    })
    await rec.hold(1500)
    await rec.caption(3, '挑一个文件夹，在那里新建笔记：名字先填好网页标题，能改')
    await rec.click(await rec.at('[data-testid="clip-pick"] [role="option"][title="阅读/学习方法"]'), async () => {
      await page.locator('[data-testid="clip-pick"] [role="option"][title="阅读/学习方法"]').last().click()
    })
    const name = page.getByTestId('clip-pick').getByRole('textbox', { name: '新笔记名称' })
    const nb = (await name.boundingBox())!
    await rec.click({ x: nb.x + nb.width - 20, y: nb.y + nb.height / 2 }, async () => {
      await name.click()
      await name.press('End')
    })
    for (const ch of ' 间隔效应') {
      await page.keyboard.insertText(ch)
      await rec.frame(ch === ' ' ? 90 : 150)
    }
    await rec.hold(600)
    await rec.click(await rec.at('[data-testid="clip-pick-go"]'), async () => {
      await page.getByTestId('clip-pick-go').click()
      await expect(toast(page)).toContainText('已新建')
    })
    await rec.move({ x: 760, y: 620 })
    await rec.caption(4, '新的那篇打开在中间，和这个网站配成一对')
    await rec.hold(3000)
    rec.done()

    const undo = new Rec(run, '6-撤销')
    undo.cur = rec.cur
    await undo.cr('CR.cursor(a.x, a.y)', undo.cur)
    await undo.caption(1, '剪错地方了？点底栏的「撤销」')
    await undo.hold(1400)
    await undo.click(await undo.at('[data-testid="toast"] button:has-text("撤销")'), async () => {
      await toast(page).getByRole('button', { name: '撤销' }).click()
      await expect(toast(page)).toContainText('已撤销')
    })
    await undo.move({ x: 760, y: 620 })
    await undo.caption(2, '那篇删掉（「最近删除」里还在），配对解开，下次剪再问')
    await undo.hold(3200)
    undo.done()
  } finally {
    await run.close()
  }
})

test('动图 5 换去处', async () => {
  const run = await start({ [PAIRED]: pairedText })
  const { page } = run
  try {
    await open(page, '第 3 讲 记忆的三个阶段')
    await openWeb(page, PAGE)
    await overlay(page)
    const rec = new Rec(run, '5-换去处')
    await rec.caption(1, '这个网站现在剪进《间隔效应》，想换成别的一篇')
    await rec.cr('CR.cursor(a.x, a.y)', rec.cur)
    await rec.hold(1400)
    await rec.click(await rec.at('[data-testid="clip-chip"]'), async () => {
      await page.getByTestId('clip-chip').click()
    })
    await rec.caption(2, '点地址栏的小牌：现在那篇打着勾，下面「换一篇…」')
    await rec.hold(2000)
    await rec.click(await rec.at('.cmenu [data-k="pick"]'), async () => {
      await page.locator('.cmenu [data-k="pick"]').click()
      await expect(page.getByTestId('clip-pick')).toBeVisible()
    })
    await rec.caption(3, '同一个选择框：现在那篇打着勾，点另一篇')
    await rec.hold(1500)
    await rec.click(await rec.at('[data-testid="clip-pick"] [role="option"]:has-text("提取练习")'), async () => {
      await page.getByTestId('clip-pick').getByRole('option', { name: /^提取练习/ }).click()
    })
    await rec.hold(700)
    await rec.click(await rec.at('[data-testid="clip-pick-go"]'), async () => {
      await page.getByTestId('clip-pick-go').click()
      await expect(toast(page)).toContainText('已切换到《提取练习》')
    })
    await rec.move({ x: 700, y: 640 })
    await rec.caption(4, '以前剪的留在《间隔效应》，以后剪进《提取练习》')
    await rec.hold(2800)
    rec.done()
  } finally {
    await run.close()
  }
})

// ---------------------------------------------------------------- 别的剪法：视频条的「剪藏到」、整页剪藏另建一篇

test('静图：视频条的剪藏到、整页剪藏', async () => {
  const dir = join(SHOTS!, SKIN, 'still')
  mkdirSync(dir, { recursive: true })
  const { startFakeVideoSite, FAKE_VIDEO_ID } = await import('./fixtures/fake-video')
  const { server: video, base: vbase } = await startFakeVideoSite()
  try {
    const book = '课程/认知心理学/第 4 讲 遗忘曲线.md'
    const run = await launch({ ...VAULT, [book]: `---\nread-along: ${vbase}/watch?v=${FAKE_VIDEO_ID}\n---\n# 第 4 讲 遗忘曲线\n\n学完一天后忘得最快，之后越来越慢。\n` }, { CN_AI_FAKE: '1', CN_VIDEO_TEST_ORIGIN: vbase }, settings)
    try {
      await run.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setContentSize(1440, 900))
      await leftView(run.page, '文件')
      const page = run.page
      if (!(await web(page).isVisible())) await page.getByRole('navigation', { name: '右栏' }).getByRole('button', { name: '网页', exact: true }).click()
      const addr = web(page).getByRole('textbox', { name: '网址' })
      await addr.fill(`${vbase}/watch?v=${FAKE_VIDEO_ID}`)
      await addr.press('Enter')
      const strip = web(page).getByRole('region', { name: '视频条' })
      await expect(strip).toBeVisible({ timeout: 30_000 })
      await strip.getByRole('button', { name: /^剪藏到/ }).click()
      await expect(page.getByRole('menu', { name: '剪藏到' })).toBeVisible()
      await page.mouse.move(700, 600)
      await page.waitForTimeout(500)
      await png(run, join(dir, 'video-menu.png'))
    } finally {
      await run.close()
    }
  } finally {
    video.close()
  }
  // 整页剪藏：网站配好《间隔效应》，⋯ › 剪藏这一页：整页另建一篇在它旁边，它末尾只加一行双链
  const run = await start({ [PAIRED]: pairedText })
  try {
    const page = run.page
    await openWeb(page, PAGE)
    await web(page).getByRole('button', { name: '更多' }).click()
    await web(page).getByRole('menu', { name: '更多' }).getByRole('menuitem', { name: '剪藏这一页' }).click()
    // 剪完的反馈在底栏（设计复审）
    await expect(toast(page)).toContainText('已新建')
    await page.mouse.move(700, 600)
    await page.waitForTimeout(400)
    await png(run, join(dir, 'page-toast.png'))
    await open(page, '间隔效应')
    await page.mouse.move(700, 600)
    await page.waitForTimeout(600)
    await png(run, join(dir, 'page-link.png'))
  } finally {
    await run.close()
  }
})

test('静图：选择框里选着一篇、指着另一篇；菜单标题两种写法', async () => {
  const dir = join(SHOTS!, SKIN, 'still')
  mkdirSync(dir, { recursive: true })
  const run = await start({ [PAIRED]: pairedText })
  try {
    const page = run.page
    await open(page, '第 3 讲 记忆的三个阶段')
    await openWeb(page, PAGE)
    await page.getByTestId('clip-chip').click()
    await page.locator('.cmenu [data-k="pick"]').click()
    const pick = page.getByTestId('clip-pick')
    await expect(pick).toBeVisible()
    await pick.getByRole('option', { name: /^提取练习/ }).click()
    // 指着《读《认知天性》》：指着的 --fill，选着的 --fill2
    await pick.getByRole('option', { name: /^读《认知天性》/ }).hover()
    await page.waitForTimeout(300)
    await png(run, join(dir, 'pick-hover.png'))
    await page.keyboard.press('Escape')
    // 小菜单头一行：现在（共用菜单标题，灰色细字）和加粗两种
    await open(page, '第 3 讲 记忆的三个阶段')
    await page.getByTestId('clip-chip').click()
    await page.locator('.cmenu [data-k="off"]').click()
    await expect(page.getByTestId('clip-chip')).not.toHaveClass(/\bon\b/)
    await overlay(page)
    const rec = new Rec(run, 'tmp')
    await dragSelect(rec, 'p3')
    await pressInPage(run, 'S', ['meta'])
    await expect(page.getByTestId('clip-ask')).toBeVisible()
    await page.mouse.move(1200, 300)
    await rec.cr("CR.drop('cur')")
    await page.waitForTimeout(300)
    await png(run, join(dir, 'title-now.png'))
    await page.addStyleTag({ content: '.shell-menu .mh{font-size:13px!important;font-weight:600!important;color:var(--t1)!important}' })
    await page.waitForTimeout(300)
    await png(run, join(dir, 'title-bold.png'))
  } finally {
    await run.close()
  }
})

test('静图：视频网站一个视频一篇（同一个频道的两个视频各进各的一篇）', async () => {
  const dir = join(SHOTS!, SKIN, 'still')
  mkdirSync(dir, { recursive: true })
  const { startFakeVideoSite, FAKE_VIDEO_ID } = await import('./fixtures/fake-video')
  const { server: video, base: vbase } = await startFakeVideoSite()
  const A = '课程/线性代数/第 1 集 线性变换.md'
  const B = '课程/线性代数/第 2 集 矩阵乘法.md'
  try {
    const run = await launch(
      { ...VAULT, [A]: `---\nread-along: ${vbase}/watch?v=${FAKE_VIDEO_ID}\n---\n# 第 1 集 线性变换\n`, [B]: `---\nread-along: ${vbase}/watch?v=secondvid02\n---\n# 第 2 集 矩阵乘法\n` },
      { CN_AI_FAKE: '1', CN_VIDEO_TEST_ORIGIN: vbase },
      settings,
    )
    try {
      await run.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setContentSize(1440, 900))
      await leftView(run.page, '文件')
      const page = run.page
      if (!(await web(page).isVisible())) await page.getByRole('navigation', { name: '右栏' }).getByRole('button', { name: '网页', exact: true }).click()
      const strip = web(page).getByRole('region', { name: '视频条' })
      for (const [id, name, file] of [
        [FAKE_VIDEO_ID, '第 1 集 线性变换', 'video-a.png'],
        ['secondvid02', '第 2 集 矩阵乘法', 'video-b.png'],
      ] as const) {
        const addr = web(page).getByRole('textbox', { name: '网址' })
        await addr.fill(`${vbase}/watch?v=${id}`)
        await addr.press('Enter')
        await expect(strip.getByRole('button', { name: `剪藏到《${name}》` })).toBeVisible({ timeout: 30_000 })
        await strip.getByRole('button', { name: `剪藏到《${name}》` }).click()
        await expect(page.getByRole('menu', { name: '剪藏到' })).toBeVisible()
        await page.mouse.move(700, 600)
        await page.waitForTimeout(500)
        await png(run, join(dir, file))
        await page.keyboard.press('Escape')
      }
    } finally {
      await run.close()
    }
  } finally {
    video.close()
  }
})

void SITE
