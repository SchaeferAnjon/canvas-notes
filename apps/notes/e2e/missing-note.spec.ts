// 打开不在的笔记（task-a7qv9）：以前标签里一片空白。现在：
// - 没有这篇：「找不到此文件」+ 路径 +「新建」，点了建在原处、在这个标签里打开；
// - PDF 旁边的配对笔记还没建：「暂无笔记」+ 那份 PDF +「新建」，点了建在 PDF 旁边、属性「来源」配上那份 PDF；
// - ParaRead 带 create=1 跳来：直接新建配对、打开，再跳一次是打开同一篇（不再建第二篇）；
// - 被挪走了（PDF 和笔记一起、或只挪了笔记）：打开新位置，底部说「已移到」；ParaRead 记着的 PDF 旧路径过期了也新建在 PDF 的新位置旁边。
// - PDF、HTML 一样：被移走、改了名按内容找到（上次提交里那一份），名字没变按名字找到；真没有是「找不到此文件」加原路径，不露系统的英文原因。
// CN_MISSING_SHOTS=<文件夹> 时截图（交付页用）
import { expect, type Page, test } from '@playwright/test'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { launch, pane, type Running } from './app'

test.setTimeout(180_000)

const PDF = readFileSync(join(__dirname, '../../pararead/scripts/e2e/sample/paper-a.pdf'))
const openUrl = (run: Running, url: string) => run.app.evaluate(({ app }, u) => app.emit('open-url', { preventDefault: () => undefined }, u), url)
const openNoteUrl = (run: Running, file: string, create = false) => openUrl(run, `canvas-notes://open?file=${encodeURIComponent(file)}${create ? '&create=1' : ''}`)
const missing = (page: Page) => pane(page).getByTestId('note-missing')
const toast = (page: Page) => page.getByTestId('toast')
const editor = (page: Page) => pane(page).locator('.cm-content')
const SHOTS = process.env.CN_MISSING_SHOTS
/** 截图时照 CN_SHOT_TONE（light / dark）定主题：浅色「sky」、深色「petrol」，同别的截图脚本 */
const TONE = process.env.CN_SHOT_TONE === 'dark' ? 'dark' : 'light'
const shotEnv = (): Record<string, string> => {
  if (!SHOTS) return {}
  const ud = mkdtempSync(join(tmpdir(), 'cn-missing-ud-'))
  writeFileSync(join(ud, 'settings.json'), JSON.stringify({ appearance: { followSystem: false, skin: TONE === 'dark' ? 'petrol' : 'sky', frame: 'b', winBg: 'aurora' } }))
  return { CN_USER_DATA: ud }
}
const shot = async (page: Page, name: string) => {
  if (!SHOTS) return
  await page.waitForTimeout(400)
  await page.screenshot({ path: join(SHOTS, name.replace(/\.png$/, `-${TONE}.png`)) })
}

test('没有这篇笔记：「找不到此文件」，点「新建」建在原处并打开', async () => {
  const run = await launch({ '写作/草稿.md': '# 草稿\n' }, shotEnv())
  const { page } = run
  try {
    await page.setViewportSize({ width: 1280, height: 800 })
    await openNoteUrl(run, '写作/没写的.md')
    await expect(missing(page)).toHaveAttribute('data-state', 'missing')
    await expect(missing(page)).toContainText('找不到此文件')
    await expect(missing(page)).toContainText('写作/没写的.md')
    await shot(page, 'notes-missing-plain.png')
    await missing(page).getByRole('button', { name: '新建' }).click()
    await expect(missing(page)).toHaveCount(0)
    await expect(editor(page)).toContainText('没写的')
    await expect.poll(() => existsSync(join(run.vault, '写作/没写的.md'))).toBe(true)
    await expect(toast(page)).toContainText('已新建《没写的》')
  } finally {
    await run.close()
  }
})

