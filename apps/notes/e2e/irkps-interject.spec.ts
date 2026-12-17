/**
 * task-irkps：AI 干活时发的话下一步就送进去（用户选方向 A：回车立即发送、Tab 排队）。照用户的路真点一遍：
 * - AI 一篇篇移 5 篇笔记时插一句「停，第 3 篇别挪」：马上进对话（发送中），AI 做完手上这一步就读到（第 1 步后），第 3 篇没挪，重开照样写着；
 * - Tab 排队：排队条「排队中：…」，这一问做完才发；排着的那条点「立即发送」插进去；
 * - 停止：还没读到的那句和排着的退回问框；
 * - Gemini 只能排队：问框顶上「Gemini 仅支持排队」，发送键没有 ⌄，排队条没有「立即发送」；
 * - 读 PDF、旁支各插一次；视频框一块问（一次答完、没有步骤）只能排队，答完接着问。
 * 一律无头（CN_E2E=1）、假 AI（CN_AI_FAKE=1，按 CN_FAKE_SCRIPT 走真的 MCP 工具，假引擎每一步之前取收件箱）、临时库、临时设置目录。
 * 交付图：CN_SHOTS=<目录> 时每个状态拍一张（右栏 380 宽）
 */
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import type { Server } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, type Locator, type Page, test } from '@playwright/test'
import { launch, openAi, openNote, pane, rail, tabOn, sendButton } from './app'
import { LECTURE } from './fixtures/pdf'
import { FAKE_VIDEO_ID, startFakeVideoSite } from './fixtures/fake-video'

const PDF = '课程/线代/第3讲.pdf'
const W = Number(process.env.IRKPS_WAIT_MS ?? 2500)
const files: Record<string, string | Uint8Array> = {
  [PDF]: LECTURE,
  '整理/.gitkeep': '',
  '复习.md': '# 复习\n\n先看线代。\n',
  ...Object.fromEntries([1, 2, 3, 4, 5].map((n) => [`收件箱/第${n}篇.md`, `# 第${n}篇\n`])),
}
const MOVE = (n: number) => ({ tool: 'note_move', args: { moves: [{ path: `收件箱/第${n}篇.md`, folder: '整理' }] }, ...(n === 3 ? { unless: '第 3 篇' } : {}) })
/** 慢慢做的一问：读一篇（一步）、歇一会儿、再说完 */
const SLOW = [{ say: '好，我先看看。' }, { tool: 'note_read', args: { path: '复习.md' } }, { wait: W * 2 }, { say: '看完了。' }]

function script(): string {
  const f = join(mkdtempSync(join(tmpdir(), 'cn-irkps-')), 'script.json')
  writeFileSync(
    f,
    JSON.stringify([
      { say: '把收件箱 5 篇挪进整理', steps: [{ say: '好，一篇篇移。' }, { wait: 300 }, MOVE(1), { wait: W }, MOVE(2), { wait: W }, MOVE(3), { wait: W }, MOVE(4), { wait: W }, MOVE(5), { say: '整理完了。' }] },
      { say: '慢慢看一下复习', steps: SLOW },
      { say: '下一句', steps: [{ say: '收到下一句。' }] },
      { say: '讲讲线代', steps: [{ say: '列就是基向量转到哪里去，矩阵乘向量就是把列按系数加起来。' }] },
      { say: '旁支慢慢查', steps: SLOW },
      { say: '这一页慢慢讲', steps: SLOW },
      { say: '讲解里慢慢查', steps: [{ say: '好，我先看看。' }, { tool: 'note_read', args: { path: '复习.md' } }, { wait: W }, { say: '再想一想。' }, { wait: W * 2 }, { say: '看完了。' }] },
    ]),
  )
  return f
}

/** 设置目录里存下的对话中立即发送的那几句 */
function savedMids(userData: string): { text: string; after: number; seen?: boolean }[] {
  const dir = join(userData, 'ai', 'chats')
  if (!existsSync(dir)) return []
  const out: { text: string; after: number; seen?: boolean }[] = []
  const walk = (d: string) => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      if (e.isDirectory()) walk(join(d, e.name))
      else if (e.name.endsWith('.json')) {
        const j = JSON.parse(readFileSync(join(d, e.name), 'utf8')) as { msgs?: { mids?: { text: string; after: number; seen?: boolean }[] }[] }
        for (const m of j.msgs ?? []) for (const x of m.mids ?? []) out.push({ text: x.text, after: x.after, ...(x.seen ? { seen: true } : {}) })
      }
    }
  }
  walk(dir)
  return out
}

