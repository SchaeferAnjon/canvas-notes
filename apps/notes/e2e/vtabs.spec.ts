/**
 * 网页栏左边的竖排标签条（task-xk3cn，照 Chrome 竖排标签；设计页 relay-from-dage/网页栏对标Chrome 第 2 节）：
 * 停 250 毫秒弹出、离开 300 毫秒收回，划过、按着鼠标经过不弹；点标签切换（条子还开着）；拖动排序（重开软件还在）；关闭；右键菜单每一项；
 * 固定展开（挤开网页、最多占这一栏的 45%、重开还开着）；搜索（标题和网址，↑↓ 回车）；分组（建、改名、换色、收起、取消，重开还在）；
 * 20 个标签竖着滚、当前标签看得见；静音标识；载入中转圈；「鼠标悬停时展开标签页」关了停住不弹；网页占满、浮窗里各走一遍。
 * 都用真鼠标、真键盘走，窗口不上屏。
 */
import { expect, test, type Locator, type Page } from '@playwright/test'
import { createServer, type Server } from 'node:http'
import { dirname } from 'node:path'
import { launch, rail, rmRoot, type Running, widenRight, newTabButton } from './app'
import { armMenus, dismissMenu, menuLabels, openedMenu, pickMenu } from './menu'

const TITLES = ['注意力机制图解', '冬季自驾路线', '手冲咖啡入门', '交叉验证到底在验证什么', '阳台种番茄', '中文排版的标点挤压', '今晚能看到哪些行星', '天然酵母面包', '左手伴奏的三种织体', '山径徒步装备清单', '德语格的一张总表', '为什么冰会浮在水上', '长镜头的十个例子', '线性代数的几何直觉', '一锅出的周末炖菜', '老城区步行地图', '冬天城市里常见的鸟', '怎么读一篇论文', '十公里配速表', '乌龙茶的焙火程度']
const COLORS = ['#4f6bed', '#e0703a', '#8a5a3c', '#1f9d6b', '#d64545', '#6b5bd6', '#22324f', '#c9932e', '#3c3c3c', '#3f7d3a']

/** 一秒的 8kHz 静音 WAV：音频元素真的在放（网页报 media-started-playing） */
function wav(): Buffer {
  const n = 8000
  const b = Buffer.alloc(44 + n)
  b.write('RIFF', 0)
  b.writeUInt32LE(36 + n, 4)
  b.write('WAVEfmt ', 8)
  b.writeUInt32LE(16, 16)
  b.writeUInt16LE(1, 20)
  b.writeUInt16LE(1, 22)
  b.writeUInt32LE(8000, 24)
  b.writeUInt32LE(8000, 28)
  b.writeUInt16LE(1, 32)
  b.writeUInt16LE(8, 34)
  b.write('data', 36)
  b.writeUInt32LE(n, 40)
  b.fill(128, 44)
  return b
}

