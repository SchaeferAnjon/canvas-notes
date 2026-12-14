/**
 * 回答里的图夹在旁支高亮中间、或在一段旁支高亮里面（task-h8qlh，用户截图「这是什么 bug」）：从图上面一段拖选到图下面一段开旁支，
 * 图头挤成一条窄竖条、往上压住正文，按钮一个压一个竖排。根因：旁支划线（@cn/ai-chat 的 side/marks.ts）按标签名单认块级，
 * 名单外的图头按钮（display:flex）被当成行内字包进 span，塞进图头那一排里，几颗按钮成了一个行内框里的几块、只能竖着排。
 * 这里在真软件里照用户的路走（拖选、询问 AI、问一句），图头在每种情况下都该和图卡同宽、贴着上沿、不压正文和图例、按钮一行；
 * 代码块、表格、整行公式、提示块夹在旁支高亮中间也一点不变形。深浅两套主题、窄宽右栏、悬停与否、旁支开着和收起都量。
 * 一律无头（CN_E2E=1）、编的样本库、假 AI 照原样吐（CN_FAKE_SCRIPT）。
 */
import { expect, type Locator, type Page, test } from '@playwright/test'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { launch, openAi, openNote, type Running, sendButton, widenRight } from './app'

test.setTimeout(300_000)

const NOTE = '情绪识别/进度与计划.md'
const chat = (page: Page) => page.getByRole('complementary', { name: 'AI 对话' })

/** 用户截图里那张：上面三颗切换按钮、图例「训练 / 测试」、一格一段视频 */
const SPLIT_FIG = [
  '<!doctype html><html><head><meta charset="utf-8"><title>三种分法对比</title><style>',
  'body{margin:0;font:13px/1.5 -apple-system,sans-serif;color:var(--cn-text)}',
  '.bt{display:flex;gap:6px;margin:4px 0}.bt button{font:inherit}',
  '#legend{display:flex;gap:12px;margin:6px 0;color:var(--cn-text-2)}',
  '.g{display:grid;grid-template-columns:repeat(12,14px);gap:3px}.g i{height:14px;border:1px solid var(--cn-text-2);border-radius:2px}.g i.t{background:var(--cn-c2)}',
  '</style></head><body><div class="bt"><button>K 折（K=4）</button><button>留一段视频</button><button>留一个人</button></div>',
  '<div id="legend"><span>■ 训练</span><span>■ 测试</span><span>□ 这一轮不用</span></div><div class="g" id="g"></div>',
  "<script>const g=document.getElementById('g');for(let i=0;i<72;i++){const c=document.createElement('i');if(i%12===0)c.className='t';g.appendChild(c)}</script>",
  '</body></html>',
].join('')

const FIG_TEXT = [
  '所以留一就是 K 等于样本数的交叉验证，不是另一种方法。',
  '',
  '真正要看的是「留出去的那一份是什么」。下图画的是三种分法，每一格是一个人看的一段视频（示意图，只画了 6 个人、每人 12 段）：',
  '',
  '```html',
  SPLIT_FIG,
  '```',
  '',
  '切换上面三个按钮，再拖「第几轮」，看每一轮哪些格子拿去训练、哪一块拿去测试。',
  '',
  '最后一段，不划。',
].join('\n')

const BLOCKS_TEXT = [
  '代码块前面一段。',
  '',
  '```python',
  'for k in range(4):',
  '    train(k)',
  '```',
  '',
  '代码块后面一段。',
  '',
  '表格前面一段。',
  '',
  '| 分法 | 训练 | 测试 |',
  '|---|---|---|',
  '| K 折 | 27 | 9 |',
  '| 留一 | 35 | 1 |',
  '',
  '表格后面一段。',
  '',
  '公式前面一段。',
  '',
  '$$J(w,b) = \\frac{1}{2}w^2 + C\\sum_i \\xi_i$$',
  '',
  '公式后面一段。',
  '',
  '提示块前面一段。',
  '',
  '> [!note] 提示块',
  '> 提示块里一句。',
  '',
  '提示块后面一段。',
].join('\n')

