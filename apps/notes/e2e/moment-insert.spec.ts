// 记下这一刻插对位置、按时间排、一条不丢（task-b9xuk）。照用户 1209 那篇视频笔记的真实顺序走：
// 文档里先有小标题、图和 AI 回答的 [!ai] 提示块，光标停在提示块里；右栏开视频，按钮和 ⌥S 各记几次（同一秒记两次、10 秒内连记三次），
// 中间在别处打字、按 ⌘Z 撤自己打的字。以前：第一次把提示块劈成两半；插完光标停在两张卡片之间的块缝上（缝撑高），下一条跟着光标插到前面去，
// 顺序反了；重记同一秒另存成 00-07-2.jpg；⌘Z 撤自己打的字时把刚记下的时刻也撤了（盘上没了，截图和「记下的时刻」还在）。
// 视频站是本机假的（e2e/fixtures/fake-video.ts，24 秒，当成 YouTube），用户的 01:47 / 02:05 / 02:13 换成 00:07 / 00:13 / 00:16。
import { expect, test, type Page } from '@playwright/test'
import { execFileSync } from 'node:child_process'
import { readdirSync, readFileSync } from 'node:fs'
import type { Server } from 'node:http'
import { join } from 'node:path'
import { editorText, launch, openNote, pane, rail, type Running } from './app'
import { FAKE_VIDEO_ID, startFakeVideoSite } from './fixtures/fake-video'
import { solidPng } from './fixtures/png'
import { pairWith } from './pair-web'
import { shotPart, shotTone, shotWindow } from './shots'

let server: Server
let base: string
test.beforeAll(async () => {
  ;({ server, base } = await startFakeVideoSite())
})
test.afterAll(() => server.close())

const web = (page: Page) => page.getByRole('complementary', { name: '网页' })
const strip = (page: Page) => web(page).getByRole('region', { name: '视频条' })
const guest = (page: Page, code: string) => page.evaluate((c) => (document.querySelector('.right.web webview.on') as unknown as { executeJavaScript(c: string): Promise<unknown> }).executeJavaScript(c), code)
const env = (more: Record<string, string> = {}) => ({ CN_AI_FAKE: '1', CN_VIDEO_TEST_ORIGIN: base, ...more })
const NOTE = 'ROC 笔记.md'
const ATT = `附件/视频/youtube-${FAKE_VIDEO_ID}`
const AI_BLOCK = '> [!ai] Claude Code\n> 逻辑回归告诉我们老鼠肥胖的概率。\n> 曲线越往右，概率越高。\n> 所以要选一个阈值来分类。'
const DOC = `# ROC 笔记\n\n## 逻辑回归\n\n![曲线](附件/curve.png)\n\n${AI_BLOCK}\n`
const disk = (vault: string) => readFileSync(join(vault, NOTE), 'utf8')
const times = (md: string) => [...md.matchAll(/<!-- moment video=\S+ t=([\d.]+)/g)].map((m) => Math.floor(Number(m[1])))

async function seek(page: Page, sec: number) {
  await guest(page, `(() => { const v = document.querySelector('video'); v.currentTime = ${sec}; v.pause(); return true })()`)
  await expect.poll(async () => Math.round(Number(await guest(page, 'document.querySelector("video").currentTime')))).toBe(sec)
}

async function openVideoPaired(run: Running) {
  const { page } = run
  await pairWith(run, NOTE, `${base}/watch?v=${FAKE_VIDEO_ID}`)
  await rail(page).getByRole('button', { name: '网页' }).click()
  const addr = web(page).getByRole('textbox', { name: '网址' })
  await addr.fill(`${base}/watch?v=${FAKE_VIDEO_ID}`)
  await addr.press('Enter')
  await expect(strip(page).getByRole('button', { name: '字幕' })).toContainText('英→中', { timeout: 20_000 })
}

