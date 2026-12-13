// 书签管家做成自带插件（task-0cdg7，设计页「自带插件六个」书签管家一节）：真用鼠标和键盘走一遍（测试模式，窗口不上屏，本机假网站，不上网）。
// 1. 网页栏那一排有蓝色书签那颗（380 宽和网页占满都在）；点开小窗：没加过的一页是一颗大按钮，加上以后是标题、标签、备注、文件夹，
//    和地址栏的星标同一份书签（星变实心、星标小卡里看得到改的）；稍后再看开关和「⋯」那一项同一份；最近添加点了打开；整理全部书签；打开书签首页；
//    新标签页上也能点开（只有最近添加和下面两行）；⌥⌘B 开小窗、⌘K「为此标签页添加书签」。
// 2. 设置整页：小窗底下「设置」进，常规、AI 整理、关于每页打开、改一项都生效（新标签页打开方式、服务商和 API Key、测试连接）；
//    设置 › 网页和视频那一行、书签首页上的「设置」、整理书签页的「设置」都开到这里；重开软件设置还在。
import { _electron as electron, expect, type Page, test } from '@playwright/test'
import electronPath from 'electron'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import { dirname, join } from 'node:path'
import { launch, rail, rmRoot, type Running, widenRight } from './app'

const BUNDLED = join(__dirname, '../resources/bookmarkkeeper')
const NEWTAB = 'cn-ext://bookmarkkeeper/newtab/index.html'

let server: Server
let base = ''
/** 假的 OpenAI 兼容接口收到的（测试连接） */
let aiAsked: { auth: string; model: string }[] = []

test.beforeAll(async () => {
  server = createServer((req, res) => {
    if (req.method === 'POST' && req.url === '/v1/chat/completions') {
      let body = ''
      req.on('data', (c) => (body += c))
      req.on('end', () => {
        aiAsked.push({ auth: String(req.headers.authorization ?? ''), model: (JSON.parse(body) as { model: string }).model })
        res.setHeader('content-type', 'application/json')
        res.end(JSON.stringify({ choices: [{ message: { content: '正常' } }] }))
      })
      return
    }
    const name = decodeURIComponent((req.url ?? '/').slice(1)) || '首页'
    res.setHeader('content-type', 'text/html; charset=utf-8')
    res.end(`<title>${name}</title><h1>${name}</h1><p>这是 ${name} 这一页。</p>`)
  })
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  base = `http://127.0.0.1:${(server.address() as { port: number }).port}`
})
test.afterAll(() => server.close())

const web = (page: Page) => page.getByRole('complementary', { name: '网页' })
const row = (page: Page) => web(page).getByTestId('web-row1')
const icon = (page: Page) => row(page).locator('[data-plugin="bookmarks"]')
const pop = (page: Page) => web(page).getByRole('dialog', { name: '书签管家', exact: true })
const ON = '.right.web webview.on'
const guest = <T = unknown>(page: Page, code: string): Promise<T> =>
  page.evaluate(
    ([c, s]) => {
      const w = document.querySelector(s!) as unknown as { executeJavaScript(c: string): Promise<unknown> } | null
      try {
        return w ? w.executeJavaScript(c!).catch(() => null) : Promise.resolve(null)
      } catch {
        return Promise.resolve(null)
      }
    },
    [code, ON],
  ) as Promise<T>
const url = (page: Page) => guest<string>(page, 'location.href')

