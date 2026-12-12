// 问框打 @ 没反应（task-rb36a，0.5.21 用户：「为啥这里@不了任何文件」）：读 PDF / HTML 那一格的输入框、旁支、视频问框以前没接 @，
// 只有右栏 AI 对话有。现在五种问框（右栏 AI、旁支、读 PDF / HTML、视频问框、AI 占满整个窗口）打 @ 都弹同一份笔记列表（宿主的 ChatHost.atItems），
// 能搜、↑↓ 选、↵ 插进一颗胶囊、esc 收起；中文输入法打的全角「＠」、紧挨着汉字的 @、组字中的 @ 也弹；点名的跟着这一问交给 AI。
// esc 收起候选时不停下在答的 AI（以前 AI 在改开着的笔记时 esc 先被「停下」和「字一下全显」接走，列表收不起来）；「还是不懂」接着问照常答完。
// 一律无头（CN_E2E=1）、假 AI（CN_AI_FAKE=1，CN_FAKE_TURN_LOG 记下每一轮交给引擎的话）、编的样本库。
import { expect, test, type Locator, type Page } from '@playwright/test'
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { Server } from 'node:http'
import { launch, leftView, openNote, rail, tabOn } from './app'
import { FAKE_VIDEO_ID, startFakeVideoSite } from './fixtures/fake-video'

const HTML = 'study/SVM 大白话讲解.html'
const files = {
  '甲篇.md': '# 甲篇\n\n甲的正文：间隔越宽越好。\n',
  '情绪识别调研.md': '# 情绪识别调研\n\n正文\n',
  '读书/情绪的发明.pdf': '%PDF-1.4\n%%EOF\n',
  [HTML]: '<!doctype html><html><head><meta charset="utf-8"><title>SVM 大白话讲解</title></head><body><h1>SVM 大白话讲解</h1><p>分数 +1 和 −1 这两个位置，就是马路的两条路边。</p></body></html>',
}

const chat = (page: Page) => page.getByRole('complementary', { name: 'AI 对话' })
const reading = (page: Page) => page.getByRole('complementary', { name: '边读边问 AI' })
const menuIn = (scope: Locator) => scope.getByRole('listbox', { name: '引用笔记' })
const turns = (log: string) => (existsSync(log) ? readFileSync(log, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l) as { said: string; prompt: string }) : [])

function logFile() {
  return join(mkdtempSync(join(tmpdir(), 'cn-at-')), 'turns.jsonl')
}

async function openHtml(page: Page) {
  await leftView(page, '文件')
  const tree = page.locator('aside.side').getByRole('tree')
  await tree.getByRole('treeitem').filter({ hasText: 'study' }).first().click()
  await tree.getByRole('treeitem').filter({ hasText: 'SVM 大白话讲解' }).first().click()
  await expect(tabOn(page)).toContainText('SVM 大白话讲解')
}

/** 打 @：列表弹出来（文档、PDF、HTML 都在，第一条亮着）；再打几个字筛；↓ 换一条、↵ 插进胶囊 */
async function pickByKeys(page: Page, scope: Locator, box: Locator) {
  await page.keyboard.type('@')
  const menu = menuIn(scope)
  await expect(menu).toBeVisible()
  const opts = menu.getByRole('option')
  await expect(opts.first()).toHaveAttribute('aria-selected', 'true')
  for (const n of ['甲篇', '情绪识别调研', '情绪的发明', 'SVM 大白话讲解']) await expect(menu).toContainText(n)
  // 列表整个在窗口里（不被那一格裁掉、不画到框外）
  const b = (await menu.boundingBox())!
  const vp = page.viewportSize() ?? (await page.evaluate(() => ({ width: innerWidth, height: innerHeight })))
  expect(b.y).toBeGreaterThanOrEqual(0)
  expect(b.x + b.width).toBeLessThanOrEqual(vp.width + 1)
  await page.keyboard.type('情')
  await expect(opts).toHaveCount(2)
  await page.keyboard.press('ArrowDown')
  await expect(opts.nth(1)).toHaveAttribute('aria-selected', 'true')
  await expect(opts.nth(1)).toContainText('情绪的发明')
  await page.keyboard.press('Enter')
  await expect(menu).toBeHidden()
  await expect(box).toHaveValue(/@情绪的发明 $/)
  await expect(scope.getByTestId('mention-in')).toHaveCount(1)
  await expect(scope.getByTestId('mention-in')).toHaveAttribute('data-tip', '读书/情绪的发明.pdf')
}