async function start(tone: 'light' | 'dark'): Promise<Running> {
  const dir = mkdtempSync(join(tmpdir(), 'cn-h8qlh-'))
  const script = join(dir, 'script.json')
  writeFileSync(
    script,
    JSON.stringify([
      { say: '三种分法画个图', steps: [{ say: FIG_TEXT }] },
      { say: '几种块', steps: [{ say: BLOCKS_TEXT }] },
    ]),
  )
  const run = await launch({ [NOTE]: '# 进度与计划\n\n读 ASCERTAIN 的 7.1 节。\n' }, { CN_AI_FAKE: '1', CN_FAKE_SCRIPT: script, CN_FAKE_SAY_MS: '0', CN_AI_FAKE_ASK_MS: '0' }, (v) => {
    const ud = join(v, '..', 'user-data')
    mkdirSync(ud, { recursive: true })
    writeFileSync(join(ud, 'settings.json'), JSON.stringify({ appearance: { followSystem: false, skin: tone === 'dark' ? 'pine' : 'mint', frame: 'b' } }))
  })
  await run.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setContentSize(1440, 900))
  await openNote(run.page, '进度与计划')
  await openAi(run.page)
  return run
}

async function ask(page: Page, q: string): Promise<Locator> {
  // 旁支开着时它自己也有一个输入框（在回答里，排在前面）：主对话的是最后那个
  const box = chat(page).getByRole('textbox', { name: '问 AI' }).last()
  const msgs = chat(page).getByTestId('ai-msg')
  const n = await msgs.count()
  await box.fill(q)
  await box.press('Enter')
  await expect(msgs).toHaveCount(n + 1)
  await expect(sendButton(chat(page)).last()).toBeVisible({ timeout: 30_000 })
  // 固定第几条（last() 会跟着以后的回答走）
  return msgs.nth(n)
}

/** 在 scope 里从 from 那几个字拖选到 to 那几个字（鼠标真拖，中间跨过图） */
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
      // 整段选区都放进看得见的地方：先让开头那一段靠上
      ;(s![0].parentElement as HTMLElement).scrollIntoView({ block: 'start' })
      const rs = r.getClientRects()
      const f = rs[0]!
      const l = rs[rs.length - 1]!
      return [f.left + 1, f.top + f.height / 2, l.right - 1, l.top + l.height / 2]
    },
    [from, to],
  )
  await page.mouse.move(pts[0]!, pts[1]!)
  await page.mouse.down()
  await page.mouse.move(pts[2]!, pts[3]!, { steps: 10 })
  await page.mouse.up()
}

/** 从 from 拖选到 to、点「询问 AI」、问一句，等旁支答完 */
async function openSide(page: Page, answer: Locator, from: string, to: string, q: string) {
  const bar = page.getByRole('toolbar', { name: '选中内容' })
  for (let i = 0; i < 3 && !(await bar.isVisible()); i++) {
    await selectText(page, answer.locator('.txt').first(), from, to)
    await bar.waitFor({ timeout: 2000 }).catch(() => undefined)
  }
  await bar.getByRole('button', { name: '询问 AI' }).click()
  const side = chat(page).getByRole('region', { name: '旁支' })
  const sbox = side.getByRole('textbox', { name: '问 AI' })
  await expect(sbox).toBeFocused()
  await sbox.fill(q)
  await sbox.press('Enter')
  await expect(side.getByTestId('side-msg').last()).toBeVisible({ timeout: 20_000 })
  await expect(sendButton(chat(page)).last()).toBeVisible({ timeout: 20_000 })
  return side
}

/** 收起旁支（右栏底下的输入框回到主对话） */
async function closeSide(page: Page) {
  await chat(page).getByRole('region', { name: '旁支' }).getByRole('button', { name: '收起旁支' }).first().click()
  await expect(chat(page).getByRole('region', { name: '旁支' })).toHaveCount(0)
}

/**
 * 图头该在的地方：和图卡同宽（减去两边 1 的框）、贴着图卡上沿、30 高；按钮都在图头里、同一行；
 * 不碰上一段、下一段正文，也不压图（图例在图里）。返回不对的地方（空是都对）
 */