/** 编的书签：三个，书签栏一个、文件夹里两个；最早的那个 20 天前 */
function seed(userData: string) {
  mkdirSync(join(userData, 'web'), { recursive: true })
  // 书签管家默认两处都不放（task-ubzwo 分工 A）：这条测它网页栏那一颗，先放到网页栏（和用户右键「放在网页栏」一样）
  writeFileSync(join(userData, 'settings.json'), JSON.stringify({ appearance: { pluginBar: { where: 'top-right', place: { bookmarks: 'web' } } } }))
  const now = Date.now()
  const bm = (id: string, title: string, folder: string, days: number) => ({ id, title, url: `${base}/${encodeURIComponent(title)}`, folder, addedMs: now - days * 86400_000 })
  writeFileSync(join(userData, 'web', 'bookmarks.json'), JSON.stringify([bm('b1', '黑沙滩', '书签栏', 1), bm('b2', '蓝湖', '书签栏 / 行程', 3), bm('b3', '租车攻略', '其他书签 / 出发前', 20)]))
}
const saved = (run: Running) => JSON.parse(readFileSync(join(run.userData, 'web', 'bookmarks.json'), 'utf8')) as { title: string; url: string; folder: string; tags?: string[]; note?: string }[]
const storage = (userData: string) => JSON.parse(readFileSync(join(userData, 'web', 'bookmarkkeeper', 'storage.json'), 'utf8')) as { local: Record<string, unknown> }
const prefs = (userData: string) => JSON.parse(readFileSync(join(userData, 'settings.json'), 'utf8')) as { web?: { newTab?: string } }

async function start(): Promise<Running> {
  const run = await launch({ 'a.md': '# a\n' }, { CN_BOOKMARKKEEPER_DIR: BUNDLED }, (vault) => seed(join(dirname(vault), 'user-data')))
  await run.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setContentSize(1440, 900))
  return run
}

async function go(page: Page, u: string) {
  if (!(await web(page).isVisible())) await rail(page).getByRole('button', { name: '网页', exact: true }).click()
  const addr = web(page).getByRole('textbox', { name: '网址' })
  await addr.fill(u)
  await addr.press('Enter')
  await expect.poll(() => url(page)).toBe(u)
}

/** 网页栏那一排里那颗：露着就点它，收进拼图了从拼图里点 */
async function clickIcon(page: Page) {
  if (await icon(page).isVisible()) return icon(page).click()
  await row(page).getByRole('button', { name: '插件', exact: true }).click()
  await page.getByRole('dialog', { name: '插件' }).getByRole('menuitem', { name: '书签管家' }).click()
}

