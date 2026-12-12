// 地址框配对小牌（task-mwqm7，设计页「地址框配对小牌」方向 A，偏好「地址框配对小牌照A」）：真点、真按。
// 放大镜、星标左边一块小牌，一直写配对那篇的名字（太长末尾省略，放不下只剩图标加 ⌄）；点名字在中间打开那篇（网页占满时先还原），
// 点 ⌄ 是剪藏小窗那份配对菜单（换一篇 → 小牌、剪藏小窗、竖排标签小图标一起变；解除配对 → 小牌和竖排小图标都没了）；没配对不显示；
// 右栏 380 宽时只剩图标、一颗插件进拼图；网页栏窄于 330 时收起；缩放不是 100% 时从左到右是小牌、放大镜、星标。
// 编的库、编的网站（*.example 用 host-resolver-rules 指到本机，不对外连）。
import { expect, test, type Page } from '@playwright/test'
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { launch, rail, type Running, widenRight } from './app'

const SITES = [
  { host: 'ml-notes.example', path: '/transformer/attention', title: '注意力机制图解：一步一步看懂 Transformer' },
  { host: 'stats.example', path: '/cv/nested', title: '嵌套交叉验证：为什么调参和评估要分开' },
  { host: 'brew.example', path: '/pour-over', title: '手冲咖啡入门：水温、研磨和比例' },
]
const SHORT = '注意力机制 读书笔记'
const LONG = '交叉验证到底在验证什么：从留出法、K 折到嵌套交叉验证的学习笔记'
const NOTE_SHORT = `阅读/${SHORT}.md`
const NOTE_LONG = `学习/${LONG}.md`
const OTHER = '阅读/读书笔记.md'
const FILES = {
  [NOTE_SHORT]: `---\nread-along: http://ml-notes.example/\n---\n# ${SHORT}\n\n读到缩放点积注意力。\n`,
  [NOTE_LONG]: `---\nread-along: http://stats.example/\n---\n# ${LONG}\n\n先记留出法。\n`,
  [OTHER]: '# 读书笔记\n\n编的一篇笔记。\n',
}

let server: Server
test.beforeAll(async () => {
  server = createServer((req, res) => {
    const host = (req.headers.host ?? '').split(':')[0]
    const s = SITES.find((x) => x.host === host) ?? SITES[0]!
    res.setHeader('content-type', 'text/html; charset=utf-8')
    res.end(`<!doctype html><title>${s.title}</title><body style="font:15px/1.7 sans-serif;padding:24px"><h1>${s.title}</h1><p>${'这是一段编的正文。'.repeat(40)}</p></body>`)
  })
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  const port = (server.address() as { port: number }).port
  const wrap = join(mkdtempSync(join(tmpdir(), 'cn-pair-chip-')), 'wrap.cjs')
  writeFileSync(wrap, `const { app } = require('electron')\napp.commandLine.appendSwitch('host-resolver-rules', 'MAP *.example 127.0.0.1:${port}')\nrequire(${JSON.stringify(join(__dirname, '../out/main/index.js'))})\n`)
  process.env.CN_E2E_ARGS = wrap
})
test.afterAll(() => server.close())

const web = (page: Page) => page.getByRole('complementary', { name: '网页' }).first()
const addr = (page: Page) => web(page).getByTestId('web-row1').locator('> .addr')
const chip = (page: Page) => addr(page).getByTestId('pair-chip')
const bar = (page: Page) => web(page).getByRole('toolbar', { name: '插件按钮' })
const own = (page: Page, id: string) => bar(page).locator(`[data-own="${id}"]`)
const clipPop = (page: Page) => web(page).getByRole('dialog', { name: '剪藏', exact: true })
const pairMenu = (page: Page) => page.getByRole('menu', { name: '配对的笔记' })
const away = (page: Page) => page.mouse.move(700, 895)
const read = (run: Running, p: string) => readFileSync(join(run.vault, p), 'utf8')
const isFull = async (page: Page) => (await web(page).boundingBox())!.width > 1000
const tabOf = (page: Page, i: number) => web(page).locator('.vt-tab').filter({ hasText: SITES[i]!.title.slice(0, 8) })

