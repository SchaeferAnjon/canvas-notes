// 设置 › 梦游（「梦游每样能开关」）：真点开这一页、关掉补双链和做可视化、点「现在梦游」，报告里没有这两组、分支上也没有；
// 重开软件设置还在；自己梦游关了到点也不梦游；改完直接收下、报告顶上一键撤回；「用哪家 AI」那一行跳到 AI 页那一行。
import { expect, test, type Page } from '@playwright/test'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { gitStatus, launch } from './app'
import { DREAM_VAULT } from './fixtures/dream'
import { LECTURE } from './fixtures/pdf'

const git = (vault: string, ...args: string[]) => execFileSync('git', ['-C', vault, '-c', 'core.quotepath=false', ...args], { encoding: 'utf8' })

const NOTE = '课程/线性代数/第3讲 线性映射 笔记.md'
/** 今天读 PDF 卡住的一处（问了 3 轮、1 次还是不懂）：可视化挑它 */
const NOTE_MD = `---
类型: 笔记
课程: 线性代数
第几讲: 3
来源: "[[第3讲 线性映射.pdf]]"
日期: 2026-11-16
---
# 第3讲 线性映射 笔记

## 第 5 页 · 旋转矩阵每个数从哪来
[第 5 页](第3讲%20线性映射.pdf#page=5) · 10:20

> [!question] 我的疑惑
> 整块没看懂：旋转矩阵的四个数是怎么来的
> 还是不懂 −sin θ 为什么在右上角

> [!success] 讲通的讲法（第 2 版）
> 先别看公式，看图：e₂ 转完往左偏。

<details><summary>没讲通 · 第 1 版：套公式</summary>

列就是基向量去哪。

</details>

[完整对话 · 3 轮](../../.canvas-notes/对话/第3讲%20线性映射-p5-1.md)
`

const files = { ...DREAM_VAULT, '课程/线性代数/第3讲 线性映射.pdf': LECTURE }
const withReading = (vault: string) => {
  mkdirSync(dirname(join(vault, NOTE)), { recursive: true })
  writeFileSync(join(vault, NOTE), NOTE_MD)
  // 只提交这一篇（别的样本留给 launch 那次提交）
  git(vault, 'add', '--', NOTE)
  git(vault, '-c', 'user.name=Test', '-c', 'user.email=test@example.com', 'commit', '-qm', '笔记：第3讲 线性映射 第 5 页 · 旋转矩阵每个数从哪来')
}

const dialog = (page: Page) => page.getByRole('dialog', { name: '设置' })

async function openDreamSettings(page: Page) {
  await page.keyboard.press('Meta+,')
  await page.getByRole('navigation', { name: '设置分页' }).getByRole('button', { name: '梦游', exact: true }).click()
  await expect(dialog(page).getByTestId('dream-set-now')).toBeVisible()
}

const sw = (page: Page, name: string) => dialog(page).getByRole('switch', { name, exact: true })