let server: Server
let base = ''
let port = 0
const hits = new Map<string, number>()
test.beforeAll(async () => {
  const sound = wav()
  server = createServer((req, res) => {
    const path = req.url ?? '/'
    hits.set(path, (hits.get(path) ?? 0) + 1)
    if (path === '/tone.wav') {
      res.setHeader('content-type', 'audio/wav')
      return res.end(sound)
    }
    res.setHeader('content-type', 'text/html; charset=utf-8')
    if (path === '/audio') return res.end('<!doctype html><title>有声音的网页</title><body><audio id="a" src="/tone.wav" loop autoplay></audio><h1>有声音的网页</h1>')
    if (path === '/slow') return void setTimeout(() => res.end('<!doctype html><title>慢网页</title><h1>慢网页</h1>'), 4000)
    // 稍慢一点的网页（/late/<i>，0.2 秒才回）：点开没载过的标签后，第一页正好在鼠标挪进网页前后才换进来
    const late = /^\/late\/(\d+)$/.exec(path)
    if (late) return void setTimeout(() => res.end(`<!doctype html><title>${TITLES[Number(late[1])]}</title><h1>${TITLES[Number(late[1])]}</h1>`), 200)
    const i = Number(/\/p\/(\d+)/.exec(path)?.[1] ?? 0)
    const c = COLORS[i % COLORS.length]!
    const icon = 'data:image/svg+xml,' + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><rect width="16" height="16" rx="4" fill="${c}"/></svg>`)
    res.end(`<!doctype html><title>${TITLES[i]}</title><link rel="icon" href="${icon}"><body style="margin:0;padding:24px;font:15px sans-serif"><h1>${TITLES[i]}</h1><p>${'编的正文。'.repeat(60)}</p>`)
  })
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  port = (server.address() as { port: number }).port
  base = `http://127.0.0.1:${port}`
})
test.afterAll(() => server.close())

const web = (page: Page) => page.getByRole('complementary', { name: '网页' })
const strip = (page: Page) => web(page).locator('nav.vt')
const tabs = (page: Page) => strip(page).getByRole('tablist', { name: '标签页' }).getByRole('tab')
const tabNamed = (page: Page, name: string) => tabs(page).filter({ hasText: name })
const names = (page: Page) => tabs(page).locator('.vt-ti').allTextContents()
const activeName = (page: Page) => strip(page).locator('.vt-tab.on .vt-ti').textContent()
const isWide = (page: Page) => strip(page).evaluate((e) => e.classList.contains('wide'))
const box = async (l: Locator) => (await l.boundingBox())!
const guest = (page: Page, code: string) => page.evaluate((c) => (document.querySelector('.right.web webview.on') as unknown as { executeJavaScript(c: string): Promise<unknown> }).executeJavaScript(c), code)

/** 开着 n 个网页（编的标题），当前是第 active 个；重开窗口让右栏接上它们，打开网页栏 */
async function seed(page: Page, n: number, active = 0) {
  const list = Array.from({ length: n }, (_, i) => ({ id: 'w' + i.toString(36), url: `${base}/p/${i}`, title: TITLES[i] }))
  await page.evaluate(([t, a]) => localStorage.setItem('cn.webtabs', JSON.stringify({ tabs: t, active: a, owners: {} })), [list, list[active]!.id] as const)
  await page.reload()
  await page.locator('.vault b').waitFor()
  await openWeb(page)
  await expect(tabs(page)).toHaveCount(n)
}
async function openWeb(page: Page) {
  if (!(await web(page).isVisible())) await rail(page).getByRole('button', { name: '网页', exact: true }).click()
  await expect(strip(page)).toBeVisible()
}
/**
 * 网页正中（鼠标停在网页上，不在条子上）。像真鼠标那样一路挪过去、进了网页还有几下（条子展开时盖着网页左边 240，
 * 只挪一下的话进网页的就那一下）：网页刚换进来的那一刻，跨进网页的那一下 Chromium 偶尔哪边都不交（task-7nt4e），
 * 真鼠标后面还有几下会让网页报「挪进来了」，只挪一下的测试就一直等不到
 */
async function onPage(page: Page) {
  const b = await box(web(page).locator('.wstack'))
  await page.mouse.move(b.x + b.width * 0.6, b.y + b.height / 2, { steps: 4 })
  await page.mouse.move(b.x + b.width * 0.7, b.y + b.height / 2, { steps: 3 })
}
/** 鼠标停到条子上，等弹出 */
async function hoverOpen(page: Page) {
  const b = await box(strip(page))
  await page.mouse.move(b.x + 20, b.y + b.height * 0.6)
  await expect.poll(() => isWide(page)).toBe(true)
  // 弹出有 150 毫秒的动画：等它展开到 240 再点里面的东西（机器忙时动画慢，标签行还在变宽，点的位置跟着挪）
  await expect.poll(async () => Math.round((await box(strip(page))).width)).toBe(240)
}
/** 关掉软件再用同一个库、同一个设置目录开起来（重开还在） */
async function relaunch(run: Running): Promise<Running> {
  await run.close({ keep: true })
  const again = await launch({ 'b.md': '# b\n' }, { CN_VAULT: run.vault, CN_USER_DATA: run.userData })
  await again.page.setViewportSize({ width: 1440, height: 900 })
  return {
    ...again,
    close: async () => {
      await again.close()
      rmRoot(dirname(run.vault))
    },
  }
}
async function start() {
  const run = await launch({ 'a.md': '# a\n' })
  await run.page.setViewportSize({ width: 1440, height: 900 })
  return run
}
/** 网页栏宽度拉到 w（拖右栏左边的分隔线） */
async function rightTo(page: Page, w: number) {
  for (let k = 0; k < 3; k++) {
    const now = (await box(web(page))).width
    if (Math.abs(now - w) < 1) return
    await widenRight(page, w - now)
  }
  expect(Math.round((await box(web(page))).width)).toBe(w)
}

test('停住 250 毫秒弹出、盖在网页上；离开 300 毫秒收回；划过、按着鼠标经过都不弹', async () => {
  const run = await start()
  const { page } = run
  try {
    await seed(page, 3)
    await onPage(page)
    // 记下鼠标进出条子和弹出收回的时刻（网页里的 performance.now）
    await strip(page).evaluate((nav) => {
      const log: [string, number][] = ((window as unknown as { vtLog: [string, number][] }).vtLog = [])
      nav.addEventListener('pointerenter', () => log.push(['enter', performance.now()]))
      nav.addEventListener('pointerleave', () => log.push(['leave', performance.now()]))
      nav.addEventListener('pointermove', () => log.push(['move', performance.now()]))
      // 挪进网页时软件窗口收不到 pointerleave，网页预加载报「挪进网页了」（cn:web-enter）就是离开
      window.addEventListener('cn:web-enter', () => log.push(['leave', performance.now()]))
      new MutationObserver(() => log.push([nav.classList.contains('pop') ? 'pop' : 'nopop', performance.now()])).observe(nav, { attributes: true, attributeFilter: ['class'] })
    })
    const log = () => page.evaluate(() => (window as unknown as { vtLog: [string, number][] }).vtLog)
    const clear = () => page.evaluate(() => ((window as unknown as { vtLog: unknown[] }).vtLog.length = 0))
    const at = (l: [string, number][], k: string) => l.find((x) => x[0] === k)?.[1]
    const stackX = (await box(web(page).locator('.wstack'))).x
    expect(Math.round((await box(strip(page))).width)).toBe(40)

    // 停住：250 毫秒后弹出 240 宽，网页不挪（盖在上面）
    await hoverOpen(page)
    const l1 = await log()
    expect(at(l1, 'pop')! - at(l1, 'enter')!).toBeGreaterThanOrEqual(240)
    expect(at(l1, 'pop')! - at(l1, 'enter')!).toBeLessThan(800)
    await expect.poll(async () => Math.round((await box(strip(page))).width)).toBe(240)
    expect((await box(web(page).locator('.wstack'))).x).toBe(stackX)
    await expect(strip(page)).toHaveClass(/pop/)
    // 弹出时每个标签写全名
    expect(await names(page)).toEqual(TITLES.slice(0, 3))
    await expect(strip(page).locator('.vt-ti').first()).toBeVisible()

    // 离开：300 毫秒后收回
    await clear()
    await onPage(page)
    await expect.poll(() => isWide(page)).toBe(false)
    const l2 = await log()
    expect(at(l2, 'nopop')! - at(l2, 'leave')!).toBeGreaterThanOrEqual(290)
    await expect.poll(async () => Math.round((await box(strip(page))).width)).toBe(40)

    // 划过：在条子上不到 250 毫秒，不弹
    await clear()
    const b = await box(strip(page))
    await page.mouse.move(b.x + 20, b.y + 300, { steps: 2 })
    await page.waitForTimeout(60)
    await onPage(page)
    await page.waitForTimeout(700)
    expect((await log()).some((x) => x[0] === 'pop')).toBe(false)
    // 鼠标真的划过了条子（从网页挪回条子时软件窗口不一定再发 pointerenter，条子上的挪动也算）
    expect((await log()).some((x) => x[0] === 'enter' || x[0] === 'move')).toBe(true)

    // 收起时点一个标签（点完鼠标还在条子上，过一会儿弹出），再往右挪进网页：收回
    await clear()
    await tabs(page).nth(1).locator('.vt-tl').click()
    await expect.poll(() => isWide(page)).toBe(true)
    const v = await box(web(page).locator('.wstack'))
    await page.mouse.move(v.x + v.width - 8, v.y + 200, { steps: 3 })
    await expect.poll(() => isWide(page)).toBe(false)
    await tabs(page).nth(0).locator('.vt-tl').click()

    // 按着鼠标经过（在网页里拖着选字）：不弹
    await clear()
    await page.mouse.down()
    await page.mouse.move(b.x + 20, b.y + 300, { steps: 4 })
    await page.waitForTimeout(700)
    expect(await isWide(page)).toBe(false)
    await page.mouse.up()
    await page.waitForTimeout(400)
    expect((await log()).some((x) => x[0] === 'pop')).toBe(false)
    await onPage(page)
  } finally {
    await run.close()
  }
})

test('点标签切换（条子还开着）；× 关闭；收起时只露图标，当前那个有强调色竖条', async () => {
  const run = await start()
  const { page } = run
  try {
    await seed(page, 4)
    // 收起时：图标、没有名字，当前那个强调色淡底 + 左边竖条
    await expect(strip(page).locator('.vt-tab.on')).toHaveCount(1)
    await expect(strip(page).locator('.vt-ti').first()).toBeHidden()
    const bar = await strip(page).locator('.vt-tab.on').evaluate((e) => getComputedStyle(e, '::before').width)
    expect(bar).toBe('3px')

    await hoverOpen(page)
    await tabNamed(page, '手冲咖啡入门').locator('.vt-tl').click()
    await expect(tabNamed(page, '手冲咖啡入门')).toHaveAttribute('aria-selected', 'true')
    await expect.poll(() => guest(page, 'location.pathname')).toBe('/p/2')
    await expect(web(page).getByRole('textbox', { name: '网址' })).toHaveValue(/\/p\/2$/)
    expect(await isWide(page)).toBe(true)
    // 再点一个：接着点
    await tabNamed(page, '交叉验证').locator('.vt-tl').click()
    await expect(tabNamed(page, '交叉验证')).toHaveAttribute('aria-selected', 'true')
    expect(await isWide(page)).toBe(true)

    // 指着一个标签出 ×，点了关掉；底栏能撤销
    const row = tabNamed(page, '冬季自驾路线')
    await row.hover()
    await row.getByRole('button', { name: '关闭标签页' }).click()
    await expect(tabs(page)).toHaveCount(3)
    await expect(page.getByTestId('toast')).toContainText('已关闭网页「冬季自驾路线」')
    await page.getByTestId('toast').getByRole('button', { name: '撤销' }).click()
    await expect(tabs(page)).toHaveCount(4)
    expect(await names(page)).toEqual(TITLES.slice(0, 4))
    // + 新标签页：排在当前后面，光标进地址栏
    await newTabButton(page).click()
    await expect(tabs(page)).toHaveCount(5)
    await expect(web(page).getByRole('textbox', { name: '网址' })).toBeFocused()
  } finally {
    await run.close()
  }
})

test('右键菜单：每一项都点一次', async () => {
  const run = await start()
  const { page } = run
  try {
    await seed(page, 4)
    await armMenus(run)
    await hoverOpen(page)
    const menuOn = async (name: string) => {
      if (!(await isWide(page))) await hoverOpen(page)
      await tabNamed(page, name).first().click({ button: 'right' })
      return openedMenu(run)
    }
    // 菜单开着时鼠标离开，条子不收
    const m = await menuOn('手冲咖啡入门')
    expect(menuLabels(m)).toEqual(['在下方新建标签页', '将标签页添加到新组', '重新载入', '复制标签页', '将网站静音', '在中间开成一页', '拷贝链接', '关闭标签页', '关闭其他标签页', '关闭下方的标签页'])
    await onPage(page)
    await page.waitForTimeout(600)
    expect(await isWide(page)).toBe(true)
    await dismissMenu(run)
    await expect.poll(() => isWide(page)).toBe(false)

    await hoverOpen(page)
    // 在下方新建标签页：排在它后面，光标进地址栏
    await menuOn('冬季自驾路线')
    await pickMenu(run, '在下方新建标签页')
    await expect(tabs(page)).toHaveCount(5)
    expect((await names(page))[2]).toBe('新标签页')
    await expect(web(page).getByRole('textbox', { name: '网址' })).toBeFocused()
    await page.keyboard.press('Escape')

    // 重新载入：那个网页又要了一次
    await tabNamed(page, '注意力机制图解').locator('.vt-tl').click()
    await expect.poll(() => hits.get('/p/0') ?? 0).toBeGreaterThan(0)
    const before = hits.get('/p/0')!
    await menuOn('注意力机制图解')
    await pickMenu(run, '重新载入')
    await expect.poll(() => hits.get('/p/0')).toBe(before + 1)

    // 复制标签页：同一个网址排在它后面
    await menuOn('注意力机制图解')
    await pickMenu(run, '复制标签页')
    await expect(tabs(page)).toHaveCount(6)
    await expect.poll(async () => (await names(page)).slice(0, 2)).toEqual(['注意力机制图解', '注意力机制图解'])

    // 将网站静音 / 取消网站静音：按网站记在本机，网页真的静音
    await menuOn('注意力机制图解')
    await pickMenu(run, '将网站静音')
    await expect.poll(() => page.evaluate(() => localStorage.getItem('cn.webMutedSites'))).toBe(JSON.stringify([`127.0.0.1`]))
    const muted = () => run.app.evaluate(({ webContents }) => webContents.getAllWebContents().filter((w) => w.getType() === 'webview' && w.getURL().includes('/p/0')).map((w) => w.isAudioMuted()))
    await expect.poll(muted).toEqual([true, true])
    await menuOn('注意力机制图解')
    expect(menuLabels(await openedMenu(run))).toContain('取消网站静音')
    await pickMenu(run, '取消网站静音')
    await expect.poll(muted).toEqual([false, false])

    // 拷贝链接
    await menuOn('交叉验证到底在验证什么')
    await pickMenu(run, '拷贝链接')
    await expect.poll(() => run.app.evaluate(({ clipboard }) => clipboard.readText())).toBe(`${base}/p/3`)

    // 在中间开成一页：中间多一个网页标签，右栏少一个
    await menuOn('交叉验证到底在验证什么')
    await pickMenu(run, '在中间开成一页')
    await expect(tabs(page)).toHaveCount(5)
    await expect(page.locator('.center .tabs .tab').filter({ hasText: '交叉验证到底在验证什么' })).toHaveCount(1)

    // 关闭标签页
    await openWeb(page)
    await hoverOpen(page)
    await menuOn('新标签页')
    await pickMenu(run, '关闭标签页')
    await expect(tabs(page)).toHaveCount(4)

    // 关闭下方的标签页
    expect(await names(page)).toEqual(['注意力机制图解', '注意力机制图解', '冬季自驾路线', '手冲咖啡入门'])
    await menuOn('冬季自驾路线')
    await pickMenu(run, '关闭下方的标签页')
    await expect(tabs(page)).toHaveCount(3)
    await expect(page.getByTestId('toast')).toContainText('已关闭网页「手冲咖啡入门」')

    // 关闭其他标签页：底栏「已关闭 2 个标签页」，撤销放回原处
    await menuOn('冬季自驾路线')
    await pickMenu(run, '关闭其他标签页')
    await expect(tabs(page)).toHaveCount(1)
    await expect(page.getByTestId('toast')).toContainText('已关闭 2 个标签页')
    await page.getByTestId('toast').getByRole('button', { name: '撤销' }).click()
    await expect.poll(() => names(page)).toEqual(['注意力机制图解', '注意力机制图解', '冬季自驾路线'])

    // 分组那几项：将标签页添加到新组、添加到组、从组中移除
    await menuOn('冬季自驾路线')
    await pickMenu(run, '将标签页添加到新组')
    const editor = page.getByRole('dialog', { name: '编辑组' })
    await expect(editor).toBeVisible()
    await editor.getByRole('textbox', { name: '组名' }).fill('出行')
    await page.keyboard.press('Enter')
    await expect(editor).toHaveCount(0)
    await expect(strip(page).getByRole('button', { name: '标签页分组 出行' })).toBeVisible()
    await menuOn('注意力机制图解')
    expect(menuLabels(await openedMenu(run))).toContain('添加到组')
    await pickMenu(run, '添加到组 › 出行')
    await expect(strip(page).locator('.vt-tab.tg-in')).toHaveCount(2)
    // 组里的挨在一起：组名块下面就是这两个
    expect(await names(page)).toEqual(['注意力机制图解', '冬季自驾路线', '注意力机制图解'])
    await menuOn('冬季自驾路线')
    await pickMenu(run, '从组中移除')
    await expect(strip(page).locator('.vt-tab.tg-in')).toHaveCount(1)
  } finally {
    await run.close()
  }
})

test('新建组时分组列表晚到一拍：「编辑组」小窗照样弹出来，能起名', async () => {
  const run = await start()
  const { page } = run
  try {
    await seed(page, 3)
    await armMenus(run)
    // 主进程先回了新组的编号、分组列表晚 200 毫秒才送到界面（机器忙时会这样）
    await run.app.evaluate(({ BrowserWindow }) => {
      for (const w of BrowserWindow.getAllWindows()) {
        const send = w.webContents.send.bind(w.webContents)
        w.webContents.send = (ch: string, ...a: unknown[]) => (ch === 'web:tab-groups' ? void setTimeout(() => send(ch, ...a), 200) : send(ch, ...a))
      }
    })
    await hoverOpen(page)
    await tabNamed(page, '冬季自驾路线').first().click({ button: 'right' })
    await openedMenu(run)
    await pickMenu(run, '将标签页添加到新组')
    const editor = page.getByRole('dialog', { name: '编辑组' })
    await expect(editor).toBeVisible()
    await editor.getByRole('textbox', { name: '组名' }).fill('出行')
    await page.keyboard.press('Enter')
    await expect(editor).toHaveCount(0)
    await expect(strip(page).getByRole('button', { name: '标签页分组 出行' })).toBeVisible()
    // 组真被取消了：开着的小窗跟着关
    await strip(page).getByRole('button', { name: '标签页分组 出行' }).click({ button: 'right' })
    await expect(editor).toBeVisible()
    await editor.getByRole('menuitem', { name: '取消分组' }).click()
    await expect(editor).toHaveCount(0)
  } finally {
    await run.close()
  }
})

test('拖动排序：落点一道强调色横线，顺序真的变了；收起时也能拖；重开软件还是这个顺序', async () => {
  let run = await start()
  try {
    let page = run.page
    await seed(page, 4)
    await hoverOpen(page)
    const drag = async (from: string, to: string, lower = false) => {
      const a = await box(tabNamed(page, from))
      const b = await box(tabNamed(page, to))
      await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2)
      await page.mouse.down()
      await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2 + 6, { steps: 3 })
      await page.mouse.move(b.x + b.width / 2, lower ? b.y + b.height - 4 : b.y + 4, { steps: 10 })
      await page.mouse.move(b.x + b.width / 2 + 1, lower ? b.y + b.height - 4 : b.y + 4)
      await expect(page.getByTestId('vt-drop-line')).toBeVisible()
      await page.mouse.up()
      await expect(page.getByTestId('vt-drop-line')).toHaveCount(0)
    }
    // 网页（webContents）在排序前后是同一批：拖动不让网页关掉重开
    const wcs = () => page.evaluate(() => [...document.querySelectorAll('.right.web .wstack webview')].map((w) => (w as HTMLElement).dataset.wc).sort())
    for (const n of ['冬季自驾路线', '手冲咖啡入门', '交叉验证到底在验证什么']) await tabNamed(page, n).locator('.vt-tl').click()
    await expect.poll(async () => (await wcs()).filter(Boolean).length).toBe(4)
    const before = await wcs()
    await drag('交叉验证到底在验证什么', '注意力机制图解')
    expect(await names(page)).toEqual(['交叉验证到底在验证什么', '注意力机制图解', '冬季自驾路线', '手冲咖啡入门'])
    await drag('注意力机制图解', '手冲咖啡入门', true)
    expect(await names(page)).toEqual(['交叉验证到底在验证什么', '冬季自驾路线', '手冲咖啡入门', '注意力机制图解'])
    await page.waitForTimeout(500)
    expect(await wcs()).toEqual(before)
    // 收起时拖图标
    await onPage(page)
    await expect.poll(() => isWide(page)).toBe(false)
    const a = await box(tabs(page).nth(2))
    const b = await box(tabs(page).nth(0))
    await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2)
    await page.mouse.down()
    await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2 - 6, { steps: 3 })
    await page.mouse.move(b.x + b.width / 2, b.y + 4, { steps: 10 })
    await page.mouse.move(b.x + b.width / 2 + 1, b.y + 4)
    await expect(page.getByTestId('vt-drop-line')).toBeVisible()
    await page.mouse.up()
    const order = ['手冲咖啡入门', '交叉验证到底在验证什么', '冬季自驾路线', '注意力机制图解']
    await expect.poll(() => strip(page).locator('.vt-tab').evaluateAll((els) => els.map((e) => e.getAttribute('data-id')))).toEqual(['w2', 'w3', 'w1', 'w0'])
    run = await relaunch(run)
    page = run.page
    await openWeb(page)
    await hoverOpen(page)
    expect(await names(page)).toEqual(order)
  } finally {
    await run.close()
  }
})

