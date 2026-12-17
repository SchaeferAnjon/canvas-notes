// 技能第二期 B 路「用技能和越用越好」（task-1n6dq）：照用户的路真点一遍。
// 1. 设置 › 个性化 › 文件夹指令里给「课程/机器学习」设默认技能（写在 .AI 指令.md 开头，正文一字不动）；那一行写「默认技能：实验课件」；
// 2. 文件树右键笔记「使用技能 › 实验课件（默认）」→ 右栏 AI 问框里放好「/实验课件 @线性回归 笔记」，回车，AI 对这一篇用这个技能；回答头「技能 实验课件 v1」；
// 3. 快捷回复「改进技能…」→ 小卡「这次哪里不好？」→ 发送 → 改动卡（默认收起）→ 收下 · 记为 v2（库里一次提交）→「恢复 v1」记为 v3；
// 4. 使用记录（软件设置目录里，不在库里）：设置那一行「使用 N 次 · 上次：今天 · 改进过 1 次」、详情页「用过」；AI 自己调了技能也记一次；
// 5. 梦游假数据：两份技能做的笔记事后手改过 → 「技能可以这样改」一条 → 打开是「现在的 · v3」「收下后 · v4」两列 → 收下，技能进库；再梦游不再提；
// 6. 「Claude Code 里已有的」只读列表、「导入到库…」（假的家目录，绝不碰真的 ~/.claude）；跟着这台电脑走时 Claude Code 看得到库里和家目录的技能（不带 --setting-sources）。
// AI 一律是假的（CN_AI_FAKE 或假的 Claude Code 命令行），不真问 AI。
import { expect, type Page, test } from '@playwright/test'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { chmodSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, readlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { launch, leftView, openAi, openNote, type Running, sendButton } from './app'
import { armMenus, menuLabels, openedMenu, pickMenu } from './menu'
import { CLOCK } from './clock'
import { parseSkillMd, skillMd, type Skill } from '../src/shared/skills'

const FAKE = join(__dirname, '../../../packages/ai-engines/test/fixtures/fake-cli.mjs')
const NOTE = '课程/机器学习/线性回归 笔记.md'
const RULES = '课程/机器学习/.AI 指令.md'
const RULES_TEXT = '这门课用吴恩达的记号。\n\n- 公式用 LaTeX\n'

const skill = (slug: string, name: string, steps: string[], over: Partial<Skill> = {}): Skill => ({
  slug,
  name,
  description: `${name}：测试用。`,
  version: 1,
  enabled: true,
  steps,
  checks: [],
  rest: [],
  files: [],
  meta: { id: `own-${slug}`, where: ['doc', 'pdf'], write: 'beside', run: 'chat' },
  extra: [],
  ...over,
})
const LAB = skill('lab-courseware', '实验课件', ['读笔记或讲义，拆成 3 到 6 步', '每步左边放代码、右边用大白话讲这几行在干什么', '最后一步给三层提示'])
// 文件夹名排在前面：设了默认的「实验课件」要排到它前面去
// 只在文档上能用：PDF 的右键子菜单里不列
const NOTES = skill('a-reading', '读书笔记', ['摘三句原文', '写一句自己的话'], { meta: { id: 'own-a-reading', where: ['doc'], write: 'beside', run: 'chat' } })

const files = {
  [NOTE]: '# 线性回归 笔记\n\n最小二乘：让所有点到线的竖直距离平方和最小。\n',
  [RULES]: RULES_TEXT,
  '课程/机器学习/第 3 周 讲义.pdf': '%PDF-1.4\n',
  '.claude/skills/lab-courseware/SKILL.md': skillMd(LAB),
  '.claude/skills/a-reading/SKILL.md': skillMd(NOTES),
}

const chat = (page: Page) => page.getByRole('complementary', { name: 'AI 对话' })
const box = (page: Page) => chat(page).getByRole('textbox', { name: '问 AI' })
const settings = (page: Page) => page.getByRole('dialog', { name: '设置' })
const readSkill = (run: Running, slug: string) => parseSkillMd(slug, readFileSync(join(run.vault, '.claude/skills', slug, 'SKILL.md'), 'utf8'))!
const git = (run: Running, ...a: string[]) => execFileSync('git', ['-C', run.vault, '-c', 'core.quotepath=false', ...a], { encoding: 'utf8' }).trim()
const lastSubject = (run: Running) => git(run, 'log', '-1', '--format=%s')
const usesFile = (run: Running) => join(run.userData, 'skills', 'uses', `${createHash('sha1').update(run.vault).digest('hex').slice(0, 16)}.json`)
const usesOf = (run: Running) => (existsSync(usesFile(run)) ? (JSON.parse(readFileSync(usesFile(run), 'utf8')) as { uses: { slug: string; how: string; where: string | null; out: string[]; feedback?: { text: string; version?: number } }[]; spent: string[] }) : { uses: [], spent: [] })

async function ask(page: Page, text: string) {
  await box(page).fill(text)
  await box(page).press('Enter')
}
const lastAnswer = (page: Page) => chat(page).getByTestId('ai-msg').last()
async function openPersonal(page: Page) {
  await page.keyboard.press('Meta+,')
  await settings(page).getByRole('navigation', { name: '设置分页' }).getByRole('button', { name: '个性化', exact: true }).click()
}

test('文件夹默认技能 → 右键「使用技能」→ 回答头写技能和版本 →「改进技能…」收下再恢复 → 使用记录 → 梦游「技能可以这样改」收下', async () => {
  test.setTimeout(420_000)
  const turns = join(mkdtempSync(join(tmpdir(), 'cn-skilluse-')), 'turns.log')
  const global = mkdtempSync(join(tmpdir(), 'cn-skilluse-global-'))
  const run = await launch(files, { ...CLOCK, CN_AI_FAKE: '1', CN_CLAUDE_SKILLS_DIR: global, CN_FAKE_TURN_LOG: turns })
  const { page, app } = run
  try {
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setContentSize(1440, 900))
    const startCommits = Number(git(run, 'rev-list', '--count', 'HEAD'))

    // ---------- 1. 文件夹指令详情页多一行「默认技能」 ----------
    await openPersonal(page)
    const s = settings(page)
    await s.getByTestId('pz-folder').filter({ hasText: '课程 / 机器学习' }).click()
    const pick = s.getByTestId('pz-folder-skill')
    await expect(pick).toHaveValue('')
    await expect(pick.locator('option')).toHaveText(['不设置', '读书笔记', '实验课件'])
    await pick.selectOption('lab-courseware')
    // 写在开头，正文一字不动
    await expect.poll(() => readFileSync(join(run.vault, RULES), 'utf8')).toBe(`---\n技能: lab-courseware\n---\n${RULES_TEXT}`)
    // 设置页里编辑的还是正文（开头那几行不出现在框里）
    await expect(s.locator('textarea.pz-folder')).toHaveValue(RULES_TEXT)
    await s.getByTestId('pz-back').click()
    await expect(s.getByTestId('pz-folder').filter({ hasText: '课程 / 机器学习' }).locator('.pz-meta-r')).toHaveText('默认技能：实验课件')
    await page.keyboard.press('Escape')
    await expect(s).toHaveCount(0)

    // ---------- 2. 文件树右键「使用技能 ›」 ----------
    // 中间开着这一篇（文件夹指令、默认技能照开着的那篇算）；在文件树里右键它
    await openNote(page, '线性回归 笔记')
    await armMenus(run)
    await leftView(page, '文件')
    const tree = page.getByRole('tree', { name: '全部文件' })
    for (const f of [/^课程/, /机器学习/]) if (!(await tree.getByRole('treeitem', { name: /线性回归 笔记/ }).isVisible())) await tree.getByRole('treeitem', { name: f }).first().click()
    await tree.getByRole('treeitem', { name: /线性回归 笔记/ }).click({ button: 'right' })
    const m = await openedMenu(run)
    const use = m.find((i) => i.label === '使用技能')!
    expect(use).toBeTruthy()
    // 放在打开那一组后面单独一组；头一行写用在哪一篇（灰的），默认的排第一，最下面「管理技能…」
    expect(menuLabels(m).indexOf('使用技能')).toBe(menuLabels(m).indexOf('在新标签页中打开') + 1)
    expect(menuLabels(use.submenu!)).toEqual(['用在《线性回归 笔记》上', '实验课件（默认）', '读书笔记', '管理技能…'])
    expect(use.submenu![0]!.enabled).toBe(false)
    await pickMenu(run, '使用技能 › 实验课件（默认）')
    // 右栏 AI 打开，问框里放好「/实验课件 @线性回归 笔记」，等回车
    await expect(box(page)).toBeVisible()
    await expect(box(page)).toHaveValue(/^\/实验课件 @线性回归 笔记 ?$/)
    await box(page).press('Enter')
    await expect(lastAnswer(page).locator('.txt')).toHaveText(`照技能「实验课件」做好了，对象《${NOTE}》。`, { timeout: 30_000 })
    await expect(sendButton(chat(page))).toBeVisible({ timeout: 30_000 })
    // 回答头一行「技能 实验课件 v1」，点了去设置里这个技能
    await expect(lastAnswer(page).getByTestId('ai-used-skill')).toHaveText('技能 实验课件 v1')
    await lastAnswer(page).getByTestId('ai-used-skill').click()
    await expect(settings(page).getByTestId('pz-skill-page')).toContainText('实验课件')
    await page.keyboard.press('Escape')
    await expect(settings(page)).toHaveCount(0)
    // 这个文件夹的默认技能交给了 AI（文件夹指令那一段后面）
    const said = readFileSync(turns, 'utf8')
    expect(said).toContain('【文件夹默认技能 · 课程/机器学习】这个文件夹默认用技能「实验课件」（.claude/skills/lab-courseware/SKILL.md）')
    // PDF 也能用：子菜单写 PDF 的名字
    await tree.getByRole('treeitem', { name: /第 3 周 讲义/ }).click({ button: 'right' })
    const pm = await openedMenu(run)
    expect(menuLabels(pm.find((i) => i.label === '使用技能')!.submenu!)).toEqual(['用在《第 3 周 讲义.pdf》上', '实验课件（默认）', '管理技能…'])
    await pickMenu(run, '打开')

    // 记了一次：用在哪、怎么用上的、谁做的；存在软件设置目录，不在库里
    await expect.poll(() => usesOf(run).uses.length).toBe(1)
    expect(usesOf(run).uses[0]).toMatchObject({ slug: 'lab-courseware', how: 'menu', where: NOTE })
    expect(readdirSync(run.vault, { recursive: true }).map(String).some((p) => p.includes('uses'))).toBe(false)

    // ---------- 3. 改进技能… ----------
    const ans = chat(page).getByTestId('ai-msg').filter({ hasText: '照技能「实验课件」做好了' }).last()
    await ans.hover()
    const improve = ans.locator('[data-reply="skill-improve"]')
    await expect(improve).toHaveText('改进技能…')
    await improve.click()
    const fb = chat(page).getByTestId('skill-feedback')
    await expect(fb).toContainText('改进技能「实验课件」')
    await expect(fb.getByRole('textbox')).toHaveAttribute('placeholder', '这次哪里不好？')
    await expect(sendButton(fb)).toBeDisabled()
    // 取消：卡收起，什么都没发
    await fb.getByRole('button', { name: '取消' }).click()
    await expect(fb).toHaveCount(0)
    await improve.click()
    await fb.getByRole('textbox').fill('代码格子太长了，第 2 步一格有 14 行，看不过来')
    await sendButton(fb).click()
    const card = chat(page).getByTestId('skill-edit')
    await expect(card).toBeVisible({ timeout: 30_000 })
    // AI 只改技能：这一次做好的不动；改动卡默认收起，头一行「实验课件 · SKILL.md +1 −1」
    await expect(lastAnswer(page).locator('.txt')).toContainText('下次使用「实验课件」时生效，已生成的文件不变')
    await expect(card.locator('.frb')).toContainText('实验课件 · SKILL.md')
    await expect(card.locator('.frb .add')).toHaveText('+1')
    await expect(card.locator('.frb .del')).toHaveText('−1')
    await expect(card.getByTestId('skill-edit-diff')).toHaveCount(0)
    await card.locator('.frb').click()
    await expect(card.getByTestId('skill-edit-diff')).toContainText('一格代码最多 8 行，多了拆成两格')
    expect(readSkill(run, 'lab-courseware').version).toBe(1)
    const before = Number(git(run, 'rev-list', '--count', 'HEAD'))
    await card.getByTestId('skill-edit-take').click()
    await expect(card.getByTestId('skill-edit-taken')).toHaveText('已收下 · 实验课件 v2 · 恢复 v1', { timeout: 20_000 })
    await expect(page.getByText('技能「实验课件」已更新为 v2')).toBeVisible()
    // 库里一次提交，版本历史里写得出是改进来的
    await expect.poll(() => readSkill(run, 'lab-courseware').version).toBe(2)
    expect(readSkill(run, 'lab-courseware').steps[1]).toBe('每步左边放代码、右边用大白话讲这几行在干什么；一格代码最多 8 行，多了拆成两格')
    expect(Number(git(run, 'rev-list', '--count', 'HEAD'))).toBe(before + 1)
    expect(lastSubject(run)).toBe('技能：改进「实验课件」（v2）')
    // 技能文件夹里没有留下没提交的改动
    expect(git(run, 'status', '--porcelain', '--', '.claude')).toBe('')
    // 反馈记在那一次上，收下后记成第几版
    await expect.poll(() => usesOf(run).uses[0]?.feedback).toMatchObject({ text: '代码格子太长了，第 2 步一格有 14 行，看不过来', version: 2 })
    // 卡上「恢复 v1」：那一版的内容再提交一次，记成 v3
    await card.getByTestId('skill-edit-restore').click()
    await expect(card.getByTestId('skill-edit-taken')).toHaveText('已收下 · 实验课件 v2 · 已恢复 v1（记为 v3）', { timeout: 20_000 })
    await expect.poll(() => readSkill(run, 'lab-courseware').version).toBe(3)
    expect(readSkill(run, 'lab-courseware').steps).toEqual(LAB.steps)
    expect(lastSubject(run)).toBe('技能：「实验课件」恢复到 v1（记为 v3）')

    // ---------- 4. AI 自己调了技能也记一次，并做出两份课件；事后用户自己把三层提示删到两层 ----------
    for (const w of [1, 2]) {
      await ask(page, `自己用技能「lab-courseware」，新建一篇「第${w}周 课件」放到「课程/机器学习」写上「提示一\n\n提示二\n\n提示三」`)
      await expect(lastAnswer(page).locator('.txt')).toContainText('用技能「lab-courseware」做好了', { timeout: 30_000 })
      await expect(sendButton(chat(page))).toBeVisible({ timeout: 30_000 })
      await expect(lastAnswer(page).getByTestId('ai-used-skill')).toHaveText('技能 实验课件 v3')
    }
    await expect.poll(() => usesOf(run).uses.filter((u) => u.how === 'auto').length).toBe(2)
    for (const w of [1, 2]) expect(usesOf(run).uses.find((u) => u.out.includes(`课程/机器学习/第${w}周 课件.md`))).toBeTruthy()
    for (const w of [1, 2]) {
      const f = join(run.vault, `课程/机器学习/第${w}周 课件.md`)
      writeFileSync(f, readFileSync(f, 'utf8').replace(/\n*提示三\n?/, '\n'))
      git(run, 'add', '-A')
      git(run, '-c', 'user.name=Test', '-c', 'user.email=test@example.com', 'commit', '-q', '-m', `改第${w}周 课件的提示`)
    }

    // 设置那一行：「使用 3 次 · 上次：今天 · 改进过 1 次」；详情页「用过」
    await openPersonal(page)
    const row = s.getByTestId('pz-skill').filter({ hasText: '实验课件' })
    await expect(row.getByTestId('pz-skill-uses')).toHaveText('使用 3 次 · 上次：今天 · 改进过 1 次')
    await expect(s.getByTestId('pz-skill').filter({ hasText: '读书笔记' }).getByTestId('pz-skill-uses')).toHaveCount(0)
    await row.click()
    const detail = s.getByTestId('pz-skill-page')
    await expect(detail.getByText('默认用在')).toBeVisible()
    await expect(detail.getByTestId('pz-skill-use')).toHaveCount(3)
    const menuUse = detail.getByTestId('pz-skill-use').last()
    await expect(menuUse.locator('.sa-lb')).toHaveText(/^今天 \d\d:\d\d · 线性回归 笔记\.md$/)
    await expect(menuUse.locator('.sa-ds')).toHaveText('代码格子太长了，第 2 步一格有 14 行，看不过来 → 已改进为 v2')
    await expect(detail.getByTestId('pz-skill-use').first().locator('.sa-ds')).toHaveText('未反馈 · 之后你手动改过')
    await page.keyboard.press('Escape')

    // ---------- 5. 梦游（假 AI）：「技能可以这样改」一条，收下 ----------
    await ask(page, '/现在梦游')
    await chat(page).getByRole('button', { name: '打开梦游报告' }).last().click({ timeout: 120_000 })
    const panel = page.getByRole('complementary', { name: '梦游报告' })
    const item = panel.locator('[data-testid="dream-item"][data-group="skill"]')
    await expect(item).toHaveCount(1)
    await expect(item.locator('.r1 .t')).toHaveText('实验课件 · 提示从三层改成两层')
    await expect(item.locator('.r2')).toHaveText('最近 2 份课件，你都把最后一步的提示从三层减到两层')
    await item.click()
    // 打开：「现在的 · v3」「收下后 · v4」两列对比
    // 两列时各在一列抬头；中间栏窄时合成一列，抬头写「现在的 · v3 → 收下后 · v4」
    await expect(page.locator('.dv-cols').first()).toContainText('现在的 · v3')
    await expect(page.locator('.dv-cols').first()).toContainText('收下后 · v4')
    await expect(page.locator('.dv-diff').first()).toContainText('最后一步给两层提示')
    await page.getByTestId('dream-change-bar').getByRole('button', { name: '收下' }).click()
    await expect.poll(() => readSkill(run, 'lab-courseware').version, { timeout: 30_000 }).toBe(4)
    expect(readSkill(run, 'lab-courseware').steps[2]).toBe('最后一步给两层提示')
    // 做好的两份课件不动
    expect(readFileSync(join(run.vault, '课程/机器学习/第1周 课件.md'), 'utf8')).not.toContain('提示三')
    // 依据记成用过：再梦游不再提这一条
    await expect.poll(() => usesOf(run).spent.length, { timeout: 30_000 }).toBe(2)
    await ask(page, '/现在梦游')
    await expect(chat(page).getByRole('button', { name: '打开梦游报告' })).toHaveCount(2, { timeout: 120_000 })
    await chat(page).getByRole('button', { name: '打开梦游报告' }).last().click()
    await expect(panel.locator('[data-testid="dream-item"][data-group="skill"]')).toHaveCount(0)
    expect(Number(git(run, 'rev-list', '--count', 'HEAD'))).toBeGreaterThan(startCommits)
  } finally {
    await run.close()
  }
})

