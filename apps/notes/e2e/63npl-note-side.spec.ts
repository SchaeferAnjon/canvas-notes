// 笔记里记下的 AI 回答，旁支像右栏那样就地展开（task-63npl，设计页 ~/.dispatch/run/relay-from-dage/笔记里旁支，存法 1「原文加链接」）：
// - 「旁支不记」（看文档的默认）：右栏开过的旁支，笔记里同一句出小标、点了就地展开（现读对话），文件一个字节不变；
//   在笔记里接着问，右栏那条同时多出这一轮；右栏接着问，笔记里展开的那块跟着变；笔记里选一句新开一条，右栏同一句出小标。
// - 「旁支」开着：笔记里接着问的答完挂在 AI 回答块下面（`> [!side]` + 链回对话那一行），一次提交；右栏接着问的接在同一条后面。
// 一律无头（CN_E2E=1）、假 AI（CN_AI_FAKE=1）。
import { expect, type Locator, type Page, test } from '@playwright/test'
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { launch, openAi, openNote, pane } from './app'
import { KEY, NOTE, NOTE_MD, seedChat, SIDE_A } from './fixtures/note-side'

const chat = (page: Page) => page.getByRole('complementary', { name: 'AI 对话' })
const read = (vault: string) => readFileSync(join(vault, NOTE), 'utf8')
const git = (vault: string, ...a: string[]) => execFileSync('git', ['-C', vault, ...a], { encoding: 'utf8' }).trim()

/** 在 scope 里用鼠标从 from 拖到 to（真拖） */
async function selectText(page: Page, scope: Locator, text: string) {
  const pts = await scope.evaluate((root, a) => {
    const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
    while (w.nextNode()) {
      const n = w.currentNode as Text
      const i = n.data.indexOf(a)
      if (i < 0) continue
      const r = document.createRange()
      r.setStart(n, i)
      r.setEnd(n, i + a.length)
      const rs = r.getClientRects()
      return [rs[0]!.left + 1, rs[0]!.top + rs[0]!.height / 2, rs[rs.length - 1]!.right - 1, rs[rs.length - 1]!.top + rs[rs.length - 1]!.height / 2]
    }
    throw new Error('没找到 ' + a)
  }, text)
  await page.mouse.move(pts[0]!, pts[1]!)
  await page.mouse.down()
  await page.mouse.move(pts[2]!, pts[3]!, { steps: 8 })
  await page.mouse.up()
}

/** 在旁支那一块的输入框里问一句，等答完 */
async function askIn(side: Locator, q: string) {
  const box = side.locator('textarea')
  await box.fill(q)
  await box.press('Enter')
  await expect(side.locator('.sq', { hasText: q })).toBeVisible()
  // 假 AI 答旁支：「这是旁支的回答（从哪分叉）：讲「那一句」，问的是「…」」
  await expect(side.getByTestId('side-msg').last()).toContainText(`问的是「${q}」`, { timeout: 20_000 })
  await expect(side.getByTestId('side-msg').last()).toContainText('说完了')
}

