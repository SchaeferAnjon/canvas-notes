// 按键打开一个小框（「/」AI 写一段、⌘O 打开框）、关掉看大图：焦点换好之前打的字（task-652ph）。
// 修之前：小框要下一帧（机器忙时好几帧）才拿到焦点，这中间打的字落进正文；拼音输入法第一下在正文里起组字，留下半截拼音；
// 关掉看大图后第一个字落到别处，「xyz」变成「yz…x」。现在按键那一下先由 focus-hold.ts 的接字框接着，换好以后按顺序补进新地方。
// 机器忙用 CDP 的 Emulation.setCPUThrottlingRate 把界面降速，每次都撞得上，不靠运气。
import { expect, test, type CDPSession, type Page } from '@playwright/test'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { editorText, launch, openNote, pane, tabOn, waitSaved, type Running } from './app'
import { solidPng } from './fixtures/png'
import { shotTone, shotWindow } from './shots'

/** 降速倍数：CN_FOCUS_SLOW 可改（默认 6 倍，修之前每次都挂） */
const SLOW = Number(process.env.CN_FOCUS_SLOW ?? 6)

const read = (run: Running, rel: string) => readFileSync(join(run.vault, rel), 'utf8')
const line = (page: Page, text: string) => pane(page).locator('.cm-line', { hasText: text })

async function slow(page: Page): Promise<CDPSession> {
  const cdp = await page.context().newCDPSession(page)
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: SLOW })
  return cdp
}
const fast = (cdp: CDPSession) => cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 })

/** 交付截图（只在给了 CN_SHOTS 时截）：打完字等界面停下再截，修前修后（CN_SHOT_TAG=before / after）各一张 */
async function shot(run: Running, name: string) {
  if (!process.env.CN_SHOTS) return
  await run.page.waitForTimeout(800)
  await shotWindow(run, `${name}-${process.env.CN_SHOT_TAG ?? 'now'}`)
}

/**
 * 手快：一串键连着按，不等前一下处理完（Playwright 的 keyboard.type 每一下都等界面回话，界面再慢也赶不上画下一帧）。
 * 英文字母、回车照真按键发（keyDown 带字、keyUp），中文照输入法上屏发（insertText）；CDP 按发出的先后送到界面
 */