const chat = (page: Page) => page.getByRole('complementary', { name: 'AI 对话' })
const shots = process.env.CN_SHOTS
async function shot(page: Page, name: string, el?: Locator) {
  if (!shots) return
  await page.waitForTimeout(250)
  if (el) await el.screenshot({ path: join(shots, `${process.env.IRKPS_SKIN === 'pine' ? 'dark' : 'light'}-${name}.png`) })
  else await page.screenshot({ path: join(shots, `${name}.png`) })
}

/** 交付图换主题：IRKPS_SKIN=pine 深色（不给跟软件默认） */
const skin = (v: string) => {
  if (!process.env.IRKPS_SKIN) return
  const ud = join(v, '..', 'user-data')
  mkdirSync(ud, { recursive: true })
  writeFileSync(join(ud, 'settings.json'), JSON.stringify({ appearance: { followSystem: false, skin: process.env.IRKPS_SKIN, frame: 'b' } }))
}

async function start(env: Record<string, string> = {}) {
  const run = await launch(files, { CN_AI_FAKE: '1', CN_FAKE_SCRIPT: script(), CN_FAKE_SAY_MS: '0', ...env }, skin)
  await run.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setSize(1440, 900))
  return run
}

/** 问一句，回这条回答（不等答完） */
async function ask(page: Page, text: string): Promise<Locator> {
  const n = await chat(page).getByTestId('ai-msg').count()
  const box = chat(page).getByRole('textbox', { name: '问 AI' })
  await box.fill(text)
  await box.press('Enter')
  await expect(chat(page).getByTestId('ai-msg')).toHaveCount(n + 1, { timeout: 20_000 })
  return chat(page).getByTestId('ai-msg').nth(n)
}
const done = (page: Page) => expect(sendButton(chat(page))).toBeVisible({ timeout: 60_000 })

test('挪 5 篇时插一句「停，第 3 篇别挪」：马上进对话（发送中），AI 做完这一步就读到（第 1 步后），第 3 篇没挪；跟着对话存下来', async () => {
  test.setTimeout(240_000)
  const run = await start()
  const { page, vault } = run
  try {
    await openAi(page)
    const msg = await ask(page, '把收件箱 5 篇挪进整理')
    await expect(msg.getByTestId('ai-step').first()).toHaveClass(/\bok\b/, { timeout: 30_000 })
    const box = chat(page).getByRole('textbox', { name: '问 AI' })
    // AI 在干活：问框顶上一行写两种发法；有字时发送键是停止 + 立即发送（带 ⌄）
    await expect(chat(page).getByTestId('ai-runbar')).toHaveText('↵立即发送Tab排队')
    await box.fill('停，第 3 篇别挪')
    await expect(chat(page).getByTestId('ai-sendgrp')).toBeVisible()
    await expect(chat(page).getByRole('button', { name: '更多发送选项' })).toBeVisible()
    await shot(page, 'run-typed', chat(page))
    await box.press('Enter')
    const mid = msg.getByTestId('ai-mid')
    await expect(mid).toHaveText(/停，第 3 篇别挪/)
    await expect(box).toHaveValue('')
    // 读到以后：泡变实、「第 1 步后」（第 1 篇做完、第 2 篇开始之前读到）
    await expect(mid.getByTestId('ai-mid-cap')).toHaveText('第 1 步后', { timeout: 30_000 })
    await expect(mid).not.toHaveClass(/pending/)
    await shot(page, 'run-seen', chat(page))
    await done(page)
    // 第 3 篇没挪，别的四篇挪了；AI 回了一句收到
    expect(existsSync(join(vault, '收件箱/第3篇.md'))).toBe(true)
    for (const n of [1, 2, 4, 5]) expect(existsSync(join(vault, `整理/第${n}篇.md`)), `第${n}篇`).toBe(true)
    await expect(msg).toContainText('好，收到：停，第 3 篇别挪')
    await expect(msg.getByTestId('ai-step')).toHaveCount(4)
    // 插进去的那句在第 1 步那一行后面
    const order = await msg.locator('[data-testid="ai-step"], [data-testid="ai-mid"]').evaluateAll((els) => els.map((e) => e.getAttribute('data-testid')))
    expect(order).toEqual(['ai-step', 'ai-mid', 'ai-step', 'ai-step', 'ai-step'])
    // 跟着对话存下来（设置目录 ai/chats 里这段对话的文件）：重开照样写着「第 1 步后」
    await expect.poll(() => savedMids(run.userData), { timeout: 10_000 }).toEqual([{ text: '停，第 3 篇别挪', after: 1, seen: true }])
  } finally {
    await run.close()
  }
})

