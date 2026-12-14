// 录屏 86 条里看视频时 AI 这一组（G3）：视频那一行「剪藏到」菜单的样子（CN-78，剪藏去处重新设计以后和地址栏小牌同一个菜单）、底部提示在窄栏里不截断（CN-85）、
// 框一块问就地答进文档、不再弹浮窗（CN-84 B）。视频站是本机假的（e2e/fixtures/fake-video.ts），AI 是假的（CN_AI_FAKE）。
import { expect, test, type ElectronApplication, type Page } from '@playwright/test'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import type { Server } from 'node:http'
import { join } from 'node:path'
import { launch, openNote, pane, rail, type Running, waitSaved } from './app'
import { expectPaired, openPairMenu } from './clip-web'
import { OLD_ASK_FRAME, oldAskBlock, oldAskFrame } from './fixtures/old-ask-block'
import { FAKE_VIDEO_ID, startFakeVideoSite } from './fixtures/fake-video'
import { pairWith } from './pair-web'

let server: Server
let base: string

test.beforeAll(async () => {
  ;({ server, base } = await startFakeVideoSite())
})
test.afterAll(() => server.close())

const web = (page: Page) => page.getByRole('complementary', { name: '网页' })
const strip = (page: Page) => web(page).getByRole('region', { name: '视频条' })
const env = () => ({ CN_AI_FAKE: '1', CN_AI_FAKE_DELAY_MS: '150', CN_VIDEO_TEST_ORIGIN: base })

function guest(page: Page, code: string): Promise<unknown> {
  return page.evaluate((c) => (document.querySelector('.right.web webview.on') as unknown as { executeJavaScript(c: string): Promise<unknown> }).executeJavaScript(c), code)
}

async function openVideo(page: Page) {
  await rail(page).getByRole('button', { name: '网页' }).click()
  const addr = web(page).getByRole('textbox', { name: '网址' })
  await addr.fill(`${base}/watch?v=${FAKE_VIDEO_ID}`)
  await addr.press('Enter')
  await expect(strip(page)).toBeVisible({ timeout: 15_000 })
  await expect(strip(page).getByRole('button', { name: '字幕' })).toContainText('英→中', { timeout: 15_000 })
}

async function seek(page: Page, sec: number) {
  await guest(page, `(() => { const v = document.querySelector('video'); v.currentTime = ${sec}; v.pause(); return true })()`)
  await expect.poll(async () => Math.round(Number(await guest(page, 'document.querySelector("video").currentTime')))).toBe(sec)
}

/** 交付用的截图（CN_SHOTS 给了才截）：从主进程截整个窗口，右栏网页也在里面 */
async function shot(run: Running, name: string) {
  const dir = process.env.CN_SHOTS
  if (!dir) return
  await run.page.waitForTimeout(250)
  const b64 = await run.app.evaluate(async ({ BrowserWindow }) => (await BrowserWindow.getAllWindows()[0]!.webContents.capturePage()).toPNG().toString('base64'))
  writeFileSync(join(dir, `${name}.png`), Buffer.from(b64, 'base64'))
}

async function setWindowWidth(app: ElectronApplication, w: number) {
  await app.evaluate(({ BrowserWindow }, width) => {
    const win = BrowserWindow.getAllWindows()[0]!
    const [, h] = win.getSize()
    win.setSize(width, h!)
  }, w)
}

/** 这个视频站和这一篇配成一对（剪藏去处 2026-11-27）；先打开那篇再配，网页不跟着跳到网站首页 */
const pickNote = (run: Running, path: string) => pairWith(run, path, `${base}/watch?v=${FAKE_VIDEO_ID}`)

