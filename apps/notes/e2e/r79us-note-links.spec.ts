/**
 * task-r79us：笔记链接带括号、从库根写的路径也能点开。用户截图：右栏 AI 回答里写「你库里剪过的新版有 P1 机器学习的应用 和 第二课 1.1 欢迎」，
 * 点了「库中未找到此笔记」。AI 写进《项目/study project 2/…》的原文是
 *   [P1 机器学习的应用](剪藏/视频/P1%20…Specialization(超爽中英!)】.md)
 *   [第二课 1.1 欢迎](剪藏/视频/(强推%20双字)最新…欢迎.md)
 * 两处毛病叠在一起：目标里的半角括号让好几处的解析在第一个「)」断开；路径从库根写，笔记却在子文件夹里。
 * 这里用编的样本库（同样的文件名、同样的文件夹层级、同样的原文链接）在笔记编辑器、右栏 AI 回答、预览浮窗各点一遍；
 * 真找不到的出「库中未找到「…」」和「搜索」，点了打开搜索、框里是那个名字；AI 写笔记一轮后链接改成 [[…]]、找不到的标出来；
 * 那篇打开再保存一个字节不变。一律无头（CN_E2E=1）、假 AI（CN_AI_FAKE=1）。
 */
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, type Locator, type Page, test } from '@playwright/test'
import { acts, launch, openAi, openNote, pane, tabOn, waitSaved } from './app'

const P1 = '剪藏/视频/P1 机器学习的应用【2024公认最好的 吴恩达机器学习 教程 Machine Learning Specialization(超爽中英!)】.md'
const P43 = '剪藏/视频/(强推 双字)最新吴恩达机器学习Deeplearning.ai课程 P43 第二课 第一周1.1 欢迎.md'
const SVM = '项目/study project 2/【SVM支持向量机】吴恩达大佬带你啃透机器学习支持向量机 P1 81优化目标.md'
const LIST = '项目/study project 2/课程清单.md'
const P1_HREF = '剪藏/视频/P1%20机器学习的应用【2024公认最好的%20吴恩达机器学习%20教程%20Machine%20Learning%20Specialization(超爽中英!)】.md'
const P43_HREF = '剪藏/视频/(强推%20双字)最新吴恩达机器学习Deeplearning.ai课程%20P43%20第二课%20第一周1.1%20欢迎.md'
const P1_TITLE = 'P1 机器学习的应用【2024公认最好的 吴恩达机器学习 教程 Machine Learning Specialization(超爽中英!)】'
const P43_TITLE = '(强推 双字)最新吴恩达机器学习Deeplearning.ai课程 P43 第二课 第一周1.1 欢迎'
const LINKS = `新版整套都不讲 SVM。你库里剪过的新版有 [P1 机器学习的应用](${P1_HREF}) 和 [第二课 1.1 欢迎](${P43_HREF})，可以先看着。`
const SVM_MD = `# 【SVM支持向量机】吴恩达大佬带你啃透机器学习支持向量机 P1 81优化目标\n\n## 为什么不是 Course 3\n\n${LINKS}\n\n另一课：[没有这一课](剪藏/视频/没有这一课.md)。\n`

const files: Record<string, string> = {
  [P1]: `# ${P1_TITLE}\n\nP1 正文：机器学习的应用。\n`,
  [P43]: `# ${P43_TITLE}\n\nP43 正文：第二课欢迎。\n`,
  [SVM]: SVM_MD,
  [LIST]: '# 课程清单\n\n先列着。\n',
  '收件箱/随手.md': '# 随手\n\n问问 AI。\n',
}

const chat = (page: Page) => page.getByRole('complementary', { name: 'AI 对话' })
const peek = (page: Page) => page.locator('.pk').last()
const palette = (page: Page) => page.getByRole('dialog', { name: '搜索和命令' })
const tabs = (page: Page) => page.getByTestId('tab-list').locator(':scope > .tab')
const git = (vault: string, ...args: string[]) => execFileSync('git', ['-C', vault, '-c', 'core.quotepath=false', ...args], { encoding: 'utf8' }).trim()

/** 「搜索」打开的是软件现有的搜索（⌘K 那个框），框里是那个名字；Esc 收起 */
async function searchOpened(page: Page, name: string) {
  await expect(palette(page)).toBeVisible()
  await expect(palette(page).getByRole('textbox', { name: '搜索笔记、输入网址或命令' })).toHaveValue(name)
  await page.keyboard.press('Escape')
  await expect(palette(page)).toHaveCount(0)
}

