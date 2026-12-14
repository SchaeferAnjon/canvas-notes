// 读 PDF 也带「讲解的写法」「出图」（task-9pkxa，2026-12-12 用户定：读 PDF 主要在学课程，最要分步讲解和出图）：像用户一样点一遍。
// 一律无头（CN_E2E=1）、编的样本库加一份编的 PDF、临时设置目录、假 AI（CN_AI_FAKE=1）；假 AI 每一轮真收到的系统提示记在 CN_FAKE_TURN_LOG，
// 照原样吐的回答写在 CN_FAKE_SCRIPT。
// 交付图（AI 对话和读 PDF 同一张图并排）：CN_SHOTS=<目录> npx playwright test e2e/9pkxa-pdf-prompts.spec.ts
import { expect, type Locator, type Page, test } from '@playwright/test'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { launch, openAi, openNote, rail, type Running, tabOn, sendButton } from './app'
import { LECTURE } from './fixtures/pdf'

test.setTimeout(180_000)

const PDF = '课程/线代/第3讲.pdf'
const NOTE = '课程/线代/第3讲 笔记.md'
const files = {
  '随手记.md': '# 随手记\n\n一段字。\n',
  '课程/线代/线性映射.md': '# 线性映射\n\n旋转是线性映射。\n',
  [PDF]: LECTURE,
}

/** 旋转把两个基向量转到哪（第 3 页 Example 3.4 Rotation）：只用 --cn-* 颜色、字 12、中文图名 */
const ROT_SVG = [
  '<svg viewBox="0 0 320 190" xmlns="http://www.w3.org/2000/svg" font-size="12">',
  '  <title>旋转把基向量转到哪</title>',
  '  <line x1="20" y1="150" x2="300" y2="150" style="stroke:var(--cn-line)"/>',
  '  <line x1="110" y1="20" x2="110" y2="180" style="stroke:var(--cn-line)"/>',
  '  <line x1="110" y1="150" x2="210" y2="150" style="stroke:var(--cn-text-2);stroke-width:2"/>',
  '  <line x1="110" y1="150" x2="110" y2="50" style="stroke:var(--cn-text-2);stroke-width:2"/>',
  '  <line x1="110" y1="150" x2="196.6" y2="100" style="stroke:var(--cn-c1);stroke-width:2.5"/>',
  '  <line x1="110" y1="150" x2="23.4" y2="100" style="stroke:var(--cn-c2);stroke-width:2.5"/>',
  '  <circle cx="196.6" cy="100" r="4" style="fill:var(--cn-c1)"/><circle cx="23.4" cy="100" r="4" style="fill:var(--cn-c2)"/>',
  '  <path d="M145 150 A35 35 0 0 0 140.3 132.5" style="fill:none;stroke:var(--cn-acc);stroke-width:1.5"/>',
  '  <text x="150" y="138" style="fill:var(--cn-acc)">θ</text>',
  '  <text x="214" y="154" style="fill:var(--cn-text-2)">e1</text>',
  '  <text x="116" y="48" style="fill:var(--cn-text-2)">e2</text>',
  '  <text x="204" y="98" style="fill:var(--cn-c1)">R 的第 1 列</text>',
  '  <text x="20" y="90" style="fill:var(--cn-c2)">R 的第 2 列</text>',
  '</svg>',
].join('\n')

const ROT_ANSWER = [
  '**第一步：看两个基向量去了哪**',
  '',
  '下图画的是逆时针转 θ 角时，e1、e2 各自转到的位置：',
  '',
  '```svg',
  ROT_SVG,
  '```',
  '',
  '**R 的第 1 列就是转过去的 e1，第 2 列就是转过去的 e2**，对照 [第 3 页](#page=3)。',
].join('\n')

const ASK_FIG = '画一下旋转把基向量转到哪'

type Turn = { said: string; prompt: string; system: string; args: string[] }
const turns = (log: string): Turn[] => (existsSync(log) ? readFileSync(log, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l) as Turn) : [])
const lastTurn = (log: string) => turns(log).at(-1)!

const dlg = (page: Page) => page.getByRole('dialog', { name: '设置' })
const toast = (page: Page) => page.getByTestId('settings-toast')
const ai = (page: Page) => page.getByRole('complementary', { name: '边读边问 AI' })
const msgs = (page: Page) => ai(page).getByTestId('reading-msg')
const chat = (page: Page) => page.getByRole('complementary', { name: 'AI 对话' })

