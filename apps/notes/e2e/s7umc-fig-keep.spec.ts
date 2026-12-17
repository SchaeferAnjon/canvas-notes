/**
 * 库里文件一变，答完的回答不整块重画（task-s7umc）：回答里能拖滑块的网页图不重新加载、拖过的值还在；回答里提到的那篇新建出来，名字照样变成链接；
 * 回答上划着旁支小标时也一样（小标还在、不出 React 的 removeChild / insertBefore 报错）。
 * 以前回答外面那层拿「回答的字 + 认链接的指纹（含库里文件个数）」当 key，新建一篇、同步拉下文件、问框把图存进库，整块换掉，图回到初始状态。
 * 视频问框那一处（答完把图存进库）在 9pkxa-more.spec.ts 里断言；白板上的 AI 总结卡（同视频问框一层，side/file-side.tsx 的 SideText）在这里末一条。
 * 照用户的路走：右栏 AI 对话、读 PDF 的问框各问一句出图 → 开一条旁支 → 拖滑块 → 左栏「新建笔记」新建一篇、打上名字（读 PDF 那条是库里多出一篇，像同步拉下来）
 * → 图还是那个元素、滑块还在、名字成了链接。
 * 一律无头（CN_E2E=1）、编的样本库、假 AI 照原样吐（CN_FAKE_SCRIPT）。
 */
import { expect, type Frame, type Locator, type Page, test } from '@playwright/test'
import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { acts, launch, openAi, openNote, rail, type Running, sendButton, tabOn } from './app'
import { board } from './fixtures/board-doc'
import { LECTURE } from './fixtures/pdf'

test.setTimeout(240_000)

const NEW_NAME = '马路复习'
const PDF = '课程/线代/第3讲.pdf'
const files = { '随手记.md': '# 随手记\n\n一段字。\n', [PDF]: LECTURE }

/** 一张能拖滑块的图：拖了 #v 跟着写值 */
const SLIDER = [
  '<!doctype html><html><head><meta charset="utf-8"><title>拖一下路宽</title></head><body>',
  '<input id="c" type="range" min="0" max="100" value="20" style="width:260px"> <span id="v">20</span>',
  "<script>const c=document.getElementById('c');c.addEventListener('input',()=>{document.getElementById('v').textContent=c.value})</script>",
  '</body></html>',
].join('')

const ASK = '画一张能拖的马路图'
const SIDE_Q = '这句再说说'
const ANSWER = [`先看图，做完记进《${NEW_NAME}》。`, '', '```html', SLIDER, '```', '', '路宽跟着 C 变窄，罚得越重路越窄。'].join('\n')

function script(): string {
  const f = join(mkdtempSync(join(tmpdir(), 'cn-s7umc-')), 'script.json')
  // 旁支那一问的话里也带着原来的回答：写在前面先认
  writeFileSync(f, JSON.stringify([{ say: SIDE_Q, steps: [{ say: '罚分加重时，模型宁可把路修窄。' }] }, { say: ASK, steps: [{ say: ANSWER }] }]))
  return f
}

/** 在 scope 里用鼠标从 from 拖选到 to（真拖） */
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
      ;(s![0].parentElement as HTMLElement).scrollIntoView({ block: 'center' })
      const rs = r.getClientRects()
      const f = rs[0]!
      const l = rs[rs.length - 1]!
      return [f.left + 1, f.top + f.height / 2, l.right - 1, l.top + l.height / 2]
    },
    [from, to],
  )
  await page.mouse.move(pts[0]!, pts[1]!)
  await page.mouse.down()
  await page.mouse.move(pts[2]!, pts[3]!, { steps: 8 })
  await page.mouse.up()
}

