/**
 * 设计页、交付页的图（task-63npl：笔记里记下的 AI 回答，旁支像右栏那样就地展开）。只在截图时跑：CN_SHOTS=目录，
 * CN_SHOT_TONE=dark 截墨夜（不给是樱花）。平时跳过。编的库：一篇「12 数据泄露」，记着一条 AI 回答，右栏那段对话里在「scikit-learn」上开过旁支。
 * - before：笔记里只有 AI 回答（旁支不记），右栏那条旁支展开着
 * - after：笔记里那一句出小标，点开就地展开；接着问；「旁支不记」时照样展开、最下面一行写「不记入笔记，随此对话保存」
 */
import { expect, test, type Locator } from '@playwright/test'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { launch, openAi, openNote, pane, type Running } from './app'
import { DESIGN_MD, NOTE, NOTE_MD, SIDE_MD, seedChat } from './fixtures/note-side'

const DIR = process.env.CN_SHOTS
const DARK = process.env.CN_SHOT_TONE === 'dark'
const PHASE = process.env.CN_SHOT_PHASE ?? 'after'
test.skip(!DIR, '只在截交付图时跑（CN_SHOTS=目录）')
const tone = DARK ? 'dark' : 'light'
const look = (vault: string) => {
  const ud = join(dirname(vault), 'user-data')
  mkdirSync(ud, { recursive: true })
  writeFileSync(join(ud, 'settings.json'), JSON.stringify({ appearance: { followSystem: false, skin: DARK ? 'ink' : 'sakura', frame: 'b', winBg: 'aurora' } }))
}

/** 截一张；marks：要在交付页上标的框（截图像素，窗口 2 倍），写进 <名字>-<主题>.png.boxes.json */
async function shot(run: Running, name: string, marks: { n: number; at: Locator; what: string }[] = []) {
  await run.page.waitForTimeout(500)
  const b64 = await run.app.evaluate(async ({ BrowserWindow }) => (await BrowserWindow.getAllWindows()[0]!.webContents.capturePage()).toPNG().toString('base64'))
  const file = `${name}-${tone}.png`
  writeFileSync(join(DIR!, file), Buffer.from(b64, 'base64'))
  const items = []
  for (const m of marks) {
    const b = (await m.at.first().boundingBox())!
    items.push({ n: m.n, box: [b.x, b.y, b.width, b.height].map((v) => Math.round(v * 2)), what: m.what })
  }
  if (items.length) writeFileSync(join(DIR!, `${file}.boxes.json`), JSON.stringify({ size: [2880, 1774], items }, null, 1))
}

