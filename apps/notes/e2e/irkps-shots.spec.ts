// 立即发送（task-irkps）交付页的截图：右栏 AI 380 宽，浅色薄荷、深色松针，窗口不上屏（CN_E2E=1），假 AI 一篇篇移收件箱里的笔记（同设计页原型的那段）。
// 每种主题拍七个状态，和原型 proto-a.html 的七个场景同名：run 干活时打字、menu 发送菜单、sent 刚插进去、seen 读到以后、queue 排着的一条、last 赶上最后一步、gemini 只能排队。
// 平时跳过：CN_SHOTS=<目录> npx playwright test e2e/irkps-shots.spec.ts
import { expect, type Page, test } from '@playwright/test'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { launch, openAi, type Running } from './app'

const SHOTS = process.env.CN_SHOTS
test.skip(!SHOTS, '截交付图才跑：CN_SHOTS=<目录>')
test.setTimeout(6 * 60_000)

const NOTES = ['线性代数 第3讲', 'GraphSAGE 论文', 'Attention 论文', '冰岛营地']
const files: Record<string, string> = {
  '课程/.gitkeep': '',
  '生活/.gitkeep': '',
  '阅读/.gitkeep': '',
  ...Object.fromEntries(NOTES.map((n) => [`收件箱/${n}.md`, `# ${n}\n`])),
}
const ASK = '整理收件箱：按主题把里面的笔记放进对应的文件夹'
const SAY = '论文那几篇放进「阅读」，别放「课程」'
const W = 6000
const read = (n: string) => ({ tool: 'note_read', args: { path: `收件箱/${n}.md` } })
const move = (n: string, to: string, unless?: string) => ({ tool: 'note_move', args: { moves: [{ path: `收件箱/${n}.md`, folder: to }] }, ...(unless ? { unless } : {}) })
const plan = (w: number) => [
  { say: '好，先看收件箱里有哪些笔记，再按主题一篇篇移到对应的文件夹。' },
  read(NOTES[0]!),
  move(NOTES[0]!, '课程'),
  read(NOTES[1]!),
  { wait: w },
  move(NOTES[1]!, '课程', '阅读'),
  move(NOTES[1]!, '阅读'),
  { wait: w },
  read(NOTES[2]!),
  move(NOTES[2]!, '阅读'),
  read(NOTES[3]!),
  move(NOTES[3]!, '生活'),
  { say: '整理完了：线性代数进了「课程」，两篇论文进了「阅读」，冰岛营地进了「生活」。' },
  { wait: w },
]

const chat = (page: Page) => page.getByRole('complementary', { name: 'AI 对话' })

/** 每个状态标哪几处（交付页并排图上同一个号对上原型的同一处）：号、选择器、这一行写什么 */
const MARKS: Record<string, [number, string, string][]> = {
  run: [[1, '[data-testid="ai-runbar"]', '问框顶上一行：↵ 立即发送　Tab 排队'], [2, '[data-testid="ai-sendgrp"]', '发送键：描边的停止 + 实心的立即发送，旁边 ⌄']],
  menu: [[1, '.ai-menu:has([data-testid="ai-send-menu"])', '发送菜单：立即发送 ↵ / 排队 Tab'], [2, '[data-testid="ai-sendgrp"]', '点 ⌄ 打开']],
  sent: [[1, '[data-testid="ai-mid"]', '插进回答的那句：描边泡 +「发送中」']],
  seen: [[1, '[data-testid="ai-mid"]', 'AI 读到以后：泡变实 +「第 N 步后」']],
  queue: [[1, '[data-testid="ai-queued"]', '排队条：排队中 · 立即发送 · 撤销'], [2, '[data-testid="ai-runbar"]', '问框顶上一行照样写两种发法']],
  last: [[1, '[data-testid="ai-mid"]', '最后一步时说的一句：这一轮接着答，写「第 N 步后」']],
  gemini: [[1, '[data-testid="ai-runbar"]', 'Gemini 仅支持排队，↵ 排队'], [2, '[data-testid="ai-sendgrp"]', '发送键只有排队，没有 ⌄']],
}

