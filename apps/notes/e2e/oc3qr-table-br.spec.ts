/**
 * task-oc3qr 续：表格一格里的 <br> 画成换行。以前文档里的表格把「摘要第一段<br>引言第二段」原样露成字
 * （AI 回答、白板卡、导出 PDF 里的表格也一样）；md 表格一格只能写一行，换行就写成 <br>（GitHub、Obsidian、备忘录导入都这样写）。
 * 现在文档里的表格、AI 回答里的表格都在 <br> 处断开（@cn/format 的 cellLines / CELL_BR，同一个认法），文件里照原样留着 <br>。
 * 真点：打开一篇带 <br> 的表，那一格是两行、不露「<br>」；点进格子改字时也是两行，在第二行后面打字，存盘后 <br> 还在原处；
 * 只点进点出文件一字节不变；AI 回答里同一张表也是两行。
 */
import { expect, type Page, test } from '@playwright/test'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { gitStatus, launch, openAi, openNote, pane, type Running, waitSaved } from './app'
import { shotPart, shotTone } from './shots'

const TABLE = ['| 问题 | 在 ASCERTAIN 里去哪找 |', '| --- | --- |', '| 任务是什么 | 摘要第一段<br>引言第二段 |', '| 怎么评价 | 第 5 节<br/>表 2<BR />图 4 |'].join('\n')
const NOTE = `# 进度与计划\n\n## 读论文第一层：四个问题\n\n${TABLE}\n\n最后一段。\n`

const table = (page: Page) => pane(page).locator('[data-part="表格"]').first()
const cell = (page: Page, row: number, col: number) => table(page).locator(`[data-row="${row}"][data-col="${col}"]`)
const file = (run: Running) => readFileSync(join(run.vault, '进度与计划.md'), 'utf8')
/** 一格里每一行字（按 <br> 元素断开） */
const linesIn = (page: Page, row: number, col: number) =>
  cell(page, row, col).evaluate((el) => {
    const out = ['']
    const walk = (n: Node) => {
      for (const c of n.childNodes) {
        if (c.nodeName === 'BR') out.push('')
        else if (c.nodeType === 3) out[out.length - 1] = out[out.length - 1]! + (c.textContent ?? '')
        else walk(c)
      }
    }
    walk(el.querySelector('.cm-cellin') ?? el)
    return out.map((s) => s.trim())
  })

test('文档里的表格：<br> 画成换行、不露成字；点进格子改字也是几行，打的字存进去 <br> 还在原处；只点进点出文件一字节不变', async () => {
  const run = await launch({ '进度与计划.md': NOTE })
  const { page } = run
  try {
    await openNote(page, '进度与计划')
    await expect(table(page).locator('tbody tr')).toHaveCount(2)
    await expect(table(page)).not.toContainText('<br')
    await expect(table(page)).not.toContainText('<BR')
    expect(await linesIn(page, 0, 1)).toEqual(['摘要第一段', '引言第二段'])
    expect(await linesIn(page, 1, 1)).toEqual(['第 5 节', '表 2', '图 4'])
    // 两行真的上下排着：第二行在第一行下面
    const tops = await cell(page, 0, 1).evaluate((el) => {
      const r = document.createRange()
      const t = [...el.querySelectorAll('*'), el].flatMap((e) => [...e.childNodes]).filter((n) => n.nodeType === 3 && n.textContent!.trim())
      return t.map((n) => (r.selectNodeContents(n), Math.round(r.getBoundingClientRect().top)))
    })
    expect(tops[1]!).toBeGreaterThan(tops[0]! + 10)

    // 打开就不改文件
    await page.waitForTimeout(600)
    expect(file(run)).toBe(NOTE)
    expect(gitStatus(run.vault)).toBe('')

    // 点进「引言第二段」的末尾：改字时也是两行，不露 <br>
    const td = cell(page, 0, 1)
    const p = await td.evaluate((el) => {
      const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT)
      for (let n = walk.nextNode(); n; n = walk.nextNode()) {
        const at = n.textContent!.indexOf('第二段')
        if (at < 0) continue
        const r = document.createRange()
        r.setStart(n, at + 2)
        r.setEnd(n, at + 3)
        const b = r.getBoundingClientRect()
        return { x: b.right - 1, y: b.top + b.height / 2 }
      }
      throw new Error('没找到')
    })
    await page.mouse.click(p.x, p.y)
    await expect(td.locator('.cm-cellin')).toHaveCount(1)
    expect(await linesIn(page, 0, 1)).toEqual(['摘要第一段', '引言第二段'])
    await expect(td).not.toContainText('<br')
    await page.keyboard.press('End')
    await page.keyboard.type('和结论')
    // ← 一下跨过 <br> 到上一行末尾，打的字落在第一行
    await page.keyboard.press('Home')
    await page.keyboard.press('ArrowLeft')
    await page.keyboard.type('（首段）')
    await pane(page).locator('.cm-line', { hasText: '最后一段。' }).click()
    await waitSaved(page)
    expect(file(run)).toBe(NOTE.replace('摘要第一段<br>引言第二段', '摘要第一段（首段）<br>引言第二段和结论'))
    expect(await linesIn(page, 0, 1)).toEqual(['摘要第一段（首段）', '引言第二段和结论'])

    // 只点进点出另一格：文件一字节不变
    const before = file(run)
    await cell(page, 1, 1).click()
    await page.keyboard.press('Escape')
    await pane(page).locator('.cm-line', { hasText: '最后一段。' }).click()
    await page.waitForTimeout(600)
    expect(file(run)).toBe(before)
  } finally {
    await run.close()
  }
})

test('AI 回答里的表格：<br> 画成换行、不露成字（和文档里的表格同一个认法）', async () => {
  mkdirSync(test.info().outputDir, { recursive: true })
  const script = join(test.info().outputDir, 'script.json')
  writeFileSync(script, JSON.stringify([{ say: '列一张表', steps: [{ say: `照这张表：\n\n${TABLE}\n` }] }]))
  const run = await launch({ '进度与计划.md': NOTE }, { CN_AI_FAKE: '1', CN_FAKE_SCRIPT: script })
  const { page } = run
  try {
    await openNote(page, '进度与计划')
    await openAi(page)
    const chat = page.getByRole('complementary', { name: 'AI 对话' })
    const ta = chat.getByRole('textbox', { name: '问 AI' })
    await ta.fill('列一张表')
    await ta.press('Enter')
    const t = chat.getByTestId('ai-msg').last().locator('table')
    await expect(t).toBeVisible({ timeout: 15_000 })
    await expect(t.locator('td').nth(3)).toContainText('图 4')
    await expect(t).not.toContainText('<br')
    await expect(t.locator('td').nth(1).locator('br')).toHaveCount(1)
    await expect(t.locator('td').nth(3).locator('br')).toHaveCount(2)
  } finally {
    await run.close()
  }
})

// 交付截图（CN_SHOTS=<目录> 才跑；CN_SHOT_TONE=dark 深色；CN_E2E_MAIN 指着修前那份就是修前）：文档里带 <br> 的那张表
test('截图：文档里带 <br> 的表格', async () => {
  test.skip(!process.env.CN_SHOTS, '只在截交付图时跑')
  const run = await launch({ '进度与计划.md': NOTE })
  const { page } = run
  try {
    await run.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setContentSize(1440, 900))
    await shotTone(page)
    await openNote(page, '进度与计划')
    await expect(table(page).locator('tbody tr')).toHaveCount(2)
    await shotPart(page.locator('main.center'), 'table-br')
  } finally {
    await run.close()
  }
})