test('PDF 还没有笔记：「暂无笔记」，点「新建」建在 PDF 旁边、和它配对', async () => {
  const run = await launch({ '项目/论文/Emo-14 数据集.pdf': PDF }, shotEnv())
  const { page } = run
  try {
    await page.setViewportSize({ width: 1280, height: 800 })
    await openNoteUrl(run, '项目/论文/Emo-14 数据集 笔记.md')
    // 修前修后对照：打开后等一会儿截一张（修前这里是一片空白）
    if (SHOTS) (await page.waitForTimeout(2500), await shot(page, 'notes-open-missing.png'))
    await expect(missing(page)).toHaveAttribute('data-state', 'paired')
    await expect(missing(page)).toContainText('暂无笔记')
    await expect(missing(page)).toContainText('项目/论文/Emo-14 数据集.pdf')
    await shot(page, 'notes-missing-paired.png')
    await missing(page).getByRole('button', { name: '新建' }).click()
    await expect(editor(page)).toContainText('Emo-14 数据集 笔记')
    const note = join(run.vault, '项目/论文/Emo-14 数据集 笔记.md')
    await expect.poll(() => existsSync(note)).toBe(true)
    expect(readFileSync(note, 'utf8')).toContain('来源: "[[Emo-14 数据集.pdf]]"')
    await shot(page, 'notes-created.png')
  } finally {
    await run.close()
  }
})

test('ParaRead 带 create=1：新建配对、打开；再跳一次打开同一篇，不建第二篇', async () => {
  const run = await launch({ '项目/论文/Emo-14 数据集.pdf': PDF, '项目/论文/别的.md': '# 别的\n' }, shotEnv())
  const { page } = run
  try {
    await page.setViewportSize({ width: 1280, height: 800 })
    await openNoteUrl(run, '项目/论文/Emo-14 数据集 笔记.md', true)
    await expect(editor(page)).toContainText('Emo-14 数据集 笔记')
    await expect(missing(page)).toHaveCount(0)
    await expect(toast(page)).toContainText('已新建《Emo-14 数据集 笔记》 · 项目 / 论文')
    await shot(page, 'notes-create-from-pararead.png')
    const note = join(run.vault, '项目/论文/Emo-14 数据集 笔记.md')
    expect(readFileSync(note, 'utf8')).toContain('[[Emo-14 数据集.pdf]]')
    // 先去别的一篇，再从 ParaRead 跳一次：打开同一篇
    await openNoteUrl(run, '项目/论文/别的.md')
    await expect(editor(page)).toContainText('别的')
    await openNoteUrl(run, '项目/论文/Emo-14 数据集 笔记.md', true)
    await expect(editor(page)).toContainText('Emo-14 数据集 笔记')
    expect(readdirSync(join(run.vault, '项目/论文')).filter((f) => f.endsWith('.md')).sort()).toEqual(['Emo-14 数据集 笔记.md', '别的.md'])
  } finally {
    await run.close()
  }
})

test('PDF 被挪走、ParaRead 记着旧路径：create=1 新建在 PDF 的新位置旁边', async () => {
  const run = await launch({ '项目/study project 2/论文/Emo-14.pdf': PDF })
  const { page } = run
  try {
    await page.setViewportSize({ width: 1280, height: 800 })
    await openNoteUrl(run, '课程/study project 2/Emo-14 笔记.md', true)
    await expect(editor(page)).toContainText('Emo-14 笔记')
    await expect.poll(() => existsSync(join(run.vault, '项目/study project 2/论文/Emo-14 笔记.md'))).toBe(true)
    expect(existsSync(join(run.vault, '课程'))).toBe(false)
  } finally {
    await run.close()
  }
})

test('笔记被挪走：PDF 和笔记一起挪、只挪了笔记，都打开新位置，底部说已移到哪', async () => {
  const run = await launch({
    '项目/论文/A.pdf': PDF,
    '项目/论文/A 笔记.md': '# A 笔记\n\n一起挪过来的\n',
    '论文/B.pdf': PDF,
    '读过/B 笔记.md': '# B 笔记\n\n只挪了笔记\n',
  }, shotEnv())
  const { page } = run
  try {
    await page.setViewportSize({ width: 1280, height: 800 })
    await openNoteUrl(run, '课程/A 笔记.md', true)
    await expect(editor(page)).toContainText('一起挪过来的')
    await expect(toast(page)).toContainText('《A 笔记》已移到「项目 / 论文」')
    await shot(page, 'notes-moved.png')
    // 不带 create（画布今日、最近打开、书签这类）也一样
    await openNoteUrl(run, '论文/B 笔记.md')
    await expect(editor(page)).toContainText('只挪了笔记')
    await expect(toast(page)).toContainText('《B 笔记》已移到「读过」')
    // 标签跟到新路径：没有多出空白标签，库里也没有新建
    expect(existsSync(join(run.vault, '论文/B 笔记.md'))).toBe(false)
    expect(existsSync(join(run.vault, '课程'))).toBe(false)
  } finally {
    await run.close()
  }
})

