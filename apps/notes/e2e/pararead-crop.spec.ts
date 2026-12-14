// ParaRead 框一块问记进配对笔记的图（task-up6cz，0.2.7 用户：「图片打不开：我框的」，ParaRead 写了链接、库里从没写那张图）：
// 1. 画布笔记打开 ParaRead 写的这一篇，「我框的」图都画得出来（不是「图片打不开」），论文在四层深的文件夹里、文件名带空格和括号；
// 2. 0.2.7 写下的坏链接（链接在、库里没有图）：图那一行后面一颗「重新截图」，点了照这一段页码链接里的框重截，写到链接指的那个文件，
//    图画出来，笔记的字一个不动，单独提交一次；不点不动文件。
// PR_BOX_VAULT=<ParaRead 软件真写的库>（apps/pararead/scripts/e2e/box-note.mjs 最后拷出来的「<数据目录>-cn」）时第 1 条用那一份；
// 没给时照 ParaRead 写的样子现写一份（@cn/format 的 upsertSection，ParaRead 写这一段用的同一个函数；身份、图的文件名照 ParaRead 的起法），图是 fixtures 里的 PNG。
import { expect, test, type Page } from '@playwright/test'
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { type AskSection, attachDirFor, linkTo, newReadingNote, threadId, upsertSection, withDerived } from '@cn/format'
import { gitStatus, launch, openNote, pane } from './app'
import { LECTURE } from './fixtures/pdf'

const DIR = '项目/study project 2/论文/情绪识别 Emo'
const PDF = `${DIR}/Lecture (2018) v2.pdf`
const NOTE = `${DIR}/Lecture (2018) v2 笔记.md`
const PNG = readFileSync(join(__dirname, 'fixtures/anki/p2-1.png'))
/** ParaRead 起的图名：附件/<PDF 名>/p<页>-pr-<记录号>.png（apps/pararead/src/shared/pairedNote.ts 的 boxCropPaths） */
const CROP = `${attachDirFor(PDF)}/p1-pr-msgEFaJIWR.png`

/** 在 ParaRead 里框一块问了一句（原文那张）、AI 答了：ParaRead 写进笔记的那一段；withImage：图也在库里（修好以后的样子），不然是 0.2.7 的样子（只有链接） */
function generated(withImage: boolean): { files: Record<string, Uint8Array | string>; note: string } {
  const s: AskSection = withDerived({
    id: threadId('Lecture (2018) v2-p1-pr-msgEFaJIWR'),
    file: PDF,
    page: 1,
    title: '你给我讲一下这个表',
    time: '10:10',
    rect: [0.1, 0.15, 0.8, 0.3],
    crop: CROP,
    figures: [],
    doubts: [],
    good: '',
    points: [],
    failed: [],
    rounds: 0,
    links: [],
    qas: [{ q: '你给我讲一下这个表', a: 'Table 3 列出了每个模态的特征。', sides: [] }],
    recap: 'Table 3 列出了每个模态的特征。',
  })
  const md = upsertSection(newReadingNote(PDF, new Date(Date.UTC(2026, 11, 13))), s, NOTE)
  return { files: { [PDF]: LECTURE, [NOTE]: md, ...(withImage ? { [CROP]: PNG } : {}) }, note: NOTE }
}

/** ParaRead 软件真写出来的库：PDF、笔记、附件原样拷进测试库 */
function fromPararead(dir: string): {
  files: Record<string, Uint8Array | string>
  note: string
} {
  const files: Record<string, Uint8Array | string> = {}
  const walk = (d: string) => {
    for (const f of readdirSync(d)) {
      const p = join(d, f)
      if (statSync(p).isDirectory()) walk(p)
      else files[relative(dir, p)] = readFileSync(p)
    }
  }
  walk(dir)
  const note = Object.keys(files).find((f) => f.endsWith(' 笔记.md'))
  if (!note) throw new Error(`${dir} 里要有一篇「… 笔记.md」`)
  return { files, note }
}

const base = (p: string) =>
  p
    .split('/')
    .pop()!
    .replace(/\.[^.]+$/, '')
