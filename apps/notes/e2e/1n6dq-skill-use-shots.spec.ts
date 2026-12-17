// 技能第二期 B 路（task-1n6dq）交付页的截图：1440×900，浅色薄荷、深色松林，B 浮岛书桌。
// 截图：CN_SHOTS=<目录> [CN_SHOT_TONE=dark]；修前那一版用同一个脚本加 CN_E2E_MAIN=<开发版的 out/main/index.js>，修后没有的那几样跳过。
// 系统右键菜单在测试模式下不上屏，照测试读出来的项画在点的地方（和 84e7a-shots 同一个画法，多画一层子菜单）。
// AI 一律假的（CN_AI_FAKE）。使用记录直接写进软件设置目录（和软件记的同一个格式），梦游从它找手改过的课件。
import { expect, type Page, test } from '@playwright/test'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { launch, leftView, openAi, openNote, type Running, sendButton } from './app'
import { armMenus, dismissMenu, type MenuShot, openedMenu, pickMenu } from './menu'
import { skillMd, type Skill } from '../src/shared/skills'

const SHOTS = process.env.CN_SHOTS
const DARK = process.env.CN_SHOT_TONE === 'dark'
const TONE = DARK ? 'dark' : 'light'
const BEFORE = !!process.env.CN_E2E_MAIN
const TAG = BEFORE ? '修前' : '修后'
const NOTE = '课程/机器学习/线性回归 笔记.md'

const skill = (slug: string, name: string, description: string, steps: string[]): Skill => ({
  slug, name, description, version: 1, enabled: true, steps, checks: [], rest: [], files: [],
  meta: { id: `own-${slug}`, where: ['doc', 'pdf'], write: 'beside', run: 'chat' }, extra: [],
})
const LAB = skill('lab-courseware', '实验课件', '把笔记或讲义做成能跑的 HTML 课件', ['读笔记或讲义，拆成 3 到 6 步', '每步左边放代码、右边用大白话讲这几行在干什么', '最后一步给三层提示'])
const CARDS = skill('paper-cards', '论文精读卡', '一篇论文拆成问题、方法、结论三张卡', ['读摘要和结论', '写三张卡'])
const COURSE = (n: string) => `# ${n}\n\n## 第 1 步\n\n读数据。\n\n## 练习\n\n提示一：先画散点图。\n\n提示二：用最小二乘。\n\n提示三：直接写 np.polyfit(x, y, 1)。\n`
const files = {
  [NOTE]: '# 线性回归 笔记\n\n最小二乘：让所有点到线的竖直距离平方和最小。\n\n斜率 k：x 每多 1，y 平均多多少。\n\n截距 b：x 为 0 时 y 的值，线和纵轴交在哪。\n',
  '课程/机器学习/.AI 指令.md': '这门课用吴恩达的记号。\n',
  '课程/机器学习/第 3 周 讲义.pdf': '%PDF-1.4\n',
  '课程/机器学习/线性回归实验课件.md': COURSE('线性回归实验课件'),
  '课程/机器学习/梯度下降实验课件.md': COURSE('梯度下降实验课件'),
  '收件箱/随手记.md': '# 随手记\n',
  '.claude/skills/lab-courseware/SKILL.md': skillMd(LAB),
  '.claude/skills/paper-cards/SKILL.md': skillMd(CARDS),
}

const look = (v: string) => {
  const ud = join(dirname(v), 'user-data')
  mkdirSync(ud, { recursive: true })
  writeFileSync(join(ud, 'settings.json'), JSON.stringify({ appearance: { followSystem: false, skin: DARK ? 'pine' : 'mint', frame: 'b' } }))
}
async function shot(run: Running, name: string) {
  if (!SHOTS) return
  mkdirSync(SHOTS, { recursive: true })
  await run.page.mouse.move(1, 899)
  await run.page.waitForTimeout(600)
  const b64 = await run.app.evaluate(async ({ BrowserWindow }) => (await BrowserWindow.getAllWindows()[0]!.webContents.capturePage()).toPNG().toString('base64'))
  writeFileSync(join(SHOTS, `${TAG}-${name}-${TONE}.png`), Buffer.from(b64, 'base64'))
}