test('旁支不记：笔记里出小标、就地展开，两边接着问互相跟着变，笔记里新开一条右栏也有；文件一个字节不变', async () => {
  test.setTimeout(180_000)
  const run = await launch({ [NOTE]: NOTE_MD }, { CN_AI_FAKE: '1' })
  const { page } = run
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(String(e)))
  try {
    await seedChat(page)
    await openNote(page, '12 数据泄露')
    const doc = pane(page)
    // 笔记里同一句后面出小标（对话里开过 1 条）
    const badge = doc.locator('.badge')
    await expect(badge).toHaveCount(1)
    await expect(badge).toHaveText('1')
    await expect(doc.locator('.asked', { hasText: 'scikit-learn' })).toBeVisible()
    // 点了：在那一段下面就地展开，问答是对话里那一条，最下面一行照右栏写
    await badge.click()
    const nside = doc.getByRole('region', { name: '旁支' })
    await expect(nside.locator('.sq')).toHaveText(['这个库是干嘛的'])
    await expect(nside.getByTestId('side-msg')).toContainText('最常用的机器学习工具包')
    await expect(nside.locator('.rec')).toHaveText('不记入笔记，随此对话保存')
    // 展开在「fit 在 scikit-learn…」那一段后面、列表前面
    const order = await doc.evaluate((root) => {
      const host = root.querySelector('.cm-side-host')!
      const lines = [...root.querySelectorAll('.cm-line')]
      const para = lines.find((l) => l.textContent?.startsWith('fit 在'))!
      const item = lines.find((l) => l.textContent?.includes('标准化时算平均值'))!
      return [para.compareDocumentPosition(host) & Node.DOCUMENT_POSITION_FOLLOWING, host.compareDocumentPosition(item) & Node.DOCUMENT_POSITION_FOLLOWING]
    })
    expect(order.every(Boolean)).toBe(true)

    // 在笔记里接着问（假 AI）：右栏那条同时多出这一轮
    await askIn(nside, '它能跑深度学习吗')
    await openAi(page)
    const right = chat(page)
    await expect(right.getByTestId('ai-msg').last().locator('.badge')).toHaveText('1')
    await right.getByTestId('ai-msg').last().locator('.badge').click()
    const rside = right.getByRole('region', { name: '旁支' })
    await expect(rside.locator('.sq')).toHaveText(['这个库是干嘛的', '它能跑深度学习吗'])
    await expect(rside.getByTestId('side-msg').last()).toContainText('问的是「它能跑深度学习吗」')

    // 右栏接着问：笔记里展开着的那块跟着变
    await askIn(rside, '那 PyTorch 呢')
    await expect(nside.locator('.sq')).toHaveText(['这个库是干嘛的', '它能跑深度学习吗', '那 PyTorch 呢'])
    await expect(nside.getByTestId('side-msg')).toHaveCount(3)
    await right.getByRole('button', { name: '收起旁支' }).first().click()

    // 笔记里选「标准化」新开一条：右栏同一句也出小标
    await nside.getByRole('button', { name: '收起旁支' }).first().click()
    await expect(nside).toHaveCount(0)
    await selectText(page, doc.locator('.cm-line', { hasText: '标准化时算平均值' }), '标准化')
    await page.getByRole('toolbar', { name: '选中内容' }).getByRole('button', { name: '询问 AI' }).click()
    await expect(nside).toBeVisible()
    await askIn(nside, '标准化和归一化有什么区别')
    await expect(doc.locator('.badge')).toHaveCount(2)
    await expect(right.getByTestId('ai-msg').last().locator('.badge')).toHaveCount(2)
    await expect(right.getByTestId('ai-msg').last().locator('.asked', { hasText: '标准化' })).toBeVisible()

    // 「旁支不记」：文件一个字节不变，也没有新提交
    await page.waitForTimeout(800)
    expect(read(run.vault)).toBe(NOTE_MD)
    expect(git(run.vault, 'status', '--porcelain')).toBe('')
    expect(git(run.vault, 'rev-list', '--count', 'HEAD')).toBe('1')
    expect(errors).toEqual([])
  } finally {
    await run.close()
  }
})