/** 笔记里的「我框的」图：链接解出来的库里路径 */
const crops = (md: string, note: string) => [...md.matchAll(/^!\[(我框的[^\]|]*)(?:\|\d+)?\]\(([^)]+)\)$/gm)].map((m) => ({ cap: m[1]!, path: linkTo(note, m[2]!) }))
/** 文档里画出来的「我框的」图：几张、几张真画出来了（naturalWidth > 0）、几张是「图片打不开」 */
const shown = (page: Page) =>
  pane(page)
    .locator('.cm-content')
    .evaluate((el) => {
      const figs = [...el.querySelectorAll('.cm-image')]
      const framed = figs.filter((f) => f.querySelector('img.framed') || /框选截图/.test(f.textContent ?? ''))
      return {
        all: framed.length,
        drawn: framed.filter((f) => (f.querySelector('img.framed') as HTMLImageElement | null)?.naturalWidth).length,
        broken: framed.filter((f) => f.classList.contains('broken')).length,
      }
    })

test('ParaRead 框一块问写的配对笔记：画布笔记打开这篇，「我框的」图都画得出来（四层深、文件名带空格和括号）', async () => {
  const s = process.env.PR_BOX_VAULT ? fromPararead(process.env.PR_BOX_VAULT) : generated(true)
  const list = crops(String(s.files[s.note] instanceof Uint8Array ? Buffer.from(s.files[s.note] as Uint8Array).toString('utf8') : s.files[s.note]), s.note)
  expect(list.length).toBeGreaterThan(0)
  const run = await launch(s.files)
  const { page, vault } = run
  try {
    await openNote(page, base(s.note))
    // 图都读完了（画出来或者打不开）：先记下来，滚到最后一张截一张（修前那份库在这里看得到「图片打不开」），再核
    // （编辑器只画看得见的那一截，滚过以后上面的图可能不在页面里，所以先记）
    await expect.poll(async () => (await shown(page)).drawn + (await shown(page)).broken, { timeout: 20_000 }).toBe(list.length)
    const seen = await shown(page)
    await pane(page).locator('.cm-image').last().scrollIntoViewIfNeeded()
    await page.waitForTimeout(500)
    await page.screenshot({ path: test.info().outputPath('pararead-crop-shown.png') })
    for (const c of list) expect(existsSync(join(vault, c.path)), c.path).toBe(true)
    expect(seen).toMatchObject({ all: list.length, drawn: list.length, broken: 0 })
  } finally {
    await run.close()
  }
})

test('0.2.7 写下的坏链接（链接在、库里没有图）：点「重新截图」照框重截、写到链接指的那个文件，图画出来，笔记的字不动', async () => {
  const s = generated(false)
  const md = s.files[s.note] as string
  const [c] = crops(md, s.note)
  const run = await launch(s.files)
  const { page, vault } = run
  try {
    await openNote(page, base(s.note))
    const fig = pane(page).locator('.cm-image.broken', {
      hasText: '图片打不开：框选截图',
    })
    await expect(fig).toBeVisible({ timeout: 20_000 })
    const btn = fig.getByRole('button', { name: '重新截图' })
    await expect(btn).toBeVisible()
    await page.screenshot({
      path: test.info().outputPath('pararead-crop-broken.png'),
    })
    // 不点不动文件
    expect(existsSync(join(vault, c!.path))).toBe(false)
    await btn.click()
    await expect.poll(() => existsSync(join(vault, c!.path)), { timeout: 20_000 }).toBe(true)
    expect(readFileSync(join(vault, c!.path)).subarray(0, 4).toString('hex')).toBe('89504e47')
    await expect.poll(() => shown(page), { timeout: 20_000 }).toMatchObject({ all: 1, drawn: 1, broken: 0 })
    expect(readFileSync(join(vault, s.note), 'utf8')).toBe(md)
    await expect.poll(() => gitStatus(vault), { timeout: 10_000 }).toBe('')
    const { execFileSync } = await import('node:child_process')
    expect(
      execFileSync('git', ['-C', vault, 'log', '--format=%s', '-1'], {
        encoding: 'utf8',
      }).trim(),
    ).toBe('笔记：Lecture (2018) v2 重新截图')
    await page.screenshot({
      path: test.info().outputPath('pararead-crop-retaken.png'),
    })
  } finally {
    await run.close()
  }
})
