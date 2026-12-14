// AI 右栏顶上标清关联在哪、当前在看哪、记到哪（task-zd7g3，用户「这里能看到它正在看哪个文档，但是能不能也显示出来它链接哪个文档或者文件夹」）：
// - 第一行胶囊：关联文件夹是文件夹图标、文档是文件图标、没关联写「未关联页面」；悬停写全名和路径；
// - 关联文件夹时对话菜单里「在「文件」中显示」，点了左栏换到「文件」、展开到那个文件夹、那一行一圈外圈；
// - 第二行「看得到」那一句前面写「当前」；「记笔记」那篇悬停「记录到《…》」；
// - 右栏 380 宽时第一行、第二行都不换行，右边「+」、小箭头不挤掉。
import { expect, test, type Page } from '@playwright/test'
import { launch, type Running, tabOn } from './app'

const FOLDER = '课程/study project 2'
const files = {
  [`${FOLDER}/能跑的数据集.md`]: '# 能跑的数据集\n\nFER2013、RAF-DB 两个能直接跑。\n',
  [`${FOLDER}/情绪识别调研.md`]: '# 情绪识别调研\n\n面部表情、语音、生理信号三条路。\n',
  '会议/11.26 会议纪要.md': '# 11.26 会议纪要\n\n下周交数据集清单。\n',
  '写作/一个名字非常非常长的文件夹用来试省略号/占位.md': '# 占位\n',
}

const chat = (page: Page) => page.getByRole('complementary', { name: 'AI 对话' })
const conv = (page: Page) => chat(page).getByTestId('ai-conv')
const tree = (page: Page) => page.locator('aside.side').getByRole('tree')
const tipShown = (page: Page) => page.locator('.shell-tip, [role="tooltip"]').filter({ visible: true }).first()
const openUrl = (run: Running, file: string) => run.app.evaluate(({ app }, u) => app.emit('open-url', { preventDefault: () => undefined }, u), 'canvas-notes://open?file=' + encodeURIComponent(file))

async function ask(page: Page, text: string) {
  const box = chat(page).getByRole('textbox', { name: '问 AI' })
  await box.fill(text)
  await box.press('Enter')
  await expect(chat(page).getByTestId('ai-msg').last().locator('.txt')).toHaveText('这是测试回答（Claude Code）。', { timeout: 15_000 })
}

/** 一行里每个看得见的子元素都在同一条横线上（没折到第二行），整行没横着多出来 */
async function oneLine(row: ReturnType<Page['locator']>) {
  return row.evaluate((el) => {
    const r = el.getBoundingClientRect()
    const kids = [...el.querySelectorAll<HTMLElement>(':scope > *, :scope > * > *')].filter((k) => k.offsetWidth > 0 && getComputedStyle(k).visibility !== 'hidden')
    const tops = kids.map((k) => Math.round(k.getBoundingClientRect().top + k.getBoundingClientRect().height / 2))
    const inside = kids.every((k) => k.getBoundingClientRect().right <= r.right + 0.5)
    return { mids: Math.max(...tops) - Math.min(...tops), inside, h: Math.round(r.height) }
  })
}