/** 临时家目录：~/.local/bin 里放假的 claude；~/.claude/skills 是这个家目录里的（跟着这台电脑走，CN_E2E 下只有假家目录才跟） */
function fakeHome() {
  const home = mkdtempSync(join(tmpdir(), 'cn-skilluse-home-'))
  const state = join(home, 'fake-state')
  mkdirSync(state)
  const bin = join(home, '.local/bin/claude')
  mkdirSync(dirname(bin), { recursive: true })
  writeFileSync(bin, `#!/bin/sh\nexec "${process.execPath}" "${FAKE}" claude "$@"\n`)
  chmodSync(bin, 0o755)
  writeFileSync(join(state, 'claude.json'), '{}')
  const global = join(home, '.claude/skills')
  mkdirSync(global, { recursive: true })
  const env = { HOME: home, ZDOTDIR: home, SHELL: '/bin/zsh', PATH: '/usr/bin:/bin', CN_REAL_FIND: '1', CN_CLI_HOME_ONLY: '1', FAKE_CLI_STATE: state, CN_AI_FAKE: '', CN_CLAUDE_SKILLS_DIR: global }
  return { home, global, state, env }
}

test('跟着这台电脑走：Claude Code 看得到库里和 ~/.claude/skills 的技能（不带 --setting-sources）；「Claude Code 里已有的」只读，「导入到库…」拷进库、原处换成链接', async () => {
  test.setTimeout(240_000)
  const fake = fakeHome()
  // 用户自己放的：一个只在 Claude Code 里的、一个和库里同名的
  mkdirSync(join(fake.global, 'pdf-to-anki'))
  writeFileSync(join(fake.global, 'pdf-to-anki/SKILL.md'), '---\nname: pdf-to-anki\ndescription: 把 PDF 里的重点做成 Anki 卡片。\n---\n\n# pdf-to-anki\n\n1. 读 PDF\n')
  mkdirSync(join(fake.global, 'a-reading'))
  writeFileSync(join(fake.global, 'a-reading/SKILL.md'), '---\nname: a-reading\ndescription: 用户自己的读书笔记。\n---\n')
  const run = await launch(files, { ...CLOCK, ...fake.env })
  const { page, app } = run
  try {
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setContentSize(1440, 900))
    // 核实现在的行为：问「你能用哪些技能」，Claude Code 报出库里的和家目录里的；参数里没有 --setting-sources
    await openNote(page, '线性回归 笔记')
    await openAi(page)
    await ask(page, '你能用哪些技能')
    await expect(lastAnswer(page).locator('.txt')).toContainText('技能：', { timeout: 60_000 })
    const said = (await lastAnswer(page).locator('.txt').textContent())!
    for (const n of ['pdf-to-anki', 'a-reading', 'lab-courseware']) expect(said).toContain(n)
    const calls = readFileSync(join(fake.state, 'claude.log'), 'utf8').trim().split('\n').map((l) => JSON.parse(l) as string[])
    const turn = calls.filter((a) => a.includes('-p') || a.includes('--print')).at(-1)!
    expect(turn.some((a) => a.startsWith('--setting-sources'))).toBe(false)

    await openPersonal(page)
    const s = settings(page)
    const ext = s.getByTestId('pz-skill-ext')
    await expect(ext).toHaveCount(2)
    await expect(ext.filter({ hasText: 'a-reading' })).toContainText('和库里的「读书笔记」同名：Claude Code 里用的是这一份')
    await expect(ext.filter({ hasText: 'a-reading' }).getByTestId('pz-skill-import')).toBeDisabled()
    await expect(ext.filter({ hasText: 'pdf-to-anki' })).toContainText('把 PDF 里的重点做成 Anki 卡片。')
    // 导入到库：先问一次（测试模式的提示框记下问的话、点第一颗「导入」）；拷进库、一次提交、原来那份进废纸篓、原处换成指向库里的链接
    await ext.filter({ hasText: 'pdf-to-anki' }).getByTestId('pz-skill-import').click()
    await expect(page.getByText('已导入「pdf-to-anki」到库')).toBeVisible()
    expect(readFileSync(join(run.vault, '.claude/skills/pdf-to-anki/SKILL.md'), 'utf8')).toContain('把 PDF 里的重点做成 Anki 卡片。')
    expect(lastSubject(run)).toBe('技能：导入「pdf-to-anki」')
    expect(lstatSync(join(fake.global, 'pdf-to-anki')).isSymbolicLink()).toBe(true)
    expect(readlinkSync(join(fake.global, 'pdf-to-anki'))).toBe(join(run.vault, '.claude/skills/pdf-to-anki'))
    expect(readdirSync(run.trash).some((n) => n.endsWith('pdf-to-anki'))).toBe(true)
    const asked = await app.evaluate(() => (globalThis as unknown as { cnScreen: string[] }).cnScreen.filter((x) => x.startsWith('提示框')))
    expect(asked).toContain('提示框：将「pdf-to-anki」导入到库？')
    // 列表里只剩同名的那个；技能那一组多了它
    await expect(ext).toHaveCount(1)
    await expect(s.getByTestId('pz-skill').filter({ hasText: 'pdf-to-anki' })).toHaveCount(1)
    // 同名的那份一个字没动
    expect(readFileSync(join(fake.global, 'a-reading/SKILL.md'), 'utf8')).toContain('用户自己的读书笔记')
  } finally {
    await run.close()
  }
})
