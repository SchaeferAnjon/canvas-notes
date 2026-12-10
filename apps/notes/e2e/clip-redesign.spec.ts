/**
 * 剪藏去处重新设计（2026-11-27 用户定，设计页「剪藏去处重新设计」）的验收：照设计页六个场景真点一遍，再加升级迁移、放进收件箱、解除配对。
 * 一个网站只对一篇笔记：配过对 ⌘S 直接进；没配过，中间开着文档时小条下面问一次（小菜单），什么都没开时 ⌘K 位置的选择框；选了就配成一对。
 * 虚构网站 fieldwiki.org（本机起，--proxy-server 指过来）和虚构的库，无头（CN_E2E=1），不用 AI。
 */
import { expect, test, type Page } from '@playwright/test'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { launch, leftView, openNote, tabOn, type Running } from './app'
import { openPickTarget, openWeb, pressInPage, read, selectPara, toast } from './clip-web'
import { PAGE, PAIRED, pairedText, PARAS, SITE, startFieldwiki, VAULT } from './fixtures/fieldwiki'

test.setTimeout(240_000)

let site: Awaited<ReturnType<typeof startFieldwiki>>
test.beforeAll(async () => {
  site = await startFieldwiki()
  process.env.CN_E2E_ARGS = `--proxy-server=${site.proxy}`
})
test.afterAll(async () => {
  delete process.env.CN_E2E_ARGS
  await site.close()
})

const L3 = '课程/认知心理学/第 3 讲 记忆的三个阶段.md'
const L4 = '课程/认知心理学/第 4 讲 遗忘曲线.md'
const PRACT = '阅读/学习方法/提取练习.md'

async function start(extra: Record<string, string> = {}, local?: Record<string, string>): Promise<Running> {
  const run = await launch({ ...VAULT, ...extra })
  if (local) {
    await run.page.evaluate((kv) => {
      for (const [k, v] of Object.entries(kv)) localStorage.setItem(k, v)
    }, local)
    await run.page.reload()
  }
  await leftView(run.page, '文件')
  return run
}

const ask = (page: Page) => page.getByTestId('clip-ask')
const picker = (page: Page) => page.getByTestId('clip-pick')
const go = (page: Page) => page.getByTestId('clip-pick-go')
const chip = (page: Page) => page.getByTestId('clip-chip')
const paired = (vault: string, p: string) => /read-along: http:\/\/fieldwiki\.org\//.test(read(vault, p))
/** 选择框左栏点一个文件夹（全部文件夹那一组里的） */
const folder = (page: Page, name: string) => picker(page).getByRole('listbox', { name: '文件夹' }).getByRole('option', { name, exact: true }).last()
const note = (page: Page, name: string) => picker(page).getByRole('listbox', { name: '笔记' }).getByRole('option', { name: new RegExp(`^${name}`) })

test('1 已配对：⌘S 直接进配对的那篇，不问；底栏「查看」打开它', async () => {
  const run = await start({ [PAIRED]: pairedText })
  const { page, vault } = run
  try {
    await openNote(page, '第 3 讲 记忆的三个阶段')
    await openWeb(page, PAGE)
    await expect(chip(page)).toHaveClass(/\bon\b/)
    const l3 = read(vault, L3)
    await selectPara(page, 'p3')
    await pressInPage(run, 'S', ['meta'])
    await expect(toast(page)).toContainText('剪藏到《间隔效应》末尾')
    await expect(ask(page)).toHaveCount(0)
    await expect(picker(page)).toHaveCount(0)
    await expect.poll(() => read(vault, PAIRED)).toContain(PARAS.p3!.slice(0, 40))
    expect(read(vault, L3)).toBe(l3)
    await expect(toast(page).getByRole('button', { name: '查看' })).toBeVisible()
    await expect(toast(page).getByRole('button', { name: '更换笔记' })).toBeVisible()
    await toast(page).getByRole('button', { name: '查看' }).click()
    await expect(tabOn(page)).toContainText('间隔效应')
  } finally {
    await run.close()
  }
})