/** 回到《SVM…》那个标签 */
async function backToSvm(page: Page) {
  await tabs(page).filter({ hasText: '【SVM支持向量机】' }).first().click()
  await expect(tabOn(page)).toContainText('【SVM支持向量机】')
}

test('笔记编辑器里：⌘点两条带括号、从库根写的链接打开对的那篇；⌘悬停的预览浮窗弹那一篇；找不到的出「库中未找到」和「搜索」；打开再保存一个字节不变', async () => {
  const run = await launch(files, { CN_AI_FAKE: '1' })
  const { page, vault } = run
  try {
    await openNote(page, '【SVM支持向量机】吴恩达大佬带你啃透机器学习支持向量机 P1 81优化目标')
    const doc = pane(page)
    const link = (text: string) => doc.locator('.cm-link', { hasText: text }).first()
    // 编辑器把整条认成一个链接：「](…)」整段藏起来，后半截路径不露在正文里
    await expect(doc.locator('.cm-content')).not.toContainText('】.md)')

    // ⌘点：开对的那篇
    await link('P1 机器学习的应用').click({ modifiers: ['Meta'] })
    await expect(tabOn(page)).toHaveText(P1_TITLE)
    await expect(pane(page).locator('.cm-content')).toContainText('P1 正文：机器学习的应用。')
    await backToSvm(page)
    await link('第二课 1.1 欢迎').click({ modifiers: ['Meta'] })
    await expect(tabOn(page)).toHaveText(P43_TITLE)
    await expect(pane(page).locator('.cm-content')).toContainText('P43 正文：第二课欢迎。')
    await backToSvm(page)

    // 预览浮窗：按住 ⌘ 停在链接上，弹那一篇
    await link('P1 机器学习的应用').hover()
    await page.keyboard.down('Meta')
    await expect(peek(page).locator('.pk-t')).toHaveText(P1_TITLE)
    await expect(peek(page).getByTestId('peek-doc')).toContainText('P1 正文：机器学习的应用。')
    await page.keyboard.up('Meta')
    await page.keyboard.press('Escape')
    await expect(page.locator('.pk')).toHaveCount(0)
    await link('第二课 1.1 欢迎').hover()
    await page.keyboard.down('Meta')
    await expect(peek(page).locator('.pk-t')).toHaveText(P43_TITLE)
    await page.keyboard.up('Meta')
    await page.keyboard.press('Escape')

    // 真找不到：⌘点底栏「库中未找到「没有这一课」」，旁边「搜索」，点了打开搜索、框里是这个名字；不开空白标签
    const n = await tabs(page).count()
    await link('没有这一课').click({ modifiers: ['Meta'] })
    const toast = page.getByTestId('toast')
    await expect(toast).toContainText('库中未找到「没有这一课」')
    expect(await tabs(page).count()).toBe(n)
    await toast.getByRole('button', { name: '搜索' }).click()
    await searchOpened(page, '没有这一课')
    // 预览浮窗里也有「搜索」
    await link('没有这一课').hover()
    await page.keyboard.down('Meta')
    await expect(peek(page)).toContainText('库中未找到此笔记')
    await page.keyboard.up('Meta')
    await peek(page).getByRole('button', { name: '搜索' }).click()
    await searchOpened(page, '没有这一课')

    // 打开再保存：打一个字再删、⌘S，文件一个字节不变，Git 干净（解析变宽容不改用户原文）
    await backToSvm(page)
    await doc.locator('.cm-content').focus()
    await page.keyboard.press('Meta+ArrowDown')
    await page.keyboard.type('x')
    await expect(acts(page).getByTestId('save-state')).toHaveAttribute('data-state', 'dirty')
    await page.keyboard.press('Backspace')
    await page.keyboard.press('Meta+s')
    await waitSaved(page)
    expect(readFileSync(join(vault, SVM), 'utf8')).toBe(SVM_MD)
    expect(git(vault, 'status', '--porcelain')).toBe('')
  } finally {
    await run.close()
  }
})