test('固定展开：挤开网页，最多占这一栏的 45%（380 宽时 171），重开软件还开着', async () => {
  let run = await start()
  try {
    let page = run.page
    await seed(page, 3)
    await rightTo(page, 380)
    const x0 = (await box(web(page).locator('.wstack'))).x
    await strip(page).getByRole('button', { name: '展开标签页' }).click()
    const pin = strip(page).getByRole('button', { name: '收起标签页' })
    await expect(pin).toHaveAttribute('aria-pressed', 'true')
    await expect.poll(async () => Math.round((await box(strip(page))).width)).toBe(171)
    // 挤开网页：网页左边往右挪了 171 - 40
    await expect.poll(async () => Math.round((await box(web(page).locator('.wstack'))).x - x0)).toBe(131)
    expect(await names(page)).toEqual(TITLES.slice(0, 3))
    // 鼠标离开也不收
    await onPage(page)
    await page.waitForTimeout(600)
    expect(await isWide(page)).toBe(true)
    // 网页栏拉宽：最宽 240
    await rightTo(page, 620)
    await expect.poll(async () => Math.round((await box(strip(page))).width)).toBe(240)
    run = await relaunch(run)
    page = run.page
    await openWeb(page)
    await expect(strip(page).getByRole('button', { name: '收起标签页' })).toHaveAttribute('aria-pressed', 'true')
    await expect.poll(async () => Math.round((await box(strip(page))).width)).toBe(240)
    // 再点：收起
    await strip(page).getByRole('button', { name: '收起标签页' }).click()
    await expect.poll(async () => Math.round((await box(strip(page))).width)).toBe(40)
  } finally {
    await run.close()
  }
})

