// 「顶栏新建菜单、标签列表、右侧图标栏、弹框主题色」交付前像用户一样真走一遍（2026-11-26 用户定：真 AI、测试模式窗口不上屏、不设 CN_AI_FAKE）：
// 用「+ 新建」的小箭头新建文件夹 → 开一串笔记、点「N 个标签」搜一篇打开 → 右键右侧图标栏藏一格、拖一格 → ⌘J 问本机真的 Claude Code
// 「在刚建的文件夹里新建一篇」，看它真建出来、AI 对话框里的菜单是带主题色的底。CN_FRAMES=<目录> 时每一步截一帧（交付页的 GIF 用）。
// 要联网、花一点额度，平时跳过：
//   env -i HOME="$HOME" USER="$USER" LOGNAME="$LOGNAME" PATH="$PATH" TMPDIR="$TMPDIR" CN_REAL_AI=1 CN_E2E=1 npx playwright test e2e/real-top-bar-build.spec.ts
// 跑完只删这次产生的 Claude 会话记录。
import { expect, test, type Page } from '@playwright/test'
import { existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import { launch, openNote, rail, railItems, tabOn, type Running } from './app'

test.skip(!process.env.CN_REAL_AI, '真 AI 才跑：CN_REAL_AI=1')
test.setTimeout(10 * 60_000)

const FRAMES = process.env.CN_FRAMES ?? ''
let seq = 0
/** 截一帧（整窗）：name 是这一段 GIF 的名字 */
async function frame(run: Running, name: string, hold = 1) {
  if (!FRAMES) return
  await run.page.waitForTimeout(250)
  const dir = join(FRAMES, name)
  mkdirSync(dir, { recursive: true })
  const b64 = await run.app.evaluate(async ({ BrowserWindow }) => (await BrowserWindow.getAllWindows()[0]!.webContents.capturePage()).toPNG().toString('base64'))
  for (let i = 0; i < hold; i++) writeFileSync(join(dir, `${String(seq++).padStart(4, '0')}.png`), Buffer.from(b64, 'base64'))
}

function forgetSessions(run: Running) {
  const claude = join(homedir(), '.claude')
  const projects = join(claude, 'projects')
  const stamp = dirname(run.vault).split('/').pop()!
  const mine = existsSync(projects) ? readdirSync(projects).filter((d) => d.includes(stamp)) : []
  const ids = mine.flatMap((d) => readdirSync(join(projects, d)).filter((f) => f.endsWith('.jsonl')).map((f) => f.slice(0, -6)))
  for (const d of mine) rmSync(join(projects, d), { recursive: true, force: true })
  for (const sub of ['session-env', 'file-history', 'todos', 'tasks']) {
    const dir = join(claude, sub)
    if (!existsSync(dir)) continue
    for (const f of readdirSync(dir)) if (ids.some((id) => f.startsWith(id))) rmSync(join(dir, f), { recursive: true, force: true })
  }
  console.log(`删掉了这次的会话记录：${mine.join('、') || '（没有）'}`)
}

const NAMES: Record<string, string[]> = {
  收件箱: ['冰岛自驾行程', '组会准备', '读到的好句子'],
  '课程/线性代数': ['第1讲 向量空间', '第2讲 线性无关', '第3讲 线性映射', '期中复习'],
  '课程/机器学习': ['梯度下降', '正则化', '支持向量机'],
  阅读: ['巴菲特传', '思考快与慢'],
  写作: ['小论文计划', '年终总结草稿'],
}
const files: Record<string, string> = {}
for (const [dir, ns] of Object.entries(NAMES)) for (const n of ns) files[`${dir}/${n}.md`] = `# ${n}\n\n${n}：先记几句，回头再整理。\n\n## 要点\n\n- 第一条\n`
const chat = (page: Page) => page.getByRole('complementary', { name: 'AI 对话' })

test('真走一遍：新建文件夹、标签列表、右侧图标栏、问真 AI', async () => {
  const run = await launch(files, { CN_AI_MODEL: 'sonnet' }, (vault) => {
    const ud = join(dirname(vault), 'user-data')
    mkdirSync(ud, { recursive: true })
    writeFileSync(join(ud, 'settings.json'), JSON.stringify({ appearance: { followSystem: false, skin: 'mint', frame: 'b', winBg: 'wall' } }))
  })
  await run.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setContentSize(1440, 900))
  const { page, vault } = run
  const mouse = async (x: number, y: number) => page.mouse.move(x, y, { steps: 6 })
  try {
    // ---- 1. 新建文件夹：开着「第3讲」，点「+ 新建」旁边的小箭头 →「新建文件夹」→ 打名字
    await openNote(page, '第3讲 线性映射')
    await page.mouse.move(900, 600)
    await frame(run, 'gif-folder', 3)
    const chev = page.locator('.titlebar .ne-chev')
    const cb = (await chev.boundingBox())!
    await mouse(cb.x + cb.width / 2, cb.y + cb.height / 2)
    await frame(run, 'gif-folder', 2)
    await chev.click()
    await frame(run, 'gif-folder', 4)
    const item = page.getByRole('dialog', { name: '新建', exact: true }).getByRole('menuitem', { name: /新建文件夹/ })
    const ib = (await item.boundingBox())!
    await mouse(ib.x + 60, ib.y + ib.height / 2)
    await frame(run, 'gif-folder', 3)
    await item.click()
    await frame(run, 'gif-folder', 3)
    for (const ch of ['习', '题']) {
      await page.keyboard.type(ch)
      await frame(run, 'gif-folder', 2)
    }
    await page.keyboard.press('Enter')
    await expect.poll(() => existsSync(join(vault, '课程/线性代数/习题'))).toBe(true)
    await frame(run, 'gif-folder', 6)

    // ---- 2. 标签列表：开一串，点「N 个标签」，打「线性」，↓ ↵ 打开
    for (const ns of Object.values(NAMES)) for (const n of ns) await openNote(page, n)
    await page.getByRole('navigation', { name: '右栏' }).getByRole('button', { name: '大纲', exact: true }).click()
    await page.mouse.move(1000, 870)
    await frame(run, 'gif-tabs', 4)
    const more = page.getByTestId('tab-more')
    const mb = (await more.boundingBox())!
    await mouse(mb.x + mb.width / 2, mb.y + mb.height / 2)
    await frame(run, 'gif-tabs', 2)
    await more.click()
    await frame(run, 'gif-tabs', 4)
    for (const ch of ['线', '性']) {
      await page.keyboard.type(ch)
      await frame(run, 'gif-tabs', 3)
    }
    await page.keyboard.press('ArrowDown')
    await frame(run, 'gif-tabs', 2)
    await page.keyboard.press('ArrowDown')
    await frame(run, 'gif-tabs', 2)
    const picked = (await page.locator('.tabs-pop .tl-row.at .truncate').textContent())!
    await page.keyboard.press('Enter')
    await expect(tabOn(page)).toHaveText(picked)
    await frame(run, 'gif-tabs', 6)

    // ---- 3. 右侧图标栏：右键 → 勾掉「记录」；按住「历史」拖到「网页」上面
    const rec = rail(page).getByRole('button', { name: /^大纲/ })
    const rb = (await rec.boundingBox())!
    await mouse(rb.x + rb.width / 2, rb.y + rb.height / 2)
    await frame(run, 'gif-rbar', 3)
    await rec.click({ button: 'right' })
    const m = page.getByRole('dialog', { name: '右侧图标栏' })
    await expect(m).toBeVisible()
    await frame(run, 'gif-rbar', 4)
    const r = m.getByRole('menuitemcheckbox', { name: /记录/ })
    const r2 = (await r.boundingBox())!
    await mouse(r2.x + 60, r2.y + r2.height / 2)
    await frame(run, 'gif-rbar', 3)
    await r.click()
    await frame(run, 'gif-rbar', 4)
    expect(await railItems(page)).not.toContain('记录')
    const h = (await rail(page).getByRole('button', { name: '历史', exact: true }).boundingBox())!
    const w = (await rail(page).getByRole('button', { name: '网页', exact: true }).boundingBox())!
    await page.mouse.move(h.x + h.width / 2, h.y + h.height / 2)
    await frame(run, 'gif-rbar', 2)
    await page.mouse.down()
    await page.mouse.move(h.x + h.width / 2 + 4, h.y + h.height / 2 - 4, { steps: 3 })
    for (let i = 1; i <= 4; i++) {
      await page.mouse.move(w.x + w.width / 2, h.y + (w.y + 6 - h.y) * (i / 4), { steps: 3 })
      await frame(run, 'gif-rbar', 1)
    }
    await page.mouse.move(w.x + w.width / 2 + 1, w.y + 6)
    await page.mouse.move(w.x + w.width / 2, w.y + 6)
    await frame(run, 'gif-rbar', 3)
    await page.mouse.up()
    await page.mouse.move(900, 600)
    await frame(run, 'gif-rbar', 6)
    expect((await railItems(page)).indexOf('历史')).toBeLessThan((await railItems(page)).indexOf('网页'))

    // ---- 4. 问真 AI：在刚建的「习题」里新建一篇
    await page.keyboard.press('Meta+j')
    const ai = chat(page)
    await expect(ai).toBeVisible()
    const box = ai.getByRole('textbox').last()
    await box.click()
    await page.keyboard.type('在「课程/线性代数/习题」文件夹里新建一篇笔记，名字叫「第3讲习题」，正文写一行「待做」。')
    await frame(run, 'gif-ai', 3)
    await page.keyboard.press('Enter')
    await expect.poll(() => existsSync(join(vault, '课程/线性代数/习题/第3讲习题.md')), { timeout: 240_000 }).toBe(true)
    await page.waitForTimeout(1500)
    await frame(run, 'gif-ai', 4)
    // AI 对话框里点谁来答那颗：菜单底是带主题色的 --pop
    const pick = ai.locator('.composer .cp-pick, .composer button').filter({ hasText: /Claude/ }).first()
    if (await pick.count()) {
      await pick.click()
      await page.waitForTimeout(300)
      await frame(run, 'gif-ai', 5)
      const bg = await page.evaluate(() => getComputedStyle(document.querySelector('.shell-menu:last-of-type, [role="menu"]')!).backgroundColor)
      console.log('AI 对话框菜单底色：', bg)
      await page.keyboard.press('Escape')
    }
    console.log('AI 回答：', (await ai.getByTestId('ai-msg').last().textContent())?.slice(0, 200))
  } finally {
    forgetSessions(run)
    await run.close()
  }
})