function setup(): { dir: string; log: string; script: string } {
  const dir = mkdtempSync(join(tmpdir(), 'cn-9pkxa-pdf-'))
  const script = join(dir, 'script.json')
  writeFileSync(script, JSON.stringify([{ say: ASK_FIG, steps: [{ say: ROT_ANSWER }] }]))
  return { dir, log: join(dir, 'turns.jsonl'), script }
}

async function openPersonal(page: Page) {
  if (!(await dlg(page).isVisible())) await page.keyboard.press('Meta+,')
  await dlg(page).getByRole('navigation', { name: '设置分页' }).getByRole('button', { name: '个性化', exact: true }).click()
  await expect(dlg(page).getByTestId('personal-page')).toBeVisible()
}

async function openPdf(page: Page) {
  await page.keyboard.press('Meta+k')
  await page.getByRole('textbox', { name: '搜索笔记、输入网址或命令' }).fill('第3讲')
  await page.locator('.pal-row', { hasText: '第3讲.pdf' }).first().click()
  await expect(tabOn(page)).toHaveText('第3讲.pdf')
  if (!(await ai(page).isVisible())) await rail(page).getByRole('button', { name: '打开 AI' }).click()
  await expect(ai(page)).toBeVisible()
}

/** 在读 PDF 的右栏问一句，等答完（回答下面那排出来），回这条回答 */
async function askPdf(page: Page, text: string): Promise<Locator> {
  const n = await msgs(page).count()
  const input = ai(page).getByRole('textbox', { name: '问 AI' })
  await input.fill(text)
  await input.press('Enter')
  await expect(msgs(page)).toHaveCount(n + 1, { timeout: 30_000 })
  const msg = msgs(page).nth(n)
  await expect(msg.getByTestId('reading-ans-acts')).toBeVisible({ timeout: 30_000 })
  return msg
}

test('读 PDF 提问：AI 收到讲解的写法和出图，回答头不数这两段内置的（task-5qtcl）；个性化里「用于」写上读 PDF、组名旁写着默认每次附带；关掉出图后读 PDF 收不到；改过讲解的写法后回答头「指令 1」带「已修改」', async () => {
  const t = setup()
  const run = await launch(files, { CN_AI_FAKE: '1', CN_FAKE_TURN_LOG: t.log, CN_FAKE_SAY_MS: '0' })
  const { page } = run
  try {
    // 个性化页：两段的「用于」那一排写着读 PDF
    await openPersonal(page)
    const d = dlg(page)
    await expect(d.getByTestId('pz-prompt').filter({ hasText: '讲解的写法' })).toContainText('AI 对话 · 读 PDF')
    await expect(d.getByTestId('pz-prompt').filter({ hasText: '出图' })).toContainText('AI 对话 · 读 PDF')
    // 内置提示词那一组：组名旁写着默认每次都带（回答头不列，带了哪些在这里看）
    await expect(d.getByTestId('pz-prompts-note')).toHaveText('默认开启，每次发给 AI 时附带；可查看、修改、关闭')
    // 点进详情，上面那排也是这两样
    await d.getByTestId('pz-prompt').filter({ hasText: '出图' }).click()
    await expect(d.getByTestId('pz-prompt-page')).toContainText('读 PDF')
    await d.getByTestId('pz-back').click()
    await page.keyboard.press('Escape')
    await expect(dlg(page)).toBeHidden()

    await openPdf(page)
    const msg = await askPdf(page, '这一页讲什么')
    const turn = lastTurn(t.log)
    expect(turn.system).toContain('【讲解的写法】')
    expect(turn.system).toContain('【出图】')
    expect(turn.system).toContain('你在 Canvas Notes 里陪一个人读 PDF 课件')
    // 骨架在前，两段空一行接在最后
    expect(turn.system.indexOf('【讲解的写法】')).toBeGreaterThan(turn.system.indexOf('你在 Canvas Notes 里陪一个人读 PDF 课件'))
    expect(turn.system).toMatch(/\n\n【讲解的写法】[\s\S]*\n\n【出图】[\s\S]*$/)
    // 回答头：没写自定义指令、没有文件夹指令、没有记忆，这两段是内置的：只有谁答的，没有「指令」那颗按钮
    await expect(msg.getByTestId('ai-used')).toHaveCount(0)

    // 个性化里在列表上关掉「出图」
    await openPersonal(page)
    await dlg(page).getByTestId('pz-prompt').filter({ hasText: '出图' }).getByRole('switch').click()
    await expect(toast(page)).toContainText('已关闭「出图」')
    await page.keyboard.press('Escape')
    await expect(dlg(page)).toBeHidden()
    const n = turns(t.log).length
    const msg2 = await askPdf(page, '再讲一遍')
    expect(turns(t.log).length).toBe(n + 1)
    expect(lastTurn(t.log).system).not.toContain('【出图】')
    expect(lastTurn(t.log).system).toContain('【讲解的写法】')
    await expect(msg2.getByTestId('ai-used')).toHaveCount(0)

    // 改一处讲解的写法：回答头「指令 1」，点开只有「讲解的写法 · 已修改」
    await openPersonal(page)
    await dlg(page).getByTestId('pz-prompt').filter({ hasText: '讲解的写法' }).click()
    const box = dlg(page).getByRole('textbox', { name: '讲解的写法' })
    await box.fill((await box.inputValue()).replace('先用一个日常的比方', '先用一个打篮球的比方'))
    await dlg(page).getByTestId('pz-prompt-page').locator('h2').click()
    await expect(toast(page)).toContainText('已保存 · 「讲解的写法」下一问起生效')
    await page.keyboard.press('Escape')
    await expect(dlg(page)).toBeHidden()
    const msg3 = await askPdf(page, '换个讲法')
    expect(lastTurn(t.log).system).toContain('先用一个打篮球的比方')
    await expect(msg3.getByTestId('ai-used')).toHaveText('指令 1', { timeout: 20_000 })
    await msg3.getByTestId('ai-used').click()
    await expect(msg3.getByTestId('ai-used-row').locator('b')).toHaveText(['讲解的写法已修改'])
    await expect(msg3.getByTestId('ai-used-pop')).not.toContainText('出图')
  } finally {
    await run.close()
    rmSync(t.dir, { recursive: true, force: true })
  }
})