test('标签页搜索：标题和网址都搜，↑↓ 选、回车切换；搜索框有字时鼠标离开不收；Esc 清空收回', async () => {
  const run = await start()
  const { page } = run
  try {
    await seed(page, 8)
    // 收起时点放大镜：弹出，光标进搜索框
    await strip(page).getByRole('button', { name: '标签页搜索' }).click()
    const q = strip(page).getByRole('textbox', { name: '标签页搜索' })
    await expect(q).toBeFocused()
    expect(await isWide(page)).toBe(true)
    await page.keyboard.type('咖啡')
    expect(await names(page)).toEqual(['手冲咖啡入门'])
    await expect(strip(page).locator('.vt-ti mark')).toHaveText('咖啡')
    // 网址也搜
    await q.fill('p/6')
    expect(await names(page)).toEqual(['今晚能看到哪些行星'])
    await q.fill('冬')
    await expect(tabs(page)).toHaveCount(1)
    await q.fill('天')
    expect(await names(page)).toEqual(['天然酵母面包'])
    await q.fill('/p/')
    await expect(tabs(page)).toHaveCount(8)
    await expect(strip(page).locator('.vt-tab.kb .vt-ti')).toHaveText('注意力机制图解')
    // 搜索框有字：鼠标离开不收
    await onPage(page)
    await page.waitForTimeout(600)
    expect(await isWide(page)).toBe(true)
    await q.focus()
    await page.keyboard.press('ArrowDown')
    await page.keyboard.press('ArrowDown')
    await page.keyboard.press('ArrowUp')
    await expect(strip(page).locator('.vt-tab.kb .vt-ti')).toHaveText('冬季自驾路线')
    await page.keyboard.press('Enter')
    await expect.poll(() => activeName(page)).toBe('冬季自驾路线')
    await expect(q).toHaveCount(0)
    await expect.poll(() => isWide(page)).toBe(false)
    // 没找到
    await strip(page).getByRole('button', { name: '标签页搜索' }).click()
    await expect(q).toBeFocused()
    await page.keyboard.type('没有这个')
    await expect(strip(page).locator('.vt-none')).toHaveText('无匹配的标签页')
    // Esc：清空、收回（鼠标已经在网页上，搜索框有字时没收）
    await onPage(page)
    await page.waitForTimeout(500)
    expect(await isWide(page)).toBe(true)
    await page.keyboard.press('Escape')
    await expect(q).toHaveCount(0)
    await expect(tabs(page)).toHaveCount(8)
    await expect.poll(() => isWide(page)).toBe(false)
  } finally {
    await run.close()
  }
})