test('2 什么都没开：⌘S 弹选择框（窗口上方正中），选一个文件夹里的一篇，剪完打开它、配成一对', async () => {
  const run = await start()
  const { page, vault } = run
  try {
    await openWeb(page, PAGE)
    await expect(chip(page)).not.toHaveClass(/\bon\b/)
    await selectPara(page, 'p2')
    await pressInPage(run, 'S', ['meta'])
    await expect(picker(page)).toBeVisible()
    // 照 ⌘K：顶边离窗口顶 84，左右居中，后面一层遮罩
    const box = (await picker(page).boundingBox())!
    const vw = await page.evaluate(() => innerWidth)
    expect(Math.round(box.y)).toBe(84)
    expect(Math.abs(box.x + box.width / 2 - vw / 2)).toBeLessThan(2)
    await expect(page.getByTestId('clip-pick-back')).toBeVisible()
    // 从没剪过：停在收件箱，新建那一行名字是网页标题去掉网站名，主按钮「新建笔记」
    await expect(picker(page).locator('.where')).toHaveText('收件箱')
    await expect(picker(page).getByRole('textbox', { name: '新笔记名称' })).toHaveValue('Spacing effect')
    await expect(go(page)).toContainText('新建笔记')
    await folder(page, '认知心理学').click()
    await note(page, '第 4 讲 遗忘曲线').click()
    await expect(go(page)).toContainText('保存到《第 4 讲 遗忘曲线》')
    await go(page).click()
    await expect(picker(page)).toHaveCount(0)
    await expect(toast(page)).toContainText('剪藏到《第 4 讲 遗忘曲线》末尾 · 已配对')
    await expect.poll(() => read(vault, L4)).toContain(PARAS.p2!.slice(0, 40))
    expect(paired(vault, L4)).toBe(true)
    // 中间本来空着：把那篇打开；小牌变强调色
    await expect(tabOn(page)).toContainText('第 4 讲 遗忘曲线')
    await expect(chip(page)).toHaveClass(/\bon\b/)
    // 第二次不问
    await selectPara(page, 'p4')
    await pressInPage(run, 'S', ['meta'])
    await expect.poll(() => read(vault, L4)).toContain(PARAS.p4!.slice(0, 40))
    await expect(picker(page)).toHaveCount(0)
  } finally {
    await run.close()
  }
})

test('3 开着文档、第一次剪：小条下面的小菜单，回车是「保存到当前笔记」，剪在光标处并配对；再剪不问', async () => {
  const run = await start()
  const { page, vault } = run
  try {
    await openNote(page, '第 3 讲 记忆的三个阶段')
    await openWeb(page, PAGE)
    await selectPara(page, 'p3')
    await pressInPage(run, 'S', ['meta'])
    await expect(ask(page)).toBeVisible()
    await expect(ask(page).getByRole('menuitem')).toHaveText([/保存到当前笔记\s*第 3 讲 记忆的三个阶段/, '换一篇…', '新建笔记…', '保存到收件箱'])
    await expect(ask(page).locator('.pi.hi')).toContainText('保存到当前笔记')
    await page.keyboard.press('Enter')
    await expect(ask(page)).toHaveCount(0)
    await expect(toast(page)).toContainText('剪藏到《第 3 讲 记忆的三个阶段》光标处 · 已配对')
    await expect.poll(() => read(vault, L3)).toContain(PARAS.p3!.slice(0, 40))
    expect(paired(vault, L3)).toBe(true)
    // 那篇就在中间：没有「查看」
    await expect(toast(page).getByRole('button', { name: '查看' })).toHaveCount(0)
    await selectPara(page, 'p4')
    await pressInPage(run, 'S', ['meta'])
    await expect.poll(() => read(vault, L3)).toContain(PARAS.p4!.slice(0, 40))
    await expect(ask(page)).toHaveCount(0)
  } finally {
    await run.close()
  }
})

test('3b 小菜单 Esc 取消：什么都没剪、没配对，小条和选区留着', async () => {
  const run = await start()
  const { page, vault } = run
  try {
    await openNote(page, '第 3 讲 记忆的三个阶段')
    await openWeb(page, PAGE)
    const l3 = read(vault, L3)
    await selectPara(page, 'p3')
    await pressInPage(run, 'S', ['meta'])
    await expect(ask(page)).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(ask(page)).toHaveCount(0)
    expect(read(vault, L3)).toBe(l3)
    expect(paired(vault, L3)).toBe(false)
  } finally {
    await run.close()
  }
})