test('上次开着的标签那篇被外面删了：重开软件不是空白，是「找不到此文件」', async () => {
  const run = await launch({ '写作/要删的.md': '# 要删的\n\n正文\n', '写作/留着.md': '# 留着\n' })
  const { page } = run
  try {
    await openNoteUrl(run, '写作/要删的.md')
    await expect(editor(page)).toContainText('正文')
    // 外面删了（访达、同步），标签还开着：重新载入窗口，标签照上次的样子恢复
    const { unlinkSync } = await import('node:fs')
    unlinkSync(join(run.vault, '写作/要删的.md'))
    await page.reload()
    await expect(missing(page)).toContainText('找不到此文件')
  } finally {
    await run.close()
  }
})

const pdfPane = (page: Page) => page.locator('.pdfpane:not([hidden])')

test('PDF 被移走还改了名：按内容找到，打开新位置；名字没变的按名字找到；真没有是「找不到此文件」，不露英文原因', async () => {
  const run = await launch({ '课程/线代/第3讲.pdf': PDF, '课程/线代/第4讲.pdf': readFileSync(join(__dirname, '../../pararead/scripts/e2e/sample/paper-b.pdf')), '课程/线代/讲义.html': '<!doctype html><title>讲义</title><p>正方形</p>' }, shotEnv())
  const { page } = run
  try {
    await page.setViewportSize({ width: 1280, height: 800 })
    // 修前截图（CN_E2E_MAIN 指改前那份构建）：只开一份不在的 PDF 截一张
    if (SHOTS && process.env.CN_E2E_MAIN) {
      await openUrl(run, `canvas-notes://open?file=${encodeURIComponent('课程/线代/没有这份.pdf')}&page=1`)
      await page.waitForTimeout(3000)
      return await shot(page, 'pdf-missing.png')
    }
    // 先开着讲义.html（标签记下这个路径）
    await page.keyboard.press('Meta+o')
    await page.getByRole('textbox', { name: '快速打开文件' }).fill('讲义')
    await page.keyboard.press('Enter')
    await expect(page.locator('.htmlpane:not([hidden])')).toHaveAttribute('data-path', '课程/线代/讲义.html')
    // 软件开着时在访达里挪走（还没提交）：第3讲挪进项目还改了名，第4讲只挪文件夹，讲义.html 挪走
    mkdirSync(join(run.vault, '项目/归档'), { recursive: true })
    renameSync(join(run.vault, '课程/线代/第3讲.pdf'), join(run.vault, '项目/归档/线代第三讲.pdf'))
    renameSync(join(run.vault, '课程/线代/第4讲.pdf'), join(run.vault, '项目/归档/第4讲.pdf'))
    renameSync(join(run.vault, '课程/线代/讲义.html'), join(run.vault, '项目/归档/讲义.html'))
    // 重开窗口：标签照上次恢复，讲义.html 那个标签换到新位置
    await page.reload()
    await expect(page.locator('.htmlpane:not([hidden])')).toHaveAttribute('data-path', '项目/归档/讲义.html')
    await expect(toast(page)).toContainText('《讲义.html》已移到「项目 / 归档」')
    await openUrl(run, `canvas-notes://open?file=${encodeURIComponent('课程/线代/第3讲.pdf')}&page=1`)
    await expect(pdfPane(page)).toHaveAttribute('data-path', '项目/归档/线代第三讲.pdf')
    await expect(pdfPane(page).locator('.pdfpage[data-page="1"] canvas[data-ready="1"]')).toBeAttached({ timeout: 15_000 })
    await expect(toast(page)).toContainText('《线代第三讲.pdf》已移到「项目 / 归档」')
    await shot(page, 'pdf-moved.png')
    await openUrl(run, `canvas-notes://open?file=${encodeURIComponent('课程/线代/第4讲.pdf')}&page=1`)
    await expect(pdfPane(page)).toHaveAttribute('data-path', '项目/归档/第4讲.pdf')
    // 真没有的 PDF
    await openUrl(run, `canvas-notes://open?file=${encodeURIComponent('课程/线代/没有这份.pdf')}&page=1`)
    const gone = page.locator('.pane:not([hidden])').getByTestId('note-missing')
    await expect(gone).toHaveAttribute('data-state', 'missing')
    await expect(gone).toContainText('找不到此文件')
    await expect(gone).toContainText('课程/线代/没有这份.pdf')
    await expect(gone.getByRole('button', { name: '新建' })).toHaveCount(0)
    await expect(page.locator('.pane:not([hidden])')).not.toContainText(/ENOENT|no such file/)
    await shot(page, 'pdf-missing.png')
  } finally {
    await run.close()
  }
})