test('点开没载过的标签、马上把鼠标挪进网页：条子照常收回（网页第一页还在换进来的那一刻，鼠标那一下不丢）', async () => {
  // 全套里偶发（task-7nt4e）：网页刚挂上、正换进程载第一页时挪进去的那一下，软件窗口和网页都收不到，条子一直展开，
  // 有时测试的 mouse.move 还等不到回执、卡满一分钟。挪进去的时机前后错开几次，总有几次落在那一刻
  const run = await start()
  const { page } = run
  try {
    const list = Array.from({ length: 7 }, (_, i) => ({ id: 'w' + i, url: `${base}/late/${i}`, title: TITLES[i] }))
    await page.evaluate((t) => localStorage.setItem('cn.webtabs', JSON.stringify({ tabs: t, active: 'w0', owners: {} })), list)
    await page.reload()
    await page.locator('.vault b').waitFor()
    await openWeb(page)
    await expect(tabs(page)).toHaveCount(7)
    for (let i = 1; i < 7; i++) {
      // 先在开着的网页上挪一下（同全套里挂的那条：搜索前鼠标在网页上待过）
      await onPage(page)
      await hoverOpen(page)
      await tabNamed(page, TITLES[i]!).locator('.vt-tl').click()
      await page.waitForTimeout(i * 40)
      await onPage(page)
      await expect.poll(() => isWide(page)).toBe(false)
    }
  } finally {
    await run.close()
  }
})

