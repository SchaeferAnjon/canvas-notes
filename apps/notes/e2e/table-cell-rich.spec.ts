/**
 * 文档表格的格子点进去编辑时也不露记号（用户看了 0.5.15 补丁的交付页选 B）：看到的和不编辑时一样，加粗就是加粗、链接就是链接，
 * 光标在里面照常打字、删字、选字，文件里照旧存 Markdown 记号。
 * 真点：点进带加粗、链接、双链、删除线、代码、公式的格子，看不到 ** [ ]( ) [[ ]] ~~ `；在加粗字中间、头尾、双链后面打字，
 * 存盘后记号的位置对；←→ 跨过记号不白按，到头跨格；退格删光加粗不剩记号；⌘B ⌘Z；只点进点出文件一字节不变。
 */
import { expect, type Page, test } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { gitStatus, launch, openNote, pane, type Running, waitSaved } from './app'

test.setTimeout(180_000)

const NOTE = `# 读书会安排

这学期每周读一章，下面是分工。

| 周次 | 读什么 | 谁带 | 备注 |
|---|---|---|---|
| 第 1 周 | 先读 [第三章](https://example.com/ch3) 的前半，**周五前**读完 | 小林 | 讨论记录放在 [[读书会/第三次讨论]] |
| 第 2 周 | 第四章，*可选*看附录 B | 阿哲算 $x^2$ 题 | ~~线上~~改到图书馆二楼，带上 \`notes.md\` |
| 第 3 周 | 第五章 **全文** | 小林 | **待定** |

最后一段。
`

const table = (page: Page) => pane(page).locator('[data-part="表格"]').first()
const cell = (page: Page, row: number, col: number) => table(page).locator(`[data-row="${row}"][data-col="${col}"]`)
const file = (run: Running) => readFileSync(join(run.vault, '读书会安排.md'), 'utf8')
const focus = (page: Page) =>
  page.evaluate(() => {
    const a = document.activeElement as HTMLElement | null
    const td = a?.closest('td,th') as HTMLElement | null
    if (td?.dataset.row !== undefined) return [Number(td.dataset.row), Number(td.dataset.col), a!.classList.contains('cm-cellin') ? 'edit' : 'sel']
    return a ? a.tagName.toLowerCase() : null
  })
/** 正在改的那一格里看得见的字 */
const shown = (page: Page) => page.evaluate(() => (document.activeElement as HTMLElement).textContent)

/** 点格子里某串字的第 nth 个字：右半边（光标落在它后面）或左半边 */
async function clickChar(page: Page, row: number, col: number, needle: string, nth: number, side: 'right' | 'left' = 'right') {
  const p = await cell(page, row, col).evaluate(
    (el, [needle, nth, side]) => {
      const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT)
      for (let n = walk.nextNode(); n; n = walk.nextNode()) {
        const at = n.textContent!.indexOf(needle as string)
        if (at < 0) continue
        const r = document.createRange()
        r.setStart(n, at + (nth as number))
        r.setEnd(n, at + (nth as number) + 1)
        const b = r.getBoundingClientRect()
        return { x: b.left + b.width * (side === 'right' ? 0.8 : 0.2), y: b.top + b.height / 2 }
      }
      throw new Error('格子里没有 ' + needle)
    },
    [needle, nth, side] as const,
  )
  await page.mouse.click(p.x, p.y)
  await expect.poll(() => focus(page)).toEqual([row, col, 'edit'])
}

/** 一串字在屏上的位置（编辑前后比，样子一样字就不挪） */
const charBox = (page: Page, row: number, col: number, needle: string) =>
  cell(page, row, col).evaluate((el, needle) => {
    const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT)
    for (let n = walk.nextNode(); n; n = walk.nextNode()) {
      const at = n.textContent!.indexOf(needle)
      if (at < 0) continue
      const r = document.createRange()
      r.setStart(n, at)
      r.setEnd(n, at + needle.length)
      const b = r.getBoundingClientRect()
      return { x: Math.round(b.left), y: Math.round(b.top), w: Math.round(b.width), weight: getComputedStyle(n.parentElement!).fontWeight }
    }
    return null
  }, needle)

async function open() {
  const run = await launch({ '读书会安排.md': NOTE })
  await run.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setSize(1440, 887))
  await openNote(run.page, '读书会安排')
  await expect(table(run.page).locator('tbody tr')).toHaveCount(3)
  return run
}

async function leave(page: Page) {
  await pane(page).locator('.cm-line', { hasText: '最后一段。' }).click()
  await waitSaved(page)
}