/** 选一句、点「询问 AI」、问一句，等答完再收起：那句划着虚线、后面一个小标 */
async function sideOn(page: Page, panel: Locator, txt: Locator, from = '路宽跟着', to = '变窄', n = 1) {
  const bar = page.getByRole('toolbar', { name: '选中内容' })
  for (let i = 0; i < 3 && !(await bar.isVisible()); i++) {
    await selectText(page, txt, from, to)
    await bar.waitFor({ timeout: 2000 }).catch(() => undefined)
  }
  await bar.getByRole('button', { name: '询问 AI' }).click()
  const side = panel.getByRole('region', { name: '旁支' })
  const box = side.getByRole('textbox', { name: '问 AI' })
  await expect(box).toBeFocused()
  await box.fill(SIDE_Q)
  await box.press('Enter')
  await expect(side.getByTestId('side-msg').last()).toContainText('宁可把路修窄', { timeout: 30_000 })
  await expect(sendButton(panel).last()).toBeVisible({ timeout: 30_000 })
  await side.getByRole('button', { name: '收起旁支' }).first().click()
  await expect(side).toHaveCount(0)
  await expect(txt.locator('.asked')).toHaveCount(n)
  await expect(txt.locator('.badge')).toHaveCount(n)
}

/** 图里那一页（沙箱小框） */
async function frameOf(el: Locator): Promise<Frame> {
  const h = (await el.elementHandle())!
  let fr: Frame | null = null
  await expect.poll(async () => !!(fr = await h.contentFrame()) && (await fr.url()).startsWith('cn-file://'), { timeout: 15_000 }).toBe(true)
  await fr!.waitForLoadState()
  await expect(fr!.locator('#c')).toBeVisible()
  return fr!
}

/** 真拖滑块往右，返回拖到的值 */
async function drag(page: Page, el: Locator): Promise<string> {
  const fr = await frameOf(el)
  const s = (await fr.locator('#c').boundingBox())!
  await page.mouse.move(s.x + s.width * 0.2, s.y + s.height / 2)
  await page.mouse.down()
  await page.mouse.move(s.x + s.width * 0.8, s.y + s.height / 2, { steps: 8 })
  await page.mouse.up()
  await expect.poll(() => fr.locator('#v').textContent()).not.toBe('20')
  const v = (await fr.locator('#v').textContent())!
  expect(Number(v)).toBeGreaterThan(50)
  return v
}

/** 左栏「新建笔记」新建一篇、打上名字：收件箱里多一篇 */
async function newNote(run: Running) {
  const { page, vault } = run
  await page.locator('aside.side').getByRole('button', { name: '新建笔记' }).click()
  await expect(tabOn(page)).toHaveText('未命名')
  await page.keyboard.type(NEW_NAME)
  await page.keyboard.press('Enter')
  await expect(tabOn(page)).toHaveText(NEW_NAME)
  await expect.poll(() => existsSync(join(vault, `收件箱/${NEW_NAME}.md`)), { timeout: 15_000 }).toBe(true)
}

/**
 * 新建以后：图还是原来那个元素（拖之前打的记号还在）、滑块还是拖到的值；名字成了链接；小标还在
 * （记号打在 iframe 上：整块换掉的话新画的 iframe 没有它，小框也重新加载回到 20）
 */
async function kept(page: Page, txt: Locator, value: string, asked = ['路宽跟着 C 变窄，'], shot = '') {
  await expect(txt.locator('a.cite', { hasText: NEW_NAME })).toHaveCount(1, { timeout: 15_000 })
  // 换块是同一次更新里的事：链接出来以后再等一会儿，图要是被换了也该换完了
  await page.waitForTimeout(800)
  // CN_SHOTS（目录）+ CN_SHOTS_TAG（修前 / 修后）：新建以后截这条回答，交付页并排用
  if (process.env.CN_SHOTS && shot) {
    await txt.locator('[data-testid=ai-fig]').scrollIntoViewIfNeeded()
    await page.waitForTimeout(600)
    await txt.screenshot({ path: join(process.env.CN_SHOTS, `${shot}-${process.env.CN_SHOTS_TAG ?? 'x'}.png`) })
  }
  const now = await (await frameOf(txt.getByTestId('ai-fig-frame'))).locator('#v').textContent()
  console.log(`新建以后：滑块 ${now}（拖到 ${value}），图框${(await txt.locator('iframe[data-s7umc="before"]').count()) ? '没换' : '换了'}`)
  await expect(txt.locator('iframe[data-s7umc="before"]')).toHaveCount(1)
  const fr = await frameOf(txt.locator('iframe[data-s7umc="before"]'))
  expect(await fr.locator('#v').textContent()).toBe(value)
  expect(await fr.locator('#c').inputValue()).toBe(value)
  await expect(txt.locator('.asked')).toHaveText(asked)
  await expect(txt.locator('.badge')).toHaveText(asked.map(() => '1'))
}

