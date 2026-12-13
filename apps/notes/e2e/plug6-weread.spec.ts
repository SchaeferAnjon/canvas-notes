// 微信读书做成网页栏那一排里的一颗自带插件（task-0cdg7，设计页「自带插件六个」微信读书一节）：
// - 棕色书本图标在彩色那一排，点了开小窗：阅读页上是「这本书」（书名、作者 · 这一章、「打开」书摘）、大按钮「同步这本书」、书摘在哪几条划线；
//   书架上是「书架 · 有笔记的书」和「立即同步」；没登录时大按钮是「在右栏登录」，右上黄点「未登录」；不在微信读书上写「这一页不是微信读书」、给「打开微信读书」；
//   两个开关（划线插入当前文档、同步到「阅读」）和设置整页那两项是同一份；底下「设置」、右边「上次同步 …」进设置整页；
// - 设置整页：常规、账户、权限、关于四页，每页打开、改一项；原来设置 › 插件里那一块不在了（只留「设置」一颗）；
// - ⌘K 里「打开微信读书窗口」「同步微信读书」；重开软件设置还在；
// - 插件页、设置 › 插件里每个自带插件都标「画布笔记自带」，组名「画布笔记自带 · 7」（task-ubzwo 插件页做法 1）；
// - 右栏 380 宽和网页占满时这颗都在那一排。CN_SHOTS=<目录> 时截浅色（樱花）、深色（墨夜）两套。
// 微信读书是本机假的（e2e/fixtures/fake-weread.ts），不碰真账户。
import { _electron as electron, expect, test, type Page } from '@playwright/test'
import electronPath from 'electron'
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { launch, rail, type Running, webMore, widenRight } from './app'
import { CLOCK } from './clock'
import { BOOK, type FakeWeread, PARAS, READER, startFakeWeread, VID } from './fixtures/fake-weread'

let fake: FakeWeread
test.beforeAll(async () => {
  fake = await startFakeWeread()
})
test.afterAll(() => fake.server.close())
test.beforeEach(() => {
  fake.loggedOut = false
  fake.skey = 'skey-1'
  fake.staleState = false
  for (const [id, list] of fake.marks) fake.marks.set(id, list.slice(0, 1))
})

const env = () => ({ CN_WEREAD_ORIGIN: fake.base, ...CLOCK })
const web = (page: Page) => page.getByRole('complementary', { name: '网页' })
const icon = (page: Page) => web(page).getByRole('toolbar', { name: '插件按钮' }).locator('[data-plugin="weread"]')
const pop = (page: Page) => web(page).getByRole('dialog', { name: '微信读书', exact: true })
/** 点微信读书那颗：露在那一排就点它；右栏窄、收进了拼图（排最后、最先收）就从拼图里点，和用户一样 */
async function openPop(page: Page) {
  if (await icon(page).isVisible()) await icon(page).click()
  else {
    await web(page).getByRole('toolbar', { name: '插件按钮' }).getByRole('button', { name: '插件', exact: true }).click()
    await page.getByRole('dialog', { name: '插件' }).getByRole('menuitem', { name: '微信读书' }).click()
  }
  await expect(pop(page)).toBeVisible()
}
const guest = (page: Page, code: string): Promise<unknown> =>
  page.evaluate((c) => {
    const w = document.querySelector('.right.web webview.on') as unknown as { executeJavaScript(c: string): Promise<unknown> } | null
    try {
      return w ? w.executeJavaScript(c).catch(() => null) : null
    } catch {
      return null
    }
  }, code)
const prep = (skin: string) => (vault: string) => {
  const ud = join(dirname(vault), 'user-data')
  mkdirSync(ud, { recursive: true })
  writeFileSync(join(ud, 'settings.json'), JSON.stringify({ appearance: { followSystem: false, skin, frame: 'b' } }))
}
const NOTE = { '读书笔记：思考，快与慢.md': '# 读书笔记：思考，快与慢\n\n系统 1 和系统 2 的分工，是这本书的主线。\n' }
const DIGEST = '阅读/思考，快与慢.md'

