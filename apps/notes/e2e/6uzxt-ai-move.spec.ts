/**
 * task-6uzxt：用户在 0.5.23 让 AI 整理库，《SVM 大白话讲解.html》《信号处理前置知识.html》挪失败，报「不是笔记：只挪笔记和文件夹（PDF、HTML 在文件树里挪）」。
 * 现在 AI 的 note_move 和文件树拖、右键「移到…」走同一套（folder-ops 的 planMoves / moveManyNow），库里任何文件都能挪：
 * - 让 AI 挪一份 PDF（带配对笔记、读到哪、可视化）、一份被 3 篇引用的 HTML、一张被嵌入的图；挪完在软件里逐个点链接：
 *   PDF 开到读到哪那一页、笔记栏是它的配对笔记；HTML 能开；图片画出来；
 * - 回答下面改动卡点「撤销」：一次全部回到原处，链接也回去；
 * - 一轮挪 6 样：先问（步骤行「等你点头：移动 6 项」、回答下面「拒绝 · 允许移动」），点「拒绝」一样都没动；再来一次点「允许移动」才挪；
 * - 全能模式下 AI 用 mv 挪库里的文件：这一步不做，AI 拿到「改用 note_move」的原因。
 * 一律无头（CN_E2E=1）、假 AI（CN_AI_FAKE=1，按 CN_FAKE_SCRIPT 走真的 MCP 工具）、临时库、临时设置目录。
 */
import { execFileSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, type Page, test } from '@playwright/test'
import { launch, openAi, openNote, pane, rail, tabOn, sendButton } from './app'
import { LECTURE } from './fixtures/pdf'

const PDF = '课程/ecp/Lecture05.pdf'
const NOTE = '课程/ecp/Lecture05 笔记.md'
const HTML = '项目/study project 2/SVM 大白话讲解.html'
const PNG_PATH = '图片/图.png'
/** 1×1 的 PNG（图片行画成图要真的图） */
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64')
const NOTE_MD = [
  '# Lecture05 笔记',
  '',
  '## 第 3 页 · 旋转',
  '[第 3 页](Lecture05.pdf#page=3) · 10:20',
  '',
  '> [!question] 我的疑惑',
  '> 旋转矩阵怎么来的',
  '',
  '[完整对话 · 1 轮](../../.canvas-notes/对话/Lecture05-p3-1.md) · [可视化 · 旋转](旋转.html)',
  '',
].join('\n')
const READ_AT = JSON.stringify({ files: { [PDF]: { page: 4, pages: 5, at: 1, by: 'canvas-notes' } } }, null, 2) + '\n'

const files: Record<string, string | Uint8Array> = {
  [PDF]: LECTURE,
  [NOTE]: NOTE_MD,
  '课程/ecp/旋转.html': '<html><body><p>旋转的可视化</p></body></html>\n',
  '.canvas-notes/读到哪.json': READ_AT,
  [HTML]: '<html><head><title>SVM 大白话讲解</title></head><body><h1>SVM 大白话</h1></body></html>\n',
  [PNG_PATH]: PNG,
  '复习.md': '# 复习\n\n[讲义](课程/ecp/Lecture05.pdf)\n\n[[SVM 大白话讲解.html]]\n\n![[图.png]]\n',
  '项目/总览.md': '# 总览\n\n[讲解](study%20project%202/SVM%20大白话讲解.html)\n',
  '项目/study project 2/读书笔记.md': '# 读书笔记\n\n![[study project 2/SVM 大白话讲解.html]]\n',
  '整理/.gitkeep': '',
  ...Object.fromEntries([1, 2, 3, 4, 5, 6].map((n) => [`收件箱/第${n}篇.md`, `# 第${n}篇\n`])),
}

const SIX = [1, 2, 3, 4, 5, 6].map((n) => ({ path: `收件箱/第${n}篇.md`, folder: '整理' }))
const script = () => {
  const f = join(mkdtempSync(join(tmpdir(), 'cn-6uzxt-')), 'script.json')
  writeFileSync(
    f,
    JSON.stringify([
      { say: '把讲义、讲解和那张图挪进整理', steps: [{ tool: 'note_move', args: { moves: [{ path: PDF, folder: '整理' }, { path: HTML, folder: '整理' }, { path: PNG_PATH, folder: '整理' }] } }, { say: '挪好了。' }] },
      { say: '把收件箱六篇挪进整理', steps: [{ tool: 'note_move', args: { moves: SIX } }, { say: '要照这张清单挪吗？' }] },
      { say: '允许移动', steps: [{ tool: 'note_move', args: { moves: SIX, confirmed: true } }, { say: '挪好了。' }] },
      { say: '拒绝', steps: [{ say: '好，不挪。' }] },
      { say: '用命令挪那张图', steps: [{ bash: `mv ${PNG_PATH} 整理/` }, { say: '没挪成。' }] },
    ]),
  )
  return f
}

