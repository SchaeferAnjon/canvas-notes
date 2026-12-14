// AI 回答「插进文档」带上提问（task-ryaxt，用户：「我发现点插入文档的时候呢 我的提问不会被插进去 对吧?」，偏好「插进文档带上提问」）：
// - 插进来的和「记笔记」写进那篇本身的一字不差：### 问的那句、引用、图，再是块头链回对话的 [!ai] 块（@cn/format 的 renderAsk）；
// - 问题里带的图先拷进库再写链接，图文件不在了不写链接、底栏说一句；带的引用照样写进来；
// - AI 块能收起，「回到 AI 对话」点了回那条回答；打开再保存文件不变；以前插进来的只有回答的老块照旧画、打开再保存不变。
// 一律无头（CN_E2E=1）、假 AI（CN_AI_FAKE=1）、临时库。CN_SHOTS=目录 时另存交付图。
import { expect, test, type Locator, type Page } from '@playwright/test'
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { launch, openAi, openNote, pane, type Running, sendButton, waitSaved } from './app'
import { solidPng } from './fixtures/png'

const SHOTS = process.env.CN_SHOTS
const NOTE = '# 学习笔记\n\n第一段。\n\n第二段。\n'
const OTHER = '# 别的\n\n一段。\n'
const S2 = '周三开始每天早上跑步，三次都坚持下来了。'
const PNG = [...solidPng(60, 40, [60, 160, 90])]
const AI_BOX = 'aside [data-testid="ai-input"] textarea'

const chat = (page: Page) => page.getByRole('complementary', { name: 'AI 对话' })
const answers = (page: Page) => chat(page).getByTestId('ai-msg')
const read = (run: Running, rel: string) => readFileSync(join(run.vault, rel), 'utf8')
const link = (note: string, msg: string) => `[回到 AI 对话](canvas-notes://chat?key=${encodeURIComponent(`file:${note}`)}&msg=${msg})`

async function ask(page: Page, text: string): Promise<Locator> {
  const n = await answers(page).count()
  const box = chat(page).getByRole('textbox', { name: '问 AI' })
  if (text) await box.fill(text)
  await box.press('Enter')
  await expect(answers(page)).toHaveCount(n + 1)
  await expect(sendButton(chat(page))).toBeVisible({ timeout: 30_000 })
  return answers(page).nth(n)
}

/** 光标放在文档里这一句末尾 */
async function caretAfter(page: Page, text: string) {
  await pane(page).locator('.cm-content').getByText(text).first().click()
  await page.keyboard.press('End')
}

async function insert(msg: Locator) {
  await msg.hover()
  await msg.getByTestId('ai-ans-acts').getByRole('button', { name: '插进文档' }).click()
}

/** 这一问在文件里那几行：### 问的那句到 AI 块最后一行 */
function askBlock(md: string, q: string): string {
  const m = new RegExp(`### ${q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\n[\\s\\S]*?\\n> \\[!ai\\][^\\n]*\\n(?:>[^\\n]*\\n?)*`).exec(md)
  expect(m, md).not.toBeNull()
  return m![0].replace(/\n$/, '')
}

async function paste(page: Page) {
  await page.evaluate(
    ([sel, bytes]) => {
      const el = document.querySelector(sel as string) as HTMLElement
      el.focus()
      const dt = new DataTransfer()
      dt.items.add(new File([new Uint8Array(bytes as number[])], 'image.png', { type: 'image/png' }))
      el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }))
    },
    [AI_BOX, PNG] as const,
  )
}

