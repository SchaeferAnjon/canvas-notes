// ParaRead 划线笔记在画布笔记读 PDF 里（task-8nwdq，用户定「划线笔记写进库」方案 B、「共用悬停卡挪进 @cn/pdf-view」），全程真鼠标：
//  1. 库里一篇 PDF 和它的配对笔记：两道 ParaRead 划的线，一道在「第 1 页 · 划线笔记」里有一条长 Markdown 笔记（ParaRead 写的样子），一道没有；
//  2. 带笔记的线底下多一道含义色的线；停上去 0.3 秒出卡：整条笔记按右栏回答那一套排好（加粗、列表、公式，不露「**」），太长卡里滚、整张不过半屏；
//     鼠标移进卡里不收、移开收；没笔记的线停上去不出；「拷贝」拷整条笔记；
//  3. 点没笔记的那道线：卡钉住（卡头「想引用」，没有「拷贝」），Esc 收；
//  4. 卡上「编辑」：卡里换成文本框（字是那条笔记），改了点「完成」→ 配对笔记里那一条换成新的字（单独一个提交），卡里显示新的；
//     给没笔记的那道线写一条 → 这一页「划线笔记」里多一条、那道线也有了底线；「在笔记中查看」右栏「笔记」翻到这一条；滚动时卡收起；
//  5. ParaRead（另一个软件，测试模式窗口不上屏）连上同一个库打开这篇：停在同一道线上，卡里是画布笔记里改的字；ParaRead 打开时不多提交。
//     没打 ParaRead（apps/pararead 没 electron-vite build）时这一步跳过，只核对库里的文件。
// 第二轮（12-14 晚）：纸面上一道线一行一块，从第一句第一个词「A」涂起、不叠层；右栏「笔记」划线那一行下面显示笔记（太长截 4 行，「展开」）；
// 笔记写空在库里留一项（清空了），画布笔记不再出卡，开着的 ParaRead 跟着清空。
// CN_SHOTS=<目录> 时另存交付截图（CN_SHOT_TONE=dark 深色，CN_SHOT_STAGE=before 拿 CN_E2E_MAIN 指的修前那份只截停在线上的样子）。
import { _electron as electron, expect, type ElectronApplication, type Page, test } from '@playwright/test'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { hlNotesOf } from '@cn/format'
import { launch, rail, type Running, tabOn } from './app'
import { LECTURE } from './fixtures/pdf'

test.setTimeout(300_000)

const A = '课程/线代/第3讲 线性映射.pdf'
const NOTE = '课程/线代/第3讲 线性映射 笔记.md'
const KEY = 'A linear map sends sums to sums and scalings to scalings.'
const CITE = 'We write T: V -> W for a map between vector spaces.'
// ParaRead 写的笔记（自造的字）：加粗、列表、公式，够长要在卡里滚
const BODY = [
  '这句是**线性映射**的定义：保持加法和数乘。',
  '',
  '- 加法：$T(u+v)=T(u)+T(v)$',
  '- 数乘：$T(cu)=cT(u)$',
  '',
  ...Array.from({ length: 12 }, (_, i) => `第 ${i + 1} 点：两条合起来就是保持线性组合，所以只要知道基向量去了哪里，整个映射就定下来了。\n`),
  '最后一句：到此为止。',
].join('\n')
const PAIRED = [
  '---',
  'pdf: "[[第3讲 线性映射.pdf]]"',
  '---',
  '',
  '# 第3讲 线性映射 笔记',
  '',
  '## 第 1 页 · 划的线',
  `- ==${KEY}== · 重点 · [第 1 页](第3讲%20线性映射.pdf#page=1) <!-- cn:hl=p1-h1 k=key -->`,
  `- ==${CITE}== · 想引用 · [第 1 页](第3讲%20线性映射.pdf#page=1) <!-- cn:hl=p1-h2 k=cite -->`,
  '',
  '## 第 1 页 · 划线笔记',
  `- ==${KEY}== <!-- cn:hl-note=p1-h1 -->`,
  ...BODY.split('\n').map((l) => (l ? `  ${l}` : '')),
  '',
].join('\n')
const EDITED = '改过的：**保持线性组合**的映射。'
const ADDED = '记号 $T: V \\to W$。'