const saved = (page: Page, sec: number) => expect(page.locator('.vtoast')).toContainText(`· 00:${String(sec).padStart(2, '0')}`, { timeout: 15_000 })
/** 点视频条上的「记下这一刻」 */
async function byButton(page: Page, sec: number) {
  await seek(page, sec)
  await strip(page).getByRole('button', { name: '记下这一刻' }).click()
  await saved(page, sec)
}
/** 按 ⌥S（焦点在软件里：视频条按钮上、文档里打字时） */
async function byKey(page: Page, sec: number) {
  await seek(page, sec)
  await page.keyboard.press('Alt+KeyS')
  await saved(page, sec)
}

/** 光标停在块缝上（两块之间那一个空行，不是空块、不是文末）：以前插完就停在这里，缝被撑高 */
async function caretOnGap(page: Page): Promise<boolean> {
  return pane(page)
    .locator('.cm-editor')
    .evaluate((el) => {
      const e = el as HTMLElement & { cnText: string; cnSel: { head: number } }
      const lines = e.cnText.split('\n')
      const n = e.cnText.slice(0, e.cnSel.head).split('\n').length - 1
      return n < lines.length - 1 && lines[n]!.trim() === '' && (lines[n - 1] ?? '').trim() !== '' && (lines[n + 1] ?? '').trim() !== ''
    })
}

test('照用户的真实顺序记下这一刻：不劈开 AI 回答、按时间排、重记同一秒换掉原来那条不留多余的图、⌘Z 撤自己打的字不撤时刻', async () => {
  test.setTimeout(150_000)
  const run = await launch({ [NOTE]: DOC, '附件/curve.png': solidPng(240, 120, [214, 120, 60]) }, env())
  const { page, vault } = run
  try {
    await shotTone(page)
    await openNote(page, 'ROC 笔记')
    await openVideoPaired(run)
    // 光标停在 AI 回答里
    await pane(page).getByText('曲线越往右').click()
    // 01:47：点按钮
    await byButton(page, 7)
    const gaps: boolean[] = [await caretOnGap(page)]
    // 交付截图（给了 CN_SHOTS 才截）：AI 回答那一块
    await pane(page).getByText('所以要选一个阈值来分类').scrollIntoViewIfNeeded()
    await shotPart(pane(page), 'moment-1-ai-block')
    // 十几秒后同一秒再记一次：⌥S（焦点还在刚点的按钮上，软件接）
    await byKey(page, 7)
    gaps.push(await caretOnGap(page))
    // 记完接着写想法：点文末那一行打字
    await pane(page).getByText('输入 / 插入块，或者直接写').click()
    await page.keyboard.type('00:07 的想法')
    // 02:05、02:13、再一条：10 秒内连着记，中间在标题后面打字（编辑器有没存的字），焦点在文档里按 ⌥S
    await byButton(page, 13)
    gaps.push(await caretOnGap(page))
    // 插完光标停在哪（文档没焦点时那一道插入点）
    await pane(page).locator('.cm-insertpoint').first().evaluate((el) => el.scrollIntoView({ block: 'center' }))
    await shotPart(pane(page), 'moment-2-caret')
    await pane(page).getByText('逻辑回归', { exact: true }).click()
    await page.keyboard.press('End')
    await page.keyboard.type('复习')
    await byKey(page, 16)
    gaps.push(await caretOnGap(page))
    // 隔一会儿再打（编辑器把隔了半秒以上的两次打字算两步撤销）
    await page.waitForTimeout(700)
    await page.keyboard.type('笔记')
    await byKey(page, 10)
    gaps.push(await caretOnGap(page))
    // 打错了按两下 ⌘Z：撤的是自己打的字
    await page.keyboard.press('Meta+z')
    await page.keyboard.press('Meta+z')
    await page.waitForTimeout(1500)
    await shotWindow(run, 'moment-0-window')
    await pane(page).getByText('00:07 的想法').evaluate((el) => el.scrollIntoView({ block: 'center' }))
    await shotPart(pane(page), 'moment-3-order')

    const ed = await editorText(page)
    await expect.poll(() => disk(vault)).toBe(ed)
    const md = disk(vault)
    // 1. 不劈开别的块：AI 回答的提示块一行不少、连在一起
    expect(md).toContain(AI_BLOCK)
    // 2. 按时间排
    expect(times(md)).toEqual([7, 10, 13, 16])
    // 时刻之间自己写的字跟着前一条：00:07 的想法在 00:07 和 00:10 之间
    expect(md.indexOf('00:07 的想法')).toBeGreaterThan(md.indexOf('t=7'))
    expect(md.indexOf('00:07 的想法')).toBeLessThan(md.indexOf('t=10'))
    // 3. 一条不丢：编辑器里、文件里四条都在（⌘Z 只撤了自己打的字）
    expect(times(ed)).toEqual([7, 10, 13, 16])
    expect(md).toContain('00:07 的想法')
    // 4. 同一秒重记：只有一条 00:07、一张 00-07.jpg，附件里每张图都有人用
    const imgs = readdirSync(join(vault, ATT)).filter((f) => f !== 'cover.jpg').sort()
    expect(imgs).toEqual(['00-07.jpg', '00-10.jpg', '00-13.jpg', '00-16.jpg'])
    for (const f of imgs) expect(md).toContain(`${ATT}/${f}`)
    // 「记下的时刻」和笔记对得上
    await expect(strip(page).getByRole('button', { name: '4 个时刻' })).toBeVisible()
    // 5. 插完光标不停在块缝上
    expect(gaps).toEqual([false, false, false, false, false])
  } finally {
    await run.close()
  }
})