async function shot(run: Running, name: string) {
  const dir = process.env.CN_SHOTS
  if (!dir) return
  mkdirSync(dir, { recursive: true })
  await run.page.waitForTimeout(400)
  const b64 = await run.app.evaluate(async ({ BrowserWindow }) => (await BrowserWindow.getAllWindows()[0]!.webContents.capturePage()).toPNG().toString('base64'))
  writeFileSync(join(dir, `${name}.png`), Buffer.from(b64, 'base64'))
}
async function login(run: Running) {
  await run.app.evaluate(
    async ({ session }, [url, vid, skey]) => {
      const c = session.fromPartition('persist:web').cookies
      await c.set({ url, name: 'wr_vid', value: vid })
      await c.set({ url, name: 'wr_skey', value: skey })
    },
    [fake.base, VID, fake.skey] as const,
  )
}
async function go(page: Page, path: string) {
  const addr = web(page).getByRole('textbox', { name: '网址' })
  await addr.fill(`${fake.base}${path}`)
  await addr.press('Enter')
  await expect.poll(() => guest(page, 'document.readyState + location.pathname')).toBe(`complete${path}`)
}
/** 右栏开阅读页，等打开书那一次同步把书摘写好 */
async function openBook(run: Running) {
  await rail(run.page).getByRole('button', { name: '微信读书' }).click()
  await go(run.page, READER)
  await expect.poll(() => existsSync(join(run.vault, DIGEST)), { timeout: 15_000 }).toBe(true)
}
/** 在设置整页里换到某一页 */
async function toPage(page: Page, name: string) {
  const set = page.getByRole('dialog', { name: '微信读书', exact: true })
  await set.getByRole('navigation').getByRole('button', { name, exact: true }).click()
  await expect(set.getByTestId('settings-head').locator('h2')).toHaveText(name)
  return set
}

/** 关掉软件、留着库和设置，照原样再开一次 */
async function reopen(run: Running) {
  await run.close({ keep: true })
  const root = dirname(run.vault)
  const app = await electron.launch({
    executablePath: electronPath as unknown as string,
    args: [join(__dirname, '../out/main/index.js')],
    env: { ...process.env, ...env(), CN_VAULT: run.vault, CN_USER_DATA: run.userData, CN_E2E: '1', CN_NO_AX: '1', CN_QUICK_KEY: 'Alt+Command+Shift+F19', CN_TRASH_DIR: run.trash, CN_ICLOUD_CONTAINER: join(root, 'icloud') },
  })
  const page = await app.firstWindow()
  await expect(page.locator('.vault b')).toHaveText('测试库')
  await page.evaluate(() => new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(r, 0)))))
  return {
    page,
    async close() {
      await app.close()
      rmSync(root, { recursive: true, force: true, maxRetries: 5 })
    },
  }
}