const DIR = process.env.CN_SHOTS
const DARK = process.env.CN_SHOT_TONE === 'dark'
const STAGE = process.env.CN_SHOT_STAGE ?? 'after'
const tone = DARK ? 'dark' : 'light'
/** 截图时的样子（同 7g4l8-shots）：浅色天青、深色深湖 */
const look = (vault: string) => {
  if (!DIR) return
  const ud = join(dirname(vault), 'user-data')
  mkdirSync(ud, { recursive: true })
  writeFileSync(join(ud, 'settings.json'), JSON.stringify({ appearance: { followSystem: false, skin: DARK ? 'petrol' : 'sky', frame: 'b', winBg: 'aurora' } }))
}
async function shot(run: Running, name: string) {
  if (!DIR) return
  mkdirSync(DIR, { recursive: true })
  await run.page.waitForTimeout(600)
  const b64 = await run.app.evaluate(async ({ BrowserWindow }) => (await BrowserWindow.getAllWindows()[0]!.webContents.capturePage()).toPNG().toString('base64'))
  writeFileSync(join(DIR, `cn-${STAGE}-${name}-${tone}.png`), Buffer.from(b64, 'base64'))
}

const pdfPane = (page: Page) => page.locator('.pdfpane:not([hidden])')
const hl = (page: Page, id: string) => pdfPane(page).locator(`[data-testid="pdf-hl"][data-hl="${id}"]`).first()
const card = (page: Page) => page.getByTestId('note-card')
const notes = (page: Page) => page.getByRole('complementary', { name: '笔记', exact: true })

/** 从旁边慢慢移到这道线的正中 */
async function hoverHl(page: Page, id: string) {
  await page.mouse.move(20, 450)
  const b = (await hl(page, id).boundingBox())!
  await page.mouse.move(b.x + b.width / 2 - 40, b.y - 20)
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2, { steps: 6 })
  return b
}