/** 系统右键菜单（和它点开的那一层子菜单）画在点的地方，样子照 macOS 菜单 */
async function drawMenu(page: Page, items: MenuShot[], at: { x: number; y: number }, open?: string) {
  await page.evaluate(
    ({ items, at, dark, open }) => {
      const fg = dark ? '#e8e8e8' : '#1d1d1f'
      const paint = (list: MenuShot[], x: number, y: number, hot?: string) => {
        const m = document.createElement('div')
        m.className = 'shot-menu'
        Object.assign(m.style, {
          position: 'fixed', zIndex: '99998', left: x + 'px', top: '0px', minWidth: '210px', padding: '5px', borderRadius: '8px',
          background: dark ? 'rgba(44,44,46,0.97)' : 'rgba(246,246,246,0.97)', boxShadow: '0 8px 28px rgba(0,0,0,.28), 0 0 0 0.5px rgba(0,0,0,.25)',
          font: '13px -apple-system, "PingFang SC", sans-serif', color: fg,
        })
        let hotTop = 0
        for (const it of list) {
          const r = document.createElement('div')
          if (it.type === 'separator') Object.assign(r.style, { height: '1px', margin: '5px 10px', background: dark ? 'rgba(255,255,255,.14)' : 'rgba(0,0,0,.12)' })
          else {
            r.textContent = it.label
            Object.assign(r.style, { height: '22px', lineHeight: '22px', padding: '0 22px 0 20px', borderRadius: '4px', opacity: it.enabled ? '1' : '0.4', whiteSpace: 'nowrap', position: 'relative' })
            if (it.submenu) {
              const a = document.createElement('span')
              a.textContent = '›'
              Object.assign(a.style, { position: 'absolute', right: '8px' })
              r.appendChild(a)
            }
            if (it.label === hot) Object.assign(r.style, { background: '#0a64d8', color: '#fff' })
          }
          m.appendChild(r)
          if (it.label === hot) hotTop = r.offsetTop
        }
        document.body.appendChild(m)
        const h = m.getBoundingClientRect().height
        m.style.top = Math.max(8, Math.min(y, innerHeight - h - 8)) + 'px'
        return { box: m.getBoundingClientRect(), hotTop }
      }
      const main = paint(items, at.x + 2, at.y + 2, open)
      const sub = open ? items.find((i) => i.label === open)?.submenu : undefined
      if (sub) paint(sub, main.box.right - 3, main.box.top + main.hotTop - 5)
    },
    { items, at, dark: DARK, open },
  )
}
const clearMenu = (page: Page) => page.evaluate(() => document.querySelectorAll('.shot-menu').forEach((e) => e.remove()))

const chat = (page: Page) => page.getByRole('complementary', { name: 'AI 对话' })
const box = (page: Page) => chat(page).getByRole('textbox', { name: '问 AI' })
const settings = (page: Page) => page.getByRole('dialog', { name: '设置' })
const git = (run: Running, ...a: string[]) => execFileSync('git', ['-C', run.vault, '-c', 'user.name=Test', '-c', 'user.email=test@example.com', ...a], { encoding: 'utf8' }).trim()
async function openPersonal(page: Page) {
  await page.keyboard.press('Meta+,')
  await settings(page).getByRole('navigation', { name: '设置分页' }).getByRole('button', { name: '个性化', exact: true }).click()
}