test('标签页分组：分组菜单里建组、改名、换色、收起展开、取消分组；重开软件还在', async () => {
  let run = await start()
  try {
    let page = run.page
    await seed(page, 5, 1)
    await armMenus(run)
    // 分组菜单：还没有组时只有「将当前标签页添加到新组」
    await strip(page).getByRole('button', { name: '标签页分组' }).click()
    const menu = page.getByRole('dialog', { name: '标签页分组' })
    await expect(menu).toBeVisible()
    await menu.getByRole('menuitem', { name: '将当前标签页添加到新组' }).click()
    const editor = page.getByRole('dialog', { name: '编辑组' })
    await expect(editor).toBeVisible()
    await expect(editor.getByRole('textbox', { name: '组名' })).toBeFocused()
    await page.keyboard.type('学习')
    await editor.getByRole('radio', { name: '绿色' }).click()
    await expect(editor.getByRole('radio', { name: '绿色' })).toHaveAttribute('aria-checked', 'true')
    await page.keyboard.press('Escape')
    await expect(editor).toHaveCount(0)
    const head = strip(page).getByRole('button', { name: '标签页分组 学习' })
    await expect(head).toHaveClass(/tg-green/)
    await expect(strip(page).locator('.vt-tab.tg-in')).toHaveCount(1)
    // 再加一个进组：挨着排
    await hoverOpen(page)
    await tabNamed(page, '交叉验证').click({ button: 'right' })
    await pickMenu(run, '添加到组 › 学习')
    await expect(strip(page).locator('.vt-tab.tg-in')).toHaveCount(2)
    await expect.poll(() => names(page)).toEqual(['注意力机制图解', '冬季自驾路线', '交叉验证到底在验证什么', '手冲咖啡入门', '阳台种番茄'])
    // 分组菜单列出这一组
    await strip(page).getByRole('button', { name: '标签页分组', exact: true }).click()
    await expect(menu.getByRole('menuitem')).toHaveText([/学习\s*2 个标签页/, '将当前标签页添加到新组'])
    // 菜单里那颗笔：改名
    await menu.locator('.vm-row').hover()
    await menu.getByRole('button', { name: '编辑组「学习」' }).click()
    await editor.getByRole('textbox', { name: '组名' }).fill('读书')
    await editor.getByRole('radio', { name: '紫色' }).click()
    await page.keyboard.press('Enter')
    const head2 = strip(page).getByRole('button', { name: '标签页分组 读书' })
    await expect(head2).toHaveClass(/tg-purple/)
    // 点组名块收起：组里只露当前那个
    await hoverOpen(page)
    await tabNamed(page, '注意力机制图解').locator('.vt-tl').click()
    await head2.click()
    await expect(head2).toHaveAttribute('aria-expanded', 'false')
    await expect(strip(page).locator('.vt-tab.tg-in')).toHaveCount(0)
    await expect(head2.locator('.vt-gn')).toHaveText('2')
    run = await relaunch(run)
    page = run.page
    await openWeb(page)
    await hoverOpen(page)
    const head3 = strip(page).getByRole('button', { name: '标签页分组 读书' })
    await expect(head3).toHaveClass(/tg-purple/)
    await expect(head3).toHaveAttribute('aria-expanded', 'false')
    await head3.click()
    await expect(strip(page).locator('.vt-tab.tg-in')).toHaveCount(2)
    // 右键组名块：取消分组
    await head3.click({ button: 'right' })
    await page.getByRole('dialog', { name: '编辑组' }).getByRole('menuitem', { name: '取消分组' }).click()
    await expect(strip(page).locator('.vt-gh')).toHaveCount(0)
    await expect(tabs(page)).toHaveCount(5)
  } finally {
    await run.close()
  }
})