test('书签管家：网页栏那一颗点开小窗；加书签、改、和星标同一份；稍后再看；最近添加；整理全部书签；书签首页；新标签页上；⌥⌘B 和 ⌘K', async () => {
  test.setTimeout(180_000)
  const run = await start()
  const { page } = run
  try {
    const p1 = `${base}/${encodeURIComponent('极光指南')}`
    await go(page, p1)
    // 380 宽：我们的几颗排在 Chrome 插件前面，书签管家排在拦广告后面（Fable 那份的先后）；放不下时它最先收进拼图，拼图里排在最前
    await expect(row(page).locator('[data-plugin="clip"]')).toBeVisible()
    if (!(await icon(page).isVisible())) {
      await row(page).getByRole('button', { name: '插件', exact: true }).click()
      await expect(page.getByRole('dialog', { name: '插件' }).getByRole('menuitem').first()).toBeVisible()
      await expect(page.getByRole('dialog', { name: '插件' }).getByRole('menuitem', { name: '书签管家' })).toBeVisible()
      await page.keyboard.press('Escape')
      // 拉到 600 宽六颗都露出来（470 起地址框最窄 190）
      await widenRight(page, 220)
    }
    await expect(icon(page)).toBeVisible()
    const ib = (await icon(page).boundingBox())!
    expect([Math.round(ib.width), Math.round(ib.height)]).toEqual([28, 26])

    // 没加过的一页：网页名、网站、一颗大按钮；右上没有状态
    await icon(page).click()
    await expect(pop(page)).toBeVisible()
    await expect(icon(page)).toHaveAttribute('aria-expanded', 'true')
    await expect(pop(page).getByRole('status')).toHaveCount(0)
    await expect(pop(page).locator('.bm-pt')).toContainText('极光指南')
    await expect(pop(page).locator('.bm-pt')).toContainText('127.0.0.1')
    // 小窗 340 宽，挂在图标下面 4、右边和图标对齐（框架的规矩）
    const pb = (await pop(page).boundingBox())!
    expect(Math.round(pb.width)).toBe(340)
    // 最近添加：最新的在前，最多 5 个；整理全部书签那一行写一共几个
    await expect(pop(page).locator('.bm-recent .ps-it .n')).toHaveText(['黑沙滩', '蓝湖', '租车攻略'])
    await expect(pop(page).getByRole('button', { name: /整理全部书签/ })).toContainText('3')

    // 点大按钮：加上，换成字段（标题拿到光标），右上「已添加书签 · 今天」（日子跟真钟走，只认前半句），地址栏的星变实心（同一份书签）
    await pop(page).getByRole('button', { name: '为此标签页添加书签' }).click()
    await expect(pop(page).getByRole('status')).toHaveText(/^已添加书签 · /)
    const title = pop(page).getByRole('textbox', { name: '书签标题' })
    await expect(title).toBeFocused()
    await expect(title).toHaveValue('极光指南')
    await expect(row(page).locator('.addr').getByRole('button', { name: '修改书签' })).toHaveAttribute('aria-pressed', 'true')
    await expect(pop(page).locator('.bm-recent .ps-it .n').first()).toHaveText('极光指南')
    expect(saved(run).find((b) => b.url === p1)?.folder).toBe('书签栏')

    // 改文件夹、加标签和备注，「保存」改了才能点
    const saveBtn = pop(page).getByRole('button', { name: '保存', exact: true })
    await expect(saveBtn).toBeDisabled()
    await pop(page).getByRole('combobox', { name: '书签文件夹' }).selectOption('书签栏 / 行程')
    await pop(page).getByRole('combobox', { name: '书签标签' }).fill('冰岛')
    await pop(page).getByRole('combobox', { name: '书签标签' }).press('Enter')
    await pop(page).getByRole('textbox', { name: '书签备注' }).fill('十月到三月')
    await saveBtn.click()
    await expect.poll(() => saved(run).find((b) => b.url === p1)).toMatchObject({ folder: '书签栏 / 行程', tags: ['冰岛'], note: '十月到三月' })
    await expect(saveBtn).toBeDisabled()

    // 稍后再看：开关和「⋯」那一项同一份，进书签首页的「稍后再看」
    await pop(page).getByRole('switch', { name: '稍后再看' }).click()
    await expect(pop(page).getByRole('switch', { name: '稍后再看' })).toHaveAttribute('aria-checked', 'true')
    await expect.poll(() => (storage(run.userData).local.deferred as { url: string }[] | undefined)?.some((d) => d.url === p1)).toBe(true)
    await page.keyboard.press('Escape')
    await expect(pop(page)).toHaveCount(0)
    await web(page).getByRole('button', { name: '更多', exact: true }).click()
    await expect(web(page).getByRole('menu', { name: '更多', exact: true }).getByRole('menuitem', { name: '移出稍后再看' })).toBeVisible()
    await page.keyboard.press('Escape')

    // 星标小卡看到的是小窗里改的
    await row(page).locator('.addr').getByRole('button', { name: '修改书签' }).click()
    const card = web(page).locator('.bk-card')
    await expect(card.getByRole('textbox', { name: '书签备注' })).toHaveValue('十月到三月')
    await expect(card.getByRole('combobox', { name: '书签文件夹' })).toHaveValue('书签栏 / 行程')
    await page.keyboard.press('Escape')
    await expect(card).toHaveCount(0)

    // 最近添加里点一个：当前标签页打开它，小窗收起
    await clickIcon(page)
    await pop(page).locator('.bm-recent .ps-it', { hasText: '蓝湖' }).click()
    await expect(pop(page)).toHaveCount(0)
    await expect.poll(() => url(page)).toBe(`${base}/${encodeURIComponent('蓝湖')}`)

    // 整理全部书签：和小窗同一处开整理全部（搜、列表），Esc 收起
    await clickIcon(page)
    await expect(pop(page).getByRole('status')).toHaveText(/^已添加书签/)
    await pop(page).getByRole('button', { name: /整理全部书签/ }).click()
    const all = web(page).getByRole('list', { name: '书签管家列表' })
    await expect(all.getByRole('listitem')).toHaveCount(4)
    await web(page).getByRole('textbox', { name: '搜书签' }).fill('冰岛')
    await expect(all.getByRole('listitem')).toHaveCount(1)
    await page.keyboard.press('Escape')
    await expect(all).toHaveCount(0)

    // 删除书签：小窗里删了，回到大按钮；星变空
    await clickIcon(page)
    await pop(page).getByRole('button', { name: '删除书签' }).click()
    await expect(pop(page).getByRole('button', { name: '为此标签页添加书签' })).toBeVisible()
    await expect(row(page).locator('.addr').getByRole('button', { name: '为此标签页添加书签' })).toHaveAttribute('aria-pressed', 'false')
    expect(saved(run).some((b) => b.title === '蓝湖')).toBe(false)

    // 打开书签首页：开新标签页，是 BookmarkKeeper 的新标签页
    await pop(page).getByRole('button', { name: /打开书签首页/ }).click()
    await expect(pop(page)).toHaveCount(0)
    await expect.poll(() => url(page)).toBe(NEWTAB)

    // 新标签页上也能点开：没有「这一页」和稍后再看，只有最近添加和下面两行
    await clickIcon(page)
    await expect(pop(page)).toBeVisible()
    await expect(pop(page).getByRole('button', { name: '为此标签页添加书签' })).toHaveCount(0)
    await expect(pop(page).getByRole('switch', { name: '稍后再看' })).toHaveCount(0)
    await expect(pop(page).locator('.bm-recent .ps-it').first()).toContainText('极光指南')
    await page.keyboard.press('Escape')

    // ⌥⌘B 开小窗（焦点在软件里时；网页有焦点时主进程转回来，同剪藏 ⌥⌘S）
    await page.keyboard.press('Alt+Meta+KeyB')
    await expect(pop(page)).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(pop(page)).toHaveCount(0)

    // ⌘K「为此标签页添加书签」：加上并开小窗
    const p2 = `${base}/${encodeURIComponent('冰川徒步')}`
    await go(page, p2)
    await page.keyboard.press('Meta+k')
    await page.getByRole('textbox', { name: '搜索笔记、输入网址或命令' }).fill('为此标签页添加书签')
    await page.getByRole('option', { name: /为此标签页添加书签/ }).first().click()
    await expect(pop(page).getByRole('status')).toHaveText(/^已添加书签 · /)
    expect(saved(run).some((b) => b.url === p2)).toBe(true)
    await page.keyboard.press('Escape')

    // 网页占满：那一颗还在那一排
    await web(page).getByRole('button', { name: '更多', exact: true }).click()
    await web(page).getByRole('menu', { name: '更多', exact: true }).getByRole('menuitem', { name: /^网页占满/ }).click()
    await expect(icon(page)).toBeVisible()
    for (const id of ['clip', 'translate', 'adblock']) await expect(row(page).locator(`[data-plugin="${id}"]`)).toBeVisible()
    await icon(page).click()
    await expect(pop(page).getByRole('status')).toHaveText(/^已添加书签 · /)
  } finally {
    await run.close()
  }
})

