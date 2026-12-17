/**
 * AI 的图存到哪统一成一条规则（task-009pm，shared/ai-fig 的 figHome）：图属于哪篇笔记就存在那篇旁边，文件树里挂在它下面（缩进加弯线），
 * 挪那篇时跟着走；插进、拖进、记进哪篇就是哪篇，只是保存、在中间打开的是这段对话挂着的那篇；没挂笔记、或那篇在收件箱的进「AI 图」，不进收件箱。
 * 存好以后图名后面写存在哪个文件夹，点了在左栏「文件」里定位。以前存在收件箱、「AI 图」里的老图照旧打开、不挪。
 * 一律无头（CN_E2E=1）、编的样本库、假 AI 照原样吐（CN_FAKE_SCRIPT），每一问的提示词记在 CN_FAKE_TURN_LOG。
 */
import { expect, type Locator, type Page, test } from '@playwright/test'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { launch, leftView, openAi, openNote, pane, rail, type Running, sendButton, tabOn } from './app'
import { FIG_ANSWER } from './fixtures/svm-answer'
import { LECTURE } from './fixtures/pdf'
import { armMenus, pickMenu } from './menu'

test.setTimeout(240_000)

const DIR = '情绪识别 Emo'
const NOTE = `${DIR}/Emo-14 皮肤电 笔记.md`
const FIG = 'SVM 的马路.html'
const PDF = '课程/线代/第3讲.pdf'
const OLD = '<!doctype html><html><head><meta charset=utf-8><title>老图</title></head><body><p id="o">以前存的图</p></body></html>'
const FILES: Record<string, string | Uint8Array> = {
  [`${DIR}/Emo-01 实验设计.md`]: '# Emo-01 实验设计\n\n被试 12 人。\n',
  [NOTE]: '# Emo-14 皮肤电 笔记\n\n皮肤电全程和单段视频对比。\n\n最后一段。\n',
  '收件箱/随手记.md': '# 随手记\n\n下周交报告。\n',
  '实验/说明.md': '# 说明\n',
  // 以前存的：收件箱里、「AI 图」里各一张，笔记嵌着
  '收件箱/以前收件箱的图.html': OLD,
  'AI 图/以前 AI 图的图.html': OLD,
  '老图笔记.md': '# 老图笔记\n\n![可视化 · 老图](收件箱/以前收件箱的图.html)\n\n![可视化 · 老图](AI%20图/以前%20AI%20图的图.html)\n',
  [PDF]: LECTURE,
}
const chat = (page: Page) => page.getByRole('complementary', { name: 'AI 对话' })
const reading = (page: Page) => page.getByRole('complementary', { name: '边读边问 AI' })
const tree = (page: Page) => page.locator('aside.side [role="tree"]')
const row = (page: Page, path: string) => page.locator(`aside.side [role="treeitem"][data-path="${path}"]`)

function setup() {
  const dir = mkdtempSync(join(tmpdir(), 'cn-009pm-'))
  const script = join(dir, 'script.json')
  writeFileSync(script, JSON.stringify([{ say: '讲讲支持向量机', steps: [{ say: FIG_ANSWER }] }]))
  return { script, log: join(dir, 'turns.jsonl') }
}
type Turn = { said: string; prompt: string }
const lastTurn = (log: string): Turn => readFileSync(log, 'utf8').trim().split('\n').map((l) => JSON.parse(l) as Turn).at(-1)!

async function start(): Promise<Running & { log: string }> {
  const s = setup()
  const run = await launch(FILES, { CN_AI_FAKE: '1', CN_FAKE_SCRIPT: s.script, CN_FAKE_TURN_LOG: s.log, CN_FAKE_SAY_MS: '0' })
  await run.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setContentSize(1440, 900))
  return { ...run, log: s.log }
}