test('阅读页：点图标开小窗（这本书、已登录、上次同步），同步这本书把新划线写进书摘，打开书摘；两个开关和设置整页同一份；底下进设置整页四页，每页改一项；重开软件设置还在', async () => {
  test.setTimeout(180_000)
  const run = await launch(NOTE, env(), prep('sakura'))
  const { page } = run
  let again: Awaited<ReturnType<typeof reopen>> | null = null
  try {
    await login(run)
    await openBook(run)
    // 彩色那一排有这一颗（右栏放宽一点，不收进拼图）：按钮 28 宽、图标 18
    await widenRight(page, 160)
    await page.mouse.move(10, 600)
    await expect(icon(page)).toBeVisible()
    expect(Math.round((await icon(page).boundingBox())!.width)).toBe(28)
    expect(Math.round((await icon(page).locator('svg.plogo').boundingBox())!.width)).toBe(18)
    await icon(page).click()
    const p = pop(page)
    await expect(p).toBeVisible()
    await expect(p.locator('.ps-st')).toHaveText('已登录')
    const card = p.getByTestId('wr-book')
    await expect(card).toContainText(BOOK.title)
    await expect(card).toContainText(BOOK.author)
    await expect(p.locator('.ps-dest')).toHaveText('阅读 / 思考，快与慢 · 1 条划线')
    await expect(p.locator('.ps-ft .r')).toHaveText(/^上次同步 今天 \d\d:\d\d$/)
    await shot(run, 'popup-book')

    // 微信读书那边又多了一条划线：点「同步这本书」，书摘里有了它，小窗写 2 条
    fake.marks.get(BOOK.bookId)!.push({ bookmarkId: `${BOOK.bookId}_3_50-80`, chapterUid: 3, range: '2000-2030', markText: PARAS[1]!, createTime: Math.floor(Date.now() / 1000) })
    await p.getByRole('button', { name: '同步这本书' }).click()
    await expect.poll(() => readFileSync(join(run.vault, DIGEST), 'utf8')).toContain(PARAS[1]!)
    await expect(p.locator('.ps-dest')).toHaveText('阅读 / 思考，快与慢 · 2 条划线')

    // 两个开关：关掉「划线插入当前文档」，设置整页常规里也是关的
    await p.getByRole('switch', { name: '划线插入当前文档' }).click()
    await expect(p.getByRole('switch', { name: '划线插入当前文档' })).toHaveAttribute('aria-checked', 'false')
    // 关掉「同步到「阅读」」：大按钮灰掉；再开回来
    await p.getByRole('switch', { name: '同步到「阅读」' }).click()
    await expect(p.getByRole('button', { name: '同步这本书' })).toBeDisabled()
    await p.getByRole('switch', { name: '同步到「阅读」' }).click()
    await expect(p.getByRole('button', { name: '同步这本书' })).toBeEnabled()

    // 「打开」：中间打开这本书的书摘，小窗收起
    await card.getByRole('button', { name: '打开' }).click()
    await expect(p).toHaveCount(0)
    await expect(page.locator('.pane:not([hidden])').getByText(PARAS[1]!).first()).toBeVisible()

    // 底下右边「上次同步」→ 设置整页的账户页
    await openPop(page)
    await pop(page).locator('.ps-ft .r').getByRole('button').click()
    const set = page.getByRole('dialog', { name: '微信读书', exact: true })
    await expect(set).toBeVisible()
    await expect(set.getByTestId('settings-head').locator('h2')).toHaveText('账户')
    const nav = set.getByRole('navigation')
    await expect(nav.locator('.sa-sec')).toHaveText(['通用', '关于'])
    await expect(nav.locator('.si')).toHaveText(['常规', '账户', '权限', '关于'])
    // 左上角写着「画布笔记自带」
    await expect(set.locator('.pset-who small')).toHaveText('画布笔记自带')
    const acct = set.getByRole('group', { name: '微信读书登录' })
    await expect(acct).toContainText('已登录 · 读书的人')
    await acct.getByRole('button', { name: '立即同步' }).click()
    await expect(acct.getByLabel('同步状态')).toContainText(/已同步 2 本书、\d+ 条划线 · 上次 今天/)
    expect(existsSync(join(run.vault, '阅读/刻意练习.md'))).toBe(true)
    await shot(run, 'settings-account')

    // 常规：小窗关掉的那个在这里也是关的；再关「同步到「阅读」」
    let s = await toPage(page, '常规')
    await expect(s.getByRole('switch', { name: '划线插入当前文档' })).toHaveAttribute('aria-checked', 'false')
    await s.getByRole('switch', { name: '同步到「阅读」' }).click()
    await expect(s.getByRole('switch', { name: '同步到「阅读」' })).toHaveAttribute('aria-checked', 'false')
    await expect(s).toContainText('阅读 / 书名')
    await shot(run, 'settings-general')
    // 权限：四条，每条写拿来做什么
    s = await toPage(page, '权限')
    await expect(s.locator('.pset-permok')).toHaveCount(4)
    await expect(s).toContainText('只读，不写回')
    // 关于：版本号、重置设置（两个开关回到开着）
    s = await toPage(page, '关于')
    await expect(s.locator('.pset-ver')).toHaveText(/^\d+\.\d+\.\d+/)
    await s.getByRole('button', { name: '重置' }).click()
    s = await toPage(page, '常规')
    await expect(s.getByRole('switch', { name: '划线插入当前文档' })).toHaveAttribute('aria-checked', 'true')
    await expect(s.getByRole('switch', { name: '同步到「阅读」' })).toHaveAttribute('aria-checked', 'true')
    // 再关掉一个，重开软件以后还是关的
    await s.getByRole('switch', { name: '划线插入当前文档' }).click()
    await expect(s.getByRole('switch', { name: '划线插入当前文档' })).toHaveAttribute('aria-checked', 'false')
    // 左上角回到设置 › 插件：微信读书那一块只剩启用和「设置」一颗，原来那几个开关不在了
    await set.getByRole('button', { name: '返回「插件」' }).click()
    const sec = page.getByRole('region', { name: '微信读书' })
    await expect(sec.getByRole('button', { name: '微信读书 设置' })).toBeVisible()
    await expect(sec.getByRole('switch')).toHaveCount(1)
    await expect(sec.getByRole('group', { name: '微信读书登录' })).toHaveCount(0)
    await page.keyboard.press('Escape')

    again = await reopen(run)
    await again.page.keyboard.press('Meta+,')
    await again.page.getByRole('navigation', { name: '设置分页' }).getByRole('button', { name: '插件' }).click()
    await again.page.getByRole('region', { name: '微信读书' }).getByRole('button', { name: '微信读书 设置' }).click()
    const s2 = again.page.getByRole('dialog', { name: '微信读书', exact: true })
    await expect(s2.getByRole('switch', { name: '划线插入当前文档' })).toHaveAttribute('aria-checked', 'false')
    await expect(s2.getByRole('switch', { name: '同步到「阅读」' })).toHaveAttribute('aria-checked', 'true')
  } finally {
    if (again) await again.close()
    else await run.close()
  }
})

