// 说一句「把这个…创建成 skill」照指的那一份起草（task-xk4yl）。用户的真事：文件夹对话里前面在帮着回学姐的消息，最后几轮在谈一个库外的
// Jupyter notebook，中间栏开着一篇 PDF；说「把这个 Jupyter notebook 创建成 skill」，存出来的却是和学姐的聊天。
// 这里照样造一段：看交给起草 AI 的那段话里只有 notebook、没有别的话题；说「刚才这个做法」只带相关的几轮；认不准时在对话里问；点了保存才写进库。
// 走假的 Claude Code 命令行（fake-cli.mjs：起草、认哪一份的话都记进 claude.draft.log、claude.pick.log），技能文件夹是临时目录。
// 真的 Claude Code 走一遍：env -i HOME="$HOME" USER="$USER" LOGNAME="$LOGNAME" PATH="$PATH" TMPDIR="$TMPDIR" CN_REAL_AI=1 npx playwright test e2e/xk4yl-skill-source.spec.ts -g 真
// （默认的登录不能用时，CN_REAL_CONFIG=<另一份 Claude Code 配置目录>）
import { expect, type Locator, type Page, test } from '@playwright/test'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { LECTURE } from './fixtures/pdf'
import { launch, openAi, openNote, type Running, tabOn } from './app'

const SHOTS = process.env.CN_SHOTS
const FAKE = join(__dirname, '../../../packages/ai-engines/test/fixtures/fake-cli.mjs')
const FOLDER = '项目/情绪识别'
const files = { [`${FOLDER}/基线思路.md`]: '# 基线思路\n\n随机森林，留一被试。\n', [`${FOLDER}/实验笔记.md`]: '# 实验笔记\n\n先看数据。\n', [`${FOLDER}/基线汇报.pdf`]: LECTURE }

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


/** 库外的 notebook：补课讲 SVM，一格一格先讲、先猜、再运行 */
const md = (s: string) => ({ cell_type: 'markdown', metadata: {}, source: s.split(/(?<=\n)/) })
const code = (s: string, out: string) => ({ cell_type: 'code', metadata: {}, execution_count: 1, source: s.split(/(?<=\n)/), outputs: [{ output_type: 'stream', name: 'stdout', text: [out] }] })
const NOTEBOOK = JSON.stringify({
  nbformat: 4,
  nbformat_minor: 5,
  metadata: { language_info: { name: 'python' } },
  cells: [
    md('# 补课：支持向量机（SVM）\n\n这一课只回答一个问题：两堆点中间那条线，为什么要画在正中间？\n\n**怎么用**：每一格先读上面的大白话，猜一猜会输出什么，再按 Shift+Enter 运行。'),
    md('## 第 1 步 · 造两堆点\n\n先不用真数据，自己造 6 个点，一眼能看清。\n\n> 猜一猜：两堆点的中心大概在哪？'),
    code('import numpy as np\nX = np.array([[1,1],[2,1],[1,2],[5,5],[6,5],[5,6]])\ny = np.array([0,0,0,1,1,1])\nprint(X[y==0].mean(0), X[y==1].mean(0))', '[1.33 1.33] [5.33 5.33]\n'),
    md('**刚才发生了什么**：两堆点的中心隔得很开，中间有一条很宽的空地。这条空地叫「间隔」。'),
    md('## 第 2 步 · 让 SVM 画线\n\n> 猜一猜：它会用到全部 6 个点，还是只用几个？'),
    code('from sklearn.svm import SVC\nm = SVC(kernel="linear").fit(X, y)\nprint(len(m.support_vectors_))', '3\n'),
    md('**刚才发生了什么**：只用了 3 个点。贴着空地边上的这几个点叫「支持向量」。'),
    md('## 小测\n\n1. 把离得最远的那个点挪开，线会动吗？为什么？\n\n<details><summary>答案</summary>不会。它不是支持向量。</details>'),
  ],
})