function watchErrors(page: Page): string[] {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(String(e)))
  page.on('console', (m) => m.type() === 'error' && /removeChild|insertBefore|NotFoundError/.test(m.text()) && errors.push(m.text()))
  return errors
}

const chat = (page: Page) => page.getByRole('complementary', { name: 'AI 对话' })
const reading = (page: Page) => page.getByRole('complementary', { name: '边读边问 AI' })

test('右栏 AI 对话：回答里的图拖过滑块、划着旁支小标，新建回答里提到的那篇：图不重新加载、滑块还在、名字成了链接、小标还在', async () => {
  const run = await launch(files, { CN_AI_FAKE: '1', CN_FAKE_SCRIPT: script(), CN_FAKE_SAY_MS: '0', CN_AI_FAKE_ASK_MS: '0' })
  const { page } = run
  const errors = watchErrors(page)
  try {
    await run.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setContentSize(1440, 900))
    await openNote(page, '随手记')
    await openAi(page)
    const box = chat(page).getByRole('textbox', { name: '问 AI' })
    await box.fill(ASK)
    await box.press('Enter')
    const msg = chat(page).getByTestId('ai-msg').last()
    await expect(msg).toContainText('罚得越重路越窄', { timeout: 30_000 })
    await expect(sendButton(chat(page))).toBeVisible({ timeout: 30_000 })
    const txt = msg.locator('.txt')
    // 名字还不是链接：库里没有这一篇
    await expect(txt.locator('a.cite', { hasText: NEW_NAME })).toHaveCount(0)
    // 两句开旁支：一句是后来要变成链接的那句（React 要在划过的字里改出一个链接），一句在图下面
    await sideOn(page, chat(page), txt, '做完记进', '复习》', 1)
    await sideOn(page, chat(page), txt, '路宽跟着', '变窄', 2)

    const frame = txt.getByTestId('ai-fig-frame')
    await expect(frame).toHaveCount(1)
    await frame.evaluate((el) => el.setAttribute('data-s7umc', 'before'))
    const value = await drag(page, frame)
    console.log('右栏：拖到', value)

    await newNote(run)
    // 右栏还是那段对话
    await expect(chat(page).getByTestId('ai-msg').last()).toContainText('罚得越重路越窄')
    await kept(page, txt, value, [`做完记进《${NEW_NAME}》。`, '路宽跟着 C 变窄，'], '右栏')
    // 链接在划着的那句里面（划线包着它）
    await expect(txt.locator('.asked a.cite', { hasText: NEW_NAME })).toHaveCount(1)
    expect(errors).toEqual([])
  } finally {
    await run.close()
  }
})

test('读 PDF 的问框：回答里的图拖过滑块、划着旁支小标，库里多出回答里提到的那篇（同步拉下来）：图不重新加载、滑块还在、名字成了链接、小标还在', async () => {
  const run = await launch(files, { CN_AI_FAKE: '1', CN_FAKE_SCRIPT: script(), CN_FAKE_SAY_MS: '0', CN_AI_FAKE_ASK_MS: '0' })
  const { page } = run
  const errors = watchErrors(page)
  try {
    await run.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setContentSize(1440, 900))
    await page.keyboard.press('Meta+k')
    await page.getByRole('textbox', { name: '搜索笔记、输入网址或命令' }).fill('第3讲')
    await page.locator('.pal-row', { hasText: '第3讲.pdf' }).first().click()
    await expect(tabOn(page)).toHaveText('第3讲.pdf')
    if (!(await reading(page).isVisible())) await rail(page).getByRole('button', { name: '打开 AI' }).click()
    await expect(reading(page)).toBeVisible()
    const input = reading(page).getByRole('textbox', { name: '问 AI' })
    await input.fill(ASK)
    await input.press('Enter')
    const msg = reading(page).getByTestId('reading-msg').last()
    await expect(msg).toContainText('罚得越重路越窄', { timeout: 30_000 })
    await expect(msg.getByTestId('reading-ans-acts')).toBeVisible({ timeout: 30_000 })
    const txt = msg.locator('.txt')
    await expect(txt.locator('a.cite', { hasText: NEW_NAME })).toHaveCount(0)
    await sideOn(page, reading(page), txt)

    const frame = txt.getByTestId('ai-fig-frame')
    await expect(frame).toHaveCount(1)
    await frame.evaluate((el) => el.setAttribute('data-s7umc', 'before'))
    const value = await drag(page, frame)
    console.log('读 PDF：拖到', value)

    // 这回是库外面多出来一篇（同步拉下来、别的软件写的）：PDF 一直开在中间
    mkdirSync(join(run.vault, '收件箱'), { recursive: true })
    writeFileSync(join(run.vault, `收件箱/${NEW_NAME}.md`), `# ${NEW_NAME}\n\n路宽、罚分。\n`)
    await kept(page, txt, value, undefined, '读PDF')
    expect(errors).toEqual([])
  } finally {
    await run.close()
  }
})