test('Tab 排队：排队条「排队中」，这一问做完才发；排着的那条点「立即发送」插进去；⌄ 菜单两行', async () => {
  test.setTimeout(240_000)
  const run = await start()
  const { page } = run
  try {
    await openAi(page)
    const first = await ask(page, '慢慢看一下复习')
    await expect(first.getByTestId('ai-step').first()).toHaveClass(/\bok\b/, { timeout: 30_000 })
    const box = chat(page).getByRole('textbox', { name: '问 AI' })
    // ⌄ 菜单：立即发送 ↵ / 排队 Tab
    await box.fill('下一句')
    await chat(page).getByRole('button', { name: '更多发送选项' }).click()
    await expect(page.getByTestId('ai-send-menu').getByRole('menuitem')).toHaveText(['立即发送↵', '排队Tab'])
    await shot(page, 'run-menu', chat(page))
    await page.keyboard.press('Escape')
    await box.focus()
    await box.press('Tab')
    await expect(chat(page).getByTestId('ai-queued')).toHaveText(/排队中：下一句/)
    await expect(first.getByTestId('ai-mid')).toHaveCount(0)
    await expect(chat(page).getByTestId('ai-queued-now')).toHaveText('立即发送')
    await shot(page, 'run-queue', chat(page))
    await done(page)
    // 这一问做完，排着的那句当下一问发出去（普通的一问，不是插话）
    await expect(chat(page).locator('.um-wrap:not(.mid) .um').last()).toHaveText('下一句', { timeout: 30_000 })
    await expect(chat(page).getByTestId('ai-msg').last()).toContainText('收到下一句。', { timeout: 30_000 })
    await expect(chat(page).getByTestId('ai-queued')).toHaveCount(0)

    // 排着的那条点「立即发送」：插进正在答的这一问
    const second = await ask(page, '慢慢看一下复习')
    await expect(second.getByTestId('ai-step').first()).toHaveClass(/\bok\b/, { timeout: 30_000 })
    await box.fill('看第二段')
    await box.press('Tab')
    await chat(page).getByTestId('ai-queued-now').click()
    await expect(chat(page).getByTestId('ai-queued')).toHaveCount(0)
    await expect(second.getByTestId('ai-mid')).toHaveText(/看第二段/)
    await shot(page, 'run-sent', chat(page))
    await done(page)
    await expect(second.getByTestId('ai-mid-cap')).toHaveText('第 1 步后')
    await expect(second).toContainText('好，收到：看第二段')
  } finally {
    await run.close()
  }
})

test('停止：还没读到的那句和排着的几句都不发，字退回问框', async () => {
  test.setTimeout(180_000)
  const run = await start()
  const { page } = run
  try {
    await openAi(page)
    const msg = await ask(page, '慢慢看一下复习')
    await expect(msg.getByTestId('ai-step').first()).toHaveClass(/\bok\b/, { timeout: 30_000 })
    const box = chat(page).getByRole('textbox', { name: '问 AI' })
    await box.fill('插一句')
    await box.press('Enter')
    await expect(msg.getByTestId('ai-mid-cap')).toHaveText('发送中')
    await box.fill('排一句')
    await box.press('Tab')
    await expect(chat(page).getByTestId('ai-queued')).toHaveCount(1)
    await chat(page).getByRole('button', { name: '停止' }).first().click()
    await expect(box).toHaveValue('插一句\n\n排一句')
    await expect(msg.getByTestId('ai-mid')).toHaveCount(0)
    await expect(chat(page).getByTestId('ai-queued')).toHaveCount(0)
    await done(page)
    // 停下以后不会自己再发出去
    await page.waitForTimeout(1500)
    await expect(chat(page).getByTestId('ai-msg')).toHaveCount(1)
  } finally {
    await run.close()
  }
})