/** 那段混着两个话题的文件夹对话 */
const talk = (nb: string) =>
  [
    ['帮我回学姐：周四的组会能不能改到周五', '可以这样回：「学姐，周四我有课，组会改到周五下午可以吗？」先说原因，再给一个具体时间。'],
    ['学姐回了，说周五三点，怎么接', '回「好的学姐，周五三点见」就行，不用多解释。'],
    ['学姐问我进度，语气要客气一点', '「学姐，基线已经跑完，正在补 SVM 的基础，周五给您看结果。」先报做完的，再说在做的。'],
    ['SVM 我没看懂，给我做一个补课的 notebook', '做好了。每一步先用大白话讲，让你先猜，再运行，最后说刚才发生了什么；结尾有小测。'],
    ['在哪呢', `它不在画布笔记里。完整位置是：\n\n\`${nb}\`\n\n点开以后从第一格开始往下运行。`],
  ].flatMap(([q, a], i) => [
    { id: 1000 + i * 2, role: 'user', text: q, time: Date.now() - (10 - i) * 60_000 },
    { id: 1001 + i * 2, role: 'ai', text: a, time: Date.now() - (10 - i) * 60_000 + 5000, engine: 'claude' },
  ])

const chat = (page: Page) => page.getByRole('complementary', { name: 'AI 对话' })
const box = (page: Page) => chat(page).getByRole('textbox', { name: '问 AI' })
const sheet = (page: Page) => page.getByRole('dialog', { name: '存储为技能' })
const last = (page: Page) => chat(page).getByTestId('ai-msg').last()
const say = async (page: Page, text: string) => {
  await box(page).fill(text)
  await box(page).press('Enter')
}
const logOf = (home: string, name: string): string[] => {
  const f = join(home, 'fake-state', name)
  return existsSync(f) ? readFileSync(f, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l) as string) : []
}
async function shot(run: Running, name: string) {
  if (!SHOTS) return
  mkdirSync(SHOTS, { recursive: true })
  await run.page.waitForTimeout(400)
  await run.page.screenshot({ path: join(SHOTS, `${name}.png`) })
}

/** 库外放好 notebook、文件夹里存好那段对话，打开文件夹和右栏 */
async function start(env: Record<string, string>) {
  const out = mkdtempSync(join(tmpdir(), 'cn-xk4yl-out-'))
  const nb = join(out, 'study data', '课程练习', '实验3-补课-SVM.ipynb')
  mkdirSync(dirname(nb), { recursive: true })
  writeFileSync(nb, NOTEBOOK)
  const run = await launch(files, env)
  const { page, app } = run
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setContentSize(1440, 900))
  await page.evaluate(([key, msgs]) => window.cn.aiChatSave(key as string, '情绪识别', msgs as never, []), [`folder:${FOLDER}`, talk(nb)] as const)
  await app.evaluate(({ app: a }, u) => void a.emit('open-url', { preventDefault: () => undefined }, u), 'canvas-notes://open?file=' + encodeURIComponent(FOLDER))
  await expect(tabOn(page)).toHaveText('情绪识别')
  await openAi(page)
  await expect(chat(page)).toContainText('点开以后从第一格开始往下运行')
  return { run, nb, out }
}

test('混着两个话题的文件夹对话：说「把这个 Jupyter notebook 创建成 skill」照库外那份 notebook 起草，不带别的话题；点了保存才写进库', async () => {
  const fake = fakeHome()
  const { run, nb, out } = await start(fake.env)
  const { page } = run
  try {
    await say(page, '把这个 Jupyter notebook 创建成 skill，每格都要先猜再运行')
    const d = sheet(page)
    await expect(d.locator('.sc-head .st')).toHaveText('照「实验3-补课-SVM.ipynb」起草，保存前可以改')
    await expect(d.locator('.sc-rule')).toHaveCount(3, { timeout: 30_000 })
    await shot(run, '1-notebook-预览页')
    const sent = logOf(fake.home, 'claude.draft.log')
    expect(sent).toHaveLength(1)
    expect(sent[0]).toContain(nb)
    expect(sent[0]).toContain('贴着空地边上的这几个点叫「支持向量」')
    expect(sent[0]).toContain('from sklearn.svm import SVC')
    expect(sent[0]).toContain('每格都要先猜再运行')
    expect(sent[0]).not.toContain('学姐')
    // 只对得上一份：不用再问 AI 是哪个
    expect(logOf(fake.home, 'claude.pick.log')).toHaveLength(0)
    // 还没点保存：库里什么都没有
    expect(existsSync(join(run.vault, '.claude/skills'))).toBe(false)
    await d.getByRole('button', { name: /^保存/ }).click()
    await expect(d).toHaveCount(0)
    await expect.poll(() => existsSync(join(run.vault, '.claude/skills/lab-courseware/SKILL.md'))).toBe(true)
    // 对话里留着那句话和照什么起草的
    await expect(chat(page).locator('.um').last()).toContainText('把这个 Jupyter notebook 创建成 skill')
    await expect(last(page)).toContainText('照「实验3-补课-SVM.ipynb」起草技能')
  } finally {
    await run.close()
    rmSync(out, { recursive: true, force: true })
  }
})