test('设置 › 梦游：关掉补双链和做可视化，点「立即梦游」，报告和分支上都没有这两组、别的照做；重开软件还是关着', async () => {
  const run = await launch(files, { CN_AI_FAKE: '1' }, withReading)
  const { page, vault, userData } = run
  let again: Awaited<ReturnType<typeof launch>> | null = null
  try {
    await openDreamSettings(page)
    const dlg = dialog(page)
    await expect(dlg.getByTestId('dream-set-now')).toContainText('尚未梦游')
    // 默认：每样都开着，文件夹勾着 收件箱、阅读、剪藏、周记，改完先预览
    const steps = dlg.getByRole('list', { name: '梦游任务' }).getByRole('listitem')
    // task-k0v8u 多了「检查冲突」一行（底层的 CLASH_STEP，带一晚最多几件）；task-1n6dq 第二期多了「技能可以这样改」
    await expect(steps).toHaveCount(11)
    await expect(steps.locator('.hd b')).toHaveText(['归类收件箱笔记', '重命名', '补双链', '写本周小结', '生成 HTML 可视化', '将旧图片移到各笔记的附件文件夹', '提示疑似重复', '提醒同一个视频记散在多篇', '查找失效链接', '检查冲突', '技能可以这样改'])
    await expect(dlg.locator('[data-step="clash"] .eff')).toHaveText(['仅提示'])
    // 不说「你写的正文一个字不动」：只有标了「改正文」的几样动正文，下面一段写清各动哪一处
    await expect(dlg).not.toContainText('正文一个字不动')
    await expect(dlg.locator('h4').first()).toHaveText('梦游时间改动保存到独立分支，审阅后合并')
    await expect(dlg.getByTestId('dream-set-edits')).toHaveText(
      '只有标为「改正文」的几项会修改正文，且各只改一处：归类移动时更新所移笔记中图片和附件的相对链接；重命名时更新开头的标题和其他笔记中指向它的 [[旧名]]；补双链将原句中提到该笔记的文字转为链接（链接到段落时在该段行尾添加一个隐藏的块编号），没有合适的文字时才在末尾添加一行「相关：[[…]]」；做可视化时在 PDF 阅读笔记对应段落末尾添加一行链接；移动旧图片时更新引用它的笔记中的图片链接。其他文字均不更改。',
    )
    await expect(dlg.locator('[data-step="file"] .eff')).toHaveText(['移动', '改正文'])
    await expect(dlg.locator('[data-step="link"] .eff')).toHaveText(['改正文'])
    await expect(dlg.locator('[data-step="viz"] .eff')).toHaveText(['新建文件', '改正文'])
    await expect(dlg.locator('[data-step="dup"] .eff')).toHaveText(['仅提示'])
    for (const name of ['自动梦游', '等待上一份报告处理完', '归类收件箱笔记', '重命名', '补双链', '写本周小结', '生成 HTML 可视化', '将旧图片移到各笔记的附件文件夹', '提示疑似重复', '提醒同一个视频记散在多篇', '查找失效链接', '检查冲突', '技能可以这样改'])
      await expect(sw(page, name)).toHaveAttribute('aria-checked', 'true')
    await expect(dlg.getByLabel('空闲时间')).toHaveValue('15')
    await expect(dlg.getByLabel('最短间隔')).toHaveValue('20')
    await expect(dlg.getByLabel('一晚最多补几处双链')).toHaveValue('30')
    await expect(dlg.getByLabel('一晚最多做几个可视化')).toHaveValue('3')
    await expect(dlg.getByLabel('一晚最多列几对可能重复')).toHaveValue('20')
    await expect(dlg.getByLabel('一晚最多查几件冲突')).toHaveValue('5')
    const folders = dlg.getByRole('group', { name: '梦游可修改的文件夹' })
    for (const [name, on] of [['收件箱', true], ['课程', false], ['阅读', true], ['剪藏', true], ['周记', true], ['写作', false], ['项目', false], ['生活', false]] as const)
      await expect(folders.getByRole('checkbox', { name, exact: true })).toBeChecked({ checked: on })
    await expect(dlg.getByRole('radio', { name: /先预览，收下才进库/ })).toHaveAttribute('aria-checked', 'true')
    await expect(dlg.getByTestId('dream-set-ai')).toContainText('Claude Code')
    // 没有下拉、没有提示的几行一样高（「只提醒」小标以前撞上 .note 的外边距，那两行高出一截）
    const heights = await dlg.locator('[data-step="week"], [data-step="attach"], [data-step="video"]').evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().height)))
    expect(new Set(heights).size).toBe(1)

    // 关掉补双链、做可视化
    await sw(page, '补双链').click()
    await sw(page, '生成 HTML 可视化').click()
    await expect(sw(page, '补双链')).toHaveAttribute('aria-checked', 'false')
    await expect(sw(page, '生成 HTML 可视化')).toHaveAttribute('aria-checked', 'false')
    await expect(dlg.getByLabel('一晚最多补几处双链')).toBeDisabled()
    await page.screenshot({ path: test.info().outputPath('dream-settings.png') })

    // 现在梦游（这一页上的按钮）
    await dlg.getByTestId('dream-set-now').getByRole('button', { name: '立即梦游' }).click()
    await expect(dlg.getByTestId('dream-set-now')).toContainText('上次梦游', { timeout: 30_000 })
    await expect(dlg.getByTestId('dream-set-now')).toContainText('已整理 5 处')
    await dlg.getByTestId('dream-set-now').getByRole('button', { name: '查看报告' }).click()
    await expect(dialog(page)).toHaveCount(0)
    const panel = page.getByRole('complementary', { name: '梦游报告' })
    // 组头照收件箱排（task-k0v8u）：名词组名 + 个数，不拼谁判的（以前「本地比对 + …」）
    await expect(panel.getByTestId('dream-group')).toHaveText(['→归类· 3在文件树中显示', '≈重复· 1', '＋周记· 1'])
    // 摘要只剩「修改 N · 提醒 M」：动文件的 4 处（归类 3、周记 1）、只提醒的 1 处（重复）；关掉的补双链、可视化不出现，也没有「新链接」那一行
    await expect(panel.getByTestId('dream-summary')).toHaveText('修改 4 · 提醒 1')
    await expect(panel.getByTestId('dream-growth-link')).toHaveCount(0)
    await expect(panel.getByTestId('dream-summary')).not.toContainText('一个字没动')
    await expect(panel.getByTestId('dream-summary')).not.toContainText('双链')
    await expect(panel.getByTestId('dream-summary')).not.toContainText('可视化')
    await page.screenshot({ path: test.info().outputPath('dream-report.png') })
    // 分支上也没有：没有一处「相关：」，没有新的 HTML
    const branch = git(vault, 'branch', '--list', '--format=%(refname:short)', 'dream/*').trim()
    const diff = git(vault, 'diff', `main..${branch}`)
    expect(diff).not.toContain('相关：[[')
    expect(git(vault, 'diff', '--name-only', `main..${branch}`)).not.toMatch(/\.html$/m)
    expect(gitStatus(vault)).toBe('')

    // 重开软件（同一个设置目录）：还是关着
    await run.close({ keep: true })
    again = await launch({ '随手记.md': '# 随手记\n' }, { CN_USER_DATA: userData })
    await openDreamSettings(again.page)
    await expect(sw(again.page, '补双链')).toHaveAttribute('aria-checked', 'false')
    await expect(sw(again.page, '生成 HTML 可视化')).toHaveAttribute('aria-checked', 'false')
    await expect(sw(again.page, '写本周小结')).toHaveAttribute('aria-checked', 'true')
  } finally {
    if (again) await again.close()
    else await run.close({ keep: true })
    rmSync(dirname(vault), { recursive: true, force: true })
  }
})

