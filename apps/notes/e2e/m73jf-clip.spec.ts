// 剪藏插件（task-m73jf，设计页「网页栏自己的插件」剪藏做法 1「小窗」）：真点、真按、真拖。
// 编的网站 deeplearn.example（本机，host-resolver-rules 指过来，不对外连），配对的笔记是「学习/深度学习/反向传播 学习笔记」；AI 是假的。
// 1. 小窗：原来三颗（地址栏剪藏小牌、引号、标签上的小标）没了；配对那一行、剪什么、大按钮跟着换字、剪到哪；正文、选中的内容、截图（可见区域、整页、框选）、
//    链接每种都剪一次，文件里对得上；四个开关都点一次；右上「已剪藏 · 时间」；这个网站最多三条、点一条打开、箭头开右栏「笔记」；
//    ⌄ 菜单（改成只配这一页、改回整个网站、解除配对）；没配对时「选择笔记…」；「打开」、⌥⌘P、⌥⌘S、网页里 ⌥⇧H 高亮模式（选一段直接剪、那段铺黄）。
// 2. 设置整页：小窗底下「设置」进，十页每页打开一次、改一项，改的都生效；重开软件设置还在。
// 3. 视频页：剪什么换成链接、字幕全文、截图；链接写视频卡，字幕全文加一行链到字幕全文那篇；点图标直接剪（设置里「点击图标：剪藏这一页」）。
import { _electron as electron, expect, test, type Page } from '@playwright/test'
import electronPath from 'electron'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import type { Server } from 'node:http'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { launch, rail, type Running } from './app'
import { guest, pressInPage, selectPara, toast } from './clip-web'
import { ARTICLE_TITLE, PARAS, startClipSite } from './fixtures/clip-site'
import { FAKE_VIDEO_ID, startFakeVideoSite } from './fixtures/fake-video'

let site: Server
let video: { server: Server; base: string }
let wrap = ''
test.beforeAll(async () => {
  const s = await startClipSite()
  site = s.server
  video = await startFakeVideoSite()
  const dir = mkdtempSync(join(tmpdir(), 'cn-clip-'))
  wrap = join(dir, 'wrap.cjs')
  writeFileSync(wrap, `const { app } = require('electron')\napp.commandLine.appendSwitch('host-resolver-rules', 'MAP *.example 127.0.0.1:${s.port}')\nrequire(${JSON.stringify(join(__dirname, '../out/main/index.js'))})\n`)
  process.env.CN_E2E_ARGS = wrap
})
test.afterAll(() => {
  site.close()
  video.server.close()
})

const NOTE = '学习/深度学习/反向传播 学习笔记.md'
const PAGE = 'http://deeplearn.example/backprop'
const CLIPPED = `学习/深度学习/${ARTICLE_TITLE}.md`
const FILES = {
  [NOTE]: '---\nread-along: http://deeplearn.example/\n---\n# 反向传播 学习笔记\n\n我的笔记。\n',
  '读书笔记.md': '# 读书笔记\n\n还没剪过。\n',
}

const web = (page: Page) => page.getByRole('complementary', { name: '网页' })
const icon = (page: Page) => web(page).locator('.wactions [data-plugin="clip"]')
const pop = (page: Page) => web(page).getByRole('dialog', { name: '剪藏', exact: true })
const modes = (page: Page) => pop(page).getByRole('radiogroup', { name: '剪藏类型' })
const read = (vault: string, p: string) => readFileSync(join(vault, p), 'utf8')
const state = (run: Running) => JSON.parse(readFileSync(join(run.userData, 'plugins', 'state.json'), 'utf8')) as { settings: Record<string, Record<string, unknown>> }

async function go(page: Page, u: string) {
  if (!(await web(page).isVisible())) await rail(page).getByRole('button', { name: '网页', exact: true }).click()
  const addr = web(page).getByRole('textbox', { name: '网址' })
  await addr.fill(u)
  await addr.press('Enter')
  await expect.poll(() => guest(page, 'document.readyState + "|" + location.href'), { timeout: 15_000 }).toBe(`complete|${u}`)
}

async function openPop(page: Page) {
  if (!(await pop(page).isVisible())) await icon(page).click()
  await expect(pop(page)).toBeVisible()
}