/** 关掉软件、留着库和设置，照原样再开一次 */
async function reopen(run: Running): Promise<{ page: Page; close(): Promise<void> }> {
  await run.close({ keep: true })
  const root = dirname(run.vault)
  const app = await electron.launch({
    executablePath: electronPath as unknown as string,
    args: [join(__dirname, '../out/main/index.js')],
    env: { ...process.env, CN_VAULT: run.vault, CN_USER_DATA: run.userData, CN_E2E: '1', CN_NO_AX: '1', CN_QUICK_KEY: 'Alt+Command+Shift+F19', CN_TRASH_DIR: run.trash, CN_ICLOUD_CONTAINER: join(root, 'icloud'), CN_BOOKMARKKEEPER_DIR: BUNDLED },
  })
  const page = await app.firstWindow()
  await expect(page.locator('.vault b')).toHaveText('测试库')
  await page.evaluate(() => new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(r, 0)))))
  return {
    page,
    async close() {
      await app.close()
      rmRoot(root)
    },
  }
}

/** 在右栏网页里真点一个元素（书签首页是 cn-ext:// 的网页，点它的链接） */
async function clickIn(run: Running, css: string, text: string) {
  const find = `[...document.querySelectorAll(${JSON.stringify(css)})].find((e) => e.textContent.includes(${JSON.stringify(text)}))`
  await expect.poll(() => guest(run.page, `!!(${find})`), { timeout: 15_000 }).toBe(true)
  const p = await guest<{ x: number; y: number }>(run.page, `(() => { const e = ${find}; e.scrollIntoView({ block: 'center' }); const b = e.getBoundingClientRect(); return { x: Math.round(b.x + b.width / 2), y: Math.round(b.y + b.height / 2) } })()`)
  const id = await run.page.evaluate((s) => (document.querySelector(s) as unknown as { getWebContentsId(): number }).getWebContentsId(), ON)
  await run.app.evaluate(
    ({ webContents }, [id, x, y]) => {
      const wc = webContents.fromId(id!)!
      wc.sendInputEvent({ type: 'mouseMove', x: x!, y: y! })
      wc.sendInputEvent({ type: 'mouseDown', x: x!, y: y!, button: 'left', clickCount: 1 })
      wc.sendInputEvent({ type: 'mouseUp', x: x!, y: y!, button: 'left', clickCount: 1 })
    },
    [id, p.x, p.y],
  )
}