test('不在微信读书上：小窗写「这一页不是微信读书」，「打开微信读书」开书架；书架上是「有笔记的书」和「立即同步」；空网页也能点开', async () => {
  const run = await launch(NOTE, env(), prep('sakura'))
  const { page } = run
  try {
    await login(run)
    await rail(page).getByRole('button', { name: '网页', exact: true }).click()
    // 空网页（新标签页）：照样开小窗
    await openPop(page)
    await expect(pop(page)).toContainText('这一页不是微信读书')
    await shot(run, 'popup-none')
    await pop(page).getByRole('button', { name: '打开微信读书' }).click()
    await expect(pop(page)).toHaveCount(0)
    await expect.poll(() => guest(page, 'location.pathname')).toBe('/web/shelf')
    await openPop(page)
    const all = pop(page).getByTestId('wr-all')
    await expect(all).toContainText('有笔记的书')
    await expect(all).toContainText('尚未同步')
    await pop(page).getByRole('button', { name: '立即同步' }).click()
    // 两本书各取一次接口、各提交一次 git：机器忙时一次 12-12 量到超过 5 秒（第一本写完时卡上先是「已同步」），和 ⌘K 那条一样给 15 秒
    await expect(all).toContainText('已同步 2 本书、2 条划线', { timeout: 15_000 })
    await expect(pop(page).locator('.ps-ft .r')).toHaveText(/^上次同步 今天/)
    expect(existsSync(join(run.vault, DIGEST))).toBe(true)
    await shot(run, 'popup-shelf')
    // 小窗底下「设置」：设置整页第一页
    await pop(page).getByRole('button', { name: '微信读书 设置' }).click()
    await expect(page.getByRole('dialog', { name: '微信读书', exact: true }).getByTestId('settings-head').locator('h2')).toHaveText('常规')
  } finally {
    await run.close()
  }
})