test('记时刻的同时在别的段落打字（编辑器里有没存的字，监听晚到 3 秒）：打的字、时刻都在，光标还在打字的那一段', async () => {
  test.setTimeout(120_000)
  const run = await launch({ [NOTE]: `# ROC 笔记\n\n## 逻辑回归\n\n第一段。\n\n${AI_BLOCK}\n` }, env({ CN_WATCH_LATE_MS: '3000' }))
  const { page, vault } = run
  try {
    await openNote(page, 'ROC 笔记')
    await openVideoPaired(run)
    await pane(page).getByText('第一段。').click()
    await page.keyboard.press('End')
    for (const [i, sec] of [4, 7, 10].entries()) {
      await page.keyboard.type(`字${i}`)
      await byKey(page, sec)
      await page.keyboard.type(`后${i}`)
    }
    await page.waitForTimeout(4000)
    const ed = await editorText(page)
    expect(ed).toContain('第一段。字0后0字1后1字2后2')
    expect(times(ed)).toEqual([4, 7, 10])
    expect(ed).toContain(AI_BLOCK)
    await expect.poll(() => disk(vault), { timeout: 10_000 }).toBe(ed)
    // 每次记下都是一次提交，提交里有那一条
    const log = execFileSync('git', ['-C', vault, 'log', '--format=%s'], { encoding: 'utf8' })
    for (const s of ['00:04', '00:07', '00:10']) expect(log).toContain(`视频：记下 ${s}`)
  } finally {
    await run.close()
  }
})

test('那篇没开在中间（主进程直接改文件）：一样按时间排、同一秒重记换掉原来那条', async () => {
  const run = await launch({ [NOTE]: DOC, '别的.md': '# 别的\n\n随便写写。\n' }, env())
  const { page, vault } = run
  try {
    await openNote(page, '别的')
    await openVideoPaired(run)
    await byButton(page, 13)
    await byButton(page, 7)
    await byButton(page, 13)
    const md = disk(vault)
    expect(times(md)).toEqual([7, 13])
    expect(md).toContain(AI_BLOCK)
    expect(readdirSync(join(vault, ATT)).filter((f) => f !== 'cover.jpg').sort()).toEqual(['00-07.jpg', '00-13.jpg'])
    await expect(strip(page).getByRole('button', { name: '2 个时刻' })).toBeVisible()
  } finally {
    await run.close()
  }
})