test('读 HTML 那一格（用户那一步）：打 @ 弹出笔记列表，能搜、↑↓ 选、↵ 插进胶囊、esc 收起；发出去那条里是胶囊，AI 收到点名的那篇', async () => {
  const log = logFile()
  const run = await launch(files, { CN_AI_FAKE: '1', CN_FAKE_TURN_LOG: log })
  const { page } = run
  try {
    await openHtml(page)
    await page.keyboard.press('Meta+j')
    const ra = reading(page)
    const box = ra.getByRole('textbox', { name: '问 AI' })
    await box.click()
    // 用户截图里开着的三颗：记笔记、旁支、全能模式
    for (const n of ['记笔记', '包括旁支', '全能模式']) {
      const sw = ra.getByRole('switch', { name: n })
      if ((await sw.getAttribute('aria-checked')) !== 'true') await sw.click()
    }
    await box.click()
    // esc 只收起列表，字留着；接着打字不再弹这一次的 @
    await page.keyboard.type('@')
    await expect(menuIn(ra)).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(menuIn(ra)).toBeHidden()
    await expect(box).toHaveValue('@')
    await expect(ra).toBeVisible()
    await page.keyboard.press('Backspace')

    await pickByKeys(page, ra, box)
    await page.keyboard.type('讲了什么')
    await page.keyboard.press('Enter')
    const asked = ra.locator('.um').last()
    await expect(asked.getByTestId('mention-chip')).toHaveText('情绪的发明')
    await expect.poll(() => turns(log).length, { timeout: 15_000 }).toBe(1)
    expect(turns(log)[0]!.prompt).toContain('用户 @ 点名的笔记：读书/情绪的发明.pdf')
    // 发出去以后输入框清空，开头再打 @ 照样弹（以前 esc 收过一次、发出去清空以后开头的 @ 不再弹）
    await expect(box).toHaveValue('')
    await page.keyboard.type('@')
    await expect(menuIn(ra)).toBeVisible()
    await page.keyboard.press('Backspace')

    // 用户那一轮：回答下面点「还是不懂」接着问，照常答完，不是「已停止」
    const answers = ra.getByTestId('reading-msg')
    await expect(answers.last().getByRole('button', { name: '还是不懂' })).toBeVisible({ timeout: 15_000 })
    await answers.last().getByRole('button', { name: '还是不懂' }).click()
    await expect(ra.locator('.um').last()).toContainText('还是不懂')
    await expect(answers).toHaveCount(2)
    await expect(answers.last().getByRole('button', { name: '还是不懂' })).toBeVisible({ timeout: 15_000 })
    await expect(answers.last()).not.toContainText('已停止')
    await expect(answers.last().locator('.txt')).not.toBeEmpty()
    await expect.poll(() => turns(log).length, { timeout: 15_000 }).toBe(2)
  } finally {
    await run.close()
  }
})

test('右栏 AI：紧挨着汉字的 @、中文输入法的全角「＠」、组字中的 @ 都弹；AI 占满整个窗口时也弹、列表在框里', async () => {
  const run = await launch(files, { CN_AI_FAKE: '1' })
  const { page } = run
  try {
    await openNote(page, '甲篇')
    await page.keyboard.press('Meta+j')
    const ai = chat(page)
    const box = ai.getByRole('textbox', { name: '问 AI' })
    await box.click()
    // 中文输入法不打空格：「看看@」
    await page.keyboard.insertText('看看')
    await page.keyboard.type('@')
    await expect(menuIn(ai)).toBeVisible()
    await page.keyboard.type('甲')
    await page.keyboard.press('Enter')
    await expect(box).toHaveValue('看看@甲篇 ')
    await expect(ai.getByTestId('mention-in')).toHaveCount(1)
    await box.fill('')

    // 拼音输入法：组字中出现全角「＠」（compositionstart、还没上屏）就弹，上屏以后照样在；选上以后字里是半角「@标题」
    const cdp = await page.context().newCDPSession(page)
    await cdp.send('Input.imeSetComposition', { text: '＠', selectionStart: 1, selectionEnd: 1 })
    await expect(menuIn(ai)).toBeVisible()
    await expect(menuIn(ai)).toContainText('Tab 或 ↵ 选中')
    await cdp.send('Input.insertText', { text: '＠' })
    await expect(menuIn(ai)).toContainText('↑↓ 选择')
    await cdp.send('Input.imeSetComposition', { text: 'qing', selectionStart: 4, selectionEnd: 4 })
    await cdp.send('Input.insertText', { text: '情绪' })
    await expect(menuIn(ai).getByRole('option')).toHaveCount(2)
    await page.keyboard.press('Tab')
    await expect(box).toHaveValue('@情绪识别调研 ')
    await box.fill('')

    // AI 占满整个窗口（⌃⌘\）：打 @ 照样弹，列表在 AI 那一格里、整个看得见；esc 只收列表，不退出占满
    await page.keyboard.press('Control+Meta+Backslash')
    await expect(page.getByTestId('max-hint')).toContainText('AI')
    await box.click()
    await pickByKeys(page, ai, box)
    await page.keyboard.type('@')
    await expect(menuIn(ai)).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(menuIn(ai)).toBeHidden()
    await expect(page.getByTestId('max-hint')).toBeVisible()
  } finally {
    await run.close()
  }
})

