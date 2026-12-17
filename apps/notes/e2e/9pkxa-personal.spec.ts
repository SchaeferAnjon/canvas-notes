// 设置 › 个性化（task-9pkxa，设计页「AI 说明和记忆，在设置里一处管齐」方向 A）：像用户一样点一遍。
// 一律无头（CN_E2E=1）、编的样本库、临时设置目录、假 AI（CN_AI_FAKE=1）；假 AI 每一轮真收到的系统提示和话记在 CN_FAKE_TURN_LOG，
// 「AI 真收到的是改过的」「关掉的那段收不到」「文件夹指令叠上去」「读 PDF 不再带终端里的规矩文件」都查这份记录。
import { expect, type Page, test } from '@playwright/test'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { launch, openAi, openNote, rail, type Running, tabOn, sendButton } from './app'
import { LECTURE } from './fixtures/pdf'

test.setTimeout(180_000)

const files = {
  '随手记.md': '# 随手记\n\n一段字。\n',
  '课程/机器学习/第 3 周 支持向量机.md': '# 第 3 周 支持向量机\n\n间隔最大化。\n',
  '课程/线代/第3讲.pdf': LECTURE,
}

const dlg = (page: Page) => page.getByRole('dialog', { name: '设置' })
const row = (page: Page, id: string) => dlg(page).locator(`[data-row="${id}"]`)
const toast = (page: Page) => page.getByTestId('settings-toast')
const chat = (page: Page) => page.getByRole('complementary', { name: 'AI 对话' })
const screen = (run: Running) => run.app.evaluate(() => (globalThis as unknown as { cnScreen: string[] }).cnScreen.join('|'))

type Turn = { said: string; prompt: string; system: string; args: string[] }
const turns = (log: string): Turn[] => (existsSync(log) ? readFileSync(log, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l) as Turn) : [])
const lastTurn = (log: string) => turns(log).at(-1)!

async function openPersonal(page: Page) {
  if (!(await dlg(page).isVisible())) await page.keyboard.press('Meta+,')
  await dlg(page).getByRole('navigation', { name: '设置分页' }).getByRole('button', { name: '个性化', exact: true }).click()
  await expect(dlg(page).getByTestId('personal-page')).toBeVisible()
}

async function ask(page: Page, text: string) {
  await openAi(page)
  const n = await chat(page).getByTestId('ai-msg').count()
  const input = chat(page).getByRole('textbox', { name: '问 AI' })
  await input.fill(text)
  await input.press('Enter')
  await expect(chat(page).getByTestId('ai-msg')).toHaveCount(n + 1)
  await expect(sendButton(chat(page))).toBeVisible({ timeout: 30_000 })
  return chat(page).getByTestId('ai-msg').last()
}

function setup() {
  const dir = mkdtempSync(join(tmpdir(), 'cn-9pkxa-'))
  return { dir, log: join(dir, 'turns.jsonl') }
}