test('没登录：右上黄点「未登录」，大按钮「在右栏登录」开扫码页；扫完码小窗变成已登录', async () => {
  const run = await launch(NOTE, env(), prep('ink'))
  const { page } = run
  try {
    await rail(page).getByRole('button', { name: '微信读书' }).click()
    await expect.poll(() => guest(page, 'document.title')).toBe('微信读书')
    await openPop(page)
    await expect(pop(page).locator('.ps-st')).toHaveText('未登录')
    await expect(pop(page).locator('.ps-st .ps-dot.warn')).toHaveCount(1)
    await shot(run, 'popup-out')
    await pop(page).getByRole('button', { name: '在右栏登录' }).click()
    await expect(pop(page)).toHaveCount(0)
    // 扫码（假网站的「模拟扫码」）
    await guest(page, `document.getElementById('scan').click()`)
    await expect.poll(() => guest(page, 'location.pathname')).toBe('/web/shelf')
    await expect.poll(() => guest(page, `!!document.getElementById('shelf')`)).toBe(true)
    await openPop(page)
    await expect(pop(page).locator('.ps-st')).toHaveText('已登录')
    await expect(pop(page).getByRole('button', { name: '立即同步' })).toBeEnabled()
  } finally {
    await run.close()
  }
})

test('⌘K：「打开微信读书窗口」开小窗，「同步微信读书」把有笔记的书同步进阅读', async () => {
  const run = await launch(NOTE, env(), prep('sakura'))
  const { page } = run
  try {
    await login(run)
    await rail(page).getByRole('button', { name: '微信读书' }).click()
    await expect.poll(() => guest(page, 'location.pathname')).toBe('/web/shelf')
    const cmd = async (name: string) => {
      await page.keyboard.press('Meta+k')
      await page.getByRole('textbox', { name: '搜索笔记、输入网址或命令' }).fill(name)
      await page.locator('.pal-row', { hasText: name }).first().click()
    }
    await cmd('同步微信读书')
    await expect.poll(() => existsSync(join(run.vault, DIGEST)), { timeout: 15_000 }).toBe(true)
    await cmd('打开微信读书窗口')
    await expect(pop(page)).toBeVisible()
    await expect(pop(page).getByTestId('wr-all')).toContainText('已同步 2 本书')
  } finally {
    await run.close()
  }
})

test('插件面板和设置 › 插件：组名「画布笔记自带」，每个自带插件都标「来源：画布笔记自带」；微信读书在 380 宽和网页占满时都在彩色那一排', async () => {
  const run = await launch(NOTE, env(), prep('sakura'))
  const { page } = run
  try {
    await run.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setContentSize(1440, 900))
    await login(run)
    await openBook(run)
    // 380 宽：放得下就在那一排（自带的最后一颗），放不下照规矩收进拼图（排最后，最先收）
    expect((await web(page).boundingBox())!.width).toBeLessThan(400)
    const bar = web(page).getByRole('toolbar', { name: '插件按钮' })
    if (await icon(page).isVisible()) await expect(web(page).locator('.wactions .plug-own:not([hidden])').last()).toHaveAttribute('data-own', 'weread')
    else {
      await bar.getByRole('button', { name: '插件', exact: true }).click()
      await page.getByRole('dialog', { name: '插件' }).getByRole('menuitem', { name: '微信读书' }).click()
      await expect(pop(page).getByTestId('wr-book')).toContainText(BOOK.title)
      await shot(run, 'puzzle-popup')
      await page.keyboard.press('Escape')
    }
    await webMore(page, '插件')
    const panel = web(page).getByRole('dialog', { name: '插件' })
    // 插件页做法 1（task-ubzwo）：组名「画布笔记自带 · 7」，每张卡片名字后面一块「画布笔记自带」
    await expect(panel.locator('.wgroup').first()).toHaveText(/^画布笔记自带 · \d+$/)
    const rows = panel.getByRole('list', { name: '内置插件' }).getByRole('listitem')
    const n = await rows.count()
    expect(n).toBeGreaterThanOrEqual(5)
    for (let i = 0; i < n; i++) await expect(rows.nth(i).locator('.own')).toHaveText('画布笔记自带')
    await shot(run, 'panel')
    await page.keyboard.press('Escape')
    // 网页占满
    await web(page).getByRole('button', { name: '更多', exact: true }).click()
    await web(page).getByRole('menu', { name: '更多', exact: true }).getByRole('menuitem', { name: /^网页占满/ }).click()
    await page.waitForTimeout(400)
    await expect(icon(page)).toBeVisible()
    await icon(page).click()
    await expect(pop(page).getByTestId('wr-book')).toContainText(BOOK.title)
    await shot(run, 'full-popup')
    await page.keyboard.press('Escape')
    await page.keyboard.press('Meta+,')
    await page.getByRole('navigation', { name: '设置分页' }).getByRole('button', { name: '插件' }).click()
    const secs = page.locator('section.plug-set')
    const k = await secs.count()
    expect(k).toBe(n)
    for (let i = 0; i < k; i++) await expect(secs.nth(i).locator('h4 > span').first()).toHaveText('画布笔记自带')
  } finally {
    await run.close()
  }
})