async function selectText(page: Page, scope: Locator, from: string, to: string) {
  const pts = await scope.evaluate(
    (root, [a, b]) => {
      const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
      let s: [Node, number] | null = null
      let e: [Node, number] | null = null
      while (w.nextNode()) {
        const n = w.currentNode as Text
        if (!s && n.data.includes(a!)) s = [n, n.data.indexOf(a!)]
        if (s && n.data.includes(b!, s[0] === n ? s[1] : 0)) {
          e = [n, n.data.indexOf(b!, s[0] === n ? s[1] : 0) + b!.length]
          break
        }
      }
      const r = document.createRange()
      r.setStart(s![0], s![1])
      r.setEnd(e![0], e![1])
      const rs = r.getClientRects()
      const f = rs[0]!
      const l = rs[rs.length - 1]!
      return [f.left + 1, f.top + f.height / 2, l.right - 1, l.top + l.height / 2]
    },
    [from, to],
  )
  await page.mouse.move(pts[0]!, pts[1]!)
  await page.mouse.down()
  await page.mouse.move(pts[2]!, pts[3]!, { steps: 6 })
  await page.mouse.up()
}

test('旁支（右栏 AI 和读 HTML 两处）：打 @ 弹同一份列表，↵ 插进胶囊；发出去那条里是胶囊，AI 收到点名的那篇', async () => {
  const log = logFile()
  const run = await launch(files, { CN_AI_FAKE: '1', CN_FAKE_TURN_LOG: log })
  const { page } = run
  try {
    // 右栏 AI 的旁支
    await openNote(page, '甲篇')
    await page.keyboard.press('Meta+j')
    const ai = chat(page)
    const box = ai.getByRole('textbox', { name: '问 AI' })
    await box.fill('讲讲间隔')
    await box.press('Enter')
    const answer = ai.getByTestId('ai-msg').last().locator('.txt')
    await expect(answer).not.toBeEmpty({ timeout: 15_000 })
    await expect(ai.getByTestId('ai-msg').last().getByTestId('ai-ans-acts')).toBeVisible({ timeout: 15_000 })
    const said = (await answer.innerText()).trim()
    await selectText(page, answer, said.slice(0, 2), said.slice(4, 6))
    await page.getByRole('toolbar', { name: '选中内容' }).getByRole('button', { name: '询问 AI' }).click()
    const side = ai.getByRole('region', { name: '旁支' })
    const sbox = side.getByRole('textbox', { name: '问 AI' })
    await expect(sbox).toBeFocused()
    await pickByKeys(page, side, sbox)
    await page.keyboard.type('和这句有关吗')
    await page.keyboard.press('Enter')
    await expect(side.getByTestId('mention-chip')).toHaveText('情绪的发明', { timeout: 15_000 })
    await expect.poll(() => turns(log).some((t) => t.prompt.includes('这是一条旁支') || t.said.includes('和这句有关吗')), { timeout: 15_000 }).toBe(true)
    const sideTurn = turns(log).find((t) => t.prompt.includes('和这句有关吗'))!
    expect(sideTurn.prompt).toContain('用户 @ 点名的笔记：读书/情绪的发明.pdf')

    // 读 HTML 那一格的旁支（右栏还是刚才那段对话：⌥⌘J 切到这一篇的 AI）
    await openHtml(page)
    await page.keyboard.press('Alt+Meta+j')
    const ra = reading(page)
    const rbox = ra.getByRole('textbox', { name: '问 AI' })
    await rbox.click()
    await rbox.fill('讲讲这一屏')
    await rbox.press('Enter')
    const ranswer = ra.getByTestId('reading-msg').last().locator('.txt')
    await expect(ra.getByTestId('reading-msg').last().getByRole('button', { name: '还是不懂' })).toBeVisible({ timeout: 15_000 })
    const rsaid = (await ranswer.innerText()).trim()
    await selectText(page, ranswer, rsaid.slice(0, 2), rsaid.slice(4, 6))
    await page.getByRole('toolbar', { name: '选中内容' }).getByRole('button', { name: '询问 AI' }).click()
    const rside = ra.getByRole('region', { name: '旁支' })
    const rsbox = rside.getByRole('textbox', { name: '问 AI' })
    await expect(rsbox).toBeFocused()
    await pickByKeys(page, rside, rsbox)
    await page.keyboard.type('也看看这篇')
    await page.keyboard.press('Enter')
    await expect(rside.getByTestId('mention-chip')).toHaveText('情绪的发明', { timeout: 15_000 })
    await expect.poll(() => turns(log).some((t) => t.prompt.includes('也看看这篇')), { timeout: 15_000 }).toBe(true)
    expect(turns(log).find((t) => t.prompt.includes('也看看这篇'))!.prompt).toContain('用户 @ 点名的笔记：读书/情绪的发明.pdf')
  } finally {
    await run.close()
  }
})