test('个性化页四组都点一遍：自定义指令「更改」用于哪几项、提示词进详情再回来、格式规则展开和查看全部、记忆的管理、选择文件夹、在访达中显示', async () => {
  const t = setup()
  const run = await launch(files, { CN_AI_FAKE: '1', CN_FAKE_TURN_LOG: t.log })
  const { page, vault } = run
  try {
    await openPersonal(page)
    const d = dlg(page)
    // 自定义指令：用于 8 项（翻译默认不带），「更改」里勾上翻译变 9 项，写进 设置.json
    await expect(row(page, 'customOn')).toContainText('用于 8 项功能')
    await d.getByTestId('pz-uses').click()
    const pop = d.getByTestId('pz-uses-pop')
    await expect(pop.getByRole('checkbox', { name: '翻译' })).not.toBeChecked()
    await pop.getByRole('checkbox', { name: '翻译' }).check()
    await expect(row(page, 'customOn')).toContainText('用于 9 项功能')
    await expect.poll(() => existsSync(join(vault, '.canvas-notes/AI/设置.json')) && JSON.parse(readFileSync(join(vault, '.canvas-notes/AI/设置.json'), 'utf8')).custom.uses).toContain('translate')
    await pop.getByRole('checkbox', { name: '翻译' }).uncheck()
    await expect(row(page, 'customOn')).toContainText('用于 8 项功能')
    // 整个关掉、再开
    const on = row(page, 'customOn').getByRole('switch')
    await on.click()
    await expect(toast(page)).toContainText('已关闭自定义指令')
    await expect(on).toHaveAttribute('aria-checked', 'false')
    await expect.poll(() => JSON.parse(readFileSync(join(vault, '.canvas-notes/AI/设置.json'), 'utf8')).custom.on).toBe(false)
    await on.click()
    await expect(on).toHaveAttribute('aria-checked', 'true')
    await expect(toast(page)).toContainText('已开启自定义指令')
    // 内置提示词：六段，课程笔记那段标插件名
    await expect(d.getByTestId('pz-prompt')).toHaveCount(6)
    await expect(d.getByTestId('pz-prompt').filter({ hasText: '课程笔记写作规范' })).toContainText('课程笔记')
    await d.getByTestId('pz-prompt').filter({ hasText: '出卡' }).click()
    await expect(d.getByTestId('pz-prompt-page').locator('h2')).toContainText('出卡')
    await expect(d.getByRole('textbox', { name: '出卡' })).toHaveValue(/一张卡只问一个点/)
    await d.getByTestId('pz-back').click()
    await expect(d.getByTestId('personal-page')).toBeVisible()
    // 格式规则：展开七段，点一段只能查看；查看全部列出内部的名字
    await d.getByTestId('pz-fmt').click()
    await expect(d.getByTestId('pz-fmt-row')).toHaveCount(7)
    await d.getByRole('button', { name: '查看全部' }).click()
    await expect(d.getByTestId('pz-internal')).toContainText('判断两篇笔记要不要加双链')
    await d.getByTestId('pz-fmt-row').filter({ hasText: '公式的写法' }).click()
    await expect(d.getByRole('textbox', { name: '公式的写法' })).toHaveAttribute('readonly', '')
    await expect(d.getByRole('button', { name: '恢复默认' })).toHaveCount(0)
    await d.getByTestId('pz-back').click()
    // 加粗的写法（task-87ztb）：单独一段，只能查看
    await d.getByTestId('pz-fmt').click()
    await d.getByTestId('pz-fmt-row').filter({ hasText: '加粗的写法' }).click()
    await expect(d.getByRole('textbox', { name: '加粗的写法' })).toHaveValue(/标点放在 \*\* 外面/)
    await expect(d.getByRole('textbox', { name: '加粗的写法' })).toHaveAttribute('readonly', '')
    await d.getByTestId('pz-back').click()
    // 记忆：管理进列表、回来
    await d.getByTestId('pz-mem-manage').click()
    await expect(d.getByTestId('pz-memory-page')).toContainText('还没有记忆')
    await d.getByTestId('pz-back').click()
    // 选择文件夹…：挑库里的「课程/机器学习」，进它的文件夹指令页
    await run.app.evaluate(({ dialog }, p) => {
      dialog.showOpenDialog = (async () => ({ canceled: false, filePaths: [p] })) as typeof dialog.showOpenDialog
    }, join(vault, '课程/机器学习'))
    await d.getByTestId('pz-folder-pick').click()
    await expect(d.getByTestId('pz-folder-page').locator('h2')).toContainText('课程 / 机器学习')
    await d.getByTestId('pz-back').click()
    // 在访达中显示：测试模式记下没真做
    await d.getByRole('button', { name: '在访达中显示' }).click()
    await expect.poll(() => screen(run)).toContain('在访达中显示')
  } finally {
    await run.close()
    rmSync(t.dir, { recursive: true, force: true })
  }
})