function burst(cdp: CDPSession, keys: string[]): Promise<unknown> {
  const sent: Promise<unknown>[] = []
  for (const k of keys) {
    if (k === 'Enter') {
      sent.push(cdp.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', text: '\r', windowsVirtualKeyCode: 13, nativeVirtualKeyCode: 13 }))
      sent.push(cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, nativeVirtualKeyCode: 13 }))
    } else if (k === 'Escape') {
      sent.push(cdp.send('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27, nativeVirtualKeyCode: 27 }))
      sent.push(cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27, nativeVirtualKeyCode: 27 }))
    } else if (/^[a-z]$/.test(k)) {
      const code = 'Key' + k.toUpperCase()
      const vk = k.toUpperCase().charCodeAt(0)
      sent.push(cdp.send('Input.dispatchKeyEvent', { type: 'keyDown', key: k, code, text: k, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk }))
      sent.push(cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', key: k, code, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk }))
    } else sent.push(cdp.send('Input.insertText', { text: k }))
  }
  return Promise.all(sent)
}
/** ⌘（shift：⇧⌘）加一个字母，同真按键 */
function meta(cdp: CDPSession, k: string, shift = false): Promise<unknown> {
  const code = 'Key' + k.toUpperCase()
  const vk = k.toUpperCase().charCodeAt(0)
  const modifiers = shift ? 12 : 4
  const key = shift ? k.toUpperCase() : k
  return Promise.all([
    cdp.send('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: 'Meta', code: 'MetaLeft', modifiers: 4, windowsVirtualKeyCode: 91 }),
    cdp.send('Input.dispatchKeyEvent', { type: 'rawKeyDown', key, code, modifiers, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk }),
    cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', key, code, modifiers, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk }),
    cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Meta', code: 'MetaLeft', windowsVirtualKeyCode: 91 }),
  ])
}

const DOC = '# 一篇\n\n第一段。\n'

/** 在「第一段」后面新起一段，打「/AI 写一段」回车（回车后不等） */
async function slashAi(page: Page) {
  await line(page, '第一段').click()
  await page.keyboard.press('End')
  await page.keyboard.press('Enter')
  await page.keyboard.type('/')
  await expect(page.locator('.slash-menu')).toBeVisible()
  await page.keyboard.type('AI 写一段')
  await expect(page.locator('.slash-menu [role="option"][aria-selected="true"]')).toContainText('AI 写一段')
}

test('「/」AI 写一段：回车后马上打字（机器忙），字全进问的小框，正文不多一个字', async () => {
  const run = await launch({ '一篇.md': DOC }, { CN_AI_FAKE: '1' })
  const { page } = run
  try {
    await shotTone(page)
    await openNote(page, '一篇')
    await slashAi(page)
    const cdp = await slow(page)
    await burst(cdp, ['Enter', ...'接着写一句'])
    await shot(run, 'fb-slash-ai')
    const box = page.getByRole('textbox', { name: '让 AI 写什么' })
    await expect(box).toHaveValue('接着写一句')
    await expect(box).toBeFocused()
    await fast(cdp)
    const text = await editorText(page)
    expect(text).not.toMatch(/[接着句]/)
    expect(text).not.toContain('/AI')
    expect(text.startsWith('# 一篇\n\n第一段。\n')).toBe(true)
  } finally {
    await run.close()
  }
})

test('「/」AI 写一段：回车后马上用拼音输入法打字（机器忙），组字在问的小框里起，组完的字在小框里，正文没有半截拼音', async () => {
  const run = await launch({ '一篇.md': DOC }, { CN_AI_FAKE: '1' })
  const { page } = run
  try {
    await shotTone(page)
    await openNote(page, '一篇')
    await slashAi(page)
    const cdp = await slow(page)
    // 回车后马上起组字（同真输入法：keyCode 229 的按键、组字一点点变长，选字上屏），连着发不等
    const sent: Promise<unknown>[] = [burst(cdp, ['Enter'])]
    for (const t of ['j', 'ji', 'jie', 'jiez', 'jiezhe']) {
      sent.push(cdp.send('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: 'Process', code: 'KeyJ', windowsVirtualKeyCode: 229, nativeVirtualKeyCode: 229 }))
      sent.push(cdp.send('Input.imeSetComposition', { text: t, selectionStart: t.length, selectionEnd: t.length }))
    }
    await Promise.all(sent)
    // 选字上屏之前小框已经出来了（用户看着候选字选）
    await expect(page.getByRole('textbox', { name: '让 AI 写什么' })).toBeVisible()
    await cdp.send('Input.insertText', { text: '接着' })
    await shot(run, 'fb-slash-ime')
    const box = page.getByRole('textbox', { name: '让 AI 写什么' })
    await expect(box).toHaveValue('接着')
    await expect(box).toBeFocused()
    // 上屏以后接着拼一个：照常进小框
    await cdp.send('Input.imeSetComposition', { text: 'xie', selectionStart: 3, selectionEnd: 3 })
    await cdp.send('Input.insertText', { text: '写' })
    await expect(box).toHaveValue('接着写')
    await fast(cdp)
    const text = await editorText(page)
    expect(text).not.toMatch(/[a-z]{2}|[接着写]/)
    expect(text.startsWith('# 一篇\n\n第一段。\n')).toBe(true)
  } finally {
    await run.close()
  }
})

test('看大图按 Esc 关掉后马上打字（机器忙）：整串字顺序不乱，落在图下面新起的一段', async () => {
  const IMG = '# 一图\n\n上一段。\n\n![图一](附件/c.png)\n\n下一段。\n'
  const run = await launch({ '一图.md': IMG, '附件/c.png': solidPng(160, 90, [90, 140, 200]) })
  const { page } = run
  try {
    await shotTone(page)
    await openNote(page, '一图')
    const img = pane(page).locator('.cm-image img')
    await expect(img).toBeVisible()
    await img.click()
    const big = page.getByRole('dialog', { name: '查看大图' })
    await expect(big).toBeVisible()
    const cdp = await slow(page)
    await burst(cdp, ['Escape', 'x', 'y', 'z', ...'点图后打字'])
    await shot(run, 'fb-big-image')
    await expect(big).toHaveCount(0)
    await fast(cdp)
    await waitSaved(page)
    await expect.poll(() => read(run, '一图.md')).toBe(IMG.replace('\n\n下一段', '\n\nxyz点图后打字\n\n下一段'))
  } finally {
    await run.close()
  }
})

/**
 * 菜单栏那一项（⌘O「转到文件」、⌘K「搜索」）：主进程发 app:key 过来（main/index.ts 的 cmd），界面在下一轮才画出打开框。
 * 机器忙：界面收到这一条时主线程正忙 400 毫秒（测试挂的监听排在软件自己的后面，软件已经叫了开框），这中间打的键排着队，
 * 忙完先处理键（浏览器先处理输入）、再画打开框。每次都撞得上
 */
async function fromMenu(run: Running, id: 'goto' | 'search') {
  await run.page.evaluate(() => {
    window.cn.onAppKey(() => {
      // 说一声「收到了、开始忙」（控制台消息忙的时候也发得出去），测试听到再打字：键一定排在这一条后面
      console.log('cn-menu-seen')
      const t = performance.now()
      while (performance.now() - t < 400);
    })
  })
  const seen = run.page.waitForEvent('console', (m) => m.text() === 'cn-menu-seen')
  await run.app.evaluate(({ BrowserWindow }, k) => BrowserWindow.getAllWindows()[0]!.webContents.send('app:key', `cmd:${k}`), id)
  await seen
}

const inbox = (run: Running) => (existsSync(join(run.vault, '收件箱')) ? readdirSync(join(run.vault, '收件箱')).sort() : [])

for (const key of ['o', 'k'] as const) {
  const box = key === 'o' ? { dialog: '快速打开', input: '快速打开文件' } : { dialog: '搜索和命令', input: '搜索笔记、输入网址或命令' }

  test(`⌘N 后马上 ⌘${key.toUpperCase()}，马上打字回车（机器忙）：字全进打开框，开的是打的那篇，新笔记一个字没改`, async () => {
    const NOTE = '# 随手记\n\n一段字。\n'
    const run = await launch({ '随手记.md': NOTE })
    const { page, vault } = run
    try {
      const cdp = await slow(page)
      await page.keyboard.press('Meta+n')
      await Promise.all([meta(cdp, key), burst(cdp, [...'随手记'])])
      await expect(page.getByRole('textbox', { name: box.input })).toHaveValue('随手记')
      await page.keyboard.press('Enter')
      await expect(page.getByRole('dialog', { name: box.dialog })).toHaveCount(0)
      await expect(tabOn(page)).toHaveAttribute('data-path', '随手记.md')
      await fast(cdp)
      await expect.poll(() => inbox(run)).toEqual(['未命名.md'])
      await page.waitForTimeout(1500)
      expect(inbox(run)).toEqual(['未命名.md'])
      expect(readFileSync(join(vault, '收件箱/未命名.md'), 'utf8')).toBe('# 未命名\n\n')
      expect(readFileSync(join(vault, '随手记.md'), 'utf8')).toBe(NOTE)
    } finally {
      await run.close()
    }
  })

  test(`正文里按 ⌘${key.toUpperCase()} 马上打字回车（机器忙）：字全进打开框，正文不多一个字`, async () => {
    const NOTE = '# 随手记\n\n一段字。\n'
    const run = await launch({ '随手记.md': NOTE, '另一篇.md': '# 另一篇\n\n别的字。\n' })
    const { page, vault } = run
    try {
      await openNote(page, '随手记')
      await line(page, '一段字').click()
      await page.keyboard.press('End')
      const cdp = await slow(page)
      await Promise.all([meta(cdp, key), burst(cdp, [...'另一篇'])])
      await expect(page.getByRole('textbox', { name: box.input })).toHaveValue('另一篇')
      await page.keyboard.press('Enter')
      await expect(tabOn(page)).toHaveAttribute('data-path', '另一篇.md')
      await fast(cdp)
      await page.waitForTimeout(1200)
      expect(readFileSync(join(vault, '随手记.md'), 'utf8')).toBe(NOTE)
    } finally {
      await run.close()
    }
  })
}

for (const [id, box] of [
  ['goto', { dialog: '快速打开', input: '快速打开文件' }],
  ['search', { dialog: '搜索和命令', input: '搜索笔记、输入网址或命令' }],
] as const) {
  test(`⌘N 后马上从菜单栏开${box.dialog}（主进程发来），马上打字回车（机器忙）：字全进打开框，新笔记一个字没改`, async () => {
    const NOTE = '# 随手记\n\n一段字。\n'
    const run = await launch({ '随手记.md': NOTE })
    const { page, vault } = run
    try {
      const cdp = await slow(page)
      await page.keyboard.press('Meta+n')
      await fromMenu(run, id)
      await burst(cdp, [...'随手记'])
      await expect(page.getByRole('textbox', { name: box.input })).toHaveValue('随手记')
      await page.keyboard.press('Enter')
      await expect(page.getByRole('dialog', { name: box.dialog })).toHaveCount(0)
      await expect(tabOn(page)).toHaveAttribute('data-path', '随手记.md')
      await fast(cdp)
      await expect.poll(() => inbox(run)).toEqual(['未命名.md'])
      await page.waitForTimeout(1500)
      expect(readFileSync(join(vault, '收件箱/未命名.md'), 'utf8')).toBe('# 未命名\n\n')
      expect(readFileSync(join(vault, '随手记.md'), 'utf8')).toBe(NOTE)
    } finally {
      await run.close()
    }
  })

  test(`正文里从菜单栏开${box.dialog}（主进程发来），马上打字（机器忙）：字全进打开框，正文不多一个字`, async () => {
    const NOTE = '# 随手记\n\n一段字。\n'
    const run = await launch({ '随手记.md': NOTE })
    const { page, vault } = run
    try {
      await shotTone(page)
      await openNote(page, '随手记')
      await line(page, '一段字').click()
      await page.keyboard.press('End')
      const cdp = await slow(page)
      await fromMenu(run, id)
      await burst(cdp, [...'另一篇'])
      if (id === 'goto') await shot(run, 'fb-menu-goto')
      await expect(page.getByRole('textbox', { name: box.input })).toHaveValue('另一篇')
      await expect(page.getByRole('textbox', { name: box.input })).toBeFocused()
      await fast(cdp)
      await page.waitForTimeout(1200)
      expect(await editorText(page)).toBe(NOTE)
      expect(readFileSync(join(vault, '随手记.md'), 'utf8')).toBe(NOTE)
    } finally {
      await run.close()
    }
  })
}

test('正文里按 ⇧⌘A 开标签列表（弹层量好位置下一帧才拿焦点），马上打字回车（机器忙）：字进列表的搜索框、回车切到那一篇，正文不多一个字', async () => {
  const NOTE = '# 一篇\n\n第一段。\n'
  const run = await launch({ '一篇.md': NOTE, '另一篇.md': '# 另一篇\n\n别的字。\n' })
  const { page, vault } = run
  try {
    await openNote(page, '另一篇')
    await openNote(page, '一篇')
    await line(page, '第一段').click()
    await page.keyboard.press('End')
    const cdp = await slow(page)
    await Promise.all([meta(cdp, 'a', true), burst(cdp, [...'另一篇'])])
    const find = page.getByRole('textbox', { name: '搜索标签页' })
    await expect(find).toHaveValue('另一篇')
    await expect(find).toBeFocused()
    await page.keyboard.press('Enter')
    await expect(tabOn(page)).toHaveAttribute('data-path', '另一篇.md')
    await fast(cdp)
    await page.waitForTimeout(1200)
    expect(readFileSync(join(vault, '一篇.md'), 'utf8')).toBe(NOTE)
  } finally {
    await run.close()
  }
})