test('20 个标签竖着滚、当前标签看得见；正在出声的有喇叭、点了静音；正在载入的转圈', async () => {
  const run = await start()
  const { page } = run
  try {
    await seed(page, 20, 17)
    const list = strip(page).locator('.vt-list')
    expect(await list.evaluate((e) => e.scrollHeight > e.clientHeight)).toBe(true)
    const inView = async () => {
      const l = await box(list)
      const c = await box(strip(page).locator('.vt-tab.on'))
      return c.y >= l.y - 1 && c.y + c.height <= l.y + l.height + 1
    }
    expect(await inView()).toBe(true)
    // 滚到最上面点第一个，再滚回去：当前那个滚进来
    await list.evaluate((e) => (e.scrollTop = 0))
    await hoverOpen(page)
    await tabs(page).first().locator('.vt-tl').click()
    await strip(page).getByRole('button', { name: '标签页搜索' }).click()
    await expect(strip(page).getByRole('textbox', { name: '标签页搜索' })).toBeFocused()
    await page.keyboard.type('配速')
    await page.keyboard.press('Enter')
    await expect.poll(() => activeName(page)).toBe('十公里配速表')
    await expect.poll(inView).toBe(true)

    // 载入中：图标换成转圈（等这一页载完再去一个慢网页）
    await expect.poll(() => guest(page, 'document.readyState + location.pathname')).toBe('complete/p/18')
    const addr = web(page).getByRole('textbox', { name: '网址' })
    await addr.fill(`${base}/slow`)
    await addr.press('Enter')
    await expect(strip(page).locator('.vt-tab.on .vt-ico .spin')).toBeVisible()
    await expect(strip(page).locator('.vt-tab.on .vt-ico .spin')).toHaveCount(0, { timeout: 10_000 })

    // 有声音的网页（另一个网站 localhost）：收起时图标右下角喇叭；展开时右边一颗，点了静音
    await onPage(page)
    await expect.poll(() => isWide(page)).toBe(false)
    await newTabButton(page).click()
    await addr.fill(`http://localhost:${port}/audio`)
    await addr.press('Enter')
    // 测试窗口不上屏时自动播放报不出「开始放了」：像人点播放键那样再放一次
    await expect.poll(() => guest(page, 'location.pathname')).toBe('/audio')
    await guest(page, `(async () => { const a = document.getElementById('a'); a.pause(); await a.play(); return 1 })()`)
    await onPage(page)
    await expect.poll(() => isWide(page)).toBe(false)
    await expect(strip(page).locator('.vt-tab.on .vt-aud')).toBeVisible({ timeout: 10_000 })
    await hoverOpen(page)
    const on = strip(page).locator('.vt-tab.on')
    await on.getByRole('button', { name: '将网站静音' }).click()
    await expect(on.getByRole('button', { name: '取消网站静音' })).toBeVisible()
    expect(await run.app.evaluate(({ webContents }) => webContents.getAllWebContents().filter((w) => w.getURL().endsWith('/audio')).map((w) => w.isAudioMuted()))).toEqual([true])
    await on.getByRole('button', { name: '取消网站静音' }).click()
    await expect(on.getByRole('button', { name: '将网站静音' })).toBeVisible()
    expect(await run.app.evaluate(({ webContents }) => webContents.getAllWebContents().filter((w) => w.getURL().endsWith('/audio')).map((w) => w.isAudioMuted()))).toEqual([false])
  } finally {
    await run.close()
  }
})