async function ask(page: Page, scope: Locator = chat(page)): Promise<Locator> {
  const box = scope.getByRole('textbox', { name: '问 AI' })
  const msgs = scope.getByTestId('ai-msg')
  const n = await msgs.count()
  await box.fill('讲讲支持向量机')
  await box.press('Enter')
  await expect(msgs).toHaveCount(n + 1)
  await expect(sendButton(scope)).toBeVisible({ timeout: 30_000 })
  return msgs.last().getByTestId('ai-fig')
}

async function saveFig(fig: Locator) {
  await fig.hover({ position: { x: 120, y: 12 } })
  await fig.getByRole('button', { name: '保存到库' }).click()
}

/** 图名后面写的存在哪：文件夹名；点了左栏换到「文件」、那一行露出来、带一圈外圈 */
async function whereShownAndReveals(page: Page, fig: Locator, path: string, folder: string) {
  await fig.hover({ position: { x: 120, y: 12 } })
  const where = fig.getByTestId('ai-fig-where')
  await expect(where).toHaveText(folder)
  await expect(where).toHaveAttribute('data-path', path)
  await expect(where).toHaveAttribute('data-tip', `在「文件」中显示 · ${path}`)
  // 先把左栏换到别处，点了换回「文件」
  await leftView(page, '最近')
  await where.click()
  await expect(page.getByRole('navigation', { name: '左栏' }).getByRole('button', { name: '文件', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await expect(row(page, path)).toBeVisible()
  await expect(row(page, path)).toHaveClass(/\bring\b/)
}

/** 在 scope 里从 from 那几个字拖选到 to 那几个字（同 at-mention-everywhere，多一步滚进看得见的地方） */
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
      // 回答长、列表滚到了底：先把这一段滚进看得见的地方再量
      ;(s![0].parentElement as HTMLElement).scrollIntoView({ block: 'center' })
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

const commitMsg = (vault: string) => execFileSync('git', ['-C', vault, 'log', '-1', '--format=%s'], { encoding: 'utf8' }).trim()

test('挂着笔记、开着记笔记：图存在那篇旁边，文件树里挂在那篇下面（缩进加弯线），图头写存在哪、点了定位；挪那篇、改名，图跟着', async () => {
  const run = await start()
  const { page, vault } = run
  try {
    await openNote(page, 'Emo-14 皮肤电 笔记')
    await openAi(page)
    await chat(page).getByRole('switch', { name: '记笔记' }).click()
    const fig = await ask(page)
    const path = `${DIR}/${FIG}`
    await expect.poll(() => readFileSync(join(vault, NOTE), 'utf8'), { timeout: 15_000 }).toContain('![可视化 · SVM 的马路](SVM%20的马路.html)')
    expect(existsSync(join(vault, path))).toBe(true)
    expect(existsSync(join(vault, '收件箱', FIG))).toBe(false)
    expect(existsSync(join(vault, 'AI 图', FIG))).toBe(false)
    // 记笔记存的那一份：回答里那张图的头上也写存在哪（不用再点「保存到库」），「保存到库」打勾灰着
    await expect(fig).toHaveAttribute('data-saved', path)
    await fig.hover({ position: { x: 120, y: 12 } })
    await expect(fig.getByRole('button', { name: '保存到库' })).toHaveAttribute('aria-disabled', 'true')
    await whereShownAndReveals(page, fig, path, DIR)

    // 文件树：图挂在笔记下面（下一层、紧跟在笔记后面），左边弯线，写「可视化」；文件夹最上面不再散着
    const noteRow = row(page, NOTE)
    const figRow = row(page, path)
    await expect(noteRow).toHaveAttribute('aria-expanded', 'true')
    const level = Number(await noteRow.getAttribute('aria-level'))
    await expect(figRow).toHaveAttribute('aria-level', String(level + 1))
    const order = await tree(page).locator('[role="treeitem"]').evaluateAll((els) => els.map((e) => e.getAttribute('data-path')))
    expect(order.indexOf(path)).toBe(order.indexOf(NOTE) + 1)
    await expect(figRow.locator('.ft-guides .gl-e')).toHaveCount(1)
    await expect(figRow.locator('.ft-tag')).toHaveText('可视化')

    // 改名：图还挂在改了名的那篇下面
    await armMenus(run)
    await noteRow.click({ button: 'right' })
    await pickMenu(run, '重命名')
    const input = tree(page).getByRole('textbox')
    await input.fill('Emo-14 皮肤电')
    await input.press('Enter')
    const renamed = `${DIR}/Emo-14 皮肤电.md`
    await expect(row(page, renamed)).toBeVisible()
    await expect(row(page, path)).toHaveAttribute('aria-level', String(level + 1))
    let order2 = await tree(page).locator('[role="treeitem"]').evaluateAll((els) => els.map((e) => e.getAttribute('data-path')))
    expect(order2.indexOf(path)).toBe(order2.indexOf(renamed) + 1)

    // 挪进别的文件夹（文件树里拖到「实验」）：图一起挪过去、还挂在下面、嵌入照样画得出来
    await expect(row(page, '实验')).toBeVisible()
    await row(page, renamed).locator('.truncate').first().dragTo(row(page, '实验'))
    const moved = '实验/Emo-14 皮肤电.md'
    await expect.poll(() => existsSync(join(vault, moved)), { timeout: 15_000 }).toBe(true)
    if ((await row(page, '实验').getAttribute('aria-expanded')) !== 'true') await row(page, '实验').click()
    expect(existsSync(join(vault, '实验', FIG))).toBe(true)
    expect(existsSync(join(vault, path))).toBe(false)
    await expect(row(page, `实验/${FIG}`)).toBeVisible()
    order2 = await tree(page).locator('[role="treeitem"]').evaluateAll((els) => els.map((e) => e.getAttribute('data-path')))
    expect(order2.indexOf(`实验/${FIG}`)).toBe(order2.indexOf(moved) + 1)
    expect(readFileSync(join(vault, moved), 'utf8')).toContain('![可视化 · SVM 的马路](SVM%20的马路.html)')
    await openNote(page, 'Emo-14 皮肤电')
    await expect(pane(page).locator('.cm-viz')).toHaveCount(1)

    // 【出图存哪】：这一问交给 AI 的话里写着存进这篇旁边
    expect(lastTurn(run.log).prompt).toContain(`【出图存哪】要把图写成库里的 .html 文件时，用户没说放哪就写进「${DIR}/」，和这段对话挂着的笔记 ${NOTE} 放在一起`)
  } finally {
    await run.close()
  }
})

test('挂着笔记、记笔记关着：「保存到库」「在中间打开」都存在那篇旁边；「插进文档」存在插进的那篇旁边', async () => {
  const run = await start()
  const { page, vault } = run
  try {
    await openNote(page, 'Emo-14 皮肤电 笔记')
    await openAi(page)
    await expect(chat(page).getByRole('switch', { name: '记笔记' })).not.toBeChecked()
    const fig = await ask(page)
    await saveFig(fig)
    const path = `${DIR}/${FIG}`
    await expect.poll(() => existsSync(join(vault, path))).toBe(true)
    await expect(page.getByText(`已保存到「${path}」`)).toBeVisible()
    await expect.poll(() => commitMsg(vault)).toBe('AI 的图：SVM 的马路')
    await whereShownAndReveals(page, fig, path, DIR)
    // 记笔记关着时笔记里不写
    expect(readFileSync(join(vault, NOTE), 'utf8')).not.toContain('SVM')

    // 另一张（新回答）点「在中间打开」：同样存在这篇旁边（不进「AI 图」），中间开的就是它
    const fig2 = await ask(page)
    await fig2.hover({ position: { x: 120, y: 12 } })
    // 同一段代码已经存过：在中间打开开的是同一份，不多存
    await fig2.getByRole('button', { name: '在中间打开' }).click()
    await expect(tabOn(page)).toHaveText('SVM 的马路')
    expect(existsSync(join(vault, 'AI 图', FIG))).toBe(false)
    expect(existsSync(join(vault, DIR, 'SVM 的马路 2.html'))).toBe(false)

    // 插进文档：图在插进的那篇旁边（同一份，不多存），嵌入一行
    await openNote(page, 'Emo-14 皮肤电 笔记')
    const fig3 = chat(page).getByTestId('ai-msg').last().getByTestId('ai-fig')
    await fig3.hover({ position: { x: 120, y: 12 } })
    await fig3.getByRole('button', { name: '更多' }).click()
    await page.getByRole('menu', { name: '更多' }).getByRole('menuitem', { name: '插进文档' }).click()
    await expect.poll(() => readFileSync(join(vault, NOTE), 'utf8'), { timeout: 15_000 }).toContain('![可视化 · SVM 的马路](SVM%20的马路.html)')
  } finally {
    await run.close()
  }
})

test('没挂笔记（首页的对话）：「保存到库」进库最外层的「AI 图」（「在中间打开」见 ai-answer-fig），不进收件箱；图头写「AI 图」、点了定位', async () => {
  const run = await start()
  const { page, vault } = run
  try {
    await openAi(page)
    const fig = await ask(page)
    await saveFig(fig)
    const path = `AI 图/${FIG}`
    await expect.poll(() => existsSync(join(vault, path))).toBe(true)
    expect(existsSync(join(vault, '收件箱', FIG))).toBe(false)
    await expect(page.getByText(`已保存到「${path}」`)).toBeVisible()
    await whereShownAndReveals(page, fig, path, 'AI 图')
    expect(lastTurn(run.log).prompt).toContain('【出图存哪】要把图写成库里的 .html 文件时，用户没说放哪就写进「AI 图/」（这段对话没挂笔记），文件名用图名，不要写进收件箱。')
    // 以前存在「AI 图」里的那张照旧在、没被动
    expect(readFileSync(join(vault, 'AI 图/以前 AI 图的图.html'), 'utf8')).toBe(OLD)
  } finally {
    await run.close()
  }
})

test('对话挂着收件箱里的笔记：图进「AI 图」，不散在收件箱', async () => {
  const run = await start()
  const { page, vault } = run
  try {
    await openNote(page, '随手记')
    await openAi(page)
    const fig = await ask(page)
    await fig.hover({ position: { x: 120, y: 12 } })
    await fig.getByRole('button', { name: '在中间打开' }).click()
    const path = `AI 图/${FIG}`
    await expect.poll(() => existsSync(join(vault, path))).toBe(true)
    expect(existsSync(join(vault, '收件箱', FIG))).toBe(false)
    await expect(tabOn(page)).toHaveText('SVM 的马路')
    expect(lastTurn(run.log).prompt).toContain('（这段对话挂着的笔记 收件箱/随手记.md 在收件箱里，图不放收件箱）')
  } finally {
    await run.close()
  }
})

test('读 PDF：「保存到库」存在这份 PDF 的笔记旁边；以前存在收件箱、「AI 图」里的老图照旧打开、不挪', async () => {
  const run = await start()
  const { page, vault } = run
  try {
    await page.keyboard.press('Meta+k')
    await page.getByRole('textbox', { name: '搜索笔记、输入网址或命令' }).fill('第3讲')
    await page.locator('.pal-row', { hasText: '第3讲.pdf' }).first().click()
    await expect(tabOn(page)).toHaveText('第3讲.pdf')
    if (!(await reading(page).isVisible())) await rail(page).getByRole('button', { name: '打开 AI' }).click()
    const msgs = reading(page).getByTestId('reading-msg')
    const n = await msgs.count()
    const input = reading(page).getByRole('textbox', { name: '问 AI' })
    await input.fill('讲讲支持向量机')
    await input.press('Enter')
    await expect(msgs).toHaveCount(n + 1, { timeout: 30_000 })
    await expect(msgs.nth(n).getByTestId('reading-ans-acts')).toBeVisible({ timeout: 30_000 })
    const fig = msgs.nth(n).getByTestId('ai-fig')
    // 读 PDF 默认开着记笔记：答完记进配对笔记时图已经存了（「保存到库」打勾灰着）；还没记完就自己点「保存到库」。两条路存到同一处
    await fig.hover({ position: { x: 120, y: 12 } })
    const btn = fig.getByRole('button', { name: '保存到库' })
    const path = `课程/线代/${FIG}`
    // 看一眼还亮着、点下去时笔记正好记完，按钮就灰了：没存上才再点一次
    await expect(async () => {
      if ((await fig.getAttribute('data-saved')) === null) await btn.click({ timeout: 1000 })
      await expect(fig).toHaveAttribute('data-saved', path, { timeout: 1000 })
    }).toPass({ timeout: 20_000 })
    await expect.poll(() => existsSync(join(vault, path))).toBe(true)
    expect(existsSync(join(vault, '收件箱', FIG))).toBe(false)
    await whereShownAndReveals(page, fig, path, '线代')
    expect(lastTurn(run.log).prompt).toContain('和这段对话挂着的笔记 课程/线代/第3讲 笔记.md 放在一起')

    // 老图：笔记里嵌着的两张照旧画得出来，文件还在原处
    await openNote(page, '老图笔记')
    const viz = pane(page).locator('.cm-viz')
    await expect(viz).toHaveCount(2)
    for (const i of [0, 1]) {
      const fr = (await (await viz.nth(i).locator('iframe').elementHandle())!.contentFrame())!
      await expect(fr.locator('#o')).toHaveText('以前存的图')
    }
    expect(readFileSync(join(vault, '收件箱/以前收件箱的图.html'), 'utf8')).toBe(OLD)
    expect(readFileSync(join(vault, 'AI 图/以前 AI 图的图.html'), 'utf8')).toBe(OLD)
    // 收件箱里那张照旧列在收件箱（不挂、不挪）
    await leftView(page, '文件')
    if ((await row(page, '收件箱').getAttribute('aria-expanded')) !== 'true') await row(page, '收件箱').click()
    await expect(row(page, '收件箱/以前收件箱的图.html')).toBeVisible()
  } finally {
    await run.close()
  }
})

test('旁支的问话：交给 AI 的话开头也写【出图存哪】（这段对话挂着的那篇旁边）', async () => {
  const run = await start()
  const { page } = run
  try {
    await openNote(page, 'Emo-14 皮肤电 笔记')
    await openAi(page)
    await ask(page)
    const answer = chat(page).getByTestId('ai-msg').last().locator('.txt').first()
    await selectText(page, answer, '支持向量机', '分界线')
    await page.getByRole('toolbar', { name: '选中内容' }).getByRole('button', { name: '询问 AI' }).click()
    const side = chat(page).getByRole('region', { name: '旁支' })
    const sbox = side.getByRole('textbox', { name: '问 AI' })
    await expect(sbox).toBeFocused()
    await sbox.fill('这句能画成图吗')
    await sbox.press('Enter')
    await expect.poll(() => readFileSync(run.log, 'utf8').includes('这句能画成图吗'), { timeout: 15_000 }).toBe(true)
    const turn = readFileSync(run.log, 'utf8').trim().split('\n').map((l) => JSON.parse(l) as Turn).find((t) => t.prompt.includes('这句能画成图吗'))!
    expect(turn.prompt).toContain(`【出图存哪】要把图写成库里的 .html 文件时，用户没说放哪就写进「${DIR}/」，和这段对话挂着的笔记 ${NOTE} 放在一起`)
  } finally {
    await run.close()
  }
})