async function shot(run: Running, name: string) {
  await run.page.waitForTimeout(500)
  const b = (await chat(run.page).boundingBox())!
  const marks = MARKS[name.replace(/^(light|dark)-/, '')] ?? []
  const items = await run.page.evaluate(
    ([marks, ox, oy]) =>
      (marks as [number, string, string][]).flatMap(([n, sel, what]) => {
        const all = document.querySelectorAll(sel)
        const el = all[all.length - 1]
        if (!el) return []
        const r = el.getBoundingClientRect()
        return [{ n, box: [Math.round((r.x - (ox as number) - 4) * 2), Math.round((r.y - (oy as number) - 4) * 2), Math.round((r.width + 8) * 2), Math.round((r.height + 8) * 2)], color: 'green', what }]
      }),
    [marks, b.x, b.y] as const,
  )
  writeFileSync(join(SHOTS!, `${name}.boxes.json`), JSON.stringify({ size: [Math.round(b.width * 2), Math.round(b.height * 2)], items }, null, 1))
  const clip = { x: Math.round(b.x), y: Math.round(b.y), width: Math.round(b.width), height: Math.round(b.height) }
  const b64 = await run.app.evaluate(async ({ BrowserWindow }, c) => (await BrowserWindow.getAllWindows()[0]!.webContents.capturePage(c)).toPNG().toString('base64'), clip)
  writeFileSync(join(SHOTS!, `${name}.png`), Buffer.from(b64, 'base64'))
}

async function start(skin: string, gemini = false) {
  const dir = mkdtempSync(join(tmpdir(), 'cn-irkps-shots-'))
  const script = join(dir, 'script.json')
  writeFileSync(script, JSON.stringify([{ say: ASK, steps: plan(W) }]))
  const run = await launch(files, { CN_AI_FAKE: '1', CN_FAKE_SCRIPT: script, CN_FAKE_SAY_MS: '0' }, (v) => {
    const ud = join(v, '..', 'user-data')
    mkdirSync(ud, { recursive: true })
    writeFileSync(join(ud, 'settings.json'), JSON.stringify({ appearance: { followSystem: false, skin, frame: 'b' } }))
  })
  const { page, app } = run
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setContentSize(1440, 900))
  if (gemini) await page.evaluate(() => window.cn.aiSetChatPick({ engine: 'gemini' }))
  await openAi(page)
  // 右栏拖到 380 宽（同设计页原型）
  for (let i = 0; i < 3; i++) {
    const w = (await chat(page).boundingBox())!.width
    if (Math.abs(w - 380) < 1) break
    const sep = (await page.getByRole('separator', { name: '拖动调整右栏宽度' }).boundingBox())!
    await page.mouse.move(sep.x + sep.width / 2, sep.y + 300)
    await page.mouse.down()
    await page.mouse.move(sep.x + sep.width / 2 + (w - 380), sep.y + 300, { steps: 6 })
    await page.mouse.up()
  }
  expect(Math.round((await chat(page).boundingBox())!.width)).toBe(380)
  return run
}

const box = (page: Page) => chat(page).getByRole('textbox', { name: '问 AI' })
async function ask(page: Page) {
  await box(page).fill(ASK)
  await box(page).press('Enter')
  // 第三步（读 GraphSAGE）做完、歇着的时候：同原型「第 4 步在做」那一刻
  await expect(chat(page).getByTestId('ai-step')).toHaveCount(3, { timeout: 30_000 })
}

for (const [tone, skin] of [
  ['light', 'mint'],
  ['dark', 'pine'],
] as const) {
  test(`立即发送七个状态（${tone}）`, async () => {
    mkdirSync(SHOTS!, { recursive: true })
    let run = await start(skin)
    try {
      const { page } = run
      await ask(page)
      await box(page).fill(SAY)
      await shot(run, `${tone}-run`)
      await chat(page).getByRole('button', { name: '更多发送选项' }).click()
      await expect(page.getByTestId('ai-send-menu')).toBeVisible()
      // 菜单挂在 body 上、往上弹：截整个右栏（菜单在右栏里面）
      await shot(run, `${tone}-menu`)
      await page.keyboard.press('Escape')
      await box(page).focus()
      await box(page).press('Tab')
      await expect(chat(page).getByTestId('ai-queued')).toBeVisible()
      await shot(run, `${tone}-queue`)
      await chat(page).getByTestId('ai-queued-now').click()
      await expect(chat(page).getByTestId('ai-mid-cap')).toHaveText('发送中')
      await shot(run, `${tone}-sent`)
      await expect(chat(page).getByTestId('ai-mid-cap')).toHaveText('第 3 步后', { timeout: 30_000 })
      await expect(chat(page).getByTestId('ai-step')).toHaveCount(4, { timeout: 30_000 })
      await shot(run, `${tone}-seen`)
      // 最后一步：AI 已经写了总结时又说一句，这一轮接着答
      await expect(chat(page).getByTestId('ai-msg').last()).toContainText('整理完了', { timeout: 60_000 })
      await box(page).fill('另外，《周末菜单》放进「生活」')
      await box(page).press('Enter')
      await expect(chat(page).getByTestId('ai-mid-cap').last()).toHaveText(/第 \d+ 步后/, { timeout: 30_000 })
      await shot(run, `${tone}-last`)
    } finally {
      await run.close()
    }
    run = await start(skin, true)
    try {
      const { page } = run
      await ask(page)
      await box(page).fill(SAY)
      await shot(run, `${tone}-gemini`)
    } finally {
      await run.close()
    }
  })
}