/** 假 AI 照脚本答（CN_FAKE_SCRIPT）：一问只说这两条原文链接和一条库里没有的；一问往笔记里写 */
function script(): string {
  const f = join(mkdtempSync(join(tmpdir(), 'cn-r79us-')), 'script.json')
  const ask = { say: '新版在哪', steps: [{ say: `${LINKS}\n\n还有一课：[没有这一课](剪藏/视频/没有这一课.md)。` }] }
  writeFileSync(
    f,
    JSON.stringify([
      {
        say: '记进笔记',
        steps: [
          // 我们的写笔记工具：写进去之前改成双链，找不到的回给 AI
          { tool: 'note_write', args: { path: SVM, mode: 'append', text: `新版两课：[P1 机器学习的应用](${P1_HREF})、[第二课 1.1 欢迎](${P43_HREF})；[没有的第三课](剪藏/视频/没有的第三课.md)。` } },
          // AI 自己写文件（全能模式跑命令）：这一轮结束时改
          { bash: `printf '\\n[第二课 1.1 欢迎](${P43_HREF.replace(/%/g, '%%')})\\n' >> '${LIST}'` },
          { say: '记好了。' },
        ],
      },
      // 放在后面：读 PDF 时交给 AI 的话里带着前几问，先认「记进笔记」
      ask,
    ]),
  )
  return f
}

async function ask(page: Page, text: string): Promise<Locator> {
  const box = chat(page).getByRole('textbox', { name: '问 AI' })
  await box.fill(text)
  await box.press('Enter')
  await expect(chat(page).getByRole('button', { name: '发送' })).toBeVisible({ timeout: 30_000 })
  return chat(page).getByTestId('ai-msg').last()
}

test('右栏 AI 回答里：假引擎回这两条原文链接，点一下预览、⌘点打开对的那篇；找不到的那条标出来，预览里「搜索」打开搜索', async () => {
  const run = await launch(files, { CN_AI_FAKE: '1', CN_FAKE_SCRIPT: script() })
  const { page } = run
  try {
    await openNote(page, '随手')
    await openAi(page)
    const msg = await ask(page, '新版在哪')
    await expect(msg).toContainText('可以先看着')
    // 整条画成一个链接，后半截路径不漏出来（用户截图里漏出「】.md)」「课%20第一周1.1%…」）
    await expect(msg).not.toContainText('.md)')
    await expect(msg).not.toContainText('%20')
    const p1 = msg.locator('a.cite', { hasText: 'P1 机器学习的应用' })
    const p43 = msg.locator('a.cite', { hasText: '第二课 1.1 欢迎' })
    // 答完以后回答里的库内链接改成了双链（记进笔记的就是这份）
    await expect(p1).toHaveAttribute('data-wiki', `${P1_TITLE}|P1 机器学习的应用`)
    await expect(p1.locator('.miss-ic')).toHaveCount(0)

    // 点一下：预览浮窗弹那一篇
    await p1.click()
    await expect(peek(page).locator('.pk-t')).toHaveText(P1_TITLE)
    await expect(peek(page).getByTestId('peek-doc')).toContainText('P1 正文：机器学习的应用。')
    await page.keyboard.press('Escape')
    // ⌘点：打开
    await p43.click({ modifiers: ['Meta'] })
    await expect(tabOn(page)).toHaveText(P43_TITLE)
    await tabs(page).filter({ hasText: '随手' }).click()
    await p1.click({ modifiers: ['Meta'] })
    await expect(tabOn(page)).toHaveText(P1_TITLE)
    await tabs(page).filter({ hasText: '随手' }).click()

    // 库里没有的：链接后面一个 warning 小图标；点一下预览「库中未找到此笔记」+「搜索」；⌘点底栏同一句 +「搜索」
    const miss = msg.locator('a.cite.miss', { hasText: '没有这一课' })
    await expect(miss.locator('.miss-ic')).toBeVisible()
    await miss.click()
    await expect(peek(page)).toContainText('库中未找到此笔记')
    await peek(page).getByRole('button', { name: '搜索' }).click()
    await searchOpened(page, '没有这一课')
    await miss.click({ modifiers: ['Meta'] })
    const toast = page.getByTestId('toast')
    await expect(toast).toContainText('库中未找到「没有这一课」')
    await toast.getByRole('button', { name: '搜索' }).click()
    await searchOpened(page, '没有这一课')
  } finally {
    await run.close()
  }
})