test('阅读页报的是别的书（真网站上这样）：按地址认书，小窗「这本书」写的是接口给的书名和作者，不是编号', async () => {
  const run = await launch(NOTE, env(), prep('sakura'))
  const { page } = run
  try {
    fake.staleState = true
    await login(run)
    await openBook(run)
    await openPop(page)
    const card = pop(page).getByTestId('wr-book')
    await expect(card.locator('.t')).toHaveText(BOOK.title)
    await expect(card.locator('.s')).toHaveText(BOOK.author)
  } finally {
    await run.close()
  }
})

test('英文界面：划线以后左栏底下的提示是英文（已添加到、已同步到、没登录、没认出这本书、同步关着），书名和章节名照原样', async () => {
  const run = await launch(NOTE, { ...env(), CN_LANG: 'en' }, prep('sakura'))
  const { page } = run
  // 主进程发给界面的微信读书事件（和划线后主进程发的同一条路）
  const send = (event: string, payload: unknown) => run.app.evaluate(({ BrowserWindow }, [e, p]) => BrowserWindow.getAllWindows()[0]!.webContents.send('plugins:event', 'weread', e, p), [event, payload] as const)
  const text = page.locator('[data-testid=wr-toast-text]')
  try {
    await send('synced', { path: DIGEST, title: BOOK.title, added: [{ text: PARAS[1], chapter: '第1章 两个系统' }], why: 'tap' })
    await expect(text).toHaveText(`Synced to “${BOOK.title}” · 第1章 两个系统`)
    await expect(page.locator('[data-testid=wr-toast]').getByRole('button', { name: 'View' })).toBeVisible()
    await send('synced', { path: DIGEST, title: BOOK.title, added: [{ text: PARAS[1], chapter: '第1章' }, { text: PARAS[2], chapter: '第2章' }], why: 'tap' })
    await expect(text).toHaveText(`Synced to “${BOOK.title}” · 2 passages`)
    await send('problem', { kind: 'login' })
    await expect(text).toHaveText('Not signed in to WeRead')
    await expect(page.locator('[data-testid=wr-toast]').getByRole('button', { name: 'Sign in', exact: true })).toBeVisible()
    await send('problem', { kind: 'book' })
    await expect(text).toHaveText('Couldn’t recognize this book (the page may have changed)')
    await send('highlight', { book: BOOK, url: `${fake.base}${READER}`, marks: [{ id: 'x', bookId: BOOK.bookId, chapterUid: 3, chapter: '第1章', text: PARAS[0], created: 1, range: '1-2' }], insert: false, sync: false })
    // 库是中文库：文件夹名照磁盘上的「阅读」，不翻（DESIGN.md「语言」）
    await expect(text).toHaveText('Not inserted; “Sync to 阅读” is off')
  } finally {
    await run.close()
  }
})