test('Gemini 只能排队：问框顶上「Gemini 仅支持排队」「↵ 排队」，发送键没有 ⌄，回车是排队，排队条没有「立即发送」', async () => {
  test.setTimeout(180_000)
  const run = await start()
  const { page } = run
  try {
    await page.evaluate(() => window.cn.aiSetChatPick({ engine: 'gemini' }))
    await openAi(page)
    const msg = await ask(page, '慢慢看一下复习')
    await expect(msg.getByTestId('ai-step').first()).toHaveClass(/\bok\b/, { timeout: 30_000 })
    const bar = chat(page).getByTestId('ai-runbar')
    await expect(bar.getByTestId('ai-runbar-only')).toHaveText('Gemini 仅支持排队')
    await expect(bar).toContainText('↵排队')
    const box = chat(page).getByRole('textbox', { name: '问 AI' })
    await box.fill('下一句')
    await expect(chat(page).getByRole('button', { name: '更多发送选项' })).toHaveCount(0)
    await expect(chat(page).getByTestId('ai-queue-btn')).toBeVisible()
    await shot(page, 'run-gemini', chat(page))
    await box.press('Enter')
    await expect(chat(page).getByTestId('ai-queued')).toHaveText(/排队中：下一句/)
    await expect(chat(page).getByTestId('ai-queued-now')).toHaveCount(0)
    await expect(msg.getByTestId('ai-mid')).toHaveCount(0)
    await done(page)
    await expect(chat(page).getByTestId('ai-msg').last()).toContainText('收到下一句。', { timeout: 30_000 })
  } finally {
    await run.close()
  }
})

const readAi = (page: Page) => page.getByRole('complementary', { name: '边读边问 AI' })