test('AI 写笔记一轮：写进去的链接规范成 [[…]]（工具写的、自己跑命令写的都改），找不到的照原样留着、回答下面标出来；以前就在的原文不动', async () => {
  const run = await launch(files, { CN_AI_FAKE: '1', CN_FAKE_SCRIPT: script() })
  const { page, vault } = run
  try {
    await openNote(page, '随手')
    await openAi(page)
    const msg = await ask(page, '记进笔记')
    await expect(msg).toContainText('记好了')
    await expect(msg.getByTestId('ai-change')).toBeVisible({ timeout: 15_000 })
    const svm = readFileSync(join(vault, SVM), 'utf8')
    // 原来就在的两条原文（用户库里那种写法）一个字不动
    expect(svm.startsWith(SVM_MD.trimEnd())).toBe(true)
    // 这一轮新写的：能找到的改成双链，找不到的原样
    expect(svm).toContain(`[[${P1_TITLE}|P1 机器学习的应用]]、[[${P43_TITLE}|第二课 1.1 欢迎]]；[没有的第三课](剪藏/视频/没有的第三课.md)。`)
    const list = readFileSync(join(vault, LIST), 'utf8')
    expect(list).toContain(`[[${P43_TITLE}|第二课 1.1 欢迎]]`)
    expect(list).not.toContain('%20')
    // 回答下面那一行提示：这一轮新写的、库里找不到的那一条（原来就在的「没有这一课」不算这一轮的）
    await expect(msg.getByTestId('ai-alert')).toHaveText('库中未找到「没有的第三课」')
    // 改写和 AI 的改动在同一次提交里，工作区干净
    expect(git(vault, 'status', '--porcelain')).toBe('')
    // 改出来的双链点得开
    await openNote(page, '课程清单')
    await pane(page).locator('.cm-wikilink', { hasText: '第二课 1.1 欢迎' }).first().click({ modifiers: ['Meta'] })
    await expect(tabOn(page)).toHaveText(P43_TITLE)
  } finally {
    await run.close()
  }
})

/** 1×1 的 PNG（图片行画成图要真的图） */
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64')
const IMG_DIR = '附件/项目/看图'
const PICS_MD = [
  '# 看图',
  '',
  '![截图](../附件/项目/看图/图(1).png)',
  '',
  '![](../附件/项目/看图/【SVM】第%201%20页.png)',
  '',
  '![带空格|120](<../附件/项目/看图/带 空格(2).png>)',
  '',
  '[![套链接](../附件/项目/看图/a(1).png)](https://example.com/a_(b))',
  '',
].join('\n')

test('编辑器里的图片行：文件名带括号、【】、%20、<尖括号>、套着链接的图都画成图，不露原文；打开再保存一个字节不变', async () => {
  const run = await launch({
    '项目/看图.md': PICS_MD,
    [`${IMG_DIR}/图(1).png`]: PNG,
    [`${IMG_DIR}/【SVM】第 1 页.png`]: PNG,
    [`${IMG_DIR}/带 空格(2).png`]: PNG,
    [`${IMG_DIR}/a(1).png`]: PNG,
  })
  const { page, vault } = run
  try {
    await openNote(page, '看图')
    const imgs = pane(page).locator('.cm-content .cm-image img')
    await expect(imgs).toHaveCount(4)
    // 每张都真的读出来了（读不出来的会换成「图片打不开」）
    await expect.poll(() => imgs.evaluateAll((els) => els.filter((i) => (i as HTMLImageElement).complete && (i as HTMLImageElement).naturalWidth > 0).length)).toBe(4)
    await expect(pane(page).locator('.cm-image.broken')).toHaveCount(0)
    // 不露 md 原文
    await expect(pane(page).locator('.cm-content')).not.toContainText('](')
    await expect(imgs.nth(0)).toHaveAttribute('alt', '截图')
    // 打字再删、保存：文件一个字节不变
    await pane(page).locator('.cm-content').focus()
    await page.keyboard.press('Meta+ArrowDown')
    await page.keyboard.type('x')
    await expect(acts(page).getByTestId('save-state')).toHaveAttribute('data-state', 'dirty')
    await page.keyboard.press('Backspace')
    await page.keyboard.press('Meta+s')
    await waitSaved(page)
    expect(readFileSync(join(vault, '项目/看图.md'), 'utf8')).toBe(PICS_MD)
  } finally {
    await run.close()
  }
})

