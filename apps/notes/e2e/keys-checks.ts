/**
 * 快捷键逐个真按（task-spsmf）：四种焦点（编辑器、AI 输入框、网页、白板）怎么摆好、怎么真按一个组合键，
 * 命令表里每条全局命令按下去该看到什么、看完怎么复原。keys.spec.ts 照命令表一条条用它。
 */
import { expect, type Page } from '@playwright/test'
import { acts, aiEntry, leftView, openAi, openNote, pane, rail, type Running, tabOn } from './app'

export type Ctx = 'editor' | 'ai' | 'web' | 'board'
export const CTXS: Ctx[] = ['editor', 'ai', 'web', 'board']

export interface KeyRun {
  run: Running
  /** 本机测试网页的地址 */
  base: string
}

export const KEY_FILES = {
  '写作/草稿.md': '# 草稿\n\n还没写完的一段。\n\n## 小标题\n\n第二段。\n',
  '写作/路线.md': '# 路线\n\n## 第一天\n\n到雷克雅未克。\n\n## 第二天\n\n黄金圈。\n',
  '收件箱/第一条.md': '# 第一条\n\n剪藏来的网页先放这里。\n',
}

export const web = (page: Page) => page.getByRole('complementary', { name: '网页' })
const left = (page: Page, name: string) => page.getByRole('navigation', { name: '左栏' }).getByRole('button', { name, exact: true })
export const railBtn = (page: Page, name: RegExp) => rail(page).getByRole('button', { name })
export const palette = (page: Page) => page.getByRole('dialog', { name: '搜索和命令' })
const settingsBox = (page: Page) => page.locator('[aria-label="设置"]').filter({ has: page.getByTestId('settings-head') })
const T = { timeout: 3000 }

/** 「⇧⌘E」→ Playwright 的写法「Shift+Meta+KeyE」 */
export function pwKey(combo: string): string {
  const mods = /^[⌃⌥⇧⌘]*/.exec(combo)![0]
  const name = combo.slice(mods.length)
  const m = [...mods].map((c) => ({ '⌃': 'Control', '⌥': 'Alt', '⇧': 'Shift', '⌘': 'Meta' })[c]!)
  const special: Record<string, string> = { '\\': 'Backslash', '[': 'BracketLeft', ']': 'BracketRight', ',': 'Comma', '.': 'Period', '/': 'Slash', ';': 'Semicolon', "'": 'Quote', '-': 'Minus', '=': 'Equal', '`': 'Backquote', '↵': 'Enter', '⌫': 'Backspace', '⌦': 'Delete', '⇥': 'Tab', '↑': 'ArrowUp', '↓': 'ArrowDown', '←': 'ArrowLeft', '→': 'ArrowRight', Space: 'Space' }
  const key = special[name] ?? (/^[A-Z]$/.test(name) ? `Key${name}` : /^\d$/.test(name) ? `Digit${name}` : name)
  return [...m, key].join('+')
}

/** 「⇧⌘E」→ Electron sendInputEvent 的 keyCode 和 modifiers */
export function inputKey(combo: string): { keyCode: string; modifiers: ('shift' | 'meta' | 'alt' | 'control')[] } {
  const mods = /^[⌃⌥⇧⌘]*/.exec(combo)![0]
  const name = combo.slice(mods.length)
  const modifiers = [...mods].map((c) => ({ '⌃': 'control', '⌥': 'alt', '⇧': 'shift', '⌘': 'meta' })[c]! as 'shift' | 'meta' | 'alt' | 'control')
  const special: Record<string, string> = { '↵': 'Return', '⌫': 'Backspace', '⌦': 'Delete', '⇥': 'Tab', '↑': 'Up', '↓': 'Down', '←': 'Left', '→': 'Right', Space: 'Space' }
  return { keyCode: special[name] ?? name, modifiers }
}

/** 右栏打开一个网页，等它载完 */
export async function openWeb(page: Page, url: string) {
  if (!(await web(page).isVisible())) await railBtn(page, /^网页$/).click()
  const address = web(page).getByRole('textbox', { name: '网址' })
  await address.fill(url)
  await address.press('Enter')
  await expect(web(page).locator('webview.on')).toBeVisible()
  await expect.poll(() => page.evaluate(() => (document.querySelector('.right.web webview.on') as unknown as { executeJavaScript(c: string): Promise<string> }).executeJavaScript('document.readyState'))).toBe('complete')
}

/** 右栏开着的网页里跑一段（读网页里的东西） */
export const inWeb = <R>(page: Page, js: string) => page.evaluate((js) => (document.querySelector('.right.web webview.on') as unknown as { executeJavaScript(c: string): Promise<R> }).executeJavaScript(js), js)