test('「刚才这个做法」只带相关的几轮；说不准时在对话里问，点了哪个照哪个；notebook 不在了也问；@ 的那篇就是它', async () => {
  test.setTimeout(120_000)
  const fake = fakeHome()
  const { run, nb, out } = await start(fake.env)
  const { page } = run
  const d = sheet(page)
  const pick = (v: unknown) => writeFileSync(join(fake.home, 'fake-state', 'claude.pick.json'), JSON.stringify(v))
  const draft = () => logOf(fake.home, 'claude.draft.log')
  const close = async () => {
    await expect(d.locator('.sc-rule')).toHaveCount(3, { timeout: 30_000 })
    await page.keyboard.press('Escape')
    await expect(d).toHaveCount(0)
  }
  try {
    // 做法：AI 认出是最后两轮
    pick({ sure: true, pick: ['R4', 'R5'] })
    await say(page, '把刚才这个做法存成技能')
    await expect(d.locator('.sc-head .st')).toHaveText('照对话里相关的 2 轮起草，保存前可以改')
    await close()
    expect(draft()[0]).toContain('让你先猜，再运行')
    expect(draft()[0]).not.toContain('学姐')
    expect(logOf(fake.home, 'claude.pick.log')[0]).toContain('「把刚才这个做法存成技能」')

    // 说不准：不开表，列出来问；点了 notebook 就照它
    pick({ sure: false, pick: [] })
    await say(page, '把这个创建成 skill')
    await expect(last(page)).toContainText('要照哪一份起草技能？', { timeout: 20_000 })
    await expect(d).toHaveCount(0)
    expect(draft()).toHaveLength(1)
    await expect(last(page).locator('.acts button')).toHaveText(['实验3-补课-SVM.ipynb', '刚才对话里的做法'])
    await shot(run, '2-认不准时问')
    await last(page).getByRole('button', { name: '实验3-补课-SVM.ipynb' }).click()
    await expect(d.locator('.sc-head .st')).toHaveText('照「实验3-补课-SVM.ipynb」起草，保存前可以改')
    await close()
    expect(draft()[1]).toContain('支持向量')

    // 从一条回答的「⋯」存：点的那一轮一定在，别的话题不带
    pick({ sure: true, pick: ['R4'] })
    const answer = chat(page).getByTestId('ai-msg').filter({ hasText: '点开以后从第一格开始往下运行' })
    await answer.hover()
    await answer.locator('.cn-ab-more:visible').first().click()
    await page.getByRole('menuitem', { name: '存储为技能…' }).click()
    await close()
    expect(draft()[2]).toContain('SVM 我没看懂')
    expect(draft()[2]).toContain('在哪呢')
    expect(draft()[2]).not.toContain('学姐')

    // 开着一篇笔记，说「这篇笔记」：就是它
    await openNote(page, '实验笔记')
    await expect(box(page)).toBeVisible()
    await say(page, '把这篇笔记创建成 skill')
    await expect(d.locator('.sc-head .st')).toHaveText('照「实验笔记」起草，保存前可以改')
    await close()
    expect(draft()[3]).toContain('先看数据')

    // 文件挪走了：说没找到，不拿对话顶上
    rmSync(nb)
    await say(page, `把 ${nb.split('/').pop()} 创建成 skill`)
    await expect(last(page)).toContainText('未找到所指的文件')
    await expect(d).toHaveCount(0)
    expect(draft()).toHaveLength(4)
  } finally {
    await run.close()
    rmSync(out, { recursive: true, force: true })
  }
})