test('书签管家设置整页：小窗「设置」进；常规、AI 整理、关于每页改一项都生效；测试连接；书签首页、整理书签页、设置 › 网页和视频都开到这里；重开软件还在', async () => {
  test.setTimeout(240_000)
  aiAsked = []
  const run = await start()
  const { page } = run
  let again: Awaited<ReturnType<typeof reopen>> | null = null
  try {
    await go(page, `${base}/${encodeURIComponent('黑沙滩')}`)
    await clickIcon(page)
    await pop(page).getByRole('button', { name: '书签管家 设置' }).click()
    const set = page.getByRole('dialog', { name: '书签管家', exact: true })
    await expect(set.getByTestId('settings-head').locator('h2')).toHaveText('常规')
    await expect(set.getByRole('navigation').locator('.si')).toHaveText(['常规', 'AI 整理', '关于'])

    // 常规：新标签页打开方式改成空白页（存进软件设置，和以前 设置 › 网页和视频 那一项同一份）
    await set.getByRole('combobox', { name: '新标签页打开方式' }).selectOption({ label: '空白页' })
    await expect.poll(() => prefs(run.userData).web?.newTab).toBe('blank')
    await expect(page.getByTestId('settings-toast')).toContainText('以后打开空白页')
    // 快捷键几行是 设置 › 快捷键 那一套：键位写着
    await expect(set.locator('[data-row="bk-k-cmd-bookmarks-open-popup"]')).toContainText('⌥⌘B')
    await expect(set.locator('[data-row="bk-k-cmd-bookmarks-add"]')).toContainText('为此标签页添加书签')
    await expect(set.locator('[data-row="bkQuick"]')).toContainText('快捷书签')

    // AI 整理：换成自定义（地址、模型清空），填地址、模型、Key；测试连接问的是假接口
    await set.getByRole('navigation').getByRole('button', { name: 'AI 整理', exact: true }).click()
    await expect(set.getByTestId('settings-head').locator('h2')).toHaveText('AI 整理')
    await expect(set.getByRole('textbox', { name: 'API 地址' })).toHaveValue('https://open.bigmodel.cn/api/paas/v4')
    await expect(set.getByRole('button', { name: '测试连接' })).toBeDisabled()
    await set.getByRole('combobox', { name: '服务商' }).selectOption('custom')
    await expect(set.getByRole('textbox', { name: 'API 地址' })).toHaveValue('')
    await set.getByRole('textbox', { name: 'API 地址' }).fill(`${base}/v1`)
    await set.getByRole('textbox', { name: 'API 地址' }).press('Enter')
    await set.getByRole('textbox', { name: '模型名称' }).fill('fake-model')
    await set.getByRole('textbox', { name: '模型名称' }).press('Enter')
    await set.getByRole('textbox', { name: 'API Key' }).fill('sk-test-0000abcd')
    await set.getByRole('button', { name: '保存', exact: true }).click()
    await expect(set.locator('[data-row="bkAiKey"]')).toContainText('已填写 ••••abcd')
    await expect(set.getByRole('textbox', { name: 'API Key' })).toHaveValue('')
    await expect.poll(() => storage(run.userData).local.aiConfig).toEqual({ provider: 'custom', baseUrl: `${base}/v1`, model: 'fake-model', apiKey: 'sk-test-0000abcd' })
    await set.getByRole('button', { name: '测试连接' }).click()
    await expect(set.locator('[data-row="bkAiTest"]').getByRole('status')).toContainText('连接成功')
    await expect(set.locator('[data-row="bkAiTest"]').getByRole('status')).toContainText('回复「正常」')
    expect(aiAsked).toEqual([{ auth: 'Bearer sk-test-0000abcd', model: 'fake-model' }])

    // 关于：版本、书签首页的版本、权限
    await set.getByRole('navigation').getByRole('button', { name: '关于', exact: true }).click()
    await expect(set.locator('[data-row="bkHomeVer"]')).toContainText(/\d+\.\d+/)
    await expect(set.locator('[data-row="bookmarksPerm-notes:write"]')).toContainText('写笔记')
    await set.getByRole('button', { name: '关闭', exact: true }).click()
    await expect(set).toHaveCount(0)

    // 设置 › 网页和视频：新标签页那一行只剩一个链接，点了开到这里的常规
    await page.keyboard.press('Meta+,')
    const app = page.getByRole('dialog', { name: '设置', exact: true })
    await app.locator('.si', { hasText: /^网页和视频$/ }).click()
    await app.locator('[data-row="newTab"]').getByRole('button', { name: /在「书签管家」设置中修改/ }).click()
    await expect(set.getByTestId('settings-head').locator('h2')).toHaveText('常规')
    await expect(set.getByRole('combobox', { name: '新标签页打开方式' })).toHaveValue('blank')
    // 改回书签首页（下面要开书签首页）
    await set.getByRole('combobox', { name: '新标签页打开方式' }).selectOption({ label: '书签首页' })
    await expect.poll(() => prefs(run.userData).web?.newTab).toBe('bookmarks')
    await set.getByRole('button', { name: '关闭', exact: true }).click()

    // 书签首页上的「设置」：开到这里的常规，不开它自己那一页
    await page.keyboard.press('Meta+t')
    await expect.poll(() => url(page)).toBe(NEWTAB)
    await clickIn(run, '#bkTools a', '设置')
    await expect(set.getByTestId('settings-head').locator('h2')).toHaveText('常规')
    await expect.poll(() => url(page)).toBe(NEWTAB)
    await set.getByRole('button', { name: '关闭', exact: true }).click()
    // 整理书签页的「设置」：开到 AI 整理
    await clickIn(run, '#bkTools a', '整理书签')
    await expect.poll(() => guest(page, 'location.pathname')).toBe('/manager/manager.html')
    await clickIn(run, '#open-options', '')
    await expect(set.getByTestId('settings-head').locator('h2')).toHaveText('AI 整理')
    await set.getByRole('button', { name: '关闭', exact: true }).click()

    // 重开软件：设置还在
    again = await reopen(run)
    const p2 = again.page
    await rail(p2).getByRole('button', { name: '网页', exact: true }).click()
    await go(p2, `${base}/${encodeURIComponent('蓝湖')}`)
    await clickIcon(p2)
    await pop(p2).getByRole('button', { name: '书签管家 设置' }).click()
    const set2 = p2.getByRole('dialog', { name: '书签管家', exact: true })
    await expect(set2.getByRole('combobox', { name: '新标签页打开方式' })).toHaveValue('bookmarks')
    await set2.getByRole('navigation').getByRole('button', { name: 'AI 整理', exact: true }).click()
    await expect(set2.getByRole('combobox', { name: '服务商' })).toHaveValue('custom')
    await expect(set2.getByRole('textbox', { name: '模型名称' })).toHaveValue('fake-model')
    await expect(set2.locator('[data-row="bkAiKey"]')).toContainText('已填写 ••••abcd')
    // 删除 Key
    await set2.getByRole('button', { name: '删除', exact: true }).click()
    await expect(set2.locator('[data-row="bkAiKey"]')).toContainText('未填写')
    expect((storage(run.userData).local.aiConfig as { apiKey: string }).apiKey).toBe('')
    expect(existsSync(join(run.userData, 'settings.json'))).toBe(true)
  } finally {
    if (again) await again.close()
    else await run.close()
  }
})