/**
 * 网页有焦点（主进程让网页拿到焦点），从主进程往网页里送一个真的组合键：sendInputEvent 和真键盘走同一条路，先过主进程的 before-input-event。
 * 别用 Playwright 的 page.keyboard 测「焦点在网页里按键」：它走 DevTools 送键，不过 before-input-event。网页没焦点时它落到软件界面、界面自己接得住；
 * 网页有了焦点（比如点过视频条上的「记下这一刻」，按完焦点交回视频）它直接进网站，主进程看不见，⌥S 这类键就像「没反应」，真键盘不会这样
 */
export async function pressInWeb(run: Running, combo: string) {
  const id = await run.page.evaluate(() => (document.querySelector('.right.web webview.on') as unknown as { getWebContentsId(): number }).getWebContentsId())
  const k = inputKey(combo)
  await run.app.evaluate(({ webContents }, { wcId, k }) => {
    const wc = webContents.fromId(wcId)!
    wc.focus()
    wc.sendInputEvent({ type: 'keyDown', keyCode: k.keyCode, modifiers: k.modifiers })
    wc.sendInputEvent({ type: 'keyUp', keyCode: k.keyCode, modifiers: k.modifiers })
  }, { wcId: id, k })
}

/** 摆好这种焦点 */
export async function focusCtx(k: KeyRun, ctx: Ctx) {
  const { page } = k.run
  await page.keyboard.press('Escape')
  if (ctx === 'editor' || ctx === 'board') {
    const want = ctx === 'editor' ? '草稿' : '路线'
    if ((await tabOn(page).textContent().catch(() => null)) !== want) {
      // 左栏换到「最近」（前面按过的键可能把左栏收了、换成了梦游报告），在那里点开这一篇
      await leftView(page, '最近')
      await openNote(page, want)
    }
    const tab = acts(page).getByRole('tab', { name: ctx === 'editor' ? '文档' : '白板' })
    if ((await tab.getAttribute('aria-selected')) !== 'true') await tab.click()
    if (ctx === 'editor') {
      await pane(page).locator('.cm-content').click()
      await expect(pane(page).locator('.cm-content')).toBeFocused()
    } else {
      const board = pane(page).getByTestId('doc-board')
      await expect(board).toBeVisible()
      const b = (await board.boundingBox())!
      await page.mouse.click(b.x + b.width - 30, b.y + b.height - 30)
    }
  } else if (ctx === 'ai') {
    await openAi(page)
    const ask = page.getByRole('textbox', { name: '问 AI' })
    await ask.click()
    await expect(ask).toBeFocused()
  } else if (!(await web(page).locator('webview.on').isVisible().catch(() => false))) await openWeb(page, `${k.base}/`)
}

/** 在这种焦点下真按一个组合键 */
export async function press(k: KeyRun, ctx: Ctx, combo: string) {
  if (ctx === 'web') return pressInWeb(k.run, combo)
  await k.run.page.keyboard.press(pwKey(combo))
}

/**
 * 一条全局命令：按下去该看到什么，看完复原。p 是「在这种焦点下真按这条命令的键」，combo 是这个键
 * （复原那一下有时要在界面里按：焦点跟着收起的网页一起没了）
 */
export interface Check {
  /** 在哪几种焦点下按（不给是四种都按） */
  ctxs?: Ctx[]
  check(k: KeyRun, ctx: Ctx, p: () => Promise<void>, combo: string): Promise<void>
}

const flips = async (p: () => Promise<void>, read: () => Promise<string | null>) => {
  const was = await read()
  await p()
  await expect.poll(read, T).not.toBe(was)
  await p()
  await expect.poll(read, T).toBe(was)
}

/** 开着就收、收着就开的一格（右栏的网页、大纲、历史） */
const railToggle = (name: RegExp): Check => ({
  async check(k, ctx, p, combo) {
    const b = railBtn(k.run.page, name)
    const was = await b.getAttribute('aria-pressed')
    await p()
    await expect(b).toHaveAttribute('aria-pressed', was === 'true' ? 'false' : 'true', T)
    // 网页那种焦点下收起网页，焦点跟着没了：复原那一下在界面里按
    if (ctx === 'web') await k.run.page.keyboard.press(pwKey(combo))
    else await p()
    await expect(b).toHaveAttribute('aria-pressed', was ?? 'false', T)
  },
})

/** 打开一个弹层，esc 关上 */
const opens = (find: (page: Page) => ReturnType<Page['locator']>): Check => ({
  async check(k, _c, p) {
    await p()
    await expect(find(k.run.page)).toBeVisible(T)
    await k.run.page.keyboard.press('Escape')
    await expect(find(k.run.page)).toHaveCount(0, T)
  },
})