test('和用户那次一样：中间栏开着 PDF、右栏还是文件夹那段对话，说 notebook 照 notebook、说 PDF 照开着的 PDF；@ 的就是它', async () => {
  test.setTimeout(120_000)
  const fake = fakeHome()
  const { run, out } = await start(fake.env)
  const { page } = run
  const d = sheet(page)
  const draft = () => logOf(fake.home, 'claude.draft.log')
  const close = async () => {
    await expect(d.locator('.sc-rule')).toHaveCount(3, { timeout: 30_000 })
    await page.keyboard.press('Escape')
    await expect(d).toHaveCount(0)
  }
  try {
    await run.app.evaluate(({ app: a }, u) => void a.emit('open-url', { preventDefault: () => undefined }, u), 'canvas-notes://open?file=' + encodeURIComponent(`${FOLDER}/基线汇报.pdf`))
    await expect(tabOn(page)).toContainText('基线汇报')
    await expect(chat(page)).toContainText('点开以后从第一格开始往下运行')
    await say(page, '你把这个 Jupyter notebook 给我创建成 skill')
    await expect(d.locator('.sc-head .st')).toHaveText('照「实验3-补课-SVM.ipynb」起草，保存前可以改')
    await shot(run, '3-开着PDF-预览页')
    await close()
    expect(draft()[0]).toContain('支持向量')
    expect(draft()[0]).not.toContain('学姐')

    await say(page, '把这个 PDF 创建成 skill')
    await expect(d.locator('.sc-head .st')).toHaveText('照「基线汇报.pdf」起草，保存前可以改')
    await close()
    expect(draft()[1]).toContain('第 1 页')
    expect(draft()[1]).not.toContain('支持向量')

    // @ 点名：就是那一篇
    await box(page).click()
    await page.keyboard.type('把 @实验')
    await expect(page.getByRole('listbox').filter({ hasText: '实验笔记' })).toBeVisible()
    await page.keyboard.press('Enter')
    await page.keyboard.type(' 创建成 skill')
    await page.keyboard.press('Enter')
    await expect(d.locator('.sc-head .st')).toHaveText('照「实验笔记」起草，保存前可以改')
    await close()
    expect(draft()[2]).toContain('先看数据')
    expect(draft()[2]).not.toContain('支持向量')
  } finally {
    await run.close()
    rmSync(out, { recursive: true, force: true })
  }
})

/** 在一段字里从 from 拖选到 to（真的鼠标） */
async function dragSelect(page: Page, scope: Locator, from: string, to: string) {
  const [x1, y1, x2, y2] = await scope.evaluate(
    (root, [a, b]) => {
      const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
      while (w.nextNode()) {
        const n = w.currentNode as Text
        const i = n.data.indexOf(a!)
        const j = n.data.indexOf(b!, i)
        if (i < 0 || j < 0) continue
        n.parentElement!.scrollIntoView({ block: 'center' })
        const r = document.createRange()
        r.setStart(n, i)
        r.setEnd(n, j + b!.length)
        const rs = [...r.getClientRects()]
        const z = rs[rs.length - 1]!
        return [rs[0]!.left + 1, rs[0]!.top + rs[0]!.height / 2, z.right - 1, z.top + z.height / 2]
      }
      throw new Error('没找到要选的字')
    },
    [from, to],
  )
  await page.mouse.move(x1!, y1!)
  await page.mouse.down()
  await page.mouse.move((x1! + x2!) / 2, (y1! + y2!) / 2, { steps: 4 })
  await page.mouse.move(x2!, y2!, { steps: 4 })
  await page.mouse.up()
}