test('改一段提示词：AI 真收到改过的、标「已修改」、能和默认比较；恢复默认回去；关掉一段 AI 收不到', async () => {
  const t = setup()
  const run = await launch(files, { CN_AI_FAKE: '1', CN_FAKE_TURN_LOG: t.log })
  const { page, vault } = run
  const file = join(vault, '.canvas-notes/AI/提示词/讲解的写法.md')
  try {
    await openPersonal(page)
    const d = dlg(page)
    await d.getByTestId('pz-prompt').filter({ hasText: '讲解的写法' }).click()
    const box = d.getByRole('textbox', { name: '讲解的写法' })
    const def = await box.inputValue()
    await box.fill(def.replace('先用一个日常的比方', '先用一个打篮球的比方'))
    await d.getByTestId('pz-prompt-page').locator('h2').click()
    await expect(toast(page)).toContainText('已保存 · 「讲解的写法」下一问起生效')
    await expect(d.getByTestId('pz-prompt-page').locator('h2')).toContainText('已修改')
    expect(readFileSync(file, 'utf8')).toContain('打篮球的比方')
    await d.getByRole('button', { name: '与默认比较' }).click()
    await expect(d.getByTestId('pz-diff')).toContainText('− - 说人话：先用一个日常的比方')
    await expect(d.getByTestId('pz-diff')).toContainText('+ - 说人话：先用一个打篮球的比方')
    await page.keyboard.press('Escape')
    await ask(page, '讲讲间隔最大化')
    expect(lastTurn(t.log).system).toContain('先用一个打篮球的比方')
    // 回答头：改过的内置提示词算自己的（task-5qtcl）：「指令 1」，点开只有「讲解的写法 · 已修改」，没改过的出图不列
    const msg = chat(page).getByTestId('ai-msg').last()
    await expect(msg.getByTestId('ai-used')).toHaveText('指令 1')
    await msg.getByTestId('ai-used').click()
    await expect(msg.getByTestId('ai-used-row').locator('b')).toHaveText(['讲解的写法已修改'])
    await page.keyboard.press('Escape')
    // 恢复默认：文件没了，AI 收到默认的
    await openPersonal(page)
    await d.getByTestId('pz-prompt').filter({ hasText: '讲解的写法' }).click()
    await d.getByRole('button', { name: '恢复默认' }).click()
    await expect(toast(page)).toContainText('已恢复默认 · 「讲解的写法」')
    await expect.poll(() => existsSync(file)).toBe(false)
    await expect(box).toHaveValue(def)
    // 关掉「出图」：在列表上关
    await d.getByTestId('pz-back').click()
    await d.getByTestId('pz-prompt').filter({ hasText: '出图' }).getByRole('switch').click()
    await expect(toast(page)).toContainText('已关闭「出图」')
    await page.keyboard.press('Escape')
    const again = await ask(page, '再讲一遍')
    expect(lastTurn(t.log).system).toContain('先用一个日常的比方')
    expect(lastTurn(t.log).system).not.toContain('【出图】')
    expect(lastTurn(t.log).system).toContain('【讲解的写法】')
    // 恢复默认以后只剩内置的：回答头没有「指令」那颗按钮
    await expect(again.locator('.read .by')).toBeVisible()
    await expect(again.getByTestId('ai-used')).toHaveCount(0)
  } finally {
    await run.close()
    rmSync(t.dir, { recursive: true, force: true })
  }
})