async function start(): Promise<Running> {
  const run = await launch(FILES)
  const { page } = run
  await run.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setContentSize(1440, 900))
  const tabs = SITES.map((s, i) => ({ id: 'w' + i, url: `http://${s.host}${s.path}`, title: s.title }))
  await page.evaluate((t) => localStorage.setItem('cn.webtabs', JSON.stringify({ tabs: t, active: 'w0', owners: {} })), tabs)
  await page.reload()
  await page.locator('.vault b').waitFor()
  await rail(page).getByRole('button', { name: '网页', exact: true }).click()
  await expect(addr(page).locator('.adisp')).toContainText('ml-notes.example', { timeout: 15_000 })
  await away(page)
  return run
}

/** 换到第 i 个网页（竖排标签条里点它） */
async function toTab(page: Page, i: number) {
  await tabOf(page, i).first().click()
  await expect(addr(page).locator('.adisp')).toContainText(SITES[i]!.host, { timeout: 15_000 })
  await away(page)
}

async function setFull(page: Page, on: boolean) {
  if ((await isFull(page)) !== on) await page.locator('.dhead:has([data-testid="dtab-web"]) .maxbtn').click()
  await expect.poll(() => isFull(page)).toBe(on)
  await away(page)
}

/** 地址框里从左到右几样东西的 x（看得见的） */
const order = (page: Page) =>
  addr(page).evaluate((a) =>
    Array.from(a.children)
      .filter((c) => (c as HTMLElement).offsetWidth > 0 && getComputedStyle(c).position !== 'absolute' && c.tagName !== 'INPUT')
      .map((c) => (c.matches('[data-testid="pair-chip"]') ? 'chip' : c.classList.contains('zoomi') ? 'zoom' : c.classList.contains('star') ? 'star' : c.classList.contains('ainfo') ? 'info' : c.className)),
  )

/** 这一排不出界、不重叠；盖在输入框上的网址右端不压到小牌 */
async function fits(page: Page, where: string) {
  const row = web(page).getByTestId('web-row1')
  expect(await row.evaluate((e) => e.scrollWidth - e.clientWidth), where).toBeLessThanOrEqual(0)
  const g = await addr(page).evaluate((a) => {
    const url = a.querySelector('.adisp')!.getBoundingClientRect()
    const c = a.querySelector('[data-testid="pair-chip"]')?.getBoundingClientRect()
    return { url: [url.left, url.right], chip: c ? [c.left, c.right] : null, addr: a.getBoundingClientRect().right }
  })
  if (g.chip) {
    expect(g.url[1]!, `${where}：网址右端在小牌左边`).toBeLessThanOrEqual(g.chip[0]! + 0.5)
    expect(g.chip[1]!, `${where}：小牌在地址框里`).toBeLessThanOrEqual(g.addr + 0.5)
  }
  return g.url[1]! - g.url[0]!
}

