// 技能第一期（task-1n6dq）：子 Agent 那一行和回答的「⋯ › 存储为技能…」、对话里说「存成技能」、预览页（起草、改名字和文件夹名、重名拦住）、
// 存进库里 .claude/skills 并在假的全局技能文件夹里建链接、/ 菜单列技能、从 / 选技能交给 AI 做、设置 › 个性化 › 技能（关链接、改何时用、版本历史恢复、删除），
// 全局文件夹里已有同名的不覆盖（「已有同名技能，未挂出」），打开库时清掉指向库里已没有的技能的链接、别人的不碰。
// 走假的 Claude Code 命令行（packages/ai-engines/test/fixtures/fake-cli.mjs），起草也由它回；全局技能文件夹一律是临时目录，绝不碰真的 ~/.claude。
// 截图：CN_SHOTS=<目录> [CN_SHOT_TONE=dark]
import { expect, type Page, test } from '@playwright/test'
import { chmodSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readlinkSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { launch, openAi, openNote, type Running, sendButton } from './app'
import { parseSkillMd, skillMd, type Skill } from '../src/shared/skills'

const SHOTS = process.env.CN_SHOTS
const TONE = process.env.CN_SHOT_TONE === 'dark' ? 'dark' : 'light'
const FAKE = join(__dirname, '../../../packages/ai-engines/test/fixtures/fake-cli.mjs')
const NOTE = '课程/机器学习/线性回归 笔记.md'
const files = { [NOTE]: '# 线性回归 笔记\n\n最小二乘：让所有点到线的竖直距离平方和最小。\n', '收件箱/随手记.md': '# 随手记\n' }

/** 临时家目录：~/.local/bin 里放假的 claude；全局技能文件夹在这个家目录里（CN_CLAUDE_SKILLS_DIR） */
function fakeHome() {
  const home = mkdtempSync(join(tmpdir(), 'cn-1n6dq-home-'))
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
  return { home, global, env }
}

const look = (v: string) => {
  const ud = join(dirname(v), 'user-data')
  mkdirSync(ud, { recursive: true })
  writeFileSync(join(ud, 'settings.json'), JSON.stringify({ appearance: { followSystem: false, skin: TONE === 'dark' ? 'pine' : 'mint', frame: 'b' } }))
}
async function shot(run: Running, name: string) {
  if (!SHOTS) return
  mkdirSync(SHOTS, { recursive: true })
  await run.page.waitForTimeout(500)
  const b64 = await run.app.evaluate(async ({ BrowserWindow }) => (await BrowserWindow.getAllWindows()[0]!.webContents.capturePage()).toPNG().toString('base64'))
  writeFileSync(join(SHOTS, `修后-${name}-${TONE}.png`), Buffer.from(b64, 'base64'))
}

const chat = (page: Page) => page.getByRole('complementary', { name: 'AI 对话' })
const box = (page: Page) => chat(page).getByRole('textbox', { name: '问 AI' })
const sheet = (page: Page) => page.getByRole('dialog', { name: '存储为技能' })
const settings = (page: Page) => page.getByRole('dialog', { name: '设置' })
const skillFile = (run: Running, slug: string) => join(run.vault, '.claude/skills', slug, 'SKILL.md')
const readSkill = (run: Running, slug: string) => parseSkillMd(slug, readFileSync(skillFile(run, slug), 'utf8'))!
const linkOf = (global: string, slug: string) => {
  try {
    return lstatSync(join(global, slug)).isSymbolicLink() ? readlinkSync(join(global, slug)) : 'not-a-link'
  } catch {
    return null
  }
}

async function ask(page: Page, text: string) {
  await box(page).fill(text)
  await box(page).press('Enter')
}

test('子 Agent 做完 →「⋯ › 存储为技能…」→ 起草、改名、保存：库里有 SKILL.md 和模板、全局技能文件夹里有链接；/ 菜单列出来，选了交给 AI 做；说一句「存成技能叫…」也开同一张表，重名拦住', async () => {
  test.setTimeout(240_000)
  const fake = fakeHome()
  const run = await launch(files, fake.env, look)
  const { page, app } = run
  try {
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setContentSize(1440, 900))
    await openNote(page, '线性回归 笔记')
    await openAi(page)
    await ask(page, '派子 Agent：实验课件 · 线性回归｜课程/机器学习/线性回归实验课件.html｜1500')
    await expect(chat(page).getByTestId('ai-msg').last().locator('.txt')).toContainText('做好了', { timeout: 60_000 })
    await expect(sendButton(chat(page))).toBeVisible({ timeout: 30_000 })
    const bar = chat(page).getByTestId('subagents')
    await bar.getByTestId('subagents-toggle').click()
    // 做完的那一行最右边有「⋯」，里面「存储为技能…」
    const more = bar.getByTestId('subagent-more')
    await expect(more).toBeVisible()
    await more.click()
    await expect(page.getByRole('menuitem', { name: '存储为技能…' })).toBeVisible()
    await shot(run, '子Agent更多')
    await page.getByRole('menuitem', { name: '存储为技能…' }).click()

    // 预览页：同「存储为命令」那张表；AI 起草好名字、文件夹名、何时用、三步，左边 SKILL.md 和模板
    const d = sheet(page)
    await expect(d).toBeVisible()
    await expect(d.locator('.sc-head .st')).toHaveText('照子 Agent「实验课件 · 线性回归」这次的做法起草，保存前可以改')
    await expect(d.locator('.sc-rule')).toHaveCount(3, { timeout: 30_000 })
    await expect(d.getByRole('textbox', { name: '名字' })).toHaveValue('实验课件')
    await expect(d.getByRole('textbox', { name: '文件夹名' })).toHaveValue('lab-courseware')
    await expect(d.getByTestId('skill-md')).toContainText('name: lab-courseware')
    await expect(d.getByTestId('skill-md')).toContainText('1. 读笔记或讲义，拆成 3 到 6 步，每步只讲一件事')
    await expect(d.getByRole('tab', { name: 'templates/course.html' })).toBeVisible()
    // 交给 AI 对话做的技能：没有「写到哪」「选中工具栏」，只能存在库里
    await expect(d.getByRole('radiogroup', { name: '写到哪' })).toHaveCount(0)
    await expect(d.getByRole('radiogroup', { name: '存在哪' })).toHaveCount(0)
    // 改名字：左边 SKILL.md 跟着变；文件夹名写错了拦住
    await d.getByRole('textbox', { name: '文件夹名' }).fill('Lab Course')
    await expect(d.locator('.sc-foot .lt')).toHaveText('文件夹名只能用小写英文、数字和连字符')
    await expect(d.getByRole('button', { name: /^保存/ })).toBeDisabled()
    await d.getByRole('textbox', { name: '文件夹名' }).fill('lab-courseware')
    await expect(d.locator('.sc-foot .lt')).toHaveText('勾着的 3 步会写进 SKILL.md')
    await shot(run, '预览页')
    await d.getByRole('button', { name: /^保存/ }).click()
    await expect(d).toHaveCount(0)
    await expect(page.locator('.toast-cn')).toContainText('已保存技能「实验课件」')

    // 库里：SKILL.md（官方格式）和模板；一次提交；全局技能文件夹里一个指向库里那份的链接
    await expect.poll(() => existsSync(skillFile(run, 'lab-courseware'))).toBe(true)
    const s = readSkill(run, 'lab-courseware')
    expect(s.name).toBe('实验课件')
    expect(s.steps).toHaveLength(3)
    expect(s.meta.run).toBe('chat')
    expect(readFileSync(join(run.vault, '.claude/skills/lab-courseware/templates/course.html'), 'utf8')).toContain('{{标题}}')
    await expect.poll(() => linkOf(fake.global, 'lab-courseware')).toBe(join(run.vault, '.claude/skills/lab-courseware'))

    // 回答的「⋯」里也有「存储为技能…」
    const answer = chat(page).getByTestId('ai-msg').filter({ hasText: '派出去了' }).first()
    await answer.hover()
    await answer.locator('.cn-ab-more:visible').first().click()
    await expect(page.getByRole('menuitem', { name: '存储为技能…' })).toBeVisible()
    await shot(run, '回答更多')
    await page.keyboard.press('Escape')

    // / 菜单：最上面一组「技能」，名字后面是正式名字
    await box(page).click()
    await box(page).pressSequentially('/')
    const menu = chat(page).getByRole('listbox', { name: '命令' })
    await expect(menu.locator('.g').first()).toHaveText('技能')
    const item = menu.locator('.it').filter({ hasText: '实验课件' }).first()
    await expect(item.locator('.sk')).toHaveText('/lab-courseware')
    await shot(run, '斜杠菜单')
    // 选了：交给 AI 对话这一轮去做（照 SKILL.md 正文），对话里是「/实验课件」
    await item.click()
    await expect(chat(page).locator('.um').filter({ hasText: /^\/实验课件$/ })).toHaveCount(1, { timeout: 15_000 })
    await expect(sendButton(chat(page))).toBeVisible({ timeout: 30_000 })

    // 说一句就存：开同一张表，用说的名字；文件夹名和已有的撞了拦住，改了才能存
    // 「这个」对得上好几个时先问 AI 是哪几轮（task-xk4yl），这里让它认出第 1 轮
    writeFileSync(join(fake.home, 'fake-state/claude.pick.json'), JSON.stringify({ sure: true, pick: ['R1'] }))
    await ask(page, '把这个存成技能叫论文三问')
    await expect(d).toBeVisible()
    await expect(d.locator('.sc-head .st')).toHaveText('照对话里相关的 1 轮起草，保存前可以改')
    await expect(d.locator('.sc-rule')).toHaveCount(3, { timeout: 30_000 })
    await expect(d.getByRole('textbox', { name: '名字' })).toHaveValue('论文三问')
    await expect(d.locator('.sc-foot .lt')).toHaveText('库里已有技能「lab-courseware」')
    await d.getByRole('textbox', { name: '文件夹名' }).fill('paper-three')
    await d.getByRole('button', { name: /^保存/ }).click()
    await expect(d).toHaveCount(0)
    await expect.poll(() => existsSync(skillFile(run, 'paper-three'))).toBe(true)
    await expect.poll(() => linkOf(fake.global, 'paper-three')).toBe(join(run.vault, '.claude/skills/paper-three'))
    // 那句话留在对话里，没当成一问交给 AI 聊
    await expect(chat(page).locator('.um').filter({ hasText: '把这个存成技能叫论文三问' })).toHaveCount(1)
    await expect(chat(page).getByTestId('ai-msg').last()).toContainText('照对话里相关的 1 轮起草技能')
  } finally {
    await run.close()
  }
})