test('旁支开着：笔记里接着问的答完挂在 AI 回答块下面（链回对话），右栏接着问的接在同一条后面；小标还是 1 条', async () => {
  test.setTimeout(180_000)
  const run = await launch({ [NOTE]: NOTE_MD, '.canvas-notes/ai-note.json': JSON.stringify({ doc: { main: false, side: true } }) }, { CN_AI_FAKE: '1' })
  const { page } = run
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(String(e)))
  try {
    await seedChat(page)
    await openNote(page, '12 数据泄露')
    const doc = pane(page)
    await doc.locator('.badge').click()
    const nside = doc.getByRole('region', { name: '旁支' })
    await expect(nside.locator('.rec')).toHaveText('回答后记录到《12 数据泄露》')
    await askIn(nside, '它能跑深度学习吗')
    // 写进这篇：挂在 AI 回答块下面、自己写的字前面；链到对话里旁支那条回答（编号是这一轮的回答）
    await expect.poll(() => read(run.vault), { timeout: 15_000 }).toContain('> [!side] 它能跑深度学习吗')
    const md = read(run.vault)
    expect(md.startsWith(NOTE_MD.split('\n\n我的理解')[0]! + '\n\n> [!side] 它能跑深度学习吗\n> > scikit-learn\n>\n> #### 旁支的回答\n>\n> 这是旁支的回答（新会话，带了那段讲解）：讲「scikit-learn」，问的是「它能跑深度学习吗」。\n>\n> 第二段：说完了。\n>\n> —— [回到 AI 对话](canvas-notes://chat?key=' + encodeURIComponent(KEY) + '&msg=')).toBe(true)
    expect(md.endsWith('\n\n我的理解：先切开，再 fit。\n')).toBe(true)
    const msg = Number(/&msg=(\d+)\)\n\n我的理解/.exec(md)![1])
    expect(msg).toBeGreaterThan(SIDE_A)
    await expect.poll(() => git(run.vault, 'log', '-1', '--format=%s')).toBe('笔记：12 数据泄露 · 它能跑深度学习吗')
    // 写进去以后还是同一条：小标 1，展开着的还是两轮
    await expect(doc.locator('.badge')).toHaveText('1')
    await expect(nside.locator('.sq')).toHaveText(['这个库是干嘛的', '它能跑深度学习吗'])

    // 右栏接着问：接在同一条后面（不带那一句）
    await openAi(page)
    const right = chat(page)
    await right.getByTestId('ai-msg').last().locator('.badge').click()
    const rside = right.getByRole('region', { name: '旁支' })
    await askIn(rside, '那 PyTorch 呢')
    await expect.poll(() => read(run.vault), { timeout: 15_000 }).toContain('> [!side] 那 PyTorch 呢\n>\n> #### 旁支的回答')
    const md2 = read(run.vault)
    expect(md2.indexOf('> [!side] 那 PyTorch 呢')).toBeGreaterThan(md2.indexOf('> [!side] 它能跑深度学习吗'))
    expect(md2.match(/> > scikit-learn/g)).toHaveLength(1)
    await expect(nside.locator('.sq')).toHaveText(['这个库是干嘛的', '它能跑深度学习吗', '那 PyTorch 呢'])
    await expect(doc.locator('.badge')).toHaveText('1')
    // 文档里藏起来的几行不露出来
    await expect(doc.locator('.cm-line', { hasText: '[!side]' })).toHaveCount(0)
    expect(errors).toEqual([])
  } finally {
    await run.close()
  }
})

test('打开再保存：带旁支（存法 1 写法）的笔记打开、点开、收起、在别处打字再删掉，文件一个字节不变', async () => {
  test.setTimeout(120_000)
  const side = [
    '> [!side] 这个库是干嘛的',
    '> > scikit-learn',
    '>',
    '> 工具包。',
    '>',
    `> —— [回到 AI 对话](canvas-notes://chat?key=${encodeURIComponent(KEY)}&msg=${SIDE_A})`,
  ].join('\n')
  const md = NOTE_MD.replace('\n\n我的理解', `\n\n${side}\n\n我的理解`)
  const run = await launch({ [NOTE]: md }, { CN_AI_FAKE: '1' })
  const { page } = run
  try {
    await seedChat(page)
    await openNote(page, '12 数据泄露')
    const doc = pane(page)
    await expect(doc.locator('.badge')).toHaveText('1')
    await doc.locator('.badge').click()
    const nside = doc.getByRole('region', { name: '旁支' })
    // 文件里写着的那一轮照文件画（「工具包。」），不是对话里的原话
    await expect(nside.getByTestId('side-msg').first()).toHaveText(/^工具包。/)
    await expect(nside.getByTestId('side-msg').first()).not.toContainText('回到 AI 对话')
    await nside.getByRole('button', { name: '收起旁支' }).first().click()
    await doc.locator('.cm-line', { hasText: '我的理解' }).click()
    await page.keyboard.press('End')
    await page.keyboard.type('x')
    await page.keyboard.press('Backspace')
    await page.waitForTimeout(1500)
    expect(read(run.vault)).toBe(md)
    expect(git(run.vault, 'status', '--porcelain')).toBe('')
  } finally {
    await run.close()
  }
})