/** 在 scope 里用鼠标从 from 的第一个字拖到 to 的最后一个字（真拖） */
async function drag(page: Page, scope: Locator, from: string, to: string) {
  const pts = await scope.evaluate(
    (root, [a, b]) => {
      const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
      const at = (s: string, end: boolean) => {
        w.currentNode = root
        while (w.nextNode()) {
          const n = w.currentNode as Text
          const i = n.data.indexOf(s)
          if (i < 0) continue
          const r = document.createRange()
          const k = end ? i + s.length - 1 : i
          r.setStart(n, k)
          r.setEnd(n, k + 1)
          const q = r.getBoundingClientRect()
          return end ? { x: q.right - 1, y: q.top + q.height / 2 } : { x: q.left + 1, y: q.top + q.height / 2 }
        }
        throw new Error('没有这句：' + s)
      }
      return [at(a!, false), at(b!, true)]
    },
    [from, to],
  )
  await page.mouse.move(pts[0]!.x, pts[0]!.y)
  await page.mouse.down()
  await page.mouse.move(pts[1]!.x, pts[1]!.y, { steps: 8 })
  await page.mouse.up()
}

async function shot(run: Running, name: string) {
  if (!SHOTS) return
  mkdirSync(SHOTS, { recursive: true })
  await run.page.mouse.move(5, 5)
  await run.page.waitForTimeout(400)
  await run.page.screenshot({ path: join(SHOTS, `${name}.png`) })
}

test('普通一问：插进来是问的那句加 AI 块，能收起，回到 AI 对话回得去；和记笔记写的一字不差；打开再保存不变', async () => {
  test.setTimeout(240_000)
  const run = await launch({ '学习笔记.md': NOTE, '别的.md': OTHER }, { CN_AI_FAKE: '1' })
  const { page } = run
  try {
    await openNote(page, '学习笔记')
    await openAi(page)
    // 先拨开记笔记问一句：记进这篇本身（光标在「第二段。」后面）
    await caretAfter(page, '第二段。')
    const main = chat(page).getByTestId('ai-note-main')
    await main.click()
    await expect(main).toHaveAttribute('aria-checked', 'true')
    const q1 = await ask(page, '第一问：汇聚层是什么？')
    await expect(q1.getByTestId('ai-noted')).toHaveAttribute('data-state', 'done', { timeout: 20_000 })
    await expect.poll(() => read(run, '学习笔记.md')).toContain('### 第一问：汇聚层是什么？')
    const noted = askBlock(read(run, '学习笔记.md'), '第一问：汇聚层是什么？')
    await main.click()
    await expect(main).toHaveAttribute('aria-checked', 'false')

    // 关着记笔记再问一句，光标放在「第一段。」后面点「插进文档」
    const q2 = await ask(page, '把这周总结成三句话')
    await expect(q2.locator('.txt')).toContainText(S2)
    await caretAfter(page, '第一段。')
    await q2.hover()
    await q2.getByTestId('ai-ans-acts').getByRole('button', { name: '插进文档' }).hover()
    await expect(page.getByTestId('tooltip')).toContainText('插到《学习笔记》光标处带上提问，AI 块链回这段对话')
    await insert(q2)
    await expect(page.getByText('已插入《学习笔记》')).toBeVisible()
    const id2 = (await q2.getAttribute('data-msg'))!
    await waitSaved(page)
    await expect.poll(() => read(run, '学习笔记.md')).toContain('### 把这周总结成三句话')
    const md = read(run, '学习笔记.md')
    // 插在「第一段。」和「第二段。」之间：问的那句一行小标题，下面块头链回这条回答的 AI 块，回答原文一字不动
    expect(md.startsWith(`# 学习笔记\n\n第一段。\n\n### 把这周总结成三句话\n\n> [!ai] AI 回答 · Claude Code · Opus 5.5 · ${link('学习笔记.md', id2)}\n> `), md).toBe(true)
    expect(md).toMatch(/> 下周要把论文计划的第一节写完，并约导师见一面。\n\n+第二段。/)
    // 文档里：问的那句是小标题，下面带 Claude 标志的 AI 块；块头第二行「Claude Code · Opus 5.5 · 回到 AI 对话」
    const doc = pane(page).locator('.cm-content')
    await expect(doc.locator('.cm-line', { hasText: '把这周总结成三句话' }).first()).toBeVisible()
    const heads = doc.locator('.cm-callout-head.cm-callout-ai')
    await expect(heads).toHaveCount(2)
    const head = heads.first()
    await expect(head.locator('.cm-callout-name')).toHaveText('AI 回答')
    await expect(head.locator('.cm-callout-meta')).toHaveText('Claude Code · Opus 5.5 · 回到 AI 对话')
    await expect(doc.getByText(S2)).toBeVisible()
    await shot(run, 'after-light')
    // 能收起：块头右端那颗点了收起回答，问的那句还在；再点展开
    await head.hover()
    await head.locator('.cm-callout-fold').click()
    await expect(doc.getByText(S2)).toHaveCount(0)
    await expect(doc.locator('.cm-line', { hasText: '把这周总结成三句话' }).first()).toBeVisible()
    await head.hover()
    await head.locator('.cm-callout-fold').click()
    await expect(doc.getByText(S2)).toBeVisible()
    // 收起只在屏幕上，文件不变
    await waitSaved(page)
    expect(read(run, '学习笔记.md')).toBe(md)

    // 打开再保存：关掉标签重开、⌘S，文件一个字节不变
    const saved = readFileSync(join(run.vault, '学习笔记.md'))
    await page.keyboard.press('Meta+w')
    await openNote(page, '学习笔记')
    await pane(page).locator('.cm-content').click()
    await page.keyboard.press('Meta+s')
    await page.waitForTimeout(800)
    expect(readFileSync(join(run.vault, '学习笔记.md')).equals(saved)).toBe(true)

    // 「回到 AI 对话」：AI 对话滚到最上面，指着链接出链接卡，点了回到第二问那条回答、闪一下
    await chat(page).locator('.msgs').evaluate((el) => el.scrollTo({ top: 0 }))
    const lk = pane(page).locator('.cm-link', { hasText: '回到 AI 对话' }).first()
    await lk.scrollIntoViewIfNeeded()
    await lk.hover()
    const card = page.getByRole('dialog', { name: '链接' })
    await expect(card.locator('.u')).toHaveText('AI 对话里的一条回答')
    await card.getByRole('button', { name: /回到 AI 对话/ }).click()
    await expect(q2).toHaveClass(/jumped/)
    await expect(q2).toBeInViewport()

    // 同一条回答（第一问，上面记笔记写进了学习笔记）插进「别的」：写进去的那几行和记笔记写的一字不差
    await openNote(page, '别的')
    await expect(answers(page)).toHaveCount(2)
    await caretAfter(page, '一段。')
    await insert(q1)
    await expect(page.getByText('已插入《别的》')).toBeVisible()
    await waitSaved(page)
    await expect.poll(() => read(run, '别的.md')).toContain('### 第一问：汇聚层是什么？')
    expect(askBlock(read(run, '别的.md'), '第一问：汇聚层是什么？')).toBe(noted)
    // 插完光标落在下面新的一个空段落（插进文档一直这样），去掉文末多出的空行比
    expect(read(run, '别的.md').replace(/\n+$/, '\n')).toBe(`${OTHER}\n${noted}\n`)
  } finally {
    await run.close()
  }
})