const chat = (page: Page) => page.getByRole('complementary', { name: 'AI 对话' })
const notes = (page: Page) => page.getByRole('complementary', { name: '笔记', exact: true })
const git = (vault: string, ...args: string[]) => execFileSync('git', ['-C', vault, '-c', 'core.quotepath=false', ...args], { encoding: 'utf8' }).trim()
const read = (vault: string, p: string) => readFileSync(join(vault, p), 'utf8')

async function ask(page: Page, text: string) {
  const box = chat(page).getByRole('textbox', { name: '问 AI' })
  await box.fill(text)
  await box.press('Enter')
  await expect(sendButton(chat(page))).toBeVisible({ timeout: 20_000 })
  return chat(page).getByTestId('ai-msg').last()
}

test('AI 挪 PDF、HTML、图片：链接逐个点得开（PDF 开到读到哪那一页、笔记栏是配对笔记），撤销一次全部回去', async () => {
  const run = await launch(files, { CN_AI_FAKE: '1', CN_FAKE_SCRIPT: script() })
  const { page, vault } = run
  try {
    await openAi(page)
    const msg = await ask(page, '把讲义、讲解和那张图挪进整理')
    await expect(msg.getByTestId('ai-step')).toHaveText(['移动 3 项'])
    await expect(msg.getByTestId('ai-step')).toHaveClass(/\bok\b/)
    for (const p of ['整理/Lecture05.pdf', '整理/Lecture05 笔记.md', '整理/旋转.html', '整理/SVM 大白话讲解.html', '整理/图.png']) expect(existsSync(join(vault, p)), p).toBe(true)
    for (const p of [PDF, NOTE, HTML, PNG_PATH]) expect(existsSync(join(vault, p)), p).toBe(false)
    expect(read(vault, '复习.md')).toBe('# 复习\n\n[讲义](整理/Lecture05.pdf)\n\n[[SVM 大白话讲解.html]]\n\n![[图.png]]\n')
    expect(read(vault, '项目/总览.md')).toBe('# 总览\n\n[讲解](../整理/SVM%20大白话讲解.html)\n')
    expect(read(vault, '项目/study project 2/读书笔记.md')).toBe('# 读书笔记\n\n![[SVM 大白话讲解.html]]\n')
    expect(JSON.parse(read(vault, '.canvas-notes/读到哪.json')).files).toEqual({ '整理/Lecture05.pdf': { page: 4, pages: 5, pct: undefined, at: 1, by: 'canvas-notes' } })
    // 一轮一次提交；读到哪.json 只改不提交（平时就跟着下一次提交带上）
    expect(git(vault, 'log', '-1', '--format=%s')).toBe('AI：把讲义、讲解和那张图挪进整理')
    expect(git(vault, 'status', '--porcelain')).toBe('M .canvas-notes/读到哪.json')
    // 改动卡：挪了的一份一行「旧 → 新」写「移动」；挪的 HTML 不是 AI 写的网页，下面不放预览框
    await expect(msg.getByTestId('ai-change').locator('.fr.renamed', { hasText: 'SVM 大白话讲解.html' }).locator('.k')).toHaveText('移动')
    await expect(msg.locator('.chg-fig')).toHaveCount(0)
    await page.screenshot({ path: join(process.env.CN_SHOTS ?? tmpdir(), '6uzxt-1-moved.png') })

    // 逐个点：PDF 开到读到哪那一页（第 4 页），笔记栏是它的配对笔记
    await openNote(page, '复习')
    await pane(page).locator('.cm-link', { hasText: '讲义' }).first().click({ modifiers: ['Meta'] })
    await expect(tabOn(page)).toHaveText('Lecture05.pdf')
    await expect(page.getByTestId('tab-acts').getByTestId('pdf-pager')).toHaveText('4 / 5', { timeout: 15_000 })
    await rail(page).getByRole('button', { name: '笔记' }).first().click()
    await expect(notes(page)).toContainText('旋转矩阵怎么来的', { timeout: 10_000 })
    await page.screenshot({ path: join(process.env.CN_SHOTS ?? tmpdir(), '6uzxt-2-pdf.png') })
    // HTML：只写名字的双链点得开
    await openNote(page, '复习')
    await pane(page).locator('.cm-wikilink', { hasText: 'SVM 大白话讲解' }).first().click({ modifiers: ['Meta'] })
    await expect(tabOn(page)).toContainText('SVM 大白话讲解')
    // 图片：嵌入画成图（真的读出来了）
    await openNote(page, '复习')
    const img = pane(page).locator('.cm-content img:not(.cm-widgetBuffer)').first()
    await expect(img).toBeVisible()
    await expect.poll(() => img.evaluate((el) => (el as HTMLImageElement).naturalWidth)).toBeGreaterThan(0)
    // 另外两篇指向 HTML 的也点得开
    await openNote(page, '总览')
    await pane(page).locator('.cm-link', { hasText: '讲解' }).first().click({ modifiers: ['Meta'] })
    await expect(tabOn(page)).toContainText('SVM 大白话讲解')

    // 撤销：一次全部回到原处，链接、读到哪也回去
    await openAi(page)
    await msg.getByTestId('ai-change').getByRole('button', { name: '撤销' }).click()
    await expect(msg.getByTestId('ai-change')).toContainText('已撤销', { timeout: 15_000 })
    expect(git(vault, 'log', '-1', '--format=%s')).toBe('撤销AI：把讲义、讲解和那张图挪进整理')
    for (const p of [PDF, NOTE, HTML]) expect(existsSync(join(vault, p)), p).toBe(true)
    // 读到哪.json 照撤回里的改名换回来：原来那一条回来了、还是第 4 页（刚才开 PDF 时读 PDF 又在新位置写过，不挡撤销）
    for (const [p, text] of Object.entries(files)) if (typeof text === 'string' && p !== '.canvas-notes/读到哪.json') expect(read(vault, p), p).toBe(text)
    expect(JSON.parse(read(vault, '.canvas-notes/读到哪.json')).files[PDF]).toMatchObject({ page: 4 })
    expect(existsSync(join(vault, '整理/Lecture05.pdf'))).toBe(false)
    await page.screenshot({ path: join(process.env.CN_SHOTS ?? tmpdir(), '6uzxt-3-undone.png') })
  } finally {
    await run.close()
  }
})