test('记忆：对 AI 说「记住」记一条、回答下面说「已记住」、当场撤销；再记一条后在列表里改、删；敏感话题默认不记、打开开关才记；导出、导入', async () => {
  const t = setup()
  const run = await launch(files, { CN_AI_FAKE: '1', CN_FAKE_TURN_LOG: t.log })
  const { page, vault } = run
  const memFile = join(vault, '.canvas-notes/AI/记忆.md')
  try {
    let msg = await ask(page, '记住 周五要交机器学习的编程作业')
    await expect(msg.getByTestId('ai-remembered')).toContainText('已记住：周五要交机器学习的编程作业')
    expect(readFileSync(memFile, 'utf8')).toMatch(/^- 周五要交机器学习的编程作业 <!-- \d{4}-\d\d-\d\d · 对话《.+》 -->\n$/)
    await msg.getByTestId('ai-remembered').getByRole('button', { name: '撤销' }).click()
    await expect(msg.getByTestId('ai-remembered')).toHaveCount(0)
    await expect.poll(() => readFileSync(memFile, 'utf8')).toBe('')
    // 再记一条：下一问带上【记忆】，回答头「记忆 1」
    await ask(page, '记住 考试是 1月15日')
    msg = await ask(page, '我什么时候考试')
    expect(lastTurn(t.log).prompt).toContain('【记忆】')
    expect(lastTurn(t.log).prompt).toContain('- 考试是 1月15日')
    await expect(msg.getByTestId('ai-used')).toHaveText('记忆 1')
    // 敏感话题：默认不记
    msg = await ask(page, '记住 我有高血压，每天吃药')
    await expect(msg).toContainText('没记')
    expect(readFileSync(memFile, 'utf8')).not.toContain('高血压')
    // 打开「记住敏感话题」再记；「管理」点进列表：改、删
    await openPersonal(page)
    const d = dlg(page)
    await row(page, 'memSens').getByRole('switch').click()
    await expect(toast(page)).toContainText('已开启记住敏感话题')
    await page.keyboard.press('Escape')
    msg = await ask(page, '记住 我有高血压，每天吃药')
    await expect(msg.getByTestId('ai-remembered')).toContainText('高血压')
    await msg.getByTestId('ai-remembered').getByRole('button', { name: '管理' }).click()
    await expect(d.getByTestId('pz-memory-page')).toBeVisible()
    await expect(d.getByTestId('pz-mem')).toHaveCount(2)
    const first = d.getByTestId('pz-mem').filter({ hasText: '考试是' })
    await first.hover()
    await first.getByRole('button', { name: '编辑' }).click()
    const edit = d.getByRole('textbox', { name: '记忆', exact: true })
    await edit.fill('考试是 1月16日')
    await edit.press('Enter')
    await expect(toast(page)).toContainText('已保存')
    await expect.poll(() => readFileSync(memFile, 'utf8')).toContain('- 考试是 1月16日 <!--')
    const sick = d.getByTestId('pz-mem').filter({ hasText: '高血压' })
    await sick.hover()
    await sick.getByRole('button', { name: '删除' }).click()
    await expect(toast(page)).toContainText('已删除 1 条记忆')
    await expect(d.getByTestId('pz-mem')).toHaveCount(1)
    // 添加一条
    await d.getByRole('button', { name: '添加' }).click()
    await d.getByRole('textbox', { name: '记忆', exact: true }).fill('用 Anki 复习')
    await d.getByRole('button', { name: '保存' }).click()
    await expect(d.getByTestId('pz-mem')).toHaveCount(2)
    // 导出：存成一份 Markdown
    const out = join(t.dir, '导出的记忆.md')
    await run.app.evaluate(({ dialog }, p) => {
      dialog.showSaveDialog = (async () => ({ canceled: false, filePath: p })) as typeof dialog.showSaveDialog
    }, out)
    await d.getByTestId('pz-back').click()
    await row(page, 'memExport').getByRole('button', { name: '导出…' }).click()
    await expect(toast(page)).toContainText('已导出')
    expect(readFileSync(out, 'utf8')).toBe('- 考试是 1月16日\n- 用 Anki 复习\n')
    // 导入：Claude 导出的那种列表，重复的不再加
    const inFile = join(t.dir, 'claude-memory.md')
    writeFileSync(inFile, '# Memory\n\n1. 喜欢先听一个日常的比方\n2. 用 Anki 复习\n')
    await run.app.evaluate(({ dialog }, p) => {
      dialog.showOpenDialog = (async () => ({ canceled: false, filePaths: [p] })) as typeof dialog.showOpenDialog
    }, inFile)
    await row(page, 'memImport').getByRole('button', { name: '导入…' }).click()
    await expect(toast(page)).toContainText('已导入 1 条记忆')
    await expect(row(page, 'memManage')).toContainText('3 条')
    // 删除全部：先问一次
    await row(page, 'memManage').getByRole('button', { name: '管理' }).click()
    await d.getByRole('button', { name: '删除全部记忆…' }).click()
    await d.getByRole('group', { name: '删除全部记忆' }).getByRole('button', { name: '删除' }).click()
    await expect(toast(page)).toContainText('已删除全部记忆')
    await expect.poll(() => readFileSync(memFile, 'utf8')).toBe('')
  } finally {
    await run.close()
    rmSync(t.dir, { recursive: true, force: true })
  }
})