test('AI 在改开着的这篇时打 @ 再按 esc：只收起列表，这一轮接着答（以前 esc 先被「停下」接走，显示「已停止」）；列表收起以后 esc 照旧是停下', async () => {
  const gate = join(mkdtempSync(join(tmpdir(), 'cn-hold-')), '放行')
  const run = await launch(files, { CN_AI_FAKE: '1', CN_FAKE_HOLD: gate })
  const { page } = run
  try {
    await openNote(page, '甲篇')
    await page.keyboard.press('Meta+j')
    const ai = chat(page)
    const omni = ai.getByRole('switch', { name: '全能模式' })
    if ((await omni.getAttribute('aria-checked')) !== 'true') await omni.click()
    const box = ai.getByRole('textbox', { name: '问 AI' })
    await box.fill('自己写文件「甲篇.md」「# 甲篇\n\n甲的正文：间隔越宽越好。\n\nAI 加的一句。\n」')
    await box.press('Enter')
    // 写完开着的这篇、还在答（放行开关关着）：这一格亮着「AI 正在编辑此笔记 · 停止 esc」
    await expect(page.getByTestId('ai-acting').first()).toBeVisible({ timeout: 15_000 })
    await expect(ai.getByRole('button', { name: '停止' })).toBeVisible()
    await box.click()
    await page.keyboard.type('@')
    await expect(menuIn(ai)).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(menuIn(ai)).toBeHidden()
    await page.waitForTimeout(800)
    // 还在答，没被停下
    await expect(ai.getByRole('button', { name: '停止' })).toBeVisible()
    await expect(ai.getByTestId('ai-msg').last()).not.toContainText('已停止')
    // 没有列表时 esc 照旧是停下（AI 在改看得见的笔记时）
    await page.keyboard.press('Escape')
    await expect(ai.getByTestId('ai-msg').last()).toContainText('已停止', { timeout: 15_000 })
  } finally {
    writeFileSync(gate, '')
    await run.close()
  }
})

let server: Server
let base: string
test.describe('视频问框', () => {
  test.beforeAll(async () => {
    ;({ server, base } = await startFakeVideoSite())
  })
  test.afterAll(() => server.close())

  test('视频问框：打 @ 弹同一份笔记列表，↵ 插进胶囊；esc 只收列表，问框还开着', async () => {
    test.setTimeout(120_000)
    const run = await launch(files, { CN_AI_FAKE: '1', CN_AI_FAKE_DELAY_MS: '150', CN_VIDEO_TEST_ORIGIN: base })
    const { page } = run
    try {
      const web = page.getByRole('complementary', { name: '网页' })
      await rail(page).getByRole('button', { name: '网页', exact: true }).click()
      const addr = web.getByRole('textbox', { name: '网址' })
      await addr.fill(`${base}/watch?v=${FAKE_VIDEO_ID}`)
      await addr.press('Enter')
      await expect(web.getByRole('region', { name: '视频条' })).toBeVisible({ timeout: 15_000 })
      const guest = (code: string) => page.evaluate((c) => (document.querySelector('.right.web webview.on') as unknown as { executeJavaScript(c: string): Promise<unknown> }).executeJavaScript(c), code)
      await page.waitForTimeout(400)
      await page.keyboard.press('Alt+KeyD')
      await expect.poll(() => guest(`!!document.getElementById('cn-video-host').shadowRoot.querySelector('.box')`)).toBe(true)
      const wv = (await web.locator('webview.on').boundingBox())!
      await page.mouse.move(wv.x + 40, wv.y + 30)
      await page.mouse.down()
      await page.mouse.move(wv.x + 200, wv.y + 120, { steps: 6 })
      await page.mouse.up()
      const card = web.getByRole('dialog', { name: '问 AI' })
      await expect(card).toBeVisible()
      const input = card.getByRole('textbox', { name: '想问什么' })
      await expect(input).toBeFocused()
      await page.keyboard.type('这里和')
      await pickByKeys(page, card, input)
      await expect(input).toHaveValue('这里和@情绪的发明 ')
      // esc：只收列表，问框还开着
      await page.keyboard.type('@')
      await expect(menuIn(card)).toBeVisible()
      await page.keyboard.press('Escape')
      await expect(menuIn(card)).toBeHidden()
      await expect(card).toBeVisible()
      // 退格一下删掉打的 @，再一下整颗删掉胶囊
      await page.keyboard.press('Backspace')
      await page.keyboard.press('Backspace')
      await expect(input).toHaveValue('这里和')
      await expect(card.getByTestId('mention-in')).toHaveCount(0)
    } finally {
      await run.close()
    }
  })
})