test('CN-78：视频那一行的「剪藏到」菜单和剪藏小窗配对那一行的 ⌄ 同一个（240 宽起、圆角 12、行 30 高无边框、图标在前）', async () => {
  const run = await launch({ '看视频的笔记.md': '# 看视频的笔记\n\n' }, env())
  const { page } = run
  try {
    await openNote(page, '看视频的笔记')
    await pickNote(run, '看视频的笔记.md')
    await openVideo(page)
    // 视频条右端的「剪藏到」拿掉了（task-m73jf），剪藏小窗配对那一行的 ⌄ 是同一个菜单
    await expectPaired(page, '看视频的笔记')
    const menu = await openPairMenu(page)
    await expect(menu).toBeVisible()
    // 2026-12-11 起和剪藏小窗配对那一行的 ⌄、笔记标题下「对着看」是同一个菜单（task-m73jf）：240 宽起、圆角 12、行 30 高无边框、图标在前
    const m = await menu.evaluate((el) => {
      const pop = el.closest('.shell-menu')!
      const cs = getComputedStyle(pop)
      const rows = [...el.querySelectorAll('button')].map((b) => {
        const s = getComputedStyle(b)
        const r = b.getBoundingClientRect()
        const icon = b.querySelector('svg')!.getBoundingClientRect()
        return { h: Math.round(r.height), border: s.borderTopWidth, iconX: Math.round(icon.left - r.left), text: b.textContent }
      })
      return { w: Math.round(pop.getBoundingClientRect().width), radius: cs.borderRadius, rows }
    })
    expect(m.w).toBeGreaterThanOrEqual(240)
    expect(m.radius).toBe('12px')
    for (const r of m.rows) {
      expect(r.h).toBe(30)
      expect(r.border).toBe('0px')
      expect(r.iconX).toBe(8)
    }
    expect(m.rows.map((r) => r.text?.replace(/读到.*$/, '').trim())).toEqual(['在右栏打开', expect.stringMatching(/^从头读/), '换一篇…', '新建笔记…', '解除配对'])
    await shot(run, 'CN-78-dest-menu')
  } finally {
    await run.close()
  }
})

test('CN-85：记下这一刻的提示在点它的那一栏（右栏网页）底部（task-vv9nd）：窗口宽窄不同（中间栏 420、600、900）时整句和「撤销」都在那一栏里看得全（放不下折行，不截）', async () => {
  const run = await launch({ '看视频的笔记.md': '# 看视频的笔记\n\n' }, env())
  const { page, app } = run
  try {
    await openNote(page, '看视频的笔记')
    await pickNote(run, '看视频的笔记.md')
    await openVideo(page)
    await seek(page, 1)
    await strip(page).getByRole('button', { name: '记下这一刻' }).click()
    const toast = page.locator('.vtoast')
    await expect(toast).toContainText('已记录到《看视频的笔记》 · 00:01', { timeout: 30_000 })
    const center = page.locator('main.center')
    // 每个宽度记的是不同的一秒（同一秒再记一次换掉原来那条，什么都没变时没有提交、没有「撤销」，task-b9xuk）
    const sec = { 900: 1, 600: 2, 420: 3 } as const
    for (const target of [900, 600, 420] as const) {
      // 调窗口宽，让中间栏到目标宽
      for (let i = 0; i < 4; i++) {
        const cw = (await center.boundingBox())!.width
        if (Math.abs(cw - target) < 6) break
        const ww = await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.getSize()[0]!)
        await setWindowWidth(app, Math.round(ww + target - cw))
        await page.waitForTimeout(150)
      }
      const cw = (await center.boundingBox())!.width
      expect(Math.abs(cw - target)).toBeLessThan(10)
      await page.waitForTimeout(300)
      const box = (await toast.boundingBox())!
      const at = (await page.getByTestId('toast-stack').filter({ has: toast }).getAttribute('data-at'))!
      expect(['left', 'center']).not.toContain(at)
      const grp = (await page.locator(`.win section[data-group="${at}"]`).boundingBox())!
      const cb = (await center.boundingBox())!
      // 在右栏网页那一组里，不压中间
      expect(box.x).toBeGreaterThanOrEqual(grp.x)
      expect(box.x + box.width).toBeLessThanOrEqual(grp.x + grp.width)
      expect(box.x).toBeGreaterThanOrEqual(cb.x + cb.width)
      // 整句都在（折行，没被截）
      const text = toast.getByTestId('video-toast-text')
      // 分隔号前后各一个空格（以前拆成几段摆，第二个「·」前面的空格被吃掉成了「00:01· 含此帧」）
      await expect(text).toHaveText(`已记录到《看视频的笔记》 · 00:0${sec[target]} · 含此帧和前后 4 行`)
      expect(await text.evaluate((e) => e.scrollHeight <= e.clientHeight + 1)).toBe(true)
      const undo = toast.getByRole('button', { name: '撤销' })
      await expect(undo).toBeVisible()
      const ub = (await undo.boundingBox())!
      expect(ub.x + ub.width).toBeLessThanOrEqual(box.x + box.width)
      await shot(run, `CN-85-toast-${target}`)
      // 提示 6 秒后收起：再记一次让它一直在
      if (target !== 420) {
        const next = sec[target === 900 ? 600 : 420]
        await seek(page, next)
        await strip(page).getByRole('button', { name: '记下这一刻' }).click()
        await expect(toast).toContainText(`· 00:0${next}`)
      }
    }
    void pane
  } finally {
    await run.close()
  }
})