/** 库里一个现成的技能（写成官方格式） */
const seed = (slug: string, name: string): Skill => ({
  slug,
  name,
  description: `${name}：测试用。`,
  version: 1,
  enabled: true,
  steps: ['第一步', '第二步'],
  checks: [],
  rest: [],
  files: [],
  meta: { id: `own-${slug}`, where: ['doc'], write: 'inplace', run: 'cmd' },
  extra: [],
})

test('设置 › 个性化 › 技能：列出来；详情页关掉「在其他项目中也能用」链接拿掉、打开建回；改何时用记一版；恢复 v1 记为 v3；删除连链接一起；全局文件夹里同名的不覆盖、写「已有同名技能，未挂出」；打开库时清掉指向库里已没有的技能的链接、别人的不碰', async () => {
  test.setTimeout(240_000)
  const fake = fakeHome()
  // 全局文件夹里：用户自己的同名文件夹（不能碰）、上次留下的坏链接（指向库里已没有的技能，要清）、用户自己指向别处的链接（不能碰）
  mkdirSync(join(fake.global, 'paper-cards'))
  writeFileSync(join(fake.global, 'paper-cards/SKILL.md'), '用户自己的')
  const mine = join(fake.home, 'dotfiles/anki')
  mkdirSync(mine, { recursive: true })
  symlinkSync(mine, join(fake.global, 'anki'))
  const run = await launch(
    { ...files, '.claude/skills/lab-courseware/SKILL.md': skillMd(seed('lab-courseware', '实验课件')), '.claude/skills/paper-cards/SKILL.md': skillMd(seed('paper-cards', '论文精读卡')) },
    fake.env,
    (v) => {
      look(v)
      symlinkSync(join(v, '.claude/skills/gone-skill'), join(fake.global, 'gone-skill'))
    },
  )
  const { page, app } = run
  try {
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setContentSize(1440, 900))
    // 打开库时：坏链接清掉、该有的建上、同名的不碰、别人的链接不碰
    await expect.poll(() => linkOf(fake.global, 'gone-skill')).toBeNull()
    await expect.poll(() => linkOf(fake.global, 'lab-courseware')).toBe(join(run.vault, '.claude/skills/lab-courseware'))
    expect(readFileSync(join(fake.global, 'paper-cards/SKILL.md'), 'utf8')).toBe('用户自己的')
    expect(linkOf(fake.global, 'anki')).toBe(mine)

    await page.keyboard.press('Meta+,')
    await settings(page).getByRole('navigation', { name: '设置分页' }).getByRole('button', { name: '个性化', exact: true }).click()
    const rows = settings(page).getByTestId('pz-skill')
    await expect(rows).toHaveCount(2)
    await expect(rows.filter({ hasText: '论文精读卡' }).locator('.pz-tag')).toHaveText('未挂出')
    await rows.first().scrollIntoViewIfNeeded()
    await shot(run, '设置技能')

    // 同名没挂出的：详情页顶上写清楚，给重命名
    await rows.filter({ hasText: '论文精读卡' }).click()
    const page2 = settings(page).getByTestId('pz-skill-page')
    await expect(page2.getByTestId('pz-skill-taken')).toContainText('已有同名技能，未挂出')
    await expect(page2.getByTestId('pz-skill-rename')).toBeVisible()
    await shot(run, '技能详情-重名')
    await settings(page).getByTestId('pz-back').click()

    // 实验课件：关掉链接 → 拿掉；打开 → 建回
    await rows.filter({ hasText: '实验课件' }).click()
    await expect(page2).toBeVisible()
    const link = page2.getByRole('switch', { name: '在其他项目中也能用' })
    await link.click()
    await expect.poll(() => linkOf(fake.global, 'lab-courseware')).toBeNull()
    expect(existsSync(skillFile(run, 'lab-courseware'))).toBe(true)
    await link.click()
    await expect.poll(() => linkOf(fake.global, 'lab-courseware')).toBe(join(run.vault, '.claude/skills/lab-courseware'))

    // 改何时用：失焦就存，记成 v2；版本历史两版
    const desc = page2.getByTestId('pz-skill-desc')
    await desc.fill('把课程笔记做成实验课件。用户说「做成实验课件」时用。')
    await page2.getByText('版本历史').click()
    await expect.poll(() => readSkill(run, 'lab-courseware').version).toBe(2)
    await expect(page2.getByTestId('pz-skill-version')).toHaveCount(2)
    await shot(run, '技能详情')
    // 恢复 v1：说明回到原来的，记成 v3，三版都在
    await page2.getByTestId('pz-skill-version').last().getByTestId('pz-skill-restore').click()
    await expect(page.getByText('已恢复「实验课件」到 v1 · 记为 v3')).toBeVisible()
    await expect.poll(() => readSkill(run, 'lab-courseware').version).toBe(3)
    expect(readSkill(run, 'lab-courseware').description).toBe('实验课件：测试用。')
    await expect(page2.getByTestId('pz-skill-version')).toHaveCount(3)

    // 删除：文件夹和链接一起没了，不留坏链接
    await page2.getByTestId('pz-skill-delete').click()
    await expect.poll(() => existsSync(skillFile(run, 'lab-courseware'))).toBe(false)
    await expect.poll(() => linkOf(fake.global, 'lab-courseware')).toBeNull()
    await expect(rows).toHaveCount(1)
  } finally {
    await run.close()
  }
})