test('交付图', async () => {
  test.setTimeout(180_000)
  mkdirSync(DIR!, { recursive: true })
  // look：笔记文件里已经写着旁支（推荐的写法），设计页拿它画「记进笔记」时的样子
  const md = PHASE === 'look' ? NOTE_MD.replace('\n\n我的理解', `\n\n${SIDE_MD}\n\n我的理解`) : PHASE === 'design' ? NOTE_MD.replace('\n\n我的理解', `\n\n${DESIGN_MD}\n\n我的理解`) : NOTE_MD
  const run = await launch({ [NOTE]: md }, { CN_AI_FAKE: '1' }, look)
  const { page } = run
  try {
    await run.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setContentSize(1440, 887))
    await expect.poll(() => page.evaluate(() => innerHeight)).toBe(887)
    await seedChat(page, { more: PHASE === 'design' || PHASE === 'after' })
    await openNote(page, '12 数据泄露')
    await openAi(page)
    const chat = page.getByRole('complementary', { name: 'AI 对话' })
    const doc = pane(page)
    await expect(chat.getByTestId('ai-msg').last().locator('.txt')).toContainText('从数据里学东西')
    // 右栏：点「scikit-learn」后面的小标，旁支在那一段下面展开
    await chat.locator('.badge').first().click()
    const rside = chat.getByRole('region', { name: '旁支' })
    await expect(rside).toBeVisible()
    await doc.getByText('fit 在 scikit-learn').first().scrollIntoViewIfNeeded()

    if (PHASE === 'before') {
      await shot(run, 'before', [
        { n: 1, at: rside, what: '右栏：旁支在「scikit-learn」那一段下面展开' },
        { n: 2, at: doc.locator('.cm-line', { hasText: 'scikit-learn' }).first(), what: '笔记里同一句没有小标，看不到这条旁支' },
      ])
      return
    }

    if (PHASE === 'design') {
      // 设计页的图：软件现在已经会画文件里的旁支，只把新版要改的两处在页面上改给你看（链回对话那一行藏起来、最下面一行照右栏写）
      const tweak = (rec: string) =>
        page.evaluate((r) => {
          for (const a of document.querySelectorAll('.pane:not([hidden]) .side-inl .sa p')) if (a.textContent?.startsWith('——')) (a as HTMLElement).style.display = 'none'
          const el = document.querySelector('.pane:not([hidden]) .side-inl .rec')
          if (el) el.lastChild!.textContent = r
        }, rec)
      await chat.locator('.side-inl').getByRole('button', { name: '收起' }).first().click()
      const badges = doc.locator('.badge')
      await expect(badges).toHaveCount(2)
      await shot(run, 'design-1-badges', [
        { n: 1, at: badges.nth(0), what: '「scikit-learn」上开过 2 条旁支' },
        { n: 2, at: badges.nth(1), what: '「标准化」上开过 1 条' },
      ])
      await badges.nth(0).click()
      const nside = doc.getByRole('region', { name: '旁支' })
      // 小标打开的是这句最后开的那条；切到第一条（问过两轮的）
      await nside.locator('.chip').first().click()
      await expect(nside).toContainText('它能跑深度学习吗')
      await tweak('回答后记录到《12 数据泄露》')
      await shot(run, 'design-2-open', [
        { n: 1, at: nside.locator('.chips'), what: '同一句开了几条：头下面一排小签' },
        { n: 2, at: nside.locator('.sq').last(), what: '接着问的一轮接在下面' },
        { n: 3, at: nside.locator('.rec'), what: '最下面一行照右栏写' },
      ])
      // 右栏同一条也展开：两边是同一份问答
      await chat.locator('.badge').first().click()
      await rside.locator('.chip').first().click()
      await expect(rside).toContainText('它能跑深度学习吗')
      await tweak('回答后记录到《12 数据泄露》')
      await shot(run, 'design-3-both', [
        { n: 1, at: nside, what: '笔记里展开的旁支' },
        { n: 2, at: rside, what: '右栏同一条旁支，问答一样' },
      ])
      await chat.locator('.side-inl').getByRole('button', { name: '收起' }).first().click()
      await tweak('不记入笔记，随此对话保存')
      await shot(run, 'design-4-nolog', [{ n: 1, at: nside.locator('.rec'), what: '「旁支不记」时照样展开，最下面一行和右栏一样' }])
      return
    }

    // after：施工后的真软件，和设计稿同一个例子（对话里开过三条，「旁支不记」，笔记文件里没有旁支）
    await chat.locator('.side-inl').getByRole('button', { name: '收起' }).first().click()
    const badges = doc.locator('.badge')
    await expect(badges).toHaveCount(2)
    await shot(run, 'after-1-badges', [
      { n: 1, at: badges.nth(0), what: '「scikit-learn」上开过 2 条旁支' },
      { n: 2, at: badges.nth(1), what: '「标准化」上开过 1 条' },
    ])
    await badges.nth(0).click()
    const nside = doc.getByRole('region', { name: '旁支' })
    await nside.locator('.chip').first().click()
    await expect(nside.locator('.sq')).toHaveText(['这个库是干嘛的', '它能跑深度学习吗'])
    await shot(run, 'after-4-nolog', [{ n: 1, at: nside.locator('.rec'), what: '「旁支不记」时照样展开，最下面一行和右栏一样' }])
    // 右栏输入框下面拨开「旁支」：笔记里最下面一行跟着换
    await chat.getByTestId('ai-note-side').click()
    await expect(nside.locator('.rec')).toHaveText('回答后记录到《12 数据泄露》')
    await page.waitForTimeout(3500)
    await shot(run, 'after-2-open', [
      { n: 1, at: nside.locator('.chips'), what: '同一句开了几条：头下面一排小签' },
      { n: 2, at: nside.locator('.sq').last(), what: '接着问的一轮接在下面' },
      { n: 3, at: nside.locator('.rec'), what: '最下面一行照右栏写' },
    ])
    await chat.getByTestId('ai-msg').last().locator('.badge').first().click()
    await rside.locator('.chip').first().click()
    await expect(rside.locator('.sq')).toHaveText(['这个库是干嘛的', '它能跑深度学习吗'])
    await shot(run, 'after-3-both', [
      { n: 1, at: nside, what: '笔记里展开的旁支' },
      { n: 2, at: rside, what: '右栏同一条旁支，问答一样' },
    ])
    // 在笔记里接着问：右栏同时多出这一轮；答完记进这篇
    const box = nside.locator('textarea')
    await box.fill('那 PyTorch 呢')
    await box.press('Enter')
    await expect(rside.locator('.sq')).toHaveText(['这个库是干嘛的', '它能跑深度学习吗', '那 PyTorch 呢'])
    await expect(nside.getByTestId('side-msg').last()).toContainText('说完了', { timeout: 20_000 })
    await expect(rside.getByTestId('side-msg').last()).toContainText('说完了')
    await expect.poll(() => readFileSync(join(run.vault, NOTE), 'utf8'), { timeout: 15_000 }).toContain('> [!side] 那 PyTorch 呢')
    await page.waitForTimeout(800)
    await shot(run, 'after-5-asked', [
      { n: 1, at: nside.locator('.sq').last(), what: '在笔记里接着问的一轮' },
      { n: 2, at: rside.locator('.sq').last(), what: '右栏同一条同时多出这一轮' },
    ])
    writeFileSync(join(DIR!, `after-note-${tone}.md`), readFileSync(join(run.vault, NOTE), 'utf8'))
  } finally {
    await run.close()
  }
})