test('搜索结果：笔记里那一小段只露链接的字，不露 %20、「】.md)」这些写法；点结果打开那篇', async () => {
  const run = await launch(files)
  const { page, vault } = run
  try {
    await page.keyboard.press('Meta+k')
    const box = palette(page).getByRole('textbox', { name: '搜索笔记、输入网址或命令' })
    await box.fill('可以先看着')
    const row = palette(page).locator('.pal-row').filter({ has: page.locator('.sn') }).first()
    await expect(row.locator('.sn')).toContainText('P1 机器学习的应用 和 第二课 1.1 欢迎，可以先看着。', { timeout: 15_000 })
    await expect(row.locator('.sn')).not.toContainText('%20')
    await expect(row.locator('.sn')).not.toContainText('.md)')
    await expect(row.locator('.nm')).toHaveText('【SVM支持向量机】吴恩达大佬带你啃透机器学习支持向量机 P1 81优化目标')
    await row.click()
    await expect(tabOn(page)).toContainText('【SVM支持向量机】')
    // 只改显示：库里的原文一个字没动
    expect(readFileSync(join(vault, SVM), 'utf8')).toBe(SVM_MD)
  } finally {
    await run.close()
  }
})

test('读 PDF 时的 AI：假引擎回一条带 %20 路径的链接，回答里显示成 [[…]] 能点开；找不到的那条带黄色小记号；写进笔记找不到的在回答下面列出来', async () => {
  const { LECTURE } = await import('./fixtures/pdf')
  const run = await launch({ ...files, '课程/线代/第3讲.pdf': LECTURE }, { CN_AI_FAKE: '1', CN_FAKE_SCRIPT: script() })
  const { page, vault } = run
  try {
    const ai = page.getByRole('complementary', { name: '边读边问 AI' })
    await page.keyboard.press('Meta+k')
    await palette(page).getByRole('textbox', { name: '搜索笔记、输入网址或命令' }).fill('第3讲.pdf')
    await palette(page).locator('.pal-row', { hasText: '第3讲' }).first().click()
    await expect(tabOn(page)).toHaveText('第3讲.pdf')
    await openAi(page)
    const box = ai.getByRole('textbox', { name: '问 AI' })
    await box.fill('新版在哪')
    await box.press('Enter')
    await expect(ai.getByRole('button', { name: '发送' })).toBeVisible({ timeout: 30_000 })
    const msg = ai.getByTestId('reading-msg').last()
    await expect(msg).toContainText('还有一课')
    // 答完以后回答里存的是双链，不露 %20、「】.md)」
    await expect(msg).not.toContainText('%20')
    await expect(msg).not.toContainText('.md)')
    const p1 = msg.locator('a.cite', { hasText: 'P1 机器学习的应用' })
    await expect(p1).toHaveAttribute('data-wiki', `${P1_TITLE}|P1 机器学习的应用`)
    await expect(msg.locator('a.cite', { hasText: '第二课 1.1 欢迎' })).toHaveAttribute('data-wiki', `${P43_TITLE}|第二课 1.1 欢迎`)
    // 找不到的：黄色小记号
    await expect(msg.locator('a.cite.miss', { hasText: '没有这一课' }).locator('.miss-ic')).toBeVisible()
    await expect(p1.locator('.miss-ic')).toHaveCount(0)
    // 点一下预览那一篇，⌘点打开
    await p1.click()
    await expect(peek(page).locator('.pk-t')).toHaveText(P1_TITLE)
    await page.keyboard.press('Escape')
    await p1.click({ modifiers: ['Meta'] })
    await expect(tabOn(page)).toHaveText(P1_TITLE)

    // 这一问往笔记里写：找得到的写成双链，找不到的那条在回答下面列出来
    await tabs(page).filter({ hasText: '第3讲.pdf' }).click()
    const n = await ai.getByTestId('reading-msg').count()
    await box.fill('记进笔记')
    await box.press('Enter')
    await expect(ai.getByTestId('reading-msg')).toHaveCount(n + 1, { timeout: 30_000 })
    const msg2 = ai.getByTestId('reading-msg').last()
    await expect(msg2).toContainText('记好了', { timeout: 30_000 })
    await expect(msg2.getByTestId('ai-alert')).toHaveText('库中未找到「没有的第三课」')
    expect(readFileSync(join(vault, SVM), 'utf8')).toContain(`[[${P1_TITLE}|P1 机器学习的应用]]`)
  } finally {
    await run.close()
  }
})