test('3c 小菜单「保存到收件箱」：在收件箱新建一篇（名字是网页标题），配成一对', async () => {
  const run = await start()
  const { page, vault } = run
  try {
    await openNote(page, '第 3 讲 记忆的三个阶段')
    await openWeb(page, PAGE)
    await selectPara(page, 'p1')
    await pressInPage(run, 'S', ['meta'])
    await ask(page).getByRole('menuitem', { name: '保存到收件箱' }).click()
    await expect(toast(page)).toContainText('已新建《Spacing effect》 · 收件箱')
    const made = '收件箱/Spacing effect.md'
    await expect.poll(() => existsSync(join(vault, made))).toBe(true)
    const text = read(vault, made)
    expect(text).toMatch(/^---\nsource: http:\/\/fieldwiki\.org\/wiki\/Spacing_effect\nread-along: http:\/\/fieldwiki\.org\/\n---\n# Spacing effect\n\n> The spacing effect/)
    // 中间开着别的：不换走它
    await expect(tabOn(page)).toContainText('第 3 讲')
  } finally {
    await run.close()
  }
})

test('4 + 6 选文件夹新建一篇（名字能改），撤销把这次做的全撤：那篇删掉、配对解开，下次再问', async () => {
  const run = await start()
  const { page, vault } = run
  try {
    await openWeb(page, PAGE)
    await selectPara(page, 'p1')
    await pressInPage(run, 'S', ['meta'])
    await expect(picker(page)).toBeVisible()
    await folder(page, '学习方法').click()
    await expect(picker(page).locator('.where')).toHaveText('阅读 / 学习方法')
    const name = picker(page).getByRole('textbox', { name: '新笔记名称' })
    await name.click()
    await name.press('End')
    await name.pressSequentially(' 间隔效应')
    await name.press('Enter')
    const made = '阅读/学习方法/Spacing effect 间隔效应.md'
    await expect(toast(page)).toContainText('已新建《Spacing effect 间隔效应》 · 阅读 / 学习方法')
    await expect.poll(() => existsSync(join(vault, made))).toBe(true)
    expect(read(vault, made)).toContain('# Spacing effect 间隔效应\n\n> The spacing effect')
    expect(paired(vault, made)).toBe(true)
    await expect(tabOn(page)).toContainText('Spacing effect 间隔效应')
    await expect(chip(page)).toHaveClass(/\bon\b/)
    // 撤回：那篇进「最近删掉的」、标签关掉、配对解开
    await toast(page).getByRole('button', { name: '撤销' }).click()
    await expect(toast(page)).toContainText('已撤销')
    await expect.poll(() => existsSync(join(vault, made))).toBe(false)
    await expect(chip(page)).not.toHaveClass(/\bon\b/)
    await expect(tabOn(page)).not.toContainText('Spacing effect')
    // 下次剪再问；这次停在刚才剪进去过的文件夹（「最近」）
    await selectPara(page, 'p2')
    await pressInPage(run, 'S', ['meta'])
    await expect(picker(page)).toBeVisible()
    await expect(picker(page).locator('.where')).toHaveText('阅读 / 学习方法')
    await expect(picker(page).locator('.gh').first()).toHaveText('最近')
  } finally {
    await run.close()
  }
})

test('6b 撤销剪进现成的一篇：只拿掉那段、解开配对，笔记不删', async () => {
  const run = await start()
  const { page, vault } = run
  try {
    await openNote(page, '第 3 讲 记忆的三个阶段')
    await openWeb(page, PAGE)
    const l3 = read(vault, L3)
    await selectPara(page, 'p3')
    await pressInPage(run, 'S', ['meta'])
    await expect(ask(page)).toBeVisible()
    await page.keyboard.press('Enter')
    await expect.poll(() => read(vault, L3)).toContain(PARAS.p3!.slice(0, 40))
    await toast(page).getByRole('button', { name: '撤销' }).click()
    await expect(toast(page)).toContainText('已撤销')
    await expect.poll(() => read(vault, L3)).toBe(l3)
    expect(existsSync(join(vault, L3))).toBe(true)
  } finally {
    await run.close()
  }
})

test('5 地址栏小牌换一篇：同一个选择框，现在那篇打勾；换了以后以前剪的留着，再剪进新的那篇', async () => {
  const run = await start({ [PAIRED]: pairedText })
  const { page, vault } = run
  try {
    await openNote(page, '第 3 讲 记忆的三个阶段')
    await openWeb(page, PAGE)
    await chip(page).click()
    const menu = page.getByRole('menu', { name: '剪藏到' })
    await expect(menu.getByRole('menuitem')).toHaveText([/间隔效应\s*阅读 \/ 学习方法/, '换一篇…', '新建笔记…', '解除配对'])
    await menu.getByRole('menuitem', { name: '换一篇…' }).click()
    await expect(picker(page)).toBeVisible()
    await expect(picker(page).locator('.where')).toHaveText('阅读 / 学习方法')
    await expect(note(page, '间隔效应').locator('.ck')).toBeVisible()
    await expect(go(page)).toBeDisabled()
    await expect(go(page)).toContainText('更换笔记')
    await note(page, '提取练习').click()
    await expect(go(page)).toContainText('切换到《提取练习》')
    await go(page).click()
    await expect(toast(page)).toContainText('已切换到《提取练习》')
    await expect.poll(() => paired(vault, PRACT)).toBe(true)
    expect(paired(vault, PAIRED)).toBe(false)
    const before = read(vault, PAIRED)
    await selectPara(page, 'p5')
    await pressInPage(run, 'S', ['meta'])
    await expect.poll(() => read(vault, PRACT)).toContain(PARAS.p5!.slice(0, 40))
    expect(read(vault, PAIRED)).toBe(before)
  } finally {
    await run.close()
  }
})

test('5b 底栏「换一篇」：刚剪的那段一起挪到选的那篇，以后剪进它', async () => {
  const run = await start({ [PAIRED]: pairedText })
  const { page, vault } = run
  try {
    await openWeb(page, PAGE)
    const was = read(vault, PAIRED)
    await selectPara(page, 'p3')
    await pressInPage(run, 'S', ['meta'])
    await expect(toast(page)).toContainText('剪藏到《间隔效应》末尾')
    await toast(page).getByRole('button', { name: '更换笔记' }).click()
    await expect(picker(page)).toBeVisible()
    await note(page, '提取练习').click()
    await go(page).click()
    await expect(toast(page)).toContainText('已切换到《提取练习》')
    await expect.poll(() => read(vault, PRACT)).toContain(PARAS.p3!.slice(0, 40))
    await expect.poll(() => read(vault, PAIRED)).toBe(was.replace(`read-along: ${SITE}/\n`, '').replace(/^---\n---\n/, ''))
    expect(paired(vault, PRACT)).toBe(true)
  } finally {
    await run.close()
  }
})

test('小牌「解除配对」：以后剪再问；底栏可撤销', async () => {
  const run = await start({ [PAIRED]: pairedText })
  const { page, vault } = run
  try {
    await openWeb(page, PAGE)
    await chip(page).click()
    await page.getByRole('menu', { name: '剪藏到' }).getByRole('menuitem', { name: '解除配对' }).click()
    await expect(toast(page)).toContainText('已解除配对')
    await expect.poll(() => paired(vault, PAIRED)).toBe(false)
    await expect(chip(page)).not.toHaveClass(/\bon\b/)
    await toast(page).getByRole('button', { name: '撤销' }).click()
    await expect.poll(() => paired(vault, PAIRED)).toBe(true)
  } finally {
    await run.close()
  }
})

test('升级：以前给这个网站选过文件夹的，当成没配对，选择框停在那个文件夹；cn.webTarget 搬完就删', async () => {
  const run = await start({}, { 'cn.webTarget': JSON.stringify({ [SITE]: ':dir:课程/认知心理学' }) })
  const { page, vault } = run
  try {
    expect(await page.evaluate(() => localStorage.getItem('cn.webTarget'))).toBeNull()
    await openWeb(page, PAGE)
    await selectPara(page, 'p1')
    await pressInPage(run, 'S', ['meta'])
    await expect(picker(page)).toBeVisible()
    await expect(picker(page).locator('.where')).toHaveText('课程 / 认知心理学')
    await expect(picker(page).getByRole('listbox', { name: '笔记' }).getByRole('option')).toHaveCount(3)
    await page.keyboard.press('Escape')
    await expect(picker(page)).toHaveCount(0)
    expect(existsSync(join(vault, '课程/认知心理学/Spacing effect.md'))).toBe(false)
  } finally {
    await run.close()
  }
})

test('小条「⋯ › 剪藏到…」：弹同一个选择框换配对', async () => {
  const run = await start({ [PAIRED]: pairedText })
  const { page, vault } = run
  try {
    await openWeb(page, PAGE)
    await selectPara(page, 'p1')
    expect(await openPickTarget(page)).toContain('间隔效应')
    await expect(picker(page)).toBeVisible()
    await folder(page, '认知心理学').click()
    await note(page, '第 4 讲 遗忘曲线').click()
    await page.keyboard.press('Enter')
    await expect(toast(page)).toContainText('已切换到《第 4 讲 遗忘曲线》')
    await expect.poll(() => paired(vault, L4)).toBe(true)
  } finally {
    await run.close()
  }
})