test('问题里带引用和图：引用、图都插进来，图先拷进库、链接打得开；图文件不在了不写链接、底栏说一句', async () => {
  test.setTimeout(240_000)
  const run = await launch({ '学习笔记.md': NOTE, '别的.md': OTHER }, { CN_AI_FAKE: '1' })
  const { page, vault } = run
  try {
    await openNote(page, '学习笔记')
    await openAi(page)
    const q1 = await ask(page, '把这周总结成三句话')
    await expect(q1.locator('.txt')).toContainText(S2)
    // ① 回答里选一句点「引用」，② 粘一张图，再打问的话
    await drag(page, q1.locator('.txt'), '周三', '下来了。')
    await page.getByRole('toolbar', { name: '选中内容' }).getByRole('button', { name: /^引用/ }).click()
    const mats = chat(page).getByTestId('ai-mat')
    await expect(mats).toHaveCount(1)
    await paste(page)
    await expect(mats).toHaveCount(2)
    const box = chat(page).getByRole('textbox', { name: '问 AI' })
    await expect(box).toHaveValue('①②')
    await box.press('End')
    await page.keyboard.type('这两样什么关系')
    const q2 = await ask(page, '')
    await expect(q2.locator('.txt')).toContainText('这是测试回答')
    await shot(run, 'ask-with-mats')

    await caretAfter(page, '第一段。')
    await insert(q2)
    await expect(page.getByText('已插入《学习笔记》')).toBeVisible()
    await waitSaved(page)
    await expect.poll(() => read(run, '学习笔记.md')).toContain('### ①②这两样什么关系')
    const md = read(run, '学习笔记.md')
    // 小标题下面：① 引的那句（来源「AI 的回答」），② 那张图（拷进了库里「附件/学习笔记/」），再是 AI 块
    expect(md).toContain(`### ①②这两样什么关系\n\n> ① ${S2}\n> —— AI 的回答\n\n![`)
    const att = /!\[[^\]]*\|180\]\(附件\/学习笔记\/([0-9a-f]{8})\.png\)\n\n> \[!ai\] AI 回答 · Claude Code/.exec(md)
    expect(att, md).not.toBeNull()
    const file = join(vault, `附件/学习笔记/${att![1]}.png`)
    expect(existsSync(file)).toBe(true)
    expect(readFileSync(file).equals(Buffer.from(PNG))).toBe(true)
    // 链接打得开：文档里那张图真画出来了
    const img = pane(page).locator('.cm-content .cm-image img').first()
    await expect(img).toBeVisible()
    await expect.poll(() => img.evaluate((el) => (el as HTMLImageElement).naturalWidth)).toBe(60)
    await shot(run, 'after-mats-light')

    // 贴的图在软件里已经清掉（pasted/ 里没有了），插进「别的」：引用照写，图不写链接，底栏说一句
    const pasted = join(run.userData, 'pasted')
    const gone = join(dirname(vault), 'pasted-gone')
    mkdirSync(gone, { recursive: true })
    for (const f of readdirSync(pasted)) renameSync(join(pasted, f), join(gone, f))
    await openNote(page, '别的')
    await caretAfter(page, '一段。')
    await insert(q2)
    await expect(page.getByText('已插入《别的》，1 张图片已不存在')).toBeVisible()
    await waitSaved(page)
    await expect.poll(() => read(run, '别的.md')).toContain('### ①②这两样什么关系')
    const other = read(run, '别的.md')
    expect(other).toContain(`> ① ${S2}\n> —— AI 的回答\n\n> [!ai] AI 回答`)
    expect(other).not.toContain('![')
    expect(existsSync(join(vault, '附件/别的'))).toBe(false)
  } finally {
    await run.close()
  }
})