test('自动梦游关了到点也不梦游；打开后到点就梦游', async () => {
  // 设置文件里本来就关着（老用户关过的样子）；到点的条件都缩成 0
  const ud = mkdtempSync(join(tmpdir(), 'cn-e2e-ud-'))
  writeFileSync(join(ud, 'settings.json'), JSON.stringify({ dream: { auto: false } }))
  const run = await launch(DREAM_VAULT, { CN_AI_FAKE: '1', CN_DREAM_IDLE_SEC: '0', CN_DREAM_GAP_MS: '0', CN_DREAM_CHECK_MS: '300', CN_USER_DATA: ud })
  const { page } = run
  try {
    await openDreamSettings(page)
    await expect(sw(page, '自动梦游')).toHaveAttribute('aria-checked', 'false')
    await expect(dialog(page).getByLabel('空闲时间')).toBeDisabled()
    await expect(dialog(page).getByTestId('dream-set-now')).toContainText('自己梦游关着，点「立即梦游」才梦游')
    // 十几轮检查过去了，一次都没梦游
    await page.waitForTimeout(4000)
    expect(await page.evaluate(() => window.cn.dreamReport())).toBeNull()
    await sw(page, '自动梦游').click()
    await expect(dialog(page).getByTestId('dream-set-now')).toContainText('上次梦游', { timeout: 30_000 })
    expect((await page.evaluate(() => window.cn.dreamReport()))?.trigger).toBe('idle')
  } finally {
    await run.close()
    rmSync(ud, { recursive: true, force: true })
  }
})

test('改完直接收下：梦游完一次提交进 main，报告顶上写着、能一键撤销；「用哪家 AI」那一行跳到 AI 页的「梦游」那一行', async () => {
  const run = await launch(DREAM_VAULT, { CN_AI_FAKE: '1' })
  const { page, vault } = run
  try {
    await openDreamSettings(page)
    const dlg = dialog(page)
    await dlg.getByRole('radio', { name: /改完直接收下/ }).click()
    await expect(dlg.getByRole('radio', { name: /改完直接收下/ })).toHaveAttribute('aria-checked', 'true')
    const head = git(vault, 'rev-parse', 'HEAD').trim()
    await dlg.getByTestId('dream-set-now').getByRole('button', { name: '立即梦游' }).click()
    await expect(dlg.getByTestId('dream-set-now')).toContainText('已直接收下', { timeout: 30_000 })
    // main 上多一次提交：归类、双链、小结都进来了；可能重复只是提醒
    expect(git(vault, 'rev-list', '--count', `${head}..HEAD`).trim()).toBe('1')
    expect(git(vault, 'log', '-1', '--format=%s').trim()).toBe('收下梦游的整理：5 处')
    expect(gitStatus(vault)).toBe('')

    // 用哪家 AI：点了到 AI 页，「梦游」那一行闪一下
    await dlg.getByTestId('dream-set-ai').click()
    await expect(dlg.locator('[data-row="fDream"]')).toHaveClass(/flash/)

    await page.keyboard.press('Escape')
    await page.getByRole('navigation', { name: '左栏' }).getByRole('button', { name: '梦游报告', exact: true }).click()
    const panel = page.getByRole('complementary', { name: '梦游报告' })
    await expect(panel.getByTestId('dream-auto')).toContainText('已直接收下 5 处')
    await page.screenshot({ path: test.info().outputPath('dream-auto.png') })
    await panel.getByTestId('dream-auto').getByRole('button', { name: '撤销' }).click()
    await expect(panel.getByTestId('dream-auto')).toHaveCount(0)
    await expect.poll(() => git(vault, 'diff', '--name-only', head, 'HEAD').trim()).toBe('')
  } finally {
    await run.close()
  }
})