test('关联文件夹、文档、未关联页面三种的图标和悬停；「在「文件」中显示」定位到那个文件夹；「当前」「记录到《…》」；380 宽两行都不换行', async () => {
  test.setTimeout(180_000)
  const run = await launch(files, { CN_AI_FAKE: '1' })
  const { page, app } = run
  const menu = page.getByRole('menu', { name: '对话' })
  try {
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setContentSize(1440, 900))
    // 文件夹首页问一句，记笔记记进《11.26 会议纪要》
    await openUrl(run, FOLDER)
    await expect(tabOn(page)).toHaveText('study project 2')
    await page.keyboard.press('Meta+j')
    await expect(conv(page)).toHaveAttribute('data-link', 'folder')
    await chat(page).getByTestId('ai-note-main').click()
    await page.getByTestId('ai-note-menu').getByTestId('ai-note-to-find').click()
    await page.getByTestId('ai-note-menu').getByRole('textbox', { name: '搜索笔记' }).fill('11.26')
    await page.keyboard.press('Enter')
    await expect(chat(page).getByTestId('ai-note-target')).toContainText('11.26 会议纪要')
    await ask(page, '这个文件夹里哪些数据集能直接跑')

    // 1. 换到文件夹里的一篇：第一行还是这个文件夹（文件夹图标、悬停全名和路径），第二行「当前」+ 这一篇
    await openUrl(run, `${FOLDER}/能跑的数据集.md`)
    await expect(tabOn(page)).toHaveText('能跑的数据集')
    await expect(conv(page)).toHaveText('study project 2')
    await expect(conv(page)).toHaveAttribute('data-link', 'folder')
    await expect(conv(page)).toHaveAttribute('data-icon', 'folder')
    await expect(conv(page)).toHaveAttribute('data-tip', '关联文件夹 · 课程 › study project 2')
    await conv(page).hover()
    await expect(tipShown(page)).toHaveText('关联文件夹 · 课程 › study project 2')
    const sees = chat(page).getByTestId('ai-sees')
    await expect(sees.locator('.seen-main .seen-lead')).toHaveText('当前')
    await expect(sees.locator('.seen-main .seen-nm')).toHaveText('能跑的数据集')
    // 「记笔记」那篇：悬停说回答记进哪一篇
    await expect(chat(page).getByTestId('ai-note-target')).toHaveAttribute('data-tip', '记录到《11.26 会议纪要》')
    await chat(page).getByTestId('ai-note-target').hover()
    await expect(tipShown(page)).toHaveText('记录到《11.26 会议纪要》')

    // 2. 380 宽：第一行、第二行都一行放下，右边「+」、小箭头在栏里
    expect(Math.round((await chat(page).boundingBox())!.width)).toBe(380)
    for (const row of [chat(page).locator('.aih').first(), sees.locator('.seen-row')]) {
      const m = await oneLine(row)
      expect(m.mids).toBeLessThanOrEqual(1)
      expect(m.inside).toBe(true)
    }
    expect((await oneLine(chat(page).locator('.aih').first())).h).toBe(40)
    expect((await oneLine(sees.locator('.seen-row'))).h).toBe(22)
    await expect(chat(page).getByTestId('ai-new')).toBeInViewport()

    // 3. 对话菜单「在「文件」中显示」：左栏换到「文件」，展开到 study project 2，那一行一圈外圈
    await conv(page).click()
    await expect(menu.getByTestId('ai-show-in-files')).toHaveText('在「文件」中显示')
    await menu.getByTestId('ai-show-in-files').click()
    await expect(menu).toBeHidden()
    const row = tree(page).getByRole('treeitem').filter({ has: page.locator('.truncate', { hasText: /^study project 2$/ }) }).first()
    await expect(row).toBeVisible()
    await expect(row).toHaveClass(/\bring\b/)
    await expect(tree(page).getByRole('treeitem').filter({ has: page.locator('.truncate', { hasText: /^课程$/ }) }).first()).toHaveAttribute('aria-expanded', 'true')

    // 4. 切到这一篇自己的对话：关联文档，文件图标，悬停带路径；菜单里同样能在「文件」中显示
    await page.keyboard.press('Alt+Meta+j')
    await expect(conv(page)).toHaveText('能跑的数据集')
    await expect(conv(page)).toHaveAttribute('data-link', 'doc')
    await expect(conv(page)).toHaveAttribute('data-icon', 'file-text')
    await expect(conv(page)).toHaveAttribute('data-tip', '关联文档 · 课程 › study project 2 › 能跑的数据集')
    await conv(page).click()
    await expect(menu.getByTestId('ai-show-in-files')).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(menu).toBeHidden()

    // 5. 回到文件夹那段，取消关联：「未关联页面」，对话图标，菜单里没有「在「文件」中显示」
    await conv(page).click()
    await menu.getByTestId('ai-page').filter({ hasText: 'study project 2' }).click()
    await expect(conv(page)).toHaveText('study project 2')
    await conv(page).click()
    await menu.getByRole('menuitem', { name: '取消关联' }).click()
    await expect(conv(page)).toHaveText('未关联页面')
    await expect(conv(page)).toHaveAttribute('data-link', 'none')
    await expect(conv(page)).toHaveAttribute('data-icon', 'comment-discussion')
    await expect(conv(page)).toHaveAttribute('data-tip', '未关联页面')
    await conv(page).click()
    await expect(menu.getByTestId('ai-show-in-files')).toHaveCount(0)
    await page.keyboard.press('Escape')

    // 6. 名字很长：省略号，一行放下，悬停看全名
    await openUrl(run, '写作/一个名字非常非常长的文件夹用来试省略号')
    await expect(tabOn(page)).toHaveText('一个名字非常非常长的文件夹用来试省略号')
    await page.keyboard.press('Alt+Meta+j')
    await expect(conv(page)).toHaveText('一个名字非常非常长的文件夹用来试省略号')
    const t = conv(page).locator('.t')
    expect(await t.evaluate((el) => el.scrollWidth > el.clientWidth)).toBe(true)
    await expect(conv(page)).toHaveAttribute('data-tip', '关联文件夹 · 写作 › 一个名字非常非常长的文件夹用来试省略号')
    const m = await oneLine(chat(page).locator('.aih').first())
    expect(m.mids).toBeLessThanOrEqual(1)
    expect(m.inside).toBe(true)
  } finally {
    await run.close()
  }
})