test('点两张时刻卡之间的缝：选中离得近的那张卡，不跳过下面那张卡落到再下面的小标题', async () => {
  const K = `youtube:${FAKE_VIDEO_ID}`
  const mo = (t: number) => `<!-- moment video=${K} t=${t} -->\n[▶ 00:0${t} · Linear transformations and matrices](https://www.youtube.com/watch?v=${FAKE_VIDEO_ID}&t=${t}s)\n> **00:0${t} 一句字幕**`
  const md = `# ROC 笔记\n\n<!-- video video=${K} -->\n[Linear transformations and matrices](https://www.youtube.com/watch?v=${FAKE_VIDEO_ID})\n3Blue1Brown · 00:24\n\n${mo(4)}\n\n${mo(7)}\n\n## AI 讲解\n\n讲解正文。\n`
  const run = await launch({ [NOTE]: md }, env())
  const { page } = run
  try {
    await openNote(page, 'ROC 笔记')
    const cards = pane(page).locator('.cm-vmoment')
    await expect(cards).toHaveCount(2)
    const a = (await cards.nth(0).boundingBox())!
    const b = (await cards.nth(1).boundingBox())!
    const sel = () => pane(page).locator('.cm-editor').evaluate((el) => (el as HTMLElement & { cnSel: { anchor: number; head: number } }).cnSel)
    const range = (t: number) => {
      const from = md.indexOf(`<!-- moment video=${K} t=${t} -->`)
      return { from, to: md.indexOf('**', md.indexOf(`**00:0${t}`) + 2) + 2 }
    }
    const x = a.x + a.width / 2
    const gapTop = a.y + a.height
    const gapBottom = b.y
    expect(gapBottom - gapTop).toBeGreaterThan(2)
    // 缝的上半：选中上面那张
    await page.mouse.click(x, gapTop + (gapBottom - gapTop) * 0.25)
    const up = await sel()
    expect([Math.min(up.anchor, up.head), Math.max(up.anchor, up.head)]).toEqual([range(4).from, range(4).to])
    // 缝的下半：选中下面那张
    await page.mouse.click(x, gapTop + (gapBottom - gapTop) * 0.75)
    const down = await sel()
    expect([Math.min(down.anchor, down.head), Math.max(down.anchor, down.head)]).toEqual([range(7).from, range(7).to])
    // 缝没有被撑高
    expect((await cards.nth(1).boundingBox())!.y - ((await cards.nth(0).boundingBox())!.y + a.height)).toBeLessThan(20)
  } finally {
    await run.close()
  }
})

test('光标在文末连记两刻（用户 556 那张截图）：插完光标不停在卡片之间的缝上，缝不撑高，第二刻排在第一刻后面', async () => {
  const run = await launch({ [NOTE]: DOC, '附件/curve.png': solidPng(240, 120, [214, 120, 60]) }, env())
  const { page, vault } = run
  try {
    await shotTone(page)
    await openNote(page, 'ROC 笔记')
    await openVideoPaired(run)
    await pane(page).getByText('所以要选一个阈值来分类').click()
    await page.keyboard.press('Meta+End')
    await byButton(page, 4)
    const gaps = [await caretOnGap(page)]
    await byButton(page, 7)
    gaps.push(await caretOnGap(page))
    await page.waitForTimeout(2200)
    await pane(page).locator('.cm-vmoment').first().evaluate((el) => el.scrollIntoView({ block: 'center' }))
    await shotPart(pane(page), 'moment-4-gap')
    expect(gaps).toEqual([false, false])
    expect(times(disk(vault))).toEqual([4, 7])
    // 卡片和卡片之间都是矮缝（平时 12 上下，光标停上去会撑成一整行 26）
    const boxes = await pane(page).locator('.cm-vcard, .cm-vmoment').evaluateAll((els) => els.map((e) => e.getBoundingClientRect()).map((r) => [r.top, r.bottom]))
    for (let i = 1; i < boxes.length; i++) expect(boxes[i]![0]! - boxes[i - 1]![1]!).toBeLessThan(20)
  } finally {
    await run.close()
  }
})