test('读 PDF 里 ParaRead 的划线笔记：停上去出整条、点开、卡里改了写回库，ParaRead 那边看到改的', async () => {
  const run = await launch({ [A]: LECTURE, [NOTE]: PAIRED }, { CN_AI_FAKE: '1' }, look)
  const { page, vault } = run
  const note = () => readFileSync(join(vault, NOTE), 'utf8')
  const git = (...a: string[]) => execFileSync('git', ['-C', vault, ...a], { encoding: 'utf8' })
  let pr: ElectronApplication | null = null
  try {
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.keyboard.press('Meta+k')
    await page.getByRole('textbox', { name: '搜索笔记、输入网址或命令' }).fill('第3讲 线性映射')
    await page.locator('.pal-row', { hasText: '第3讲 线性映射.pdf' }).first().click()
    await expect(tabOn(page)).toHaveText('第3讲 线性映射.pdf')
    await expect(hl(page, 'p1-h1')).toBeVisible({ timeout: 20_000 })
    await page.waitForTimeout(500)

    if (STAGE === 'before') {
      // 修前那份：停在线上什么都不出
      await hoverHl(page, 'p1-h1')
      await page.waitForTimeout(900)
      await shot(run, 'hover')
      return
    }

    // ---- 1b. 纸面上一道线一行一块：从第一句第一个词「A」的左边涂到「scalings.」的右边，不叠层 ----
    const all = pdfPane(page).locator('[data-testid="pdf-hl"][data-hl="p1-h1"]')
    await expect(all).toHaveCount(1)
    const measureKey = () => pdfPane(page)
      .locator('.pdfpage[data-page="1"] .textLayer')
      .evaluate((layer, text) => {
        // 第一句在文字层里头一个字和最后一个字的左右（字本身的框，不是 span）
        const w = document.createTreeWalker(layer, NodeFilter.SHOW_TEXT)
        const nodes: Text[] = []
        for (let n = w.nextNode(); n; n = w.nextNode()) if ((n as Text).data.trim()) nodes.push(n as Text)
        const flat = nodes.map((n) => n.data).join('').replace(/\s/g, '')
        const at = flat.indexOf(text.replace(/\s/g, ''))
        const pos = (k: number) => {
          let seen = 0
          for (const n of nodes)
            for (let i = 0; i < n.data.length; i++) {
              if (/\s/.test(n.data[i]!)) continue
              if (seen++ === k) {
                const r = document.createRange()
                r.setStart(n, i)
                r.setEnd(n, i + 1)
                return r.getBoundingClientRect()
              }
            }
          return null
        }
        const a = pos(at)!
        const z = pos(at + text.replace(/\s/g, '').length - 1)!
        // 上下照这一行的 span（pdf.js 一行一个，和画布上的字对齐）
        const line = [...layer.querySelectorAll('span:not(.tf)')].find((sp) => (sp.textContent ?? '').includes(text.slice(0, 12)))!.getBoundingClientRect()
        return { left: a.left, right: z.right, top: line.top, bottom: line.bottom }
      }, KEY)
    /** 那道线一行一块，正好盖住第一句：左右对齐头一个字、最后一个字，上下和字同一行 */
    const onText = async (where: string) => {
      const lineBox = await measureKey()
      await expect(all).toHaveCount(1)
      const hb = (await all.boundingBox())!
      const info = `${where} ${JSON.stringify({ hb, lineBox })}`
      expect(Math.abs(hb.x - lineBox.left), info).toBeLessThanOrEqual(1.5)
      expect(Math.abs(hb.x + hb.width - lineBox.right), info).toBeLessThanOrEqual(1.5)
      expect(Math.abs(hb.y + hb.height / 2 - (lineBox.top + lineBox.bottom) / 2), info).toBeLessThanOrEqual(3)
    }
    await onText('166%')

    // ---- 2. 带笔记的线：底线、停上去出整条 ----
    await expect(hl(page, 'p1-h1')).toHaveClass(/\bhl-noted\b/)
    await expect(hl(page, 'p1-h2')).not.toHaveClass(/\bhl-noted\b/)
    const b1 = await hoverHl(page, 'p1-h1')
    await expect(card(page)).toBeVisible({ timeout: 3000 })
    await expect(card(page).locator('.hlc-hd')).toHaveText('重点')
    await expect(card(page).locator('.nc-body b').first()).toHaveText('线性映射')
    await expect(card(page).locator('.nc-body li')).toHaveCount(2)
    await expect(card(page).locator('.nc-body .katex').first()).toBeVisible()
    expect(await card(page).innerText()).not.toContain('**')
    await expect(card(page).locator('.nc-body')).toContainText('最后一句：到此为止。')
    await expect(card(page).locator('.hlc-ft button')).toHaveText(['编辑', '拷贝', '在笔记中查看'])
    const geo = await card(page).evaluate((el) => {
      const b = el.querySelector('.nc-body') as HTMLElement
      const r = el.getBoundingClientRect()
      return { h: r.height, top: r.top, scroll: b.scrollHeight > b.clientHeight + 4, more: b.classList.contains('more') }
    })
    expect(geo.h).toBeLessThanOrEqual(450 + 1)
    expect(geo.scroll).toBe(true)
    expect(geo.more).toBe(true)
    // 卡不压着停的那一处（卡贴着那一行的下面或上面；线的几块里有的比字高一点，按正中算）
    const mid = b1.y + b1.height / 2
    expect(geo.top > mid + 4 || geo.top + geo.h < mid - 4, JSON.stringify({ geo, b1 })).toBe(true)
    await shot(run, 'hover')
    // 移进卡里不收；卡里滚轮只滚卡
    const cb = (await card(page).boundingBox())!
    await page.mouse.move(cb.x + cb.width / 2, cb.y + 60, { steps: 6 })
    await page.waitForTimeout(500)
    await expect(card(page)).toBeVisible()
    const top0 = await pdfPane(page).getByTestId('pdf-view').evaluate((el) => el.scrollTop)
    await page.mouse.wheel(0, 300)
    await page.waitForTimeout(300)
    expect(await card(page).locator('.nc-body').evaluate((el) => el.scrollTop)).toBeGreaterThan(0)
    expect(await pdfPane(page).getByTestId('pdf-view').evaluate((el) => el.scrollTop)).toBe(top0)
    // 「拷贝」拷整条笔记
    await card(page).getByRole('button', { name: '拷贝' }).click()
    await expect(card(page).getByRole('button', { name: '已拷贝' })).toBeVisible()
    // 读剪贴板要等：按钮变「已拷贝」时字还在从页面送到系统剪贴板的路上（Chromium 的 writeText 送出去就算完，系统剪贴板晚 1 到 7 毫秒才有，task-v48ke）
    await expect.poll(() => run.app.evaluate(({ clipboard }) => clipboard.readText())).toBe(BODY.trim())
    // 移开收起
    await page.mouse.move(20, 450, { steps: 4 })
    await expect(card(page)).toBeHidden({ timeout: 2000 })
    // 没笔记的线停上去不出
    await hoverHl(page, 'p1-h2')
    await page.waitForTimeout(900)
    await expect(card(page)).toHaveCount(0)

    // ---- 3. 点没笔记的线：卡钉住，Esc 收 ----
    const b2 = (await hl(page, 'p1-h2').boundingBox())!
    await page.mouse.click(b2.x + b2.width / 2, b2.y + b2.height / 2)
    await expect(card(page)).toBeVisible({ timeout: 2000 })
    await expect(card(page).locator('.hlc-hd')).toHaveText('想引用')
    await expect(card(page).locator('.hlc-ft button')).toHaveText(['编辑', '在笔记中查看'])
    await page.mouse.move(20, 450, { steps: 4 })
    await page.waitForTimeout(600)
    await expect(card(page)).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(card(page)).toHaveCount(0)

    // ---- 3b. 右栏「笔记」：划线那一行下面是笔记，太长截 4 行，「展开」看全 ----
    if (!(await notes(page).isVisible())) await rail(page).getByRole('button', { name: '笔记' }).first().click()
    const row1 = notes(page).locator('[data-sec="hl:p1-h1"]')
    const rn = row1.getByTestId('note-hl-note')
    // 右栏一开 PDF 换成适合宽度的比例：线还盖在字上
    await page.waitForTimeout(800)
    await onText('右栏开着')
    await expect(rn.locator('b').first()).toHaveText('线性映射')
    await expect(rn.locator('.katex').first()).toBeVisible()
    expect((await rn.locator('.hln-b').boundingBox())!.height).toBeLessThanOrEqual(86)
    await expect(notes(page).locator('[data-sec="hl:p1-h2"]').getByTestId('note-hl-note')).toHaveCount(0)
    await shot(run, 'notes-row')
    await rn.getByRole('button', { name: '展开' }).click()
    await expect(rn.locator('.hln-b')).toContainText('最后一句：到此为止。')
    expect((await rn.locator('.hln-b').boundingBox())!.height).toBeGreaterThan(200)
    await rn.getByRole('button', { name: '收起' }).click()
    expect((await rn.locator('.hln-b').boundingBox())!.height).toBeLessThanOrEqual(86)
    await rail(page).getByRole('button', { name: '笔记' }).first().click()
    await expect(notes(page)).toBeHidden()

    // ---- 4. 卡里改，写回配对笔记 ----
    const n0 = Number(git('rev-list', '--count', 'HEAD').trim())
    await hoverHl(page, 'p1-h1')
    await expect(card(page)).toBeVisible({ timeout: 3000 })
    const cb2 = (await card(page).boundingBox())!
    await page.mouse.move(cb2.x + 40, cb2.y + cb2.height - 20, { steps: 6 })
    await card(page).getByRole('button', { name: '编辑' }).click()
    const field = card(page).locator('textarea')
    await expect(field).toBeFocused()
    await expect(field).toHaveValue(BODY.trim())
    await expect(card(page).locator('.hlc-ft button')).toHaveText(['取消', '完成'])
    // 改着的时候鼠标移开卡不收（移到纸上空白处）
    await page.mouse.move(1200, 720, { steps: 4 })
    await page.waitForTimeout(600)
    await expect(card(page)).toBeVisible()
    await field.fill(EDITED)
    await shot(run, 'edit')
    await card(page).getByRole('button', { name: '完成' }).click()
    await expect(card(page).locator('textarea')).toHaveCount(0)
    await expect(card(page).locator('.nc-body b')).toHaveText('保持线性组合')
    await expect.poll(() => hlNotesOf(note()).get('p1-h1'), { timeout: 10_000 }).toBe(EDITED)
    await expect.poll(() => Number(git('rev-list', '--count', 'HEAD').trim()), { timeout: 10_000 }).toBe(n0 + 1)
    expect(git('log', '-1', '--format=%s').trim()).toBe('笔记：第3讲 线性映射 改划线笔记')
    expect(git('show', '--name-only', '--format=', 'HEAD').trim()).toBe(NOTE)
    // 「划的线」那几行一字不动
    expect(note()).toContain(`- ==${KEY}== · 重点 · [第 1 页](第3讲%20线性映射.pdf#page=1) <!-- cn:hl=p1-h1 k=key -->\n- ==${CITE}== · 想引用`)
    await page.keyboard.press('Escape')
    await expect(card(page)).toHaveCount(0)

    // 给没笔记的那道线写一条
    const b3 = (await hl(page, 'p1-h2').boundingBox())!
    await page.mouse.click(b3.x + b3.width / 2, b3.y + b3.height / 2)
    await card(page).getByRole('button', { name: '编辑' }).click()
    await expect(card(page).locator('textarea')).toHaveValue('')
    await expect(card(page).locator('textarea')).toHaveAttribute('placeholder', '写笔记')
    await card(page).locator('textarea').fill(ADDED)
    await page.keyboard.press('Meta+Enter')
    await expect.poll(() => hlNotesOf(note()).get('p1-h2'), { timeout: 10_000 }).toBe(ADDED)
    expect(note()).toContain(`## 第 1 页 · 划线笔记\n- ==${KEY}== <!-- cn:hl-note=p1-h1 -->\n  ${EDITED}\n- ==${CITE}== <!-- cn:hl-note=p1-h2 -->\n  ${ADDED}\n`)
    await expect(hl(page, 'p1-h2')).toHaveClass(/\bhl-noted\b/, { timeout: 10_000 })
    await expect(card(page).locator('.nc-body .katex')).toBeVisible()
    // 「在笔记中查看」：右栏「笔记」翻到这一条
    await card(page).getByRole('button', { name: '在笔记中查看' }).click()
    await expect(card(page)).toHaveCount(0)
    await expect(notes(page)).toBeVisible()
    await expect(notes(page).locator('[data-sec="hl:p1-h2"]')).toBeVisible()
    // 翻过来的那一行下面看得到笔记（排好：公式）；改过的那条也跟上
    await expect(notes(page).locator('[data-sec="hl:p1-h2"]').getByTestId('note-hl-note').locator('.katex')).toBeVisible()
    // 短的不截、没有「展开」「收起」
    await expect(notes(page).locator('[data-sec="hl:p1-h2"]').getByTestId('note-hl-note').getByRole('button')).toHaveCount(0)
    await expect(notes(page).locator('[data-sec="hl:p1-h1"]').getByTestId('note-hl-note').locator('b')).toHaveText('保持线性组合')
    await shot(run, 'show-in-notes')
    // 滚动时卡收起
    await hoverHl(page, 'p1-h1')
    await expect(card(page)).toBeVisible({ timeout: 3000 })
    await pdfPane(page).getByTestId('pdf-view').evaluate((el) => el.scrollBy(0, 120))
    await expect(card(page)).toHaveCount(0)

    /** 在画布笔记里把第 1 道线的笔记清空：库里留一项、下面没有字，纸面上底线没了，停上去不出卡，右栏那一行下面也没了 */
    const clearKey = async () => {
      await hoverHl(page, 'p1-h1')
      await expect(card(page)).toBeVisible({ timeout: 3000 })
      const cb3 = (await card(page).boundingBox())!
      await page.mouse.move(cb3.x + 40, cb3.y + cb3.height - 20, { steps: 6 })
      await card(page).getByRole('button', { name: '编辑' }).click()
      await card(page).locator('textarea').fill('')
      await card(page).getByRole('button', { name: '完成' }).click()
      await expect.poll(() => hlNotesOf(note()).get('p1-h1'), { timeout: 10_000 }).toBe('')
      expect(note()).toContain(`## 第 1 页 · 划线笔记\n- ==${KEY}== <!-- cn:hl-note=p1-h1 -->\n- ==${CITE}== <!-- cn:hl-note=p1-h2 -->\n  ${ADDED}\n`)
      // 写好了：卡里回到看的样子，清空了就只剩卡头和按钮（没有「拷贝」）
      await expect(card(page).locator('textarea')).toHaveCount(0)
      await expect(card(page).locator('.hlc-ft button')).toHaveText(['编辑', '在笔记中查看'])
      await expect(card(page).locator('.nc-body')).toHaveCount(0)
      await page.keyboard.press('Escape')
      await expect(card(page)).toHaveCount(0)
      await expect(hl(page, 'p1-h1')).not.toHaveClass(/\bhl-noted\b/, { timeout: 10_000 })
      await hoverHl(page, 'p1-h1')
      await page.waitForTimeout(900)
      expect(await card(page).allInnerTexts()).toEqual([])
      await expect(notes(page).locator('[data-sec="hl:p1-h1"]').getByTestId('note-hl-note')).toHaveCount(0)
    }

    // ---- 5. ParaRead 那边重开看到改的 ----
    const PR = join(__dirname, '../../pararead')
    if (!existsSync(join(PR, 'out/main/index.js'))) {
      test.info().annotations.push({ type: 'skip', description: '没打 ParaRead（apps/pararead electron-vite build），跨软件那一步没跑，只核对了库里的文件' })
      await clearKey()
      return
    }
    const n1 = Number(git('rev-list', '--count', 'HEAD').trim())
    const prData = mkdtempSync(join(tmpdir(), 'pr-8nwdq-'))
    pr = await electron.launch({
      executablePath: join(PR, 'node_modules/electron/dist/Electron.app/Contents/MacOS/Electron'),
      args: [join(PR, 'out/main/index.js'), `--data-dir=${prData}`],
      cwd: PR,
      env: { ...process.env, E2E: '1', PARAREAD_UI_LANG: 'zh', CN_USER_DATA: run.userData, DEEPSEEK_API_KEY: '' },
    })
    const w = await pr.firstWindow()
    await w.waitForLoadState('domcontentloaded')
    await pr.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setSize(1440, 900))
    await w.evaluate(() => (window as any).api.setSettings({ onboarded: true, display: 'src', lastMode: 'pdf', rightCollapsed: true }))
    await w.evaluate((v) => (window as any).api.cnConnect(v), vault)
    await w.evaluate((v) => (window as any).api.cnSetFolders(v, ['课程/线代']), vault)
    let id = ''
    await expect.poll(async () => (id = (await w.evaluate(() => (window as any).api.listPapers())).find((p: { cn?: { path: string } }) => p.cn?.path === A)?.id ?? ''), { timeout: 30_000 }).not.toBe('')
    await w.locator('.cn-nav .nav-item[data-cn-folder="课程/线代"]').click()
    await w.dblclick(`[data-paper="${id}"]`)
    await w.locator('.mid-bar').waitFor()
    await w.evaluate(() => (document.querySelectorAll('.mid-bar .seg-item')[0] as HTMLElement | undefined)?.click())
    let ann = ''
    await expect
      .poll(async () => (ann = (await w.evaluate((x) => (window as any).api.annList(x), id)).find((a: { hl?: string; note: string }) => a.hl === 'p1-h1' && a.note === EDITED)?.id ?? ''), { timeout: 20_000 })
      .not.toBe('')
    const el = w.locator(`.pdf-hl.noted[data-ann="${ann}"]`).first()
    await el.waitFor({ timeout: 20_000 })
    await w.waitForTimeout(800)
    const pb = (await el.boundingBox())!
    await w.mouse.move(pb.x - 30, pb.y - 30)
    await w.mouse.move(pb.x + pb.width / 2, pb.y + pb.height / 2, { steps: 6 })
    await expect(w.getByTestId('note-card')).toContainText('改过的：保持线性组合的映射。', { timeout: 5000 })
    await expect(w.getByTestId('note-card').locator('strong')).toHaveText('保持线性组合')
    if (DIR) await w.screenshot({ path: join(DIR, `pr-${STAGE}-sees-edit-${tone}.png`) })
    // ParaRead 打开这篇不多提交（库里已经有的不再搬）
    await w.waitForTimeout(1500)
    expect(Number(git('rev-list', '--count', 'HEAD').trim())).toBe(n1)

    // ---- 6. 画布笔记里清空这条：开着的 ParaRead 跟着清空，不回头显示数据库里的旧字 ----
    await clearKey()
    await expect
      .poll(async () => (await w.evaluate((x) => (window as any).api.annList(x), id)).find((a: { id: string }) => a.id === ann)?.note, { timeout: 15_000 })
      .toBe('')
    await expect(w.locator(`.pdf-hl.noted[data-ann="${ann}"]`)).toHaveCount(0, { timeout: 10_000 })
    await w.mouse.move(20, 450)
    await w.mouse.move(pb.x + pb.width / 2, pb.y + pb.height / 2, { steps: 6 })
    await w.waitForTimeout(900)
    await expect(w.getByTestId('note-card')).toHaveCount(0)
  } finally {
    if (pr) await pr.evaluate(({ app }) => app.quit()).catch(() => undefined)
    await run.close()
  }
})