test('点进带加粗、链接的格子：看不到记号，加粗、链接的样子和位置都和不编辑时一样；在加粗字中间打字，文件里记号位置对', async () => {
  const run = await open()
  const { page } = run
  try {
    const td = cell(page, 0, 1)
    const h0 = (await td.boundingBox())!.height
    const bold0 = await charBox(page, 0, 1, '周五前')
    const link0 = await charBox(page, 0, 1, '第三章')
    expect(Number(bold0!.weight)).toBeGreaterThanOrEqual(600)

    await clickChar(page, 0, 1, '周五前', 1)
    // 编辑时看到的字和平时一样，一个记号都没有
    expect(await shown(page)).toBe('先读 第三章 的前半，周五前读完')
    await expect(td.locator('.cm-cellin b')).toHaveText('周五前')
    await expect(td.locator('.cm-cellin .cm-link')).toHaveText('第三章')
    // 字不挪、格子不变高（和不编辑时一样折行）
    expect(await charBox(page, 0, 1, '周五前')).toEqual(bold0)
    expect(await charBox(page, 0, 1, '第三章')).toEqual(link0)
    expect(Math.abs((await td.boundingBox())!.height - h0)).toBeLessThanOrEqual(1)

    // 点在「五」后面打字：落在加粗里面
    await page.keyboard.type('六')
    await expect(td.locator('.cm-cellin b')).toHaveText('周五六前')
    await leave(page)
    expect(file(run)).toBe(NOTE.replace('**周五前**', '**周五六前**'))
    // 退出编辑后画回去：和以前一样
    await expect(td.locator('b')).toHaveText('周五六前')
    await expect(td).not.toContainText('**')
    await expect(td).not.toContainText('](')
  } finally {
    await run.close()
  }
})

test('光标在记号边上：加粗字后面打的字还是加粗、前面打的是普通字；双链、链接后面打的字落在外面', async () => {
  const run = await open()
  const { page } = run
  try {
    // 「待定」后面（点「定」右半边）打字：还是加粗
    await clickChar(page, 2, 3, '待定', 1)
    await page.keyboard.type('中')
    // 回到开头（加粗字前面）打字：普通字
    await page.keyboard.press('Home')
    await page.keyboard.type('暂')
    await expect(cell(page, 2, 3).locator('.cm-cellin b')).toHaveText('待定中')
    await page.keyboard.press('Escape')
    // 双链后面打字：不改双链指的那篇
    await clickChar(page, 0, 3, '第三次讨论', 4)
    await expect(cell(page, 0, 3).locator('.cm-cellin .cm-wikilink')).toHaveText('第三次讨论')
    expect(await shown(page)).toBe('讨论记录放在 第三次讨论')
    await page.keyboard.type('（定稿）')
    await page.keyboard.press('Escape')
    // 链接后面打字：落在链接外面
    await clickChar(page, 0, 1, '第三章', 2)
    await page.keyboard.type('上')
    await leave(page)
    expect(file(run)).toBe(
      NOTE.replace('| **待定** |', '| 暂**待定中** |')
        .replace('[[读书会/第三次讨论]]', '[[读书会/第三次讨论]]（定稿）')
        .replace('[第三章](https://example.com/ch3)', '[第三章](https://example.com/ch3)上'),
    )
  } finally {
    await run.close()
  }
})

test('←→ 跨过记号不白按、到头跨到隔壁格；退格删光加粗不剩记号；⌘B 加粗、⌘Z 撤销', async () => {
  const run = await open()
  const { page } = run
  try {
    // 「第五章 全文」：开头往右走 4 下到「全」前面，再走一下在「全」后面，打字落在加粗里
    await clickChar(page, 2, 1, '第五章', 0, 'left')
    await page.keyboard.press('Home')
    for (let i = 0; i < 5; i++) await page.keyboard.press('ArrowRight')
    await page.keyboard.type('篇')
    await expect(cell(page, 2, 1).locator('.cm-cellin b')).toHaveText('全篇文')
    // 走到末尾（加粗记号前面）再按 →：看得见的字到头了，跨到右边一格
    await page.keyboard.press('End')
    await page.keyboard.press('ArrowRight')
    expect(await focus(page)).toEqual([2, 2, 'edit'])
    await page.keyboard.press('ArrowLeft')
    expect(await focus(page)).toEqual([2, 1, 'edit'])

    // 「待定」：末尾退格两下，加粗的字删光，记号一起拿掉
    await clickChar(page, 2, 3, '待定', 1)
    await page.keyboard.press('Backspace')
    await page.keyboard.press('Backspace')
    expect(await shown(page)).toBe('')
    // ⌘B：选中「小林」加粗，⌘Z 撤回，再 ⌘B
    await page.keyboard.press('Escape')
    await clickChar(page, 2, 2, '小林', 1)
    await page.keyboard.press('Shift+ArrowLeft')
    await page.keyboard.press('Shift+ArrowLeft')
    await page.keyboard.press('Meta+b')
    await expect(cell(page, 2, 2).locator('.cm-cellin b')).toHaveText('小林')
    await page.keyboard.press('Meta+z')
    await expect(cell(page, 2, 2).locator('.cm-cellin b')).toHaveCount(0)
    await page.keyboard.press('Meta+Shift+z')
    await expect(cell(page, 2, 2).locator('.cm-cellin b')).toHaveText('小林')
    await leave(page)
    const out = file(run)
    expect(out).toContain('| 第 3 周 | 第五章 **全篇文** | **小林** |  |')
    expect(out).not.toContain('****')
  } finally {
    await run.close()
  }
})