test('文件名紧跟在「把」后面、没有空格和引号也认得；引用一段文字再说存成技能，只照引用的那段', async () => {
  test.setTimeout(120_000)
  const fake = fakeHome()
  const { run, nb, out } = await start(fake.env)
  const { page } = run
  const d = sheet(page)
  const draft = () => logOf(fake.home, 'claude.draft.log')
  const close = async () => {
    await expect(d.locator('.sc-rule')).toHaveCount(3, { timeout: 30_000 })
    await page.keyboard.press('Escape')
    await expect(d).toHaveCount(0)
  }
  try {
    // 只写文件名（对话里谈过的），和整条路径（里面有空格）
    for (const [i, s] of ['把实验3-补课-SVM.ipynb 创建成 skill', `把${nb}创建成 skill`].entries()) {
      await say(page, s)
      await expect(d.locator('.sc-head .st')).toHaveText('照「实验3-补课-SVM.ipynb」起草，保存前可以改')
      if (!i) await shot(run, '6-文件名紧跟在把后面')
      await close()
      expect(draft()).toHaveLength(i + 1)
      expect(draft()[i]).toContain(nb)
      expect(draft()[i]).toContain('支持向量')
      expect(draft()[i]).not.toContain('学姐')
    }
    expect(logOf(fake.home, 'claude.pick.log')).toHaveLength(0)

    // 拖选回答里的一句，点「引用」，再说存成技能
    const answer = chat(page).getByTestId('ai-msg').filter({ hasText: '每一步先用大白话讲' })
    await dragSelect(page, answer.locator('.txt'), '每一步', '刚才发生了什么')
    await page.getByRole('toolbar', { name: '选中内容' }).getByRole('button', { name: /^引用/ }).click()
    await expect(chat(page).getByTestId('ai-mat')).toHaveCount(1)
    await say(page, '把这段存成技能')
    await expect(d.locator('.sc-head .st')).toHaveText(/引用/)
    await shot(run, '7-引用一段再存')
    await close()
    expect(draft()).toHaveLength(3)
    expect(draft()[2]).toContain('每一步先用大白话讲，让你先猜，再运行，最后说刚才发生了什么')
    expect(draft()[2]).not.toMatch(/学姐|支持向量|结尾有小测/)
    expect(logOf(fake.home, 'claude.pick.log')).toHaveLength(0)
    // 引用的那块跟着这一句走了，输入框里不留
    await expect(chat(page).locator('.um').last()).toContainText('把这段存成技能')
    expect(existsSync(join(run.vault, '.claude/skills'))).toBe(false)
  } finally {
    await run.close()
    rmSync(out, { recursive: true, force: true })
  }
})

// 真的 Claude Code：说一句，真认、真起草。技能链接放临时文件夹；跑完只删这次的会话记录
test('真 Claude Code：照库外 notebook 起草，草稿讲的是 notebook 的做法，和学姐没关系；「刚才这个做法」只取相关的几轮', async () => {
  test.skip(!process.env.CN_REAL_AI, '真 AI 才跑：CN_REAL_AI=1')
  test.setTimeout(10 * 60_000)
  const links = mkdtempSync(join(tmpdir(), 'cn-xk4yl-links-'))
  const { run, out } = await start({ CN_AI_FAKE: '', CN_CLAUDE_SKILLS_DIR: links, CN_AI_MODEL: 'sonnet', ...(process.env.CN_REAL_CONFIG ? { CLAUDE_CONFIG_DIR: process.env.CN_REAL_CONFIG } : {}) })
  const { page } = run
  const d = sheet(page)
  const read = async () => {
    await expect(d.locator('.sc-rule').first()).toBeVisible({ timeout: 4 * 60_000 })
    return `${await d.locator('.sc-head .st').textContent()}\n${await d.getByTestId('skill-md').textContent()}\n${(await d.locator('.sc-rule').allTextContents()).join('\n')}`
  }
  try {
    await say(page, '把这个 Jupyter notebook 创建成 skill')
    const a = await read()
    console.log('【notebook】\n' + a)
    await shot(run, '4-真-notebook')
    expect(a).toContain('照「实验3-补课-SVM.ipynb」起草')
    expect(a).not.toMatch(/学姐|组会/)
    expect(a).toMatch(/猜/)
    await page.keyboard.press('Escape')
    await say(page, '把刚才做补课的这个做法存成技能')
    const b = await read()
    console.log('【做法】\n' + b)
    await shot(run, '5-真-做法')
    expect(b).toMatch(/照对话里相关的 [12] 轮起草/)
    expect(b).not.toMatch(/学姐|组会/)
  } finally {
    await run.close()
    const projects = join(process.env.CN_REAL_CONFIG || join(homedir(), '.claude'), 'projects')
    const stamp = dirname(run.vault).split('/').pop()!
    if (existsSync(projects)) for (const p of readdirSync(projects)) if (p.includes(stamp)) rmSync(join(projects, p), { recursive: true, force: true })
    rmSync(out, { recursive: true, force: true })
    rmSync(links, { recursive: true, force: true })
  }
})