test('设置 › 网页和视频「鼠标悬停时展开标签页」关了：停住不弹，点最上面那颗才展开', async () => {
  const run = await start()
  const { page } = run
  try {
    await seed(page, 3)
    await page.keyboard.press('Meta+Comma')
    const set = page.getByRole('dialog', { name: '设置' })
    await set.getByRole('navigation', { name: '设置分页' }).getByText('网页和视频', { exact: true }).click()
    const sw = set.getByRole('switch', { name: '鼠标悬停时展开标签页' })
    await expect(sw).toHaveAttribute('aria-checked', 'true')
    await sw.click()
    await expect(sw).toHaveAttribute('aria-checked', 'false')
    await page.keyboard.press('Escape')
    await expect(set).toHaveCount(0)
    await openWeb(page)
    const b = await box(strip(page))
    await page.mouse.move(b.x + 20, b.y + b.height * 0.6)
    await page.waitForTimeout(800)
    expect(await isWide(page)).toBe(false)
    await strip(page).getByRole('button', { name: '展开标签页' }).click()
    await expect.poll(() => isWide(page)).toBe(true)
    await expect(strip(page).getByRole('button', { name: '收起标签页' })).toHaveAttribute('aria-pressed', 'true')
  } finally {
    await run.close()
  }
})

test('网页占满、浮窗里一样：停住弹出、点标签切换、固定展开', async () => {
  const run = await start()
  const { page } = run
  try {
    await seed(page, 4)
    const walk = async (where: string) => {
      await onPage(page)
      await expect.poll(() => isWide(page), { message: where }).toBe(false)
      await hoverOpen(page)
      await tabNamed(page, '冬季自驾路线').locator('.vt-tl').click()
      await expect.poll(() => guest(page, 'location.pathname'), { message: where }).toBe('/p/1')
      await tabNamed(page, '注意力机制图解').locator('.vt-tl').click()
      await expect.poll(() => guest(page, 'location.pathname'), { message: where }).toBe('/p/0')
    }
    // 网页占满
    const max = page.locator('.dhead:has([data-testid="dtab-web"]) .maxbtn')
    await max.click()
    await expect.poll(async () => (await box(web(page))).width).toBeGreaterThan(1000)
    await walk('网页占满')
    await strip(page).getByRole('button', { name: '展开标签页' }).click()
    await expect.poll(async () => Math.round((await box(strip(page))).width)).toBe(240)
    await strip(page).getByRole('button', { name: '收起标签页' }).click()
    await max.click()
    await expect.poll(async () => (await box(web(page))).width).toBeLessThan(1000)

    // 浮窗：拖网页那个标签到中间的内容上
    const t = await box(page.getByTestId('dtab-web'))
    const c = await box(page.locator('main.center'))
    await page.mouse.move(t.x + t.width / 2, t.y + t.height / 2)
    await page.mouse.down()
    await page.mouse.move(t.x + t.width / 2 + 8, t.y + t.height / 2 + 3, { steps: 2 })
    await page.mouse.move(c.x + c.width / 2, c.y + c.height / 2, { steps: 12 })
    await expect(page.getByTestId('drop-mark')).toHaveText('浮在这里')
    await page.mouse.up()
    await expect(page.locator('.dfloat')).toHaveCount(1)
    await expect(page.locator('.dview.in-float nav.vt')).toHaveCount(1)
    await walk('浮窗')
  } finally {
    await run.close()
  }
})