test('格子里打的字一打就进文档：没离开格子 ⌘S 存得上、关掉标签不丢；点外面时定时器晚跑，状态也不说「已存」、存完文件里有字', async () => {
  const run = await open()
  const { page } = run
  const row = (n: number) => file(run).split('\n')[6 + n]
  try {
    // 粗体前面打一句（点「周五前」的「周」左半边），不离开格子按 ⌘S
    await clickChar(page, 0, 1, '周五前', 0, 'left')
    await page.keyboard.type('最晚')
    await page.keyboard.press('Meta+s')
    await expect.poll(() => row(0)).toContain('的前半，最晚**周五前**读完')
    // 接着打，不离开格子直接关掉标签：字不丢
    await page.keyboard.type('，')
    await page.keyboard.press('Meta+w')
    await expect.poll(() => row(0)).toContain('的前半，最晚，**周五前**读完')

    // 再打开，在「待定」前面打字；把定时器往后拖（机器忙、窗口被当成看不见时浏览器会这样），点外面以后马上看：
    // 状态不能说「已存」，等存完文件里有打的字（以前字要等失焦后的定时器才写回，这里状态是「已存」、文件是旧的）
    await openNote(page, '读书会安排')
    await clickChar(page, 2, 3, '待定', 0, 'left')
    await page.keyboard.type('暂时')
    await page.evaluate(() => {
      const real = window.setTimeout
      ;(window as unknown as { setTimeout: unknown }).setTimeout = ((fn: () => void, ms?: number, ...a: unknown[]) => real(fn, Math.max(ms ?? 0, 400), ...a)) as unknown as typeof setTimeout
    })
    await pane(page).locator('.cm-line', { hasText: '最后一段。' }).click()
    expect(await page.getByTestId('save-state').getAttribute('data-state')).not.toBe('saved')
    await waitSaved(page)
    expect(row(2)).toBe('| 第 3 周 | 第五章 **全文** | 小林 | 暂时**待定** |')
  } finally {
    await run.close()
  }
})

test('删除线、行内代码、公式：编辑时也不露记号；→ 走进公式露出写法，走出去又排好；只点进点出文件一字节不变', async () => {
  const run = await open()
  const { page } = run
  try {
    await clickChar(page, 1, 3, '图书馆', 1)
    expect(await shown(page)).toBe('线上改到图书馆二楼，带上 notes.md')
    await expect(cell(page, 1, 3).locator('.cm-cellin .cm-strike')).toHaveText('线上')
    await expect(cell(page, 1, 3).locator('.cm-cellin code')).toHaveText('notes.md')
    await page.keyboard.press('Escape')

    await clickChar(page, 1, 2, '阿哲算', 2)
    const td = cell(page, 1, 2)
    await expect(td.locator('.cm-cellin .cm-math')).toHaveCount(1)
    // 「算」后面是空格，再 → 一下到公式前面，再 → 走进公式：露出写法
    await page.keyboard.press('ArrowRight')
    await page.keyboard.press('ArrowRight')
    await expect(td.locator('.cm-cellin .cm-math')).toHaveCount(0)
    expect(await shown(page)).toBe('阿哲算 $x^2$ 题')
    for (let i = 0; i < 5; i++) await page.keyboard.press('ArrowRight')
    await expect(td.locator('.cm-cellin .cm-math')).toHaveCount(1)
    await page.keyboard.press('Escape')

    // 别的格子点进点出、Tab 走到隔壁，不改字（最后一格 Tab 会加一行，那一格用 Esc）
    for (const [r, c, s] of [
      [0, 1, '前半'],
      [0, 3, '讨论记录'],
      [1, 1, '可选'],
    ] as const) {
      await clickChar(page, r, c, s, 0)
      await page.keyboard.press('Tab')
    }
    await clickChar(page, 2, 3, '待定', 0)
    await page.keyboard.press('Escape')
    await leave(page)
    await page.waitForTimeout(400)
    expect(file(run)).toBe(NOTE)
    expect(gitStatus(run.vault)).toBe('')
  } finally {
    await run.close()
  }
})