test('技能第二期 B 截图：右键使用技能、文件夹默认技能、回答头和改进技能、改动卡、设置里的使用次数和 Claude Code 里已有的、梦游技能建议', async () => {
  test.setTimeout(420_000)
  const global = mkdtempSync(join(tmpdir(), 'cn-skilluse-shots-global-'))
  mkdirSync(join(global, 'pdf-to-anki'))
  writeFileSync(join(global, 'pdf-to-anki/SKILL.md'), '---\nname: pdf-to-anki\ndescription: 把 PDF 里的重点做成 Anki 卡片。\n---\n')
  const run = await launch(files, { CN_AI_FAKE: '1', CN_CLAUDE_SKILLS_DIR: global }, look)
  const { page, app } = run
  try {
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setContentSize(1440, 900))
    // 三次用过「实验课件」的记录（两份课件事后手改过）：设置里的使用次数、梦游的依据
    const base = git(run, 'rev-parse', 'HEAD')
    const at = Date.now() - 86_400_000
    const use = (id: string, out: string, h: number) => ({ id, at: at + h * 3_600_000, slug: 'lab-courseware', name: '实验课件', version: 1, where: NOTE, by: 'Claude Code · Opus 5.5', how: 'menu', out: [out], commit: base })
    const uses = [use('u1', '课程/机器学习/线性回归实验课件.md', 1), use('u2', '课程/机器学习/梯度下降实验课件.md', 2), { ...use('u3', '课程/机器学习/线性回归实验课件.md', 3), out: [] }]
    const uf = join(run.userData, 'skills', 'uses', `${createHash('sha1').update(run.vault).digest('hex').slice(0, 16)}.json`)
    mkdirSync(dirname(uf), { recursive: true })
    writeFileSync(uf, JSON.stringify({ uses, spent: [] }))
    for (const n of ['线性回归实验课件', '梯度下降实验课件']) {
      const f = join(run.vault, `课程/机器学习/${n}.md`)
      writeFileSync(f, readFileSync(f, 'utf8').replace(/\n\n提示三：[^\n]*\n/, '\n'))
      git(run, 'add', '-A')
      git(run, 'commit', '-q', '-m', `改${n}的提示`)
    }

    // ---- 1. 文件夹默认技能（设置 › 个性化 › 文件夹指令 › 课程 / 机器学习） ----
    await openPersonal(page)
    const s = settings(page)
    await s.getByTestId('pz-folder').filter({ hasText: '课程 / 机器学习' }).click()
    if (!BEFORE) await s.getByTestId('pz-folder-skill').selectOption('lab-courseware')
    await page.waitForTimeout(500)
    await shot(run, '文件夹默认技能')
    await s.getByTestId('pz-back').click()

    // ---- 2. 设置 › 个性化：技能那几行的使用次数、Claude Code 里已有的、文件夹那一行写默认技能 ----
    await s.getByTestId('pz-skill').first().scrollIntoViewIfNeeded()
    await page.waitForTimeout(300)
    await shot(run, '设置技能')
    await page.keyboard.press('Escape')
    await expect(s).toHaveCount(0)

    // ---- 3. 文件树右键笔记「使用技能 ›」 ----
    await openNote(page, '线性回归 笔记')
    await openAi(page)
    await armMenus(run)
    await leftView(page, '文件')
    const tree = page.getByRole('tree', { name: '全部文件' })
    const item = tree.getByRole('treeitem', { name: /线性回归 笔记/ })
    for (const f of [/^课程/, /机器学习/]) if (!(await item.isVisible())) await tree.getByRole('treeitem', { name: f }).first().click()
    const b = (await item.boundingBox())!
    await item.click({ button: 'right', position: { x: 60, y: b.height / 2 } })
    const m = await openedMenu(run)
    await drawMenu(page, m, { x: b.x + 60, y: b.y + b.height / 2 }, BEFORE ? undefined : '使用技能')
    await shot(run, '右键使用技能')
    await clearMenu(page)
    const pdf = tree.getByRole('treeitem', { name: /第 3 周 讲义/ })
    const pb = (await pdf.boundingBox())!
    await dismissMenu(run)
    await pdf.click({ button: 'right', position: { x: 60, y: pb.height / 2 } })
    const pm = await openedMenu(run)
    await drawMenu(page, pm, { x: pb.x + 60, y: pb.y + pb.height / 2 }, BEFORE ? undefined : '使用技能')
    await shot(run, '右键使用技能-PDF')
    await clearMenu(page)
    await dismissMenu(run)

    // ---- 4. 回答头「技能 实验课件 v1」、快捷回复「改进技能…」、小卡 ----
    if (BEFORE) {
      // 修前：/ 菜单选技能再 @ 这一篇（第一期的路）
      await box(page).fill('/实验课件 用在《线性回归 笔记》上')
      await box(page).press('Enter')
    } else {
      await item.click({ button: 'right', position: { x: 60, y: b.height / 2 } })
      await pickMenu(run, '使用技能 › 实验课件（默认）')
      await expect(box(page)).toHaveValue(/^\/实验课件 @线性回归 笔记/)
      await shot(run, '问框放好')
      await box(page).press('Enter')
    }
    await expect(sendButton(chat(page))).toBeVisible({ timeout: 60_000 })
    const ans = chat(page).getByTestId('ai-msg').last()
    await ans.hover()
    await shot(run, '回答头')
    if (!BEFORE) {
      await ans.locator('[data-reply="skill-improve"]').click()
      const fb = chat(page).getByTestId('skill-feedback')
      await fb.getByRole('textbox').fill('代码格子太长了，第 2 步一格有 14 行，看不过来')
      await shot(run, '改进技能')
      await sendButton(fb).click()
      const card = chat(page).getByTestId('skill-edit')
      await expect(card).toBeVisible({ timeout: 30_000 })
      await shot(run, '改动卡')
      await card.locator('.frb').click()
      await shot(run, '改动卡-展开')
      await card.getByTestId('skill-edit-take').click()
      await expect(card.getByTestId('skill-edit-taken')).toBeVisible({ timeout: 20_000 })
      // 收下那一行挪到底部提示上面
      await card.getByTestId('skill-edit-taken').evaluate((e) => e.scrollIntoView({ block: 'center' }))
      await page.waitForTimeout(300)
      await shot(run, '改动卡-收下')
      // 底部提示收起以后，卡上那一行「恢复 v1」露出来
      await expect(page.getByTestId('toast')).toHaveCount(0, { timeout: 30_000 })
      await shot(run, '改动卡-恢复')
    }

    // ---- 5. 梦游：「技能可以这样改」一组 ----
    await box(page).fill('/现在梦游')
    await box(page).press('Enter')
    await chat(page).getByRole('button', { name: '打开梦游报告' }).last().click({ timeout: 180_000 })
    const panel = page.getByRole('complementary', { name: '梦游报告' })
    const row = BEFORE ? panel.getByTestId('dream-item').first() : panel.locator('[data-testid="dream-item"][data-group="skill"]')
    await row.click()
    await page.waitForTimeout(800)
    await shot(run, '梦游技能')
  } finally {
    await run.close()
  }
})