test('读 PDF：AI 在做的时候回车立即发送，插在第 1 步后面', async () => {
  test.setTimeout(180_000)
  const run = await start()
  const { page } = run
  try {
    await page.keyboard.press('Meta+k')
    await page.getByRole('textbox', { name: '搜索笔记、输入网址或命令' }).fill('第3讲')
    await page.locator('.pal-row', { hasText: '第3讲.pdf' }).first().click()
    await expect(tabOn(page)).toHaveText('第3讲.pdf')
    if (!(await readAi(page).isVisible())) await rail(page).getByRole('button', { name: '打开 AI' }).click()
    const ai = readAi(page)
    const box = ai.getByRole('textbox', { name: '问 AI' })
    await box.fill('这一页慢慢讲')
    await box.press('Enter')
    const msg = ai.getByTestId('reading-msg').last()
    await expect(msg.getByTestId('ai-step').first()).toHaveClass(/\bok\b/, { timeout: 30_000 })
    await expect(ai.getByTestId('ai-runbar')).toHaveText('↵立即发送Tab排队')
    await box.fill('讲慢一点')
    await box.press('Enter')
    await expect(msg.getByTestId('ai-mid')).toHaveText(/讲慢一点/)
    await expect(msg.getByTestId('ai-mid-cap')).toHaveText('第 1 步后', { timeout: 30_000 })
    await expect(msg).toContainText('好，收到：讲慢一点', { timeout: 30_000 })
    await expect(ai.getByTestId('reading-ans-acts').last()).toBeVisible({ timeout: 30_000 })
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
  await page.mouse.move(pts[2]!, pts[3]!, { steps: 8 })
  await page.mouse.up()
}

test('旁支：旁支在做的时候回车立即发送，插在第 1 步后面；Tab 排在这条旁支后面', async () => {
  test.setTimeout(180_000)
  const run = await start()
  const { page } = run
  try {
    await openAi(page)
    const msg = await ask(page, '讲讲线代')
    await done(page)
    await selectText(page, msg.locator('.txt'), '列就是', '转到')
    await page.getByRole('toolbar', { name: '选中内容' }).getByRole('button', { name: '询问 AI' }).click()
    await page.keyboard.insertText('旁支慢慢查')
    await page.keyboard.press('Enter')
    const side = chat(page).getByRole('region', { name: '旁支' })
    await expect(side.getByTestId('side-msg')).toHaveCount(1, { timeout: 20_000 })
    const sm = side.getByTestId('side-msg').first()
    await expect(sm.getByTestId('ai-step').first()).toHaveClass(/\bok\b/, { timeout: 30_000 })
    const sin = side.locator('textarea[placeholder="继续提问…"]')
    await expect(side.getByTestId('ai-runbar')).toHaveText('↵立即发送Tab排队')
    await sin.fill('只看第一列')
    await sin.press('Enter')
    await expect(sm.getByTestId('ai-mid')).toHaveText(/只看第一列/)
    await sin.fill('下一句')
    await sin.press('Tab')
    await expect(side.getByTestId('side-queued')).toHaveText(/排队中：下一句/)
    await shot(page, 'side-run', side)
    await expect(sm.getByTestId('ai-mid-cap')).toHaveText('第 1 步后', { timeout: 30_000 })
    await expect(sm).toContainText('好，收到：只看第一列', { timeout: 30_000 })
    // 旁支答完，排着的那句接着在旁支里问
    await expect(side.locator('.sq').last()).toHaveText('下一句', { timeout: 30_000 })
    await expect(side.getByTestId('side-msg').last()).toContainText('收到下一句。', { timeout: 30_000 })
  } finally {
    await run.close()
  }
})

let server: Server
let base: string
test.describe('视频框一块问', () => {
  test.beforeAll(async () => {
    ;({ server, base } = await startFakeVideoSite())
  })
  test.afterAll(() => server.close())

  test('一次答完、没有步骤：在答时只能排队（顶上「↵ 排队」），这一问答完接着问排着的那句；停止时退回输入框', async () => {
    test.setTimeout(180_000)
    const NOTE = '看视频的笔记.md'
    const run = await launch({ [NOTE]: '# 看视频的笔记\n\n我先写的一句。\n' }, { CN_AI_FAKE: '1', CN_AI_FAKE_DELAY_MS: '60', CN_AI_FAKE_ASK_MS: '4000', CN_VIDEO_TEST_ORIGIN: base })
    const { page } = run
    const web = page.getByRole('complementary', { name: '网页' })
    const guest = (code: string): Promise<unknown> => page.evaluate((c) => (document.querySelector('.right.web webview.on') as unknown as { executeJavaScript(c: string): Promise<unknown> }).executeJavaScript(c), code)
    try {
      await run.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setSize(1440, 900))
      await openNote(page, '看视频的笔记')
      await pane(page).getByText('我先写的一句。').click()
      await rail(page).getByRole('button', { name: '网页', exact: true }).click()
      const addr = web.getByRole('textbox', { name: '网址' })
      await addr.fill(`${base}/watch?v=${FAKE_VIDEO_ID}`)
      await addr.press('Enter')
      await expect(web.getByRole('region', { name: '视频条' })).toBeVisible({ timeout: 15_000 })
      await guest(`(() => { const v = document.querySelector('video'); v.currentTime = 6; v.pause(); return true })()`)
      await page.waitForTimeout(400)
      await pane(page).getByText('我先写的一句。').click()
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
      await input.press('Enter')
      // 这篇还没和视频配对、「记笔记」开着：第一问发出去以前一定先问记到哪（小菜单，出来时焦点在它身上）。等它出来再选。
      // 选完软件还要写配对、再把焦点交给视频；下面马上往输入框里打字，焦点不许被抢走（v48ke-queue-lost.spec.ts 专门卡这一下）
      await expect(page.getByTestId('clip-ask')).toBeVisible()
      await page.getByTestId('clip-ask').getByRole('menuitem', { name: /保存到当前笔记/ }).click()
      await expect(page.getByTestId('clip-ask')).toBeHidden()
      await expect(card.getByTestId('ak-wait')).toBeVisible({ timeout: 15_000 })
      await expect(card.getByTestId('ai-runbar')).toHaveText('↵排队')
      await input.fill('再讲讲第二个向量')
      await input.press('Enter')
      await expect(card.getByTestId('ak-queued')).toHaveText(/排队中：再讲讲第二个向量/)
      await expect(card.getByTestId('ak-queued-now')).toHaveCount(0)
      await shot(page, 'video-queue', card)
      // 第一问答完，排着的那句接着问
      await expect(card.locator('.ak-q').last()).toHaveText('再讲讲第二个向量', { timeout: 30_000 })
      await expect(card.getByTestId('ak-queued')).toHaveCount(0)
      // 在答时又排一句，按停止：退回输入框
      await input.fill('第三问')
      await input.press('Enter')
      await expect(card.getByTestId('ak-queued')).toHaveCount(1)
      await card.getByRole('button', { name: /停止/ }).click()
      // 排着一句时停下：问框留着，排着的那句退回输入框
      await expect(input).toHaveValue('第三问')
      await expect(card.getByTestId('ak-queued')).toHaveCount(0)
    } finally {
      await run.close()
    }
  })
})

// ---------------------------------------------------------------- 第二轮：带引用的那句、笔记里展开的旁支（task-irkps 第二轮）

test('带引用的那句也能立即发送：回答里选一句 ⇧⌘L 引用进问框，打字回车，插进正在答的这一问，泡里带着引用，AI 读到的话里有引用的原文', async () => {
  test.setTimeout(180_000)
  const run = await start()
  const { page } = run
  try {
    await openAi(page)
    const first = await ask(page, '讲讲线代')
    await done(page)
    const msg = await ask(page, '慢慢看一下复习')
    await expect(msg.getByTestId('ai-step').first()).toHaveClass(/\bok\b/, { timeout: 30_000 })
    await selectText(page, first.locator('.txt'), '列就是', '转到')
    await page.keyboard.press('Shift+Meta+KeyL')
    const box = chat(page).getByRole('textbox', { name: '问 AI' })
    await expect(chat(page).getByTestId('ai-input').locator('.shelf, [data-testid="ai-shelf"]').first()).toBeVisible()
    await box.focus()
    await page.keyboard.insertText('这句也看看')
    // 引用是字：照样是立即发送（顶上一行、实心那颗）
    await expect(chat(page).getByTestId('ai-steer-btn')).toBeVisible()
    await shot(page, 'quote-typed', chat(page))
    await box.press('Enter')
    const mid = msg.getByTestId('ai-mid')
    await expect(mid).toContainText('这句也看看')
    await expect(mid).toContainText('列就是基向量转到')
    await expect(mid.getByTestId('ai-mid-cap')).toHaveText('第 1 步后', { timeout: 30_000 })
    await shot(page, 'quote-seen', chat(page))
    // AI 读到的话里带着引用的原文（「我引用的材料」那几行）
    await expect(msg).toContainText('列就是基向量转到', { timeout: 30_000 })
    await expect(msg.locator('.txt')).toContainText('我引用的材料', { timeout: 30_000 })
    await done(page)
  } finally {
    await run.close()
  }
})

const DOC = '课程/第5讲 注意力机制.md'
const DOC_TEXT = [
  '# 第5讲 注意力机制',
  '',
  '> [!ai] AI 讲解 · Claude Code · Opus 5.5',
  '> 这一帧在讲缩放点积注意力：先拿 Q 和每个 K 做点积，得到「该看谁」的分数。分数要先除以 √d，再过 softmax 变成权重。',
  '>',
  '> 最后用这些权重把 V 加起来，就是这个位置的输出。',
  '',
].join('\n')

test('笔记里展开的旁支：在答时回车立即发送（第 1 步后），Tab 排在这条旁支后面，答完接着问', async () => {
  test.setTimeout(180_000)
  const run = await launch({ ...files, [DOC]: DOC_TEXT }, { CN_AI_FAKE: '1', CN_FAKE_SCRIPT: script(), CN_FAKE_SAY_MS: '0' }, skin)
  const { page, vault } = run
  try {
    await run.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setSize(1440, 900))
    await openNote(page, '第5讲 注意力机制')
    const doc = pane(page)
    await selectText(page, doc.locator('.cm-content'), '最后用这些', '的输出。')
    await page.getByRole('toolbar', { name: '选中内容' }).getByRole('button', { name: '询问 AI' }).click()
    await expect.poll(() => page.evaluate(() => !!document.activeElement?.closest('.side-inl[role="region"]'))).toBe(true)
    await page.keyboard.insertText('讲解里慢慢查')
    await page.keyboard.press('Enter')
    const side = doc.getByRole('region', { name: '旁支' })
    const sm = side.getByTestId('side-msg').first()
    await expect(side.getByTestId('ai-runbar')).toHaveText('↵立即发送Tab排队', { timeout: 20_000 })
    const sin = side.locator('textarea')
    // 第 1 步做完（这里步骤行不画，读到时照做了几步写）再插
    await page.waitForTimeout(1500)
    await sin.fill('只看 V')
    await sin.press('Enter')
    await expect(sm.getByTestId('ai-mid')).toHaveText(/只看 V/)
    await sin.fill('下一句')
    await sin.press('Tab')
    await expect(side.getByTestId('side-queued')).toHaveText(/排队中：下一句/)
    await expect(sm.getByTestId('ai-mid-cap')).toHaveText('第 1 步后', { timeout: 30_000 })
    await shot(page, 'doc-side-run', side)
    // 答完写进这篇；排着的那句接着在这条旁支里问，也写进去
    await expect.poll(() => readFileSync(join(vault, DOC), 'utf8'), { timeout: 60_000 }).toContain('收到下一句。')
    const md = readFileSync(join(vault, DOC), 'utf8')
    expect(md).toContain('好，收到：只看 V')
    expect(md.indexOf('讲解里慢慢查')).toBeLessThan(md.indexOf('下一句'))
  } finally {
    await run.close()
  }
})