test('配对小牌：380 宽只剩图标、让一颗插件进拼图；网页占满写名字、太长省略；指着出全名和 ⌥⌘P；点名字先还原再在中间打开；⌄ 换一篇、解除配对三处一起变；没配对不显示', async () => {
  test.setTimeout(240_000)
  const run = await start()
  const { page } = run
  try {
    // ---- 没配对的网页：不显示，我们自己的插件照旧（剪藏、视频、翻译露着）----
    await toTab(page, 2)
    await expect(chip(page)).toHaveCount(0)
    await expect(addr(page)).not.toHaveClass(/paired/)
    for (const id of ['clip', 'video', 'translate']) await expect(own(page, id)).toBeVisible()
    await expect(own(page, 'adblock')).toBeHidden()
    const unpairedUrlW = await fits(page, '380 没配对')

    // ---- 右栏 380 宽、配了对：小牌只剩图标加 ⌄，翻译那颗让进拼图，网址还读得到域名的前半截 ----
    await toTab(page, 0)
    await expect(chip(page)).toBeVisible()
    await expect(chip(page)).toHaveClass(/\bico\b/)
    await expect(chip(page).getByRole('button', { name: `打开配对的笔记《${SHORT}》` })).toBeVisible()
    await expect(chip(page).locator('.pc-n')).toBeHidden()
    const cw = (await chip(page).boundingBox())!.width
    expect(cw).toBeGreaterThan(30)
    expect(cw).toBeLessThan(40)
    for (const id of ['clip', 'video']) await expect(own(page, id)).toBeVisible()
    await expect(own(page, 'translate')).toBeHidden()
    await expect(own(page, 'adblock')).toBeHidden()
    const urlW = await fits(page, '380 配了对')
    // 设计稿 380 宽那张：网址 69 宽，读得到「ml-notes.…」
    expect(urlW, '网址还读得到域名的前半截').toBeGreaterThanOrEqual(64)
    expect(urlW).toBeLessThanOrEqual(unpairedUrlW)
    expect(await order(page)).toEqual(['info', 'chip', 'star'])
    // 小牌的颜色：淡强调色底、强调色字（和地址框里灰色的单色图标分得开）
    const colors = await chip(page).evaluate((e) => {
      const s = getComputedStyle(e)
      const star = getComputedStyle(e.parentElement!.querySelector('.star')!)
      return { bg: s.backgroundColor, fg: s.color, star: star.color, r: s.borderRadius, h: e.getBoundingClientRect().height }
    })
    expect(colors.bg).not.toBe('rgba(0, 0, 0, 0)')
    expect(colors.fg).not.toBe(colors.star)
    expect(colors.r).toBe('4px')
    expect(colors.h).toBe(20)

    // ---- 网页占满：写名字 ----
    await setFull(page, true)
    await expect(chip(page)).not.toHaveClass(/\bico\b/)
    await expect(chip(page).locator('.pc-n')).toHaveText(SHORT)
    await expect(own(page, 'translate')).toBeVisible()
    await fits(page, '网页占满')
    // 名字没被截
    expect(await chip(page).locator('.pc-n').evaluate((e) => e.scrollWidth - e.clientWidth)).toBeLessThanOrEqual(0)

    // 名字很长：最宽 180，末尾省略；指着出全名和 ⌥⌘P（一次只出这一个提示）
    await toTab(page, 1)
    const n = chip(page).locator('.pc-n')
    await expect(n).toHaveText(LONG)
    const nb = (await n.boundingBox())!
    expect(nb.width).toBeLessThanOrEqual(180.5)
    expect(nb.width).toBeGreaterThan(150)
    expect(await n.evaluate((e) => e.scrollWidth > e.clientWidth && getComputedStyle(e).textOverflow === 'ellipsis')).toBe(true)
    await n.hover()
    const tip = page.getByTestId('tooltip')
    await expect(tip).toBeVisible()
    await expect(tip).toContainText(`打开配对的笔记《${LONG}》`)
    await expect(tip).toContainText('⌥⌘P')
    await expect(page.getByTestId('tooltip')).toHaveCount(1)
    await away(page)

    // ---- 点名字：网页占满时先还原，那篇开在中间 ----
    await toTab(page, 0)
    await chip(page).getByRole('button', { name: `打开配对的笔记《${SHORT}》` }).click()
    await expect.poll(() => isFull(page)).toBe(false)
    await expect(page.locator('main.center .tab.on, main.center [data-testid="tab-on"]').first()).toContainText(SHORT)
    await expect(page.locator('main.center .cm-content')).toContainText('读到缩放点积注意力')

    // ---- 点 ⌄：剪藏小窗那份配对菜单（同一个组件）；换一篇… → 小牌、剪藏小窗、竖排标签小图标一起变 ----
    await setFull(page, true)
    await chip(page).getByRole('button', { name: '配对的笔记', exact: true }).click()
    await expect(pairMenu(page).getByRole('menuitem')).toHaveText([/^在右栏打开/, /^从头读/, '换一篇…', '新建笔记…', /^改成只配这一页/, '解除配对'])
    // 菜单右边和小牌右边对齐、贴在小牌下面
    const mb = (await pairMenu(page).locator('..').boundingBox()) ?? (await pairMenu(page).boundingBox())!
    const ch = (await chip(page).boundingBox())!
    expect(Math.abs(mb.x + mb.width - (ch.x + ch.width))).toBeLessThanOrEqual(2)
    expect(mb.y).toBeGreaterThan(ch.y + ch.height - 1)
    // Esc 先收菜单
    await page.keyboard.press('Escape')
    await expect(pairMenu(page)).toHaveCount(0)
    await expect.poll(() => isFull(page)).toBe(true)
    await chip(page).getByRole('button', { name: '配对的笔记', exact: true }).click()
    await pairMenu(page).getByRole('menuitem', { name: '换一篇…' }).click()
    const picker = page.getByTestId('clip-pick')
    await expect(picker).toBeVisible()
    await picker.getByRole('listbox', { name: '文件夹' }).getByRole('option', { name: '阅读', exact: true }).last().click()
    await picker.getByRole('listbox', { name: '笔记' }).getByRole('option', { name: /^读书笔记/ }).click()
    await page.getByTestId('clip-pick-go').click()
    await expect.poll(() => read(run, OTHER)).toContain('read-along: http://ml-notes.example/')
    await expect.poll(() => read(run, NOTE_SHORT)).not.toContain('read-along')
    await away(page)
    await expect(chip(page).locator('.pc-n')).toHaveText('读书笔记')
    await expect(chip(page).getByRole('button', { name: '打开配对的笔记《读书笔记》' })).toBeVisible()
    // 剪藏小窗那张卡也变了
    await bar(page).locator('[data-plugin="clip"]').click()
    await expect(clipPop(page).getByTestId('clip-pair')).toContainText('读书笔记')
    await expect(clipPop(page).getByTestId('clip-pair')).not.toContainText(SHORT)
    await page.keyboard.press('Escape')
    await expect(clipPop(page)).toHaveCount(0)
    // 竖排标签上的小笔记图标还在（ml-notes 和 stats 两个配了对）
    await expect(web(page).locator('.vt-tab .vt-pmk')).toHaveCount(2)

    // ---- 解除配对：小牌没了，竖排标签小图标也没了 ----
    await chip(page).getByRole('button', { name: '配对的笔记', exact: true }).click()
    await pairMenu(page).getByRole('menuitem', { name: '解除配对' }).click()
    await expect.poll(() => read(run, OTHER)).not.toContain('read-along')
    await expect(chip(page)).toHaveCount(0)
    await expect(addr(page)).not.toHaveClass(/paired/)
    await expect(web(page).locator('.vt-tab .vt-pmk')).toHaveCount(1)
    await fits(page, '解除配对以后')
    // 剪藏小窗也是未配对
    await bar(page).locator('[data-plugin="clip"]').click()
    await expect(clipPop(page).getByTestId('clip-pair')).toContainText('未配对')
    // 在剪藏小窗里配上：小牌马上出来
    await clipPop(page).getByRole('button', { name: '选择笔记…' }).click()
    await expect(picker).toBeVisible()
    await picker.getByRole('listbox', { name: '文件夹' }).getByRole('option', { name: '阅读', exact: true }).last().click()
    await picker.getByRole('listbox', { name: '笔记' }).getByRole('option', { name: new RegExp(`^${SHORT}`) }).click()
    await page.getByTestId('clip-pick-go').click()
    await expect.poll(() => read(run, NOTE_SHORT)).toContain('read-along: http://ml-notes.example/')
    await away(page)
    await expect(chip(page).locator('.pc-n')).toHaveText(SHORT)
    await expect(web(page).locator('.vt-tab .vt-pmk')).toHaveCount(2)
  } finally {
    await run.close()
  }
})