test('以前插进来的老块（只有回答、没有小标题）照旧画成 AI 块、链接照旧在，打开再保存文件不变', async () => {
  const OLD = `# 老笔记\n\n前面一段。\n\n> [!ai] AI 回答 · Claude Code · Opus 5.5 · ${link('老笔记.md', '3')}\n> 这是以前插进来的回答。\n>\n> 第二段回答。\n\n后面一段。\n`
  const run = await launch({ '老笔记.md': OLD }, { CN_AI_FAKE: '1' })
  const { page, vault } = run
  try {
    await openNote(page, '老笔记')
    const doc = pane(page).locator('.cm-content')
    const head = doc.locator('.cm-callout-head.cm-callout-ai')
    await expect(head).toHaveCount(1)
    await expect(head.locator('.cm-callout-name')).toHaveText('AI 回答')
    await expect(head.locator('.cm-callout-meta')).toHaveText('Claude Code · Opus 5.5 · 回到 AI 对话')
    await expect(doc.getByText('这是以前插进来的回答。')).toBeVisible()
    await doc.click()
    await page.keyboard.press('Meta+s')
    await page.waitForTimeout(800)
    expect(readFileSync(join(vault, '老笔记.md'), 'utf8')).toBe(OLD)
  } finally {
    await run.close()
  }
})