async function headProblems(fig: Locator): Promise<string[]> {
  return fig.evaluate((card) => {
    const bad: string[] = []
    const c = card.getBoundingClientRect()
    const fb = card.querySelector('.fb')!.getBoundingClientRect()
    const near = (a: number, b: number, d = 1.5) => Math.abs(a - b) <= d
    if (!near(fb.width, c.width - 2)) bad.push(`图头宽 ${fb.width}，图卡宽 ${c.width}`)
    if (!near(fb.left, c.left + 1)) bad.push(`图头左 ${fb.left}，图卡左 ${c.left}`)
    if (!near(fb.top, c.top + 1)) bad.push(`图头上沿 ${fb.top}，图卡上沿 ${c.top}`)
    if (!near(fb.height, 30)) bad.push(`图头高 ${fb.height}`)
    const btns = [...card.querySelectorAll<HTMLElement>('.fb button')].map((b) => b.getBoundingClientRect())
    if (btns.length < 3) bad.push(`图头按钮只有 ${btns.length} 颗`)
    const mid = (r: DOMRect) => r.top + r.height / 2
    for (const r of btns) {
      if (!near(mid(r), mid(btns[0]!), 1)) bad.push(`按钮不在一行：${mid(r)} 对 ${mid(btns[0]!)}`)
      if (r.left < fb.left - 0.5 || r.right > fb.right + 0.5 || r.top < fb.top - 0.5 || r.bottom > fb.bottom + 0.5) bad.push(`按钮出了图头：${JSON.stringify(r)}`)
    }
    const hit = (a: DOMRect, b: DOMRect) => a.left < b.right - 0.5 && b.left < a.right - 0.5 && a.top < b.bottom - 0.5 && b.top < a.bottom - 0.5
    const prev = card.previousElementSibling?.getBoundingClientRect()
    const next = card.nextElementSibling?.getBoundingClientRect()
    if (prev && hit(prev, fb)) bad.push('图头压着上一段')
    if (next && hit(next, fb)) bad.push('图头压着下一段')
    const frame = card.querySelector('iframe')!.getBoundingClientRect()
    if (frame.top < fb.bottom - 0.5) bad.push(`图头压着图（图例在图里）：图头底 ${fb.bottom}，图顶 ${frame.top}`)
    if (!near(frame.width, c.width - 2 - 20, 2)) bad.push(`图宽 ${frame.width}，图卡宽 ${c.width}`)
    return bad
  })
}

/** 指着图和不指着图（图头出来、收起）都量一遍 */
async function checkFig(page: Page, fig: Locator, what: string) {
  await fig.scrollIntoViewIfNeeded()
  // 不悬停：鼠标挪到输入框上
  const box = (await chat(page).getByRole('textbox', { name: '问 AI' }).last().boundingBox())!
  await page.mouse.move(box.x + 10, box.y + 10)
  await expect.poll(() => fig.locator('.fb').evaluate((e) => getComputedStyle(e).opacity)).toBe('0')
  expect.soft(await headProblems(fig), `${what}，不悬停`).toEqual([])
  // 悬停：指着图卡里图左边的那一点留白（不是图头那一条，图头本来就在那；图本身在另一个小框里，指着它算小框的）
  const r = (await fig.boundingBox())!
  await page.mouse.move(r.x + 5, r.y + Math.min(r.height - 10, 80))
  await expect.poll(() => fig.locator('.fb').evaluate((e) => getComputedStyle(e).opacity)).toBe('1')
  expect.soft(await headProblems(fig), `${what}，悬停`).toEqual([])
}

/** 把右栏拉宽 360（默认那么窄的量完再拉） */
async function widen(page: Page) {
  const w0 = (await chat(page).boundingBox())!.width
  await widenRight(page, 360)
  await expect.poll(async () => (await chat(page).boundingBox())!.width).toBeGreaterThan(w0 + 200)
}