// 以前：在一篇文档自己的对话里刚答完、马上开对话菜单，没有「取消关联」，要过一会儿或换一下页才出来。
// 根因是能不能搬在 AiDock 画的时候先算好（那一刻还在答），答完那一下 AiDock 不重画；现在菜单画的时候才问（task-zd7g3）
test('文档自己的对话刚答完马上开对话菜单：「取消关联」就在，点了变「未关联页面」', async () => {
  const run = await launch(files, { CN_AI_FAKE: '1' })
  const { page } = run
  const menu = page.getByRole('menu', { name: '对话' })
  try {
    // 先在文件夹首页问一句，换到文件夹里的一篇（右栏留着文件夹那段），⌥⌘J 切到这一篇自己的对话（用户报的那条路）
    await openUrl(run, FOLDER)
    await expect(tabOn(page)).toHaveText('study project 2')
    await page.keyboard.press('Meta+j')
    await chat(page).getByTestId('ai-note-main').click()
    await page.getByTestId('ai-note-menu').getByTestId('ai-note-to-find').click()
    await page.getByTestId('ai-note-menu').getByRole('textbox', { name: '搜索笔记' }).fill('11.26')
    await page.keyboard.press('Enter')
    await ask(page, '这个文件夹里哪些数据集能直接跑')
    await openUrl(run, `${FOLDER}/能跑的数据集.md`)
    await expect(tabOn(page)).toHaveText('能跑的数据集')
    await expect(conv(page)).toHaveText('study project 2')
    // 菜单里点「在「文件」中显示」（左栏换到「文件」）：用户报的那次之前也这样点过
    await conv(page).click()
    await menu.getByTestId('ai-show-in-files').click()
    await expect(tree(page).locator('.ft-row.ring')).toHaveCount(1)
    await page.keyboard.press('Alt+Meta+j')
    await expect(conv(page)).toHaveAttribute('data-link', 'doc')
    // 还没问过：不能搬，菜单里没有「取消关联」
    await conv(page).click()
    await expect(menu).toBeVisible()
    await expect(menu.getByRole('menuitem', { name: '取消关联' })).toHaveCount(0)
    await page.keyboard.press('Escape')
    // 等前面那一问记进笔记的提交、文件变动都落定，这一问答完以后右栏没有别的事让它重画（用户报的就是这种：答完什么都没动）
    await expect(page.getByText('已全部提交')).toBeVisible({ timeout: 15_000 })
    await page.waitForTimeout(1500)
    await ask(page, '这两个数据集多大')
    await page.mouse.move(700, 450)
    await page.waitForTimeout(500)
    // 答完开菜单：一次就有，不关了再开、不换页
    await conv(page).click()
    await expect(menu.getByRole('menuitem', { name: '取消关联' })).toBeVisible({ timeout: 3000 })
    await menu.getByRole('menuitem', { name: '取消关联' }).click()
    await expect(conv(page)).toHaveText('未关联页面')
    await expect(conv(page)).toHaveAttribute('data-link', 'none')
  } finally {
    await run.close()
  }
})