/** 小窗里选一种剪法、按大按钮 */
async function clipAs(page: Page, mode: string, big: string) {
  await openPop(page)
  await modes(page).getByRole('radio', { name: mode }).click()
  await pop(page).getByRole('button', { name: big }).click()
  await expect(pop(page)).toHaveCount(0)
}

/** 在网页上从 (x0,y0) 拖到 (x1,y1)（网页里的坐标） */
async function dragInPage(page: Page, x0: number, y0: number, x1: number, y1: number) {
  const w = (await web(page).locator('webview.on').boundingBox())!
  await page.mouse.move(w.x + x0, w.y + y0)
  await page.mouse.down()
  await page.mouse.move(w.x + x1, w.y + y1, { steps: 12 })
  await page.mouse.up()
}

const images = (text: string) => [...text.matchAll(/!\[[^\]]*\]\(([^)]+)\)/g)].map((m) => decodeURI(m[1]!))

test('剪藏小窗：配对那一行、四种剪法各剪一次、四个开关、这个网站、⌄ 菜单、打开、⌥⌘P、⌥⌘S、⌥⇧H 高亮模式', async () => {
  test.setTimeout(240_000)
  const run = await launch(FILES, { CN_AI_FAKE: '1', CN_AI_FAKE_DELAY_MS: '50' })
  const { page, vault } = run
  try {
    await go(page, PAGE)
    // 原来三颗收进了小窗：地址栏的剪藏小牌、引号「剪藏这一页」都没了
    await expect(web(page).locator('[data-testid="clip-chip"], button.wclip')).toHaveCount(0)
    await expect(icon(page)).toBeVisible()
    await icon(page).click()
    await expect(pop(page)).toBeVisible()
    await expect(icon(page)).toHaveAttribute('aria-expanded', 'true')
    // 配对的笔记：名字、文件夹 · 整个网站；没剪过右上什么都不写
    const pair = pop(page).getByTestId('clip-pair')
    await expect(pair).toContainText('反向传播 学习笔记')
    await expect(pair).toContainText('学习 / 深度学习 · 整个网站')
    await expect(pop(page).locator('.ps-st')).toHaveCount(0)
    // 剪什么：正文、选中的内容（网页上没选着字，不能点）、截图、链接；大按钮跟着换字，下面写剪到哪
    await expect(modes(page).getByRole('radio')).toHaveText(['正文', '选中的内容', '截图', '链接'])
    await expect(modes(page).getByRole('radio', { name: '选中的内容' })).toBeDisabled()
    await expect(pop(page).getByRole('button', { name: '剪藏这一页' })).toContainText('⇧⌘S')
    await expect(pop(page).locator('.ps-dest')).toHaveText(['新建一篇 · 学习 / 深度学习', '《反向传播 学习笔记》末尾添加链接'])
    await modes(page).getByRole('radio', { name: '链接' }).click()
    await expect(pop(page).getByRole('button', { name: '保存链接' })).toBeVisible()
    await expect(pop(page).locator('.ps-dest')).toHaveText(['《反向传播 学习笔记》末尾'])
    await modes(page).getByRole('radio', { name: '截图' }).click()
    await expect(pop(page).getByRole('radiogroup', { name: '截图范围' }).getByRole('radio')).toHaveText(['可见区域', '整页', '框选'])
    await modes(page).getByRole('radio', { name: '正文' }).click()

    // 1) 正文：另建一篇（属性默认带剪藏时间、来源），配对那篇末尾加一行链接
    await pop(page).getByRole('button', { name: '剪藏这一页' }).click()
    await expect(toast(page)).toContainText(`已新建《${ARTICLE_TITLE}》 · 学习 / 深度学习`, { timeout: 20_000 })
    const page1 = read(vault, CLIPPED)
    expect(page1).toMatch(/^---\ncreated: \d{4}-\d\d-\d\d \d\d:\d\d\nsource: http:\/\/deeplearn\.example\/backprop\n---\n# Backpropagation, one step at a time\n/)
    expect(page1).toContain(PARAS[1]!.slice(0, 40))
    expect(read(vault, NOTE)).toContain(`[[${ARTICLE_TITLE}]]`)
    // 右上「已剪藏 · 钟点」，这个网站里有那一篇
    await openPop(page)
    await expect(pop(page).locator('.ps-st')).toHaveText(/^已剪藏 · \d\d:\d\d$/)
    await expect(pop(page).locator('.c-it')).toHaveCount(1)
    await expect(pop(page).locator('.c-it').first()).toContainText(ARTICLE_TITLE)
    await page.keyboard.press('Escape')
    await expect(pop(page)).toHaveCount(0)

    // 2) 选中的内容：网页上真拖选一段，小窗里那一格能点了，大按钮写「剪藏选中的内容 ⌘S」，剪进配对那篇
    await selectPara(page, 'p1')
    await openPop(page)
    await expect(modes(page).getByRole('radio', { name: '选中的内容' })).toBeEnabled()
    await modes(page).getByRole('radio', { name: '选中的内容' }).click()
    await expect(pop(page).getByRole('button', { name: '剪藏选中的内容' })).toContainText('⌘S')
    await pop(page).getByRole('button', { name: '剪藏选中的内容' }).click()
    await expect(toast(page)).toContainText('剪藏到《反向传播 学习笔记》')
    await expect.poll(() => read(vault, NOTE)).toContain(PARAS[1]!.slice(0, 40))

    // 3) 截图 · 可见区域、整页：图存进那篇的附件、插在末尾，下面一行来源
    await guest(page, 'getSelection().removeAllRanges()')
    await openPop(page)
    await modes(page).getByRole('radio', { name: '截图' }).click()
    await pop(page).getByRole('radiogroup', { name: '截图范围' }).getByRole('radio', { name: '可见区域' }).click()
    await pop(page).getByRole('button', { name: '截图', exact: true }).click()
    await expect(toast(page)).toContainText('已截图到《反向传播 学习笔记》')
    await expect.poll(() => images(read(vault, NOTE)).length).toBe(1)
    await openPop(page)
    await expect(modes(page).getByRole('radio', { name: '截图' })).toHaveAttribute('aria-checked', 'true')
    await pop(page).getByRole('radiogroup', { name: '截图范围' }).getByRole('radio', { name: '整页' }).click()
    await pop(page).getByRole('button', { name: '截图', exact: true }).click()
    await expect.poll(() => images(read(vault, NOTE)).length).toBe(2)
    // 可见区域那张就是网页看得见的那块；整页那张比它高（截到了网页底，按 CSS 像素比）
    const wv = (await web(page).locator('webview.on').boundingBox())!
    const [vis, full] = images(read(vault, NOTE)).map((p) => readFileSync(join(vault, dirname(NOTE), p)))
    const scale = vis!.readUInt32BE(16) / wv.width
    expect(Math.abs(vis!.readUInt32BE(20) / scale - wv.height)).toBeLessThan(3)
    expect(full!.readUInt32BE(20)).toBeGreaterThan(wv.height * 1.5)
    expect(read(vault, NOTE)).toContain('—— [Backpropagation, one step at a time · deeplearn.example](http://deeplearn.example/backprop)')

    // 3b) 截图 · 框选：小窗收起，网页上不按 ⌘ 直接拖一块，截那一块
    await openPop(page)
    await pop(page).getByRole('radiogroup', { name: '截图范围' }).getByRole('radio', { name: '框选' }).click()
    await pop(page).getByRole('button', { name: '截图', exact: true }).click()
    await expect(toast(page)).toContainText('在网页上框选截图区域')
    await dragInPage(page, 40, 140, 300, 260)
    await expect(toast(page)).toContainText('已截图到《反向传播 学习笔记》')
    await expect.poll(() => images(read(vault, NOTE)).length).toBe(3)
    const box = readFileSync(join(vault, dirname(NOTE), images(read(vault, NOTE))[2]!))
    expect(Math.abs(box.readUInt32BE(16) / scale - 260)).toBeLessThan(4)
    expect(Math.abs(box.readUInt32BE(20) / scale - 120)).toBeLessThan(4)

    // 4) 链接：一行链接写进配对那篇末尾
    await clipAs(page, '链接', '保存链接')
    await expect(toast(page)).toContainText('已保存到《反向传播 学习笔记》末尾')
    await expect.poll(() => read(vault, NOTE)).toContain(`[${ARTICLE_TITLE}](${PAGE})`)

    // 四个开关：AI 摘要（打开后再存一次链接，上面多一句摘要，底下写用哪家 AI）、图片、带上译文、高亮模式
    await openPop(page)
    const sw = (name: string) => pop(page).getByRole('switch', { name })
    await sw('AI 摘要').click()
    await expect(sw('AI 摘要')).toHaveAttribute('aria-checked', 'true')
    await expect(pop(page).locator('.ps-ft .r')).not.toBeEmpty()
    await expect(modes(page).getByRole('radio', { name: '链接' })).toHaveAttribute('aria-checked', 'true')
    await pop(page).getByRole('button', { name: '保存链接' }).click()
    await expect.poll(() => read(vault, NOTE)).toContain(`> 这一页讲${ARTICLE_TITLE}的要点。\n\n[${ARTICLE_TITLE}](${PAGE})`)
    await openPop(page)
    await sw('图片保存到附件').click()
    await expect(sw('图片保存到附件')).toHaveAttribute('aria-checked', 'false')
    await sw('带上译文').click()
    await expect(sw('带上译文')).toHaveAttribute('aria-checked', 'true')
    // 开关先跟着主进程推回来的插件表亮，设置文件随后才写完：等文件里真有了再比（以前紧接着读，十次里挂六七次）
    await expect.poll(() => state(run).settings.clip).toMatchObject({ images: false, ai: true })
    await expect.poll(() => state(run).settings.translate).toMatchObject({ clipWithTranslation: true })
    // 高亮模式：图标下面一道短线；网页上选一段松手就剪，不弹小条，那段铺黄
    await sw('高亮模式').click()
    await expect(toast(page)).toContainText('已打开高亮模式')
    await expect(icon(page)).toHaveClass(/lit/)
    await page.keyboard.press('Escape')
    await selectParaRaw(page, 'p2')
    await expect(toast(page)).toContainText('剪藏到《反向传播 学习笔记》')
    await expect.poll(() => read(vault, NOTE)).toContain(PARAS[2]!.slice(0, 40))
    expect(await guest(page, `document.getElementById('cn-clip-host')?.style.display ?? 'none'`)).not.toBe('block')
    await expect.poll(() => guest(page, `CSS.highlights.has('cn-clip-hl')`)).toBe(true)
    // 网页里按 ⌥⇧H：高亮模式关上
    await pressInPage(run, 'H', ['alt', 'shift'])
    await expect(toast(page)).toContainText('已关闭高亮模式')
    await expect(icon(page)).not.toHaveClass(/lit/)

    // 这个网站：最多三条，新的在上；点一条中间打开那篇；箭头开右栏「笔记」
    await openPop(page)
    await expect(pop(page).locator('.c-it')).toHaveCount(3)
    await expect(pop(page).locator('.c-it').first()).toContainText(PARAS[2]!.slice(0, 20))
    await pop(page).locator('.c-it').first().click()
    await expect(page.locator('.tab.on, [data-testid="tab-on"]').first()).toContainText('反向传播 学习笔记')
    await openPop(page)
    await pop(page).getByRole('button', { name: '在右栏「笔记」中查看全部' }).click()
    await expect(page.getByTestId('dtab-note').or(page.locator('[data-view="note"]:not([hidden])')).first()).toBeVisible()
    await rail(page).getByRole('button', { name: '网页', exact: true }).click()

    // ⌄ 菜单：在右栏打开、从头读、换一篇…、新建笔记…、改成只配这一页、解除配对
    await openPop(page)
    await pop(page).getByRole('button', { name: '配对的笔记' }).click()
    const menu = page.getByRole('menu', { name: '配对的笔记' })
    await expect(menu.getByRole('menuitem')).toHaveText([/^在右栏打开/, /^从头读/, '换一篇…', '新建笔记…', /^改成只配这一页/, '解除配对'])
    await menu.getByRole('menuitem', { name: /改成只配这一页/ }).click()
    await expect.poll(() => read(vault, NOTE)).toContain('read-along: http://deeplearn.example/backprop\n')
    await openPop(page)
    await expect(pop(page).getByTestId('clip-pair')).toContainText('只这一页')
    await pop(page).getByRole('button', { name: '配对的笔记' }).click()
    await menu.getByRole('menuitem', { name: /改成整个网站/ }).click()
    await expect.poll(() => read(vault, NOTE)).toContain('read-along: http://deeplearn.example/\n')
    await openPop(page)
    await pop(page).getByRole('button', { name: '配对的笔记' }).click()
    await menu.getByRole('menuitem', { name: '解除配对' }).click()
    await expect.poll(() => read(vault, NOTE)).not.toContain('read-along')
    // 没配对：「未配对」，「选择笔记…」弹选择框，选了就配成一对
    await openPop(page)
    await expect(pop(page).getByTestId('clip-pair')).toContainText('未配对')
    await expect(pop(page).locator('.ps-dest')).toHaveText(['剪藏时选择笔记'])
    await pop(page).getByRole('button', { name: '选择笔记…' }).click()
    const picker = page.getByTestId('clip-pick')
    await expect(picker).toBeVisible()
    await picker.getByRole('listbox', { name: '文件夹' }).getByRole('option', { name: '深度学习', exact: true }).last().click()
    await picker.getByRole('listbox', { name: '笔记' }).getByRole('option', { name: /^反向传播 学习笔记/ }).click()
    await page.getByTestId('clip-pick-go').click()
    await expect(toast(page)).toContainText('已切换到《反向传播 学习笔记》')
    await expect.poll(() => read(vault, NOTE)).toContain('read-along: http://deeplearn.example/')
    // 「打开」：中间打开配对的那篇；⌥⌘P 也是（先关掉中间开着的那篇）
    const editor = page.locator('main.center .cm-content')
    const closeCenter = async () => {
      await editor.click()
      await page.keyboard.press('Meta+w')
      await expect(editor).toHaveCount(0)
    }
    await closeCenter()
    await openPop(page)
    await expect(pop(page).getByTestId('clip-pair')).toContainText('反向传播 学习笔记')
    await pop(page).getByRole('button', { name: '打开', exact: true }).click()
    await expect(editor).toContainText('我的笔记。')
    await closeCenter()
    await page.keyboard.press('Alt+Meta+p')
    await expect(editor).toContainText('我的笔记。')
    // ⌥⌘S：打开剪藏小窗
    await page.keyboard.press('Alt+Meta+s')
    await expect(pop(page)).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(pop(page)).toHaveCount(0)
    // 网页占满时：小窗里按 Esc 先收小窗，占满不退（以前占满先退了、小窗还开着）
    const max = page.locator('.dhead:has([data-testid="dtab-web"]) .maxbtn')
    await max.click()
    await expect(max).toHaveAttribute('aria-pressed', 'true')
    await openPop(page)
    await page.keyboard.press('Escape')
    await expect(pop(page)).toHaveCount(0)
    await expect(max).toHaveAttribute('aria-pressed', 'true')
  } finally {
    await run.close()
  }
})

/** 高亮模式下拖选一段：不等小条（小条不出） */
async function selectParaRaw(page: Page, id: string) {
  await guest(page, `document.getElementById(${JSON.stringify(id)}).scrollIntoView({ block: 'center' })`)
  const p = await guest<number[]>(
    page,
    `(() => { const el = document.getElementById(${JSON.stringify(id)}); const a = el.firstChild;
      const f = document.createRange(); f.setStart(a, 0); f.setEnd(a, 1); const l = document.createRange(); l.setStart(a, 60); l.setEnd(a, 61);
      const r1 = f.getClientRects()[0], r2 = l.getClientRects()[0]; return [r1.left + 1, r1.top + r1.height / 2, r2.right - 1, r2.top + r2.height / 2] })()`,
  )
  await dragInPage(page, p[0]!, p[1]!, p[2]!, p[3]!)
}

/** 关掉软件、留着库和设置，照原样再开一次（重开软件设置还在） */
async function reopen(run: Running): Promise<{ page: Page; close(): Promise<void> }> {
  await run.close({ keep: true })
  const root = dirname(run.vault)
  const app = await electron.launch({
    executablePath: electronPath as unknown as string,
    args: [wrap],
    env: { ...process.env, CN_VAULT: run.vault, CN_USER_DATA: run.userData, CN_E2E: '1', CN_NO_AX: '1', CN_QUICK_KEY: 'Alt+Command+Shift+F19', CN_TRASH_DIR: run.trash, CN_ICLOUD_CONTAINER: join(root, 'icloud'), CN_AI_FAKE: '1' },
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

test('剪藏设置整页：小窗底下「设置」进，十页每页打开、改一项都生效；左上角回到设置 › 插件；重开软件设置还在', async () => {
  test.setTimeout(240_000)
  const run = await launch(FILES, { CN_AI_FAKE: '1' })
  const { page, vault } = run
  let again: Awaited<ReturnType<typeof reopen>> | null = null
  try {
    await go(page, PAGE)
    // 竖排标签上这个网页有配对记号
    await expect(web(page).locator('.vt-pmk')).toHaveCount(1)
    await openPop(page)
    await pop(page).getByRole('button', { name: '剪藏 设置' }).click()
    const set = page.getByRole('dialog', { name: '剪藏', exact: true })
    await expect(set).toBeVisible()
    const nav = set.getByRole('navigation')
    const head = set.getByTestId('settings-head').locator('h2')
    await expect(nav.locator('.sa-sec')).toHaveText(['通用', '内容', '写法', '网站', 'AI', '关于'])
    await expect(nav.locator('.si')).toHaveText(['常规', '配对', '正文和图片', '截图', '视频页', '笔记开头和来源', '按网站', '摘要和标签', '权限', '关于'])
    await expect(set.getByRole('switch', { name: '启用 剪藏' })).toHaveAttribute('aria-checked', 'true')
    const radio = (group: string, name: string) => set.getByRole('radiogroup', { name: group }).getByRole('radio', { name, exact: true })
    const saved = () => state(run).settings.clip!

    // 常规：点击图标改成「剪藏这一页」，默认类型改成截图；快捷键一组列着五个键
    await expect(head).toHaveText('常规')
    await radio('点击图标', '剪藏这一页').click()
    await set.getByRole('combobox', { name: '默认类型' }).selectOption({ label: '截图' })
    await expect.poll(() => saved()).toMatchObject({ click: 'page', defMode: 'shot' })
    await expect(set.locator('.c-kc')).toHaveText(['⇧⌘S', '⌘S', '⌥⌘S', '⌥⌘P', '⌥⇧H'])
    await radio('点击图标', '打开剪藏窗口').click()

    // 配对：配对记号改成隐藏，竖排标签上的记号跟着没了
    await nav.getByRole('button', { name: '配对' }).click()
    await expect(head).toHaveText('配对')
    await radio('标签页上的配对记号', '隐藏').click()
    await expect.poll(() => saved().mark).toBe(false)
    await expect(web(page).locator('.vt-pmk')).toHaveCount(0)
    await set.getByRole('switch', { name: '打开配对的笔记时网页跟着打开' }).click()
    await expect.poll(() => saved().follow).toBe(false)

    // 正文和图片：取正文改成整页，公式关掉
    await nav.getByRole('button', { name: '正文和图片' }).click()
    await radio('取正文', '整页').click()
    await set.getByRole('switch', { name: '公式写成 TeX' }).click()
    await expect.poll(() => saved()).toMatchObject({ extract: 'page', math: false })

    // 截图：格式 JPEG
    await nav.getByRole('button', { name: '截图' }).click()
    await radio('格式', 'JPEG').click()
    await expect.poll(() => saved().shotFormat).toBe('jpeg')

    // 视频页：链接写成一行链接
    await nav.getByRole('button', { name: '视频页' }).click()
    await radio('链接写成', '一行链接').click()
    await expect.poll(() => saved().videoCard).toBe(false)

    // 笔记开头和来源：名字带日期，勾上作者；预览跟着变
    await nav.getByRole('button', { name: '笔记开头和来源' }).click()
    const prev = set.getByTestId('clip-preview')
    await expect(prev).not.toContainText('author:')
    await set.getByRole('checkbox', { name: '作者' }).click()
    await set.getByRole('combobox', { name: '名字' }).selectOption({ label: '标题 · 日期' })
    await expect(prev).toContainText('author: J. Rivera')
    await expect(prev).toContainText(/# Backpropagation, one step at a time · \d{4}-\d\d-\d\d/)
    await expect.poll(() => saved()).toMatchObject({ name: 'title-date', props: { author: true, source: true } })

    // 按网站：deeplearn.example 配了《反向传播 学习笔记》，剪什么改成链接；⋯ 是同一个配对菜单
    await nav.getByRole('button', { name: '按网站' }).click()
    const rowEl = set.locator('.c-tbl tbody tr')
    await expect(rowEl).toHaveCount(1)
    await expect(rowEl).toContainText('deeplearn.example')
    await expect(rowEl).toContainText('反向传播 学习笔记')
    await expect(rowEl).toContainText('整个网站')
    await set.getByRole('combobox', { name: 'deeplearn.example 剪藏类型' }).selectOption({ label: '链接' })
    await expect.poll(() => saved().sites).toEqual({ 'http://deeplearn.example': 'link' })
    await set.getByRole('button', { name: '反向传播 学习笔记 的配对' }).click()
    await expect(page.getByRole('menu', { name: '配对的笔记' }).getByRole('menuitem')).toHaveCount(6)
    await page.keyboard.press('Escape')

    // 摘要和标签：自动添加标签打开
    await nav.getByRole('button', { name: '摘要和标签' }).click()
    await set.getByRole('switch', { name: '自动添加标签' }).click()
    await expect.poll(() => saved().tags).toBe(true)
    await expect(set.getByText(/跟随设置 › AI/)).toBeVisible()

    // 权限、关于：四样权限；版本
    await nav.getByRole('button', { name: '权限' }).click()
    await expect(set.locator('.sa-row')).toHaveCount(4)
    await nav.getByRole('button', { name: '关于' }).click()
    await expect(set.locator('.pset-ver')).toHaveText(/^\d+\.\d+\.\d+/)
    // 搜这个插件的页
    await set.getByRole('textbox', { name: '搜设置' }).fill('截图')
    await expect(nav.locator('.si')).toHaveText(['截图'])
    await set.getByRole('textbox', { name: '搜设置' }).fill('')
    // 左上角回到设置 › 插件：剪藏那一块在最前，它的「设置」再进整页
    await set.getByRole('button', { name: '返回「插件」' }).click()
    const app = page.getByRole('dialog', { name: '设置', exact: true })
    await expect(app.locator('section.plug-set').first()).toHaveAttribute('aria-label', '剪藏')
    await app.getByRole('region', { name: '剪藏' }).getByRole('button', { name: '剪藏 设置' }).click()
    await expect(set).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(set).toHaveCount(0)
    // 按网站定了链接：这个网站的小窗打开停在链接
    await openPop(page)
    await expect(modes(page).getByRole('radio', { name: '链接' })).toHaveAttribute('aria-checked', 'true')
    await page.keyboard.press('Escape')

    // 重开软件：设置还在
    again = await reopen(run)
    const p2 = again.page
    expect(JSON.parse(readFileSync(join(run.userData, 'plugins', 'state.json'), 'utf8')).settings.clip).toMatchObject({ mark: false, extract: 'page', shotFormat: 'jpeg', name: 'title-date', tags: true, sites: { 'http://deeplearn.example': 'link' } })
    await go(p2, PAGE)
    await expect(web(p2).locator('.vt-pmk')).toHaveCount(0)
    await openPop(p2)
    await expect(modes(p2).getByRole('radio', { name: '链接' })).toHaveAttribute('aria-checked', 'true')
    await pop(p2).getByRole('button', { name: '剪藏 设置' }).click()
    const set2 = p2.getByRole('dialog', { name: '剪藏', exact: true })
    await set2.getByRole('navigation').getByRole('button', { name: '截图' }).click()
    await expect(set2.getByRole('radiogroup', { name: '格式' }).getByRole('radio', { name: 'JPEG' })).toHaveAttribute('aria-checked', 'true')
    // 关于 › 重置：回到默认（配对、笔记不动）
    await set2.getByRole('navigation').getByRole('button', { name: '关于' }).click()
    await set2.getByRole('button', { name: '重置', exact: true }).click()
    await expect.poll(() => JSON.parse(readFileSync(join(run.userData, 'plugins', 'state.json'), 'utf8')).settings.clip).toMatchObject({ mark: true, shotFormat: 'png', sites: {} })
    expect(read(vault, NOTE)).toContain('read-along: http://deeplearn.example/')
  } finally {
    if (again) await again.close()
    else await run.close()
  }
})

test('视频页剪链接（视频卡）、字幕全文、截图；点图标直接剪（没配对的网站放进收件箱、只配这一页）；380 宽小窗放得下', async () => {
  test.setTimeout(240_000)
  const VNOTE = '看视频的笔记.md'
  const run = await launch({ ...FILES, [VNOTE]: `---\nread-along: ${video.base}/watch?v=${FAKE_VIDEO_ID}\n---\n# 看视频的笔记\n\n` }, { CN_AI_FAKE: '1', CN_AI_FAKE_DELAY_MS: '50', CN_VIDEO_TEST_ORIGIN: video.base })
  const { page, vault } = run
  try {
    await go(page, `${video.base}/watch?v=${FAKE_VIDEO_ID}`)
    await openPop(page)
    // 380 宽：小窗 340，右边和图标对齐、不出右栏
    const box = (await web(page).boundingBox())!
    const p = (await pop(page).boundingBox())!
    expect(Math.round(box.width)).toBe(380)
    expect(Math.round(p.width)).toBe(340)
    expect(p.x).toBeGreaterThanOrEqual(box.x + 8 - 0.5)
    // 视频页：链接、字幕全文、截图；没有高亮模式
    await expect(modes(page).getByRole('radio')).toHaveText(['链接', '字幕全文', '截图'])
    await expect(pop(page).getByRole('switch', { name: '高亮模式' })).toHaveCount(0)
    await expect(pop(page).getByTestId('clip-pair')).toContainText('这个视频')
    // 链接：一张视频卡（标题链到视频、频道和时长）
    await pop(page).getByRole('button', { name: '保存链接' }).click()
    await expect(toast(page)).toContainText('已保存到《看视频的笔记》末尾')
    await expect.poll(() => read(vault, VNOTE)).toContain(`[Linear transformations and matrices](${video.base}/watch?v=${FAKE_VIDEO_ID})\n3Blue1Brown`)
    // 字幕全文：视频那边存好的那一篇（按时间分段），配对那篇末尾一行链到它
    await expect.poll(async () => (await page.evaluate(() => window.cnVideo.state((document.querySelector('.right.web webview.on') as unknown as { getWebContentsId(): number }).getWebContentsId())))?.material ?? '', { timeout: 30_000 }).not.toBe('')
    await clipAs(page, '字幕全文', '剪藏字幕全文')
    await expect(toast(page)).toContainText('已剪藏字幕全文到《看视频的笔记》')
    const subs = /\[\[([^\]]+)\]\]/.exec(read(vault, VNOTE))?.[1]
    expect(subs).toBeTruthy()
    const subsFile = readdirSync(join(vault), { recursive: true }).map(String).find((f) => f.endsWith(`${subs}.md`))!
    expect(read(vault, subsFile)).toMatch(/\[00:0\d\]\(.*\) Welcome to linear transformations\./)
    // 截图（设置成 JPEG）：存成 .jpg
    await page.evaluate(() => window.cnPlugins.setSettings('clip', { shotFormat: 'jpeg' }))
    await clipAs(page, '截图', '截图')
    await expect(toast(page)).toContainText('已截图到《看视频的笔记》')
    await expect.poll(() => /!\[\]\([^)]+\.jpe?g\)/.test(read(vault, VNOTE))).toBe(true)
    // 小窗「这个网站」里有剪过的
    await openPop(page)
    await expect(pop(page).locator('.c-it').first()).toContainText('截图')
    await page.keyboard.press('Escape')

    // 点图标直接剪（设置里「点击图标：剪藏这一页」），没配对的网站放进收件箱、只配这一页：不开小窗、不问
    await page.evaluate(() => window.cnPlugins.setSettings('clip', { click: 'page', unpaired: 'inbox', scope: 'page' }))
    await go(page, 'http://docs.example/chain')
    await icon(page).click()
    await expect(pop(page)).toHaveCount(0)
    await expect(toast(page)).toContainText('已新建《Chain rule cheat sheet》 · 收件箱', { timeout: 20_000 })
    const inbox = read(vault, '收件箱/Chain rule cheat sheet.md')
    expect(inbox).toContain('read-along: http://docs.example/chain')
    expect(inbox).toContain('source: http://docs.example/chain')
  } finally {
    await run.close()
  }
})