const BOARD = '课程/马路白板.md'
const BOARD_MD = ['---', 'type: board', '---', '# 马路白板', '', '<!-- card id=s1 ai=2026-12-15 -->', '> [!ai] AI 总结', `> 这块白板讲了马路：路宽跟着 C 变窄，罚得越重路越窄。做完记进《${NEW_NAME}》。`, ''].join('\n')

test('白板上的 AI 总结卡（和视频问框同一层）：划着旁支小标，库里多出卡里提到的那篇：卡里的字不整块重画、名字成了链接、小标还在', async () => {
  const run = await launch({ [BOARD]: BOARD_MD }, { CN_AI_FAKE: '1' })
  const { page } = run
  const errors = watchErrors(page)
  try {
    await run.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setContentSize(1440, 900))
    await openNote(page, '马路白板')
    if ((await acts(page).getByRole('tab', { name: '白板' }).getAttribute('aria-selected')) !== 'true') await acts(page).getByRole('tab', { name: '白板' }).click()
    const card = board(page).locator('.db-card[aria-label="AI 总结"]')
    const body = card.locator('.side-text')
    await expect(body).toContainText('罚得越重路越窄')
    await expect(body.locator('a.cite', { hasText: NEW_NAME })).toHaveCount(0)
    // 卡里拖选一句 → 询问 AI → 问一句，答完收起
    const bar = page.getByRole('toolbar', { name: '选中内容' })
    for (let i = 0; i < 3 && !(await bar.isVisible()); i++) {
      await selectText(page, body, '路宽跟着', '变窄')
      await bar.waitFor({ timeout: 2000 }).catch(() => undefined)
    }
    await bar.getByRole('button', { name: '询问 AI' }).click()
    await page.keyboard.insertText(SIDE_Q)
    await page.keyboard.press('Enter')
    const side = card.getByRole('region', { name: '旁支' })
    await expect(side.getByTestId('side-msg').last()).toContainText('旁支的回答', { timeout: 30_000 })
    await page.keyboard.press('Escape')
    await page.keyboard.press('Escape')
    await expect(side).toHaveCount(0)
    await expect(body.locator('.asked')).toHaveText(['路宽跟着 C 变窄，'])
    await expect(body.locator('.badge')).toHaveText('1')

    // 卡里画好的那一块打个记号：整块重画的话新画的没有它
    await body.locator('.md').first().evaluate((el) => el.setAttribute('data-s7umc', 'kept'))
    mkdirSync(join(run.vault, '收件箱'), { recursive: true })
    writeFileSync(join(run.vault, `收件箱/${NEW_NAME}.md`), `# ${NEW_NAME}\n\n路宽、罚分。\n`)
    await expect(body.locator('a.cite', { hasText: NEW_NAME })).toHaveCount(1, { timeout: 15_000 })
    await page.waitForTimeout(800)
    await expect(body.locator('.md[data-s7umc="kept"]')).toHaveCount(1)
    await expect(body.locator('.asked')).toHaveText(['路宽跟着 C 变窄，'])
    await expect(body.locator('.badge')).toHaveText('1')
    expect(errors).toEqual([])
  } finally {
    await run.close()
  }
})