test('一轮挪 6 样先问：点「拒绝」一样都没动；再来一次点「允许移动」才挪。全能模式下用 mv 挪库里的文件：不做，叫它用 note_move', async () => {
  const run = await launch(files, { CN_AI_FAKE: '1', CN_FAKE_SCRIPT: script() })
  const { page, vault } = run
  try {
    await openAi(page)
    const head = git(vault, 'rev-parse', 'HEAD')
    let msg = await ask(page, '把收件箱六篇挪进整理')
    await expect(msg.getByTestId('ai-step')).toHaveText(['等你点头：移动 6 项'])
    const bar = chat(page).getByTestId('ai-ask-bar')
    await expect(bar.getByRole('button')).toHaveText(['拒绝', '允许移动'])
    await page.screenshot({ path: join(process.env.CN_SHOTS ?? tmpdir(), '6uzxt-4-ask.png') })
    await bar.getByRole('button', { name: '拒绝' }).click()
    await expect(chat(page).getByTestId('ai-msg').last()).toContainText('好，不挪。', { timeout: 20_000 })
    await expect(sendButton(chat(page))).toBeVisible({ timeout: 20_000 })
    for (const n of [1, 2, 3, 4, 5, 6]) expect(existsSync(join(vault, `收件箱/第${n}篇.md`))).toBe(true)
    expect(git(vault, 'rev-parse', 'HEAD')).toBe(head)

    await ask(page, '把收件箱六篇挪进整理')
    await chat(page).getByTestId('ai-ask-bar').getByRole('button', { name: '允许移动' }).click()
    await expect(chat(page).getByTestId('ai-msg').last()).toContainText('挪好了', { timeout: 20_000 })
    await expect(chat(page).getByTestId('ai-msg').last().getByTestId('ai-step')).toHaveText(['移动 6 项'])
    for (const n of [1, 2, 3, 4, 5, 6]) expect(existsSync(join(vault, `整理/第${n}篇.md`))).toBe(true)

    // 全能模式（默认开着）下 AI 自己跑 mv 挪库里的图：这一步不做，图还在原处
    msg = await ask(page, '用命令挪那张图')
    await expect(msg.getByTestId('ai-step').first()).toHaveClass(/\berr\b/)
    expect(existsSync(join(vault, PNG_PATH))).toBe(true)
    expect(existsSync(join(vault, '整理/图.png'))).toBe(false)
  } finally {
    await run.close()
  }
})