test('文件夹指令：写在「课程/机器学习」上，在它下面的笔记里问时叠在自定义指令后面；关掉那一层不带；回答头点开看到这一条、点了跳到设置里那一段', async () => {
  const t = setup()
  const run = await launch(files, { CN_AI_FAKE: '1', CN_FAKE_TURN_LOG: t.log }, (v) => {
    writeFileSync(join(v, '课程/.AI 指令.md'), '引用课程笔记时写到第几周第几集。\n')
  })
  const { page, vault } = run
  try {
    await openPersonal(page)
    const d = dlg(page)
    await row(page, 'customText').getByRole('textbox', { name: '自定义指令' }).fill('用中文回答，先说结论。')
    await d.getByTestId('personal-page').locator('.sa-grph').first().click()
    await expect(toast(page)).toContainText('已保存 · 自定义指令下一问起生效')
    await expect(d.getByTestId('pz-folder')).toHaveCount(1)
    await run.app.evaluate(({ dialog }, p) => {
      dialog.showOpenDialog = (async () => ({ canceled: false, filePaths: [p] })) as typeof dialog.showOpenDialog
    }, join(vault, '课程/机器学习'))
    await d.getByTestId('pz-folder-pick').click()
    const box = d.getByRole('textbox', { name: '「课程 / 机器学习」的文件夹指令' })
    await box.fill('这门课用吴恩达的记号：上标 [l] 是第 l 层。')
    await d.getByTestId('pz-folder-page').locator('h2').click()
    await expect(toast(page)).toContainText('的文件夹指令下一问起生效')
    await expect(d.getByTestId('pz-chain')).toHaveText(/自定义指令.*课程.*课程 \/ 机器学习/)
    expect(readFileSync(join(vault, '课程/机器学习/.AI 指令.md'), 'utf8')).toBe('这门课用吴恩达的记号：上标 [l] 是第 l 层。')
    await page.keyboard.press('Escape')
    await openNote(page, '第 3 周 支持向量机')
    const msg = await ask(page, '讲讲这一节')
    const p = lastTurn(t.log).prompt
    expect(p.indexOf('【自定义指令】')).toBeLessThan(p.indexOf('【文件夹指令 · 课程】'))
    expect(p.indexOf('【文件夹指令 · 课程】')).toBeLessThan(p.indexOf('【文件夹指令 · 课程/机器学习】'))
    expect(p).toContain('上标 [l] 是第 l 层')
    // 回答头：指令 3（自定义指令、两层文件夹；内置的讲解的写法、出图不数）；点开看文件夹那一行，点了跳到它的设置
    await expect(msg.getByTestId('ai-used')).toHaveText('指令 3')
    await msg.getByTestId('ai-used').click()
    const rows = msg.getByTestId('ai-used-row')
    await expect(rows).toHaveCount(3)
    await expect(rows.nth(2)).toContainText('文件夹指令 · 课程 / 机器学习')
    await rows.nth(2).click()
    await expect(dlg(page).getByTestId('pz-folder-page').locator('h2')).toContainText('课程 / 机器学习')
    // 关掉「课程」那一层
    await dlg(page).getByTestId('pz-back').click()
    await dlg(page).getByRole('button', { name: '课程', exact: true }).getByRole('switch').click()
    await expect(toast(page)).toContainText('已关闭「课程」的文件夹指令')
    await page.keyboard.press('Escape')
    await ask(page, '再讲一遍')
    expect(lastTurn(t.log).prompt).not.toContain('【文件夹指令 · 课程】')
    expect(lastTurn(t.log).prompt).toContain('【文件夹指令 · 课程/机器学习】')
  } finally {
    await run.close()
    rmSync(t.dir, { recursive: true, force: true })
  }
})

test('读 PDF（测试实例用真家目录，照旧隔离；跟着这台电脑走见 yt3kj-follow-user）：不读写给终端的规矩文件（Claude Code 带的是 --setting-sources=），自定义指令照样带上；Claude Code 自己的自动记忆关着', async () => {
  const t = setup()
  const run = await launch(files, { CN_AI_FAKE: '1', CN_FAKE_TURN_LOG: t.log }, (v) => {
    writeFileSync(join(v, '课程/.AI 指令.md'), '课程总的说法。\n')
  })
  const { page } = run
  try {
    await openPersonal(page)
    await row(page, 'customText').getByRole('textbox', { name: '自定义指令' }).fill('读 PDF 时先说这一页讲什么。')
    await dlg(page).getByTestId('personal-page').locator('.sa-grph').first().click()
    await expect(toast(page)).toContainText('已保存')
    await page.keyboard.press('Escape')
    await page.keyboard.press('Meta+k')
    await page.getByRole('textbox', { name: '搜索笔记、输入网址或命令' }).fill('第3讲')
    await page.locator('.pal-row', { hasText: '第3讲' }).first().click()
    await expect(tabOn(page)).toHaveText('第3讲.pdf')
    const ai = page.getByRole('complementary', { name: '边读边问 AI' })
    if (!(await ai.isVisible())) await rail(page).getByRole('button', { name: '打开 AI' }).click()
    await expect(ai).toBeVisible()
    const input = ai.getByRole('textbox', { name: '问 AI' })
    await input.fill('这一页讲什么')
    await input.press('Enter')
    await expect.poll(() => turns(t.log).length, { timeout: 30_000 }).toBeGreaterThan(0)
    const turn = lastTurn(t.log)
    expect(turn.args).toContain('--append-system-prompt')
    expect(turn.args).toContain('--setting-sources=')
    expect(turn.args).not.toContain('user')
    expect(turn.prompt).toContain('【自定义指令】每一问都照这个来：\n读 PDF 时先说这一页讲什么。')
    expect(turn.prompt).toContain('【文件夹指令 · 课程】')
    // 指令 2：自定义指令、「课程」文件夹指令（读 PDF 也带的讲解的写法、出图是内置的，不数，task-5qtcl）
    await expect(ai.getByTestId('reading-msg').last().getByTestId('ai-used')).toHaveText('指令 2', { timeout: 20_000 })
  } finally {
    await run.close()
    rmSync(t.dir, { recursive: true, force: true })
  }
})