const closeTab = async (page: Page) => {
  const t = page.getByTestId('tab-on')
  await t.hover()
  await t.getByRole('button', { name: /关闭/ }).click()
}

export const CHECKS: Record<string, Check> = {
  'toggle-left': { check: (k, _c, p) => flips(p, async () => String(await k.run.page.locator('.win').evaluate((e) => e.classList.contains('side-hidden')))) },
  'left-files': { check: (k, _c, p) => flips(p, () => left(k.run.page, '文件').getAttribute('aria-pressed')) },
  'left-recent': { check: (k, _c, p) => flips(p, () => left(k.run.page, '最近').getAttribute('aria-pressed')) },
  // 找文件（task-4891y）：左栏换到「文件」，光标到目录树上面那个框；esc 清空
  // 打开的标签（⇧⌘A，2026-11-27「标签开多了」方案一）：弹出能搜的标签列表、光标在搜索框里；esc 收起。网页里按也要到（不被网页吃掉）
  'tab-list': {
    async check(k, _c, p) {
      const pop = k.run.page.getByRole('dialog', { name: '打开的标签页' })
      await p()
      await expect(pop).toBeVisible(T)
      await expect(pop.getByRole('textbox', { name: '搜索标签页' })).toBeFocused(T)
      await k.run.page.keyboard.press('Escape')
      await expect(pop).toHaveCount(0, T)
    },
  },
  'find-file': {
    async check(k, _c, p) {
      const box = k.run.page.locator('aside.side').getByRole('searchbox', { name: '搜索文件' })
      await p()
      await expect(box).toBeFocused(T)
      await k.run.page.keyboard.press('Escape')
    },
  },
  // 当前这栏占满 / 还原（task-kbnc0、task-05p2w，每一栏都能占满）：焦点在网页里按一下网页那一组占满、再按还原，记在本机（cn.max）
  'fold-center': { ctxs: ['web'], check: (k, _c, p) => flips(p, () => k.run.page.evaluate(() => localStorage.getItem('cn.max'))) },
  // 中间栏分屏（⌃\，和网页占满 ⌃⌘\ 是两件事）：分成两格、再按合回一格；占满不跟着变。
  // 分屏这三条只在白板那种焦点（最后一轮）按，四种焦点下分屏在 split-center、web-full-key 里按。
  // （以前前面几轮按过分屏、合回以后 AI 输入框里 ⌘[ 退不动：后退在同一篇的两份之间换，已修，split-center 里「⌃\ 分屏再合回」那条守着）
  'split-center': {
    ctxs: ['board'],
    async check(k, _c, p) {
      const page = k.run.page
      const split = () => page.locator('.win > main.center').evaluate((e) => String(e.classList.contains('split')))
      await flips(p, split)
      expect(await page.locator('.win > main.center').getAttribute('class')).not.toMatch(/folded/)
    },
  },
  // ⌘2：没分屏时向右分屏、分着时换到右边那格；⌘1：分着时换到左边那格（左边那格的标签条不再是 idle）
  'pane-2': {
    ctxs: ['board'],
    async check(k, _c, p) {
      const page = k.run.page
      const center = page.locator('.win > main.center')
      await p()
      await expect(center).toHaveClass(/\bsplit\b/, T)
      await expect(page.locator('main.center > .tabs.p0')).toHaveClass(/\bidle\b/, T)
      await page.keyboard.press(pwKey((await keysNow(page, 'split-center'))[0]!))
      await expect(center).not.toHaveClass(/\bsplit\b/, T)
    },
  },
  'pane-1': {
    ctxs: ['board'],
    async check(k, _c, p) {
      const page = k.run.page
      const center = page.locator('.win > main.center')
      const splitKey = pwKey((await keysNow(page, 'split-center'))[0]!)
      await page.keyboard.press(splitKey)
      await expect(center).toHaveClass(/\bsplit\b/, T)
      await p()
      await expect(page.locator('main.center > .tabs.p0')).not.toHaveClass(/\bidle\b/, T)
      await expect(page.locator('main.center > .tabs.p1')).toHaveClass(/\bidle\b/, T)
      await page.keyboard.press(splitKey)
      await expect(center).not.toHaveClass(/\bsplit\b/, T)
    },
  },
  'dream-report': { check: (k, _c, p) => flips(p, () => left(k.run.page, '梦游报告').getAttribute('aria-pressed')) },
  'toggle-right': {
    async check(k, ctx, p, combo) {
      const right = () => k.run.page.locator('.win').evaluate((e) => String(e.classList.contains('with-right')))
      const was = await right()
      await p()
      await expect.poll(right, T).not.toBe(was)
      if (ctx === 'web' && was === 'true') await k.run.page.keyboard.press(pwKey(combo))
      else await p()
      await expect.poll(right, T).toBe(was)
    },
  },
  search: opens(palette),
  goto: opens((page) => page.getByRole('dialog', { name: '快速打开' })),
  capture: opens((page) => page.getByRole('dialog', { name: '拍照导图' })),
  settings: opens(settingsBox),
  // ⌘J：AI 露着就收起，没露出来（没开、开在网页后面）就露出来。认 AI 的入口的 aria-pressed，不按名字数「收起 AI」：
  // 右栏 AI 标签上的 × 也叫这个，AI 开在网页后面时会把「没露出来」当成「开着」，按了 ⌘J 露出来却去等「打开 AI」（网页那一格时好时坏就是它）
  'ask-ai': {
    async check(k, ctx, p) {
      const page = k.run.page
      const entry = aiEntry(page)
      const shown = (await entry.getAttribute('aria-pressed')) === 'true'
      await p()
      await expect(entry).toHaveAttribute('aria-pressed', String(!shown), T)
      if (ctx === 'ai') return void (await openAi(page))
      await (ctx === 'web' && !shown ? entry.click() : p())
      await expect(entry).toHaveAttribute('aria-pressed', String(shown), T)
    },
  },
  'new-note': {
    async check(k, _c, p) {
      await p()
      await expect(tabOn(k.run.page)).toHaveText(/^未命名/, T)
      await closeTab(k.run.page)
    },
  },
  'new-board': {
    async check(k, _c, p) {
      const page = k.run.page
      await p()
      // 新建的白板在标签上改名：改名框里是「未命名白板」，esc 收起
      await expect(page.locator('.tab-rename')).toHaveValue(/^未命名白板/, T)
      await page.keyboard.press('Escape')
      await expect(tabOn(page)).toHaveText(/^未命名白板/, T)
      await closeTab(page)
    },
  },
  home: {
    async check(k, _c, p) {
      await p()
      await expect(tabOn(k.run.page)).toHaveText('首页', T)
    },
  },
  back: {
    // 走过的标签：后退离开现在这个
    async check(k, _c, p) {
      const now = await tabOn(k.run.page).textContent()
      await p()
      await expect(tabOn(k.run.page)).not.toHaveText(now ?? '', T)
    },
  },
  forward: {
    // 先按命令表里后退的键退一步，再前进回来
    async check(k, ctx, p) {
      const page = k.run.page
      const now = await tabOn(page).textContent()
      const [backKey] = await keysNow(page, 'back')
      await press(k, ctx, backKey!)
      await expect(tabOn(page)).not.toHaveText(now ?? '', T)
      await p()
      await expect(tabOn(page)).toHaveText(now ?? '', T)
    },
  },
  'open-web': railToggle(/^网页$/),
  outline: { ...railToggle(/^大纲/), ctxs: ['editor', 'ai', 'board'] },
  related: { ...railToggle(/^相关/), ctxs: ['editor', 'ai', 'board'] },
  history: railToggle(/^历史$/),
  // 网页栏顶上收成一行 / 展开、书签栏开关（task-sta8n）：网页那一格看得见时才归它，所以只在网页有焦点时按（别的焦点在 step27-web-top 里按）
  'web-top-fold': { ctxs: ['web'], check: (k, _c, p) => flips(p, () => k.run.page.getByTestId('web-fold').getAttribute('aria-label')) },
  'web-bookmarks-bar': { ctxs: ['web'], check: (k, _c, p) => flips(p, () => k.run.page.evaluate(() => String(localStorage.getItem('cn.webBookmarksBar') === '1'))) },
  'web-new-tab': {
    async check(k, _c, p) {
      // 网页那一格藏在别的标签后面时标签还在：连藏着的一起数
      const tabs = k.run.page.locator('aside.right.web .vt-tab')
      const n = await tabs.count()
      await p()
      await expect(web(k.run.page)).toBeVisible(T)
      await expect(tabs).toHaveCount(Math.max(n + 1, 1), T)
      // 竖排标签条：指着新开的那个弹出、出 ×（task-xk3cn）
      await tabs.last().hover()
      await tabs.last().getByRole('button', { name: '关闭标签页' }).click()
      await expect(tabs).toHaveCount(n, T)
    },
  },
}

/** 这条命令现在的键（界面里 window.cnKeys 交出来的；测试里改过键也认） */
export const keysNow = (page: Page, id: string): Promise<string[]> => page.evaluate((id) => (window as unknown as { cnKeys: { keysFor(id: string): string[] } }).cnKeys.keysFor(id), id)