for (const tone of ['light', 'dark'] as const) {
  const toneName = tone === 'light' ? '浅色' : '深色'

  test(`图在一段旁支高亮里面（从图上面一段拖选到图下面一段开旁支，用户截图那样）：图头和图同宽、在图卡上沿、按钮一行，不压正文和图例（${toneName}；窄宽右栏、悬停与否、旁支开着和收起）`, async () => {
    const run = await start(tone)
    const { page } = run
    try {
      const a = await ask(page, '三种分法画个图')
      const fig = a.getByTestId('ai-fig')
      await expect(fig).toHaveAttribute('data-title', '三种分法对比')
      await checkFig(page, fig, '还没开旁支')
      await openSide(page, a, '真正要看的是', '拿去测试。', '不是有个问题，比方说 K 折叠吧')
      // 那一句划上了，开着的那条整句亮；小标一颗，在图下面那段的末尾
      await expect(a.locator('.asked.on').first()).toBeVisible()
      await expect(a.locator('.badge[data-side]')).toHaveCount(1)
      await expect(a.locator('p', { hasText: '切换上面三个按钮' }).locator('.badge[data-side]')).toHaveCount(1)
      // 图卡里一处不划（图头、图都不是一句一句的字），图上面、下面那两段划上
      await expect(fig.locator('.asked')).toHaveCount(0)
      await expect(a.locator('p', { hasText: '真正要看的是' }).locator('.asked')).toHaveCount(1)
      await checkFig(page, fig, '旁支开着（窄右栏）')
      // 收起旁支：句子只剩虚线
      await closeSide(page)
      await expect(a.locator('.asked.on')).toHaveCount(0)
      await expect(a.locator('.asked').first()).toBeVisible()
      await checkFig(page, fig, '旁支收起（窄右栏）')
      await widen(page)
      await checkFig(page, fig, '旁支收起（宽右栏）')
      // 点小标再开那条旁支
      await a.locator('.badge[data-side]').click()
      await expect(a.locator('.asked.on').first()).toBeVisible()
      await checkFig(page, fig, '旁支开着（宽右栏）')
    } finally {
      await run.close()
    }
  })

  test(`图夹在两段旁支高亮中间（图上面一段、下面一段各开一条）：图头和图同宽、在图卡上沿、按钮一行，不压正文和图例（${toneName}；窄宽右栏、悬停与否、旁支开着和收起）`, async () => {
    const run = await start(tone)
    const { page } = run
    try {
      const a = await ask(page, '三种分法画个图')
      const fig = a.getByTestId('ai-fig')
      await openSide(page, a, '真正要看的是', '每人 12 段）：', '上面这段')
      await closeSide(page)
      await openSide(page, a, '切换上面三个按钮', '拿去测试。', '下面这段')
      await expect(a.locator('.badge[data-side]')).toHaveCount(2)
      await expect(a.locator('.asked.on').first()).toBeVisible()
      await checkFig(page, fig, '下面那段的旁支开着（窄右栏）')
      await closeSide(page)
      await checkFig(page, fig, '旁支收起（窄右栏）')
      await widen(page)
      await checkFig(page, fig, '旁支收起（宽右栏）')
      // 点上面那段的小标，开上面那条
      await a.locator('.badge[data-side]').first().click()
      await expect(a.locator('.asked.on').first()).toBeVisible()
      await checkFig(page, fig, '上面那段的旁支开着（宽右栏）')
    } finally {
      await run.close()
    }
  })
}

/** 一块里每个元素（划线加进去的 span 和小标不算）相对这一块左上角的框：前后一样就是没变形 */
const shape = (block: Locator) =>
  block.evaluate((b) => {
    const o = b.getBoundingClientRect()
    const r = (e: Element) => {
      const x = e.getBoundingClientRect()
      return [x.left - o.left, x.top - o.top, x.width, x.height].map((v) => Math.round(v))
    }
    return [r(b), ...[...b.querySelectorAll('*')].filter((e) => !e.matches('.asked') && !e.closest('.badge')).map(r)]
  })

test('代码块、表格、整行公式、提示块夹在旁支高亮中间（一条旁支从块上面一段划到块下面一段）：每一块的大小、里面每个元素的位置都不变', async () => {
  const run = await start('light')
  const { page } = run
  try {
    const a = await ask(page, '几种块')
    const txt = a.locator('.txt').first()
    const blocks: [string, Locator, string, string][] = [
      ['代码块', txt.locator('pre.md-code'), '代码块前面', '代码块后面一段。'],
      ['表格', txt.locator('.md-table'), '表格前面', '表格后面一段。'],
      ['整行公式', txt.locator('.mblock'), '公式前面', '公式后面一段。'],
      ['提示块', txt.locator('.md-callout'), '提示块前面', '提示块后面一段。'],
    ]
    const before: unknown[] = []
    for (const [, b] of blocks) before.push(await shape(b))
    for (const [name, , from, to] of blocks) {
      await openSide(page, a, from, to, `${name}这里问一句`)
      await closeSide(page)
    }
    await expect(a.locator('.badge[data-side]')).toHaveCount(4)
    for (const [i, [name, b]] of blocks.entries()) {
      // 这一块里真划上了（不是因为没划才没变形）
      await expect(b.locator('.asked').first(), `${name}里划上了`).toBeAttached()
      expect.soft(await shape(b), `${name}不变形`).toEqual(before[i])
    }
  } finally {
    await run.close()
  }
})