test('配对小牌：缩放不是 100% 时从左到右是小牌、放大镜、星标；网页栏窄于 330 时小牌收起、插件照旧；放宽回来又出来', async () => {
  test.setTimeout(150_000)
  const run = await start()
  const { page } = run
  try {
    await setFull(page, true)
    await expect(chip(page).locator('.pc-n')).toHaveText(SHORT)
    expect(await order(page)).toEqual(['info', 'chip', 'star'])
    const before = (await chip(page).boundingBox())!
    // 焦点在网页里，按「显示 › 放大」
    const wv = (await web(page).locator('webview.on').boundingBox())!
    await page.mouse.click(wv.x + 60, wv.y + 300)
    await expect.poll(() => page.evaluate(() => document.activeElement?.tagName)).toBe('WEBVIEW')
    await run.app.evaluate(({ Menu }) => Menu.getApplicationMenu()!.items.find((i) => i.label === '显示')!.submenu!.items.find((i) => i.label === '放大')!.click())
    const zoom = web(page).getByTestId('web-zoom')
    await expect(zoom).toHaveAttribute('aria-label', '缩放：110%')
    await page.keyboard.press('Escape')
    await away(page)
    expect(await order(page)).toEqual(['info', 'chip', 'zoom', 'star'])
    // 放大镜出来，小牌整体往左挪一颗图标的宽
    const after = (await chip(page).boundingBox())!
    expect(Math.round(before.x - after.x)).toBe(26)
    await fits(page, '缩放 110%')
    // 重置回 100%：放大镜没了，小牌回原处
    await zoom.click()
    await page.getByRole('dialog', { name: '缩放' }).getByRole('button', { name: '重置' }).click()
    await expect(zoom).toHaveCount(0)
    await away(page)
    expect(await order(page)).toEqual(['info', 'chip', 'star'])

    // 网页栏窄于 330：小牌收起（配对在剪藏小窗里看），插件照旧在
    await setFull(page, false)
    await expect(chip(page)).toBeVisible()
    await widenRight(page, -80)
    await away(page)
    await expect(web(page)).toHaveClass(/w-tiny/)
    await expect(chip(page)).toHaveCount(0)
    await expect(addr(page)).not.toHaveClass(/paired/)
    await expect(own(page, 'clip')).toBeVisible()
    await fits(page, '窄于 330')
    await bar(page).locator('[data-plugin="clip"]').click()
    await expect(clipPop(page).getByTestId('clip-pair')).toContainText(SHORT)
    await page.keyboard.press('Escape')
    await widenRight(page, 80)
    await away(page)
    await expect(web(page)).not.toHaveClass(/w-tiny/)
    await expect(chip(page)).toBeVisible()
    await expect(own(page, 'translate')).toBeHidden()

    // 从 380 一档一档拉宽：每一档这一排都不出界、网址不压小牌；地方够了名字出来，名字出来时网址至少留约 96 宽、名字至少约 4 个字
    let named = false
    for (let i = 0; i < 6; i++) {
      await widenRight(page, 60)
      await away(page)
      await page.waitForTimeout(200)
      const w = Math.round((await web(page).boundingBox())!.width)
      const urlW = await fits(page, `右栏 ${w} 宽`)
      const ico = /\bico\b/.test((await chip(page).getAttribute('class')) ?? '')
      if (!ico) {
        named = true
        expect(urlW, `右栏 ${w} 宽：写名字时网址留得下`).toBeGreaterThanOrEqual(92)
        expect((await chip(page).locator('.pc-n').boundingBox())!.width, `右栏 ${w} 宽：名字至少约 4 个字`).toBeGreaterThanOrEqual(48)
      }
    }
    expect(named, '拉宽以后写名字').toBe(true)
  } finally {
    await run.close()
  }
})