test('读 PDF 的回答里出图：假 AI 回一段 svg，右栏就地画成图（代码不露）；记进配对笔记的是一行嵌入，图存成库里的 .html', async () => {
  const t = setup()
  const run = await launch(files, { CN_AI_FAKE: '1', CN_FAKE_TURN_LOG: t.log, CN_FAKE_SCRIPT: t.script, CN_FAKE_SAY_MS: '0' })
  const { page, vault } = run
  try {
    await openPdf(page)
    const msg = await askPdf(page, ASK_FIG)
    const fig = msg.getByTestId('ai-fig')
    await expect(fig).toHaveCount(1)
    await expect(fig).toHaveAttribute('data-lang', 'svg')
    await expect(fig).toHaveAttribute('data-title', '旋转把基向量转到哪')
    await expect(msg.locator('.md-code')).toHaveCount(0)
    await expect(msg).not.toContainText('<svg')
    // 小框里真画出来了：同 AI 对话那套沙箱小框，主题颜色送进去
    const el = fig.getByTestId('ai-fig-frame')
    await expect(el).toHaveAttribute('sandbox', 'allow-scripts')
    const h = await el.elementHandle()
    let fr: Awaited<ReturnType<NonNullable<typeof h>['contentFrame']>> = null
    await expect.poll(async () => !!(fr = await h!.contentFrame()) && (await fr.url()).startsWith('cn-file://'), { timeout: 10_000 }).toBe(true)
    await fr!.waitForLoadState()
    await expect(fr!.locator('svg')).toBeVisible()
    await expect(fr!.locator('text').filter({ hasText: 'R 的第 1 列' })).toBeVisible()
    expect(await fr!.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--cn-c1').trim())).toMatch(/^#|rgb/)
    // 图在右栏里的宽：不超出回答那一栏
    const mb = (await msg.boundingBox())!
    const fb = (await el.boundingBox())!
    expect(fb.width).toBeGreaterThan(200)
    expect(fb.x + fb.width).toBeLessThanOrEqual(mb.x + mb.width + 1)
    // 头上那条：保存到库这几颗按钮同 AI 对话
    await fig.hover({ position: { x: 120, y: 12 } })
    await expect(fig.getByRole('button', { name: '保存到库' })).toBeVisible()
    await expect(fig.getByRole('button', { name: '查看代码' })).toBeVisible()

    // 读 PDF 默认记笔记：记进配对笔记的是一行嵌入，不是 svg 代码；图存在笔记旁边
    await expect(msg.getByTestId('ai-noted')).toBeVisible({ timeout: 20_000 })
    await expect.poll(() => (existsSync(join(vault, NOTE)) ? readFileSync(join(vault, NOTE), 'utf8') : '')).toContain('![可视化 · 旋转把基向量转到哪](旋转把基向量转到哪.html)')
    const note = readFileSync(join(vault, NOTE), 'utf8')
    expect(note).not.toContain('```svg')
    expect(note).not.toContain('<svg')
    expect(note).toContain('R 的第 1 列就是转过去的 e1')
    expect(readdirSync(join(vault, '课程/线代'))).toContain('旋转把基向量转到哪.html')
    expect(readFileSync(join(vault, '课程/线代/旋转把基向量转到哪.html'), 'utf8')).toContain('R 的第 1 列')

    // 交付图：读 PDF 右栏和 AI 对话同一张图（同窗口大小、同主题）
    if (process.env.CN_SHOTS) await shots(run, t.script)
  } finally {
    await run.close()
    rmSync(t.dir, { recursive: true, force: true })
  }
})

/** 截右栏那一块（读 PDF 的 AI、AI 对话各自那一栏） */
async function colShot(run: Running, col: Locator, file: string) {
  const b = (await col.boundingBox())!
  await run.page.waitForTimeout(600)
  const b64 = await run.app.evaluate(async ({ BrowserWindow }, c) => (await BrowserWindow.getAllWindows()[0]!.webContents.capturePage(c)).toPNG().toString('base64'), { x: Math.round(b.x), y: Math.round(b.y), width: Math.round(b.width), height: Math.round(b.height) })
  writeFileSync(join(process.env.CN_SHOTS!, file), Buffer.from(b64, 'base64'))
}

/** 浅色薄荷、深色松林各一组：读 PDF 右栏（整窗一张、右栏一张）、AI 对话右栏（同一段回答，另开一个软件，库里只开那篇笔记） */
async function shots(_first: Running, script: string) {
  mkdirSync(process.env.CN_SHOTS!, { recursive: true })
  const start = (skin: string) =>
    launch(files, { CN_AI_FAKE: '1', CN_FAKE_SCRIPT: script, CN_FAKE_SAY_MS: '0' }, (v) => {
      const ud = join(v, '..', 'user-data')
      mkdirSync(ud, { recursive: true })
      writeFileSync(join(ud, 'settings.json'), JSON.stringify({ appearance: { followSystem: false, skin, frame: 'b' } }))
    })
  const size = (run: Running) => run.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setContentSize(1440, 900))
  for (const [tone, skin] of [
    ['light', 'mint'],
    ['dark', 'pine'],
  ] as const) {
    const run = await start(skin)
    try {
      const { page, app } = run
      await size(run)
      await page.waitForTimeout(300)
      // 个性化里内置提示词那一组：两段的「用于」写着「AI 对话 · 读 PDF」
      await openPersonal(page)
      await dlg(page).getByTestId('pz-prompt').first().scrollIntoViewIfNeeded()
      await colShot(run, dlg(page), `个性化-用于-${tone}.png`)
      await page.keyboard.press('Escape')
      await expect(dlg(page)).toBeHidden()
      await openPdf(page)
      const msg = await askPdf(page, ASK_FIG)
      await expect(msg.getByTestId('ai-noted')).toContainText('已记进', { timeout: 20_000 })
      await msg.getByTestId('ai-fig').scrollIntoViewIfNeeded()
      await colShot(run, ai(page), `读PDF-出图-${tone}.png`)
      const b64 = await app.evaluate(async ({ BrowserWindow }) => (await BrowserWindow.getAllWindows()[0]!.webContents.capturePage()).toPNG().toString('base64'))
      writeFileSync(join(process.env.CN_SHOTS!, `读PDF-出图整窗-${tone}.png`), Buffer.from(b64, 'base64'))
    } finally {
      await run.close()
    }
    // 同一段回答在 AI 对话里（对照：两处是同一套出图）
    const run2 = await start(skin)
    try {
      const { page } = run2
      await size(run2)
      await page.waitForTimeout(300)
      await openNote(page, '线性映射')
      await openAi(page)
      const box = chat(page).getByRole('textbox', { name: '问 AI' })
      await box.fill(ASK_FIG)
      await box.press('Enter')
      await expect(chat(page).getByTestId('ai-msg').last().getByTestId('ai-fig')).toBeVisible({ timeout: 30_000 })
      await expect(sendButton(chat(page))).toBeVisible({ timeout: 30_000 })
      await chat(page).getByTestId('ai-msg').last().getByTestId('ai-fig').scrollIntoViewIfNeeded()
      await colShot(run2, chat(page), `AI对话-出图-${tone}.png`)
    } finally {
      await run2.close()
    }
  }
}