test('打开再保存，文件一个字节不变：自定义指令、记忆、改过的提示词、文件夹指令四种文件，设置页里看一遍、进详情、离开框不改字，都原样', async () => {
  const odd: Record<string, string> = {
    '.canvas-notes/AI/自定义指令.md': '用中文回答。\r\n\r\n先说结论  \n末尾没换行',
    '.canvas-notes/AI/记忆.md': '# 记忆\n\n- 一条 <!--2026-12-01·对话《a》-->\r\n  * 缩进的一条\n\n别的字\n- 最后一条',
    '.canvas-notes/AI/提示词/出图.md': '【出图】\n\t- 带制表符\n\n\n',
    '课程/机器学习/.AI 指令.md': '课程指令\n\n',
  }
  const run = await launch({ ...files, ...odd }, { CN_AI_FAKE: '1' })
  const { page, vault } = run
  try {
    await openPersonal(page)
    const d = dlg(page)
    await row(page, 'customText').getByRole('textbox', { name: '自定义指令' }).click()
    await d.getByTestId('personal-page').locator('.sa-grph').first().click()
    await d.getByTestId('pz-prompt').filter({ hasText: '出图' }).click()
    await d.getByRole('textbox', { name: '出图' }).click()
    await d.getByTestId('pz-prompt-page').locator('h2').click()
    await d.getByTestId('pz-back').click()
    await d.getByTestId('pz-mem-manage').click()
    await expect(d.getByTestId('pz-mem')).toHaveCount(3)
    await d.getByTestId('pz-back').click()
    await d.getByTestId('pz-folder').click()
    await d.getByRole('textbox', { name: '「课程 / 机器学习」的文件夹指令' }).click()
    await d.getByTestId('pz-folder-page').locator('h2').click()
    await page.keyboard.press('Escape')
    await expect(dlg(page)).toBeHidden()
    for (const [k, v] of Object.entries(odd)) expect(Buffer.from(readFileSync(join(vault, k)))).toEqual(Buffer.from(v))
  } finally {
    await run.close()
  }
})

test('外面改了（iPad 同步下来、别的编辑器）：设置页当场跟上，正在打的字不丢', async () => {
  const run = await launch(files, { CN_AI_FAKE: '1' })
  const { page, vault } = run
  try {
    await openPersonal(page)
    await expect(row(page, 'memManage')).toContainText('还没有记忆')
    mkdirSync(join(vault, '.canvas-notes/AI'), { recursive: true })
    writeFileSync(join(vault, '.canvas-notes/AI/记忆.md'), '- iPad 上记的一条 <!-- 2026-12-12 · iPad 上的对话 -->\n')
    await expect(row(page, 'memManage')).toContainText('1 条', { timeout: 10_000 })
    const box = row(page, 'customText').getByRole('textbox', { name: '自定义指令' })
    await box.click()
    await box.pressSequentially('正在打')
    writeFileSync(join(vault, '.canvas-notes/AI/设置.json'), JSON.stringify({ memory: { ref: false } }))
    await expect(row(page, 'memRef').getByRole('switch')).toHaveAttribute('aria-checked', 'false', { timeout: 10_000 })
    await expect(box).toHaveValue('正在打')
  } finally {
    await run.close()
  }
})