/** ⌥D 框一块问：在画面上拖一个框，问话框里回车 */
async function boxAsk(page: Page) {
  // 点第一行字进文档：不点编辑器正中，答过一问后正中是问答块的「接着问」按钮（点了开右栏 AI、焦点进它的输入框）
  await pane(page).locator('.cm-content .cm-line').first().click()
  await page.keyboard.press('Meta+End')
  await page.keyboard.press('Alt+KeyD')
  await expect.poll(() => guest(page, `!!document.getElementById('cn-video-host').shadowRoot.querySelector('.box')`)).toBe(true)
  const wv = (await web(page).locator('webview.on').boundingBox())!
  await page.mouse.move(wv.x + 120, wv.y + 60)
  await page.mouse.down()
  await page.mouse.move(wv.x + 220, wv.y + 140, { steps: 6 })
  await page.mouse.up()
  const ask = web(page).getByRole('dialog', { name: '问 AI' })
  await expect(ask).toBeVisible()
  await ask.getByRole('textbox', { name: '想问什么' }).press('Enter')
}

// 2026-11-24 AI 对话记笔记开关：问框的问答写进那篇本身（新写法：小标题 + AI 回答框），文档里不再出占位、不再插老的问答块；
// 老文档里的问答块「接着问」照样开在右栏下格（先把那一块写进文档）
test('CN-84 B：框一块问不弹浮窗，答好写进那篇本身、老问答块不动（esc 停下这一问不记）；问答块的「接着问」和 ⌘J 开在右栏下格', async () => {
  const run = await launch({ '看视频的笔记.md': `# 看视频的笔记\n\n我先写的一句。\n\n${oldAskBlock(base)}\n`, [OLD_ASK_FRAME]: oldAskFrame() }, { ...env(), CN_AI_FAKE_ASK_MS: '1500' })
  const { page, vault } = run
  const float = page.getByRole('complementary', { name: 'AI 对话' })
  const doc = () => readFileSync(join(vault, '看视频的笔记.md'), 'utf8')
  try {
    await openNote(page, '看视频的笔记')
    await pickNote(run, '看视频的笔记.md')
    await openVideo(page)
    await seek(page, 6)
    await page.waitForTimeout(400)
    const before = doc()

    // 第一问：浮窗不出来、文档里不出占位；答好写进那篇
    await boxAsk(page)
    await expect(pane(page).locator('.cm-aiwait')).toHaveCount(0)
    await expect(float).toBeHidden()
    await expect(web(page).getByRole('dialog', { name: '问 AI' }).getByRole('button', { name: /已记进《看视频的笔记》/ })).toBeVisible({ timeout: 15_000 })
    await expect.poll(doc).toContain('### 讲解这一块')
    expect(doc()).toContain('> 框里是 i 帽和 j 帽变换后的位置。')
    await waitSaved(page)
    // 老的问答块一字不动，只多了新写的这一问
    expect(doc()).toContain(oldAskBlock(base))
    expect(doc()).toContain('我先写的一句。')
    expect(doc().match(/moment-ask/g)).toHaveLength(1)
    expect(doc()).not.toContain('AI 笔记')
    expect(existsSync(join(vault, '看视频的笔记 · AI 笔记.md'))).toBe(false)
    void before

    // 第二问：esc 停下，那篇不多东西
    await page.keyboard.press('Escape')
    await boxAsk(page)
    await page.keyboard.press('Escape')
    await expect(page.getByText('已停止，这一问未记录')).toBeVisible()
    await page.waitForTimeout(1800)
    expect(doc().match(/^### 讲解这一块$/gm)).toHaveLength(1)

    // 「接着问」：开 AI 标签，这条疑惑放进输入框当引文；不弹浮窗
    const reading = page.getByRole('complementary', { name: '边读边问 AI' })
    await pane(page).getByText('我先写的一句。').click()
    await pane(page).locator('[data-part="问答块"]').getByRole('button', { name: '接着问' }).click()
    await expect(reading).toBeVisible()
    await expect(reading.getByTestId('reading-att').locator('.ct')).toHaveText('框里这两个箭头为什么能决定整个网格怎么动？')
    await expect(float).toBeHidden()
    await shot(run, 'CN-84-followup')
    // 标签上的 × 收起；右栏开着视频时 ⌘J 开 AI 标签，不是中间栏的浮窗
    await page.getByTestId('dtab-ai').hover()
    await page.getByTestId('dtab-ai').getByRole('button', { name: '收起 AI' }).click()
    await expect(reading).toHaveCount(0)
    await pane(page).getByText('我先写的一句。').click()
    await page.keyboard.press('Meta+j')
    await expect(reading).toBeVisible()
    await expect(float).toBeHidden()
  } finally {
    await run.close()
  }
})
