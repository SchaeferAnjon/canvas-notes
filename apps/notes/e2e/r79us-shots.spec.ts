/**
 * 交付图（task-r79us：笔记链接带括号、从库根写的路径也能点开）。只在截图时跑：CN_SHOTS=目录，CN_SHOT_TONE=dark 截深色（不给是浅色）；
 * 修前那一组拿开发版编好的那一份跑同一个脚本（CN_E2E_MAIN=<开发版 out/main/index.js>，CN_SHOT_TAG=before）。平时跳过。
 * 样本库是编的：文件名、文件夹层级、AI 写的原文链接照用户报的那两条。
 */
import { expect, type Locator, type Page, test } from '@playwright/test'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { launch, openAi, openNote, pane, type Running, tabOn } from './app'

const DIR = process.env.CN_SHOTS
const DARK = process.env.CN_SHOT_TONE === 'dark'
const TAG = process.env.CN_SHOT_TAG ?? 'after'
test.skip(!DIR, '只在截交付图时跑（CN_SHOTS=目录）')
const tone = DARK ? 'dark' : 'light'

const P1 = '剪藏/视频/P1 机器学习的应用【2024公认最好的 吴恩达机器学习 教程 Machine Learning Specialization(超爽中英!)】.md'
const P43 = '剪藏/视频/(强推 双字)最新吴恩达机器学习Deeplearning.ai课程 P43 第二课 第一周1.1 欢迎.md'
const SVM = '项目/study project 2/【SVM支持向量机】吴恩达大佬带你啃透机器学习支持向量机 P1 81优化目标.md'
const P1_HREF = '剪藏/视频/P1%20机器学习的应用【2024公认最好的%20吴恩达机器学习%20教程%20Machine%20Learning%20Specialization(超爽中英!)】.md'
const P43_HREF = '剪藏/视频/(强推%20双字)最新吴恩达机器学习Deeplearning.ai课程%20P43%20第二课%20第一周1.1%20欢迎.md'
const LINKS = `新版整套都不讲 SVM。你库里剪过的新版有 [P1 机器学习的应用](${P1_HREF}) 和 [第二课 1.1 欢迎](${P43_HREF})，可以先看着。`
const SVM_MD = `# 【SVM支持向量机】吴恩达大佬带你啃透机器学习支持向量机 P1 81优化目标\n\n## 为什么不是 Course 3\n\n「Course 1/2/3」是 2022 年新出的 Machine Learning Specialization 里的分课。\n\n${LINKS}\n\n另一课：[没有这一课](剪藏/视频/没有这一课.md)。\n`
const files: Record<string, string> = {
  [P1]: '# P1 机器学习的应用\n\n吴恩达机器学习新版第一课：机器学习用在哪些地方。\n\n- 搜索引擎排序\n- 照片里认人脸\n- 垃圾邮件过滤\n',
  [P43]: '# 第二课 第一周 1.1 欢迎\n\n第二课讲神经网络：先看它为什么又火起来。\n',
  [SVM]: SVM_MD,
  '项目/study project 2/课程清单.md': '# 课程清单\n\n先列着。\n',
  '收件箱/随手.md': '# 随手\n\n问问 AI。\n',
}

const look = (vault: string) => {
  const ud = join(dirname(vault), 'user-data')
  mkdirSync(ud, { recursive: true })
  writeFileSync(join(ud, 'settings.json'), JSON.stringify({ appearance: { followSystem: false, skin: DARK ? 'petrol' : 'sky', frame: 'b', winBg: 'aurora' } }))
}

function script(): string {
  const f = join(mkdtempSync(join(tmpdir(), 'cn-r79us-shots-')), 'script.json')
  writeFileSync(
    f,
    JSON.stringify([
      { say: '新版在哪', steps: [{ say: `${LINKS}\n\n还有一课：[没有这一课](剪藏/视频/没有这一课.md)。` }] },
      {
        say: '记进清单',
        steps: [
          { tool: 'note_write', args: { path: '项目/study project 2/课程清单.md', mode: 'append', text: `新版两课：[P1 机器学习的应用](${P1_HREF})、[第二课 1.1 欢迎](${P43_HREF})；[没有的第三课](剪藏/视频/没有的第三课.md)。` } },
          { say: '记好了。' },
        ],
      },
    ]),
  )
  return f
}

/** 截一张；marks：要在交付页上标的框（截图像素，窗口 2 倍），写进 boxes-<修前/修后>-<主题>.json */
async function shot(run: Running, name: string, marks: Locator[] = []) {
  await run.page.waitForTimeout(600)
  const f = join(DIR!, `boxes-${TAG}-${tone}.json`)
  const all = existsSync(f) ? JSON.parse(readFileSync(f, 'utf8')) : {}
  all[name] = []
  for (const m of marks) {
    if (!(await m.count())) continue
    const b = await m.first().boundingBox()
    if (b) all[name].push([b.x, b.y, b.width, b.height].map((v) => Math.round(v * 2)))
  }
  writeFileSync(f, JSON.stringify(all))
  const b64 = await run.app.evaluate(async ({ BrowserWindow }) => (await BrowserWindow.getAllWindows()[0]!.webContents.capturePage()).toPNG().toString('base64'))
  writeFileSync(join(DIR!, `${name}-${TAG}-${tone}.png`), Buffer.from(b64, 'base64'))
}

const chat = (page: Page) => page.getByRole('complementary', { name: 'AI 对话' })
const peek = (page: Page) => page.locator('.pk').last()

async function ask(page: Page, text: string): Promise<Locator> {
  const box = chat(page).getByRole('textbox', { name: '问 AI' })
  await box.fill(text)
  await box.press('Enter')
  await expect(chat(page).getByRole('button', { name: '发送' })).toBeVisible({ timeout: 30_000 })
  return chat(page).getByTestId('ai-msg').last()
}

test('交付图：AI 回答里点那两条链接、文档里 ⌘点、找不到时的「搜索」、AI 写笔记一轮', async () => {
  test.setTimeout(180_000)
  const run = await launch(files, { CN_AI_FAKE: '1', CN_FAKE_SCRIPT: script(), CN_FAKE_SAY_MS: '1' }, look)
  const { page } = run
  try {
    await run.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setSize(1440, 900))
    await page.waitForTimeout(400)
    // 1 AI 回答里点「P1 机器学习的应用」：修前弹「库中未找到此笔记」，修后弹那一篇
    await openNote(page, '【SVM支持向量机】吴恩达大佬带你啃透机器学习支持向量机 P1 81优化目标')
    await openAi(page)
    const msg = await ask(page, '新版在哪')
    await expect(msg).toContainText('还有一课')
    await page.waitForTimeout(800)
    const p1 = msg.locator('a.cite', { hasText: 'P1 机器学习的应用' }).first()
    await p1.click()
    await expect(peek(page)).toBeVisible()
    await shot(run, '1-ai-answer', [p1, peek(page)])
    await page.keyboard.press('Escape')

    // 2 文档里 ⌘点那一条：修前没打开（开了一个找不到的标签或什么都没开），修后开对的那篇
    const link = pane(page).locator('.cm-link', { hasText: '第二课 1.1 欢迎' }).first()
    await link.hover()
    await page.keyboard.down('Meta')
    await page.waitForTimeout(500)
    await shot(run, '2-doc-peek', [link, page.locator('.pk').last()])
    await page.keyboard.up('Meta')
    await page.keyboard.press('Escape')
    await link.click({ modifiers: ['Meta'] })
    await page.waitForTimeout(1200)
    await shot(run, '3-doc-open', [tabOn(page), page.getByTestId('toast')])
    // 回到那篇
    await page.getByTestId('tab-list').locator(':scope > .tab').filter({ hasText: '【SVM支持向量机】' }).first().click()
    await page.waitForTimeout(400)

    // 4 找不到的：回答里那条（修后带 warning 小图标）点一下的预览、⌘点的底栏、点「搜索」打开的搜索框
    const miss = msg.locator('a.cite', { hasText: '没有这一课' }).first()
    await miss.click()
    await expect(peek(page)).toBeVisible()
    await shot(run, '4-miss-peek', [miss, peek(page)])
    await page.keyboard.press('Escape')
    await miss.click({ modifiers: ['Meta'] })
    const toast = page.getByTestId('toast')
    await expect(toast).toContainText('库中未找到')
    await shot(run, '5-miss-toast', [toast])
    const search = toast.getByRole('button', { name: '搜索' })
    if (await search.count()) {
      await search.click()
      await expect(page.getByRole('dialog', { name: '搜索和命令' })).toBeVisible()
      await page.waitForTimeout(800)
      await shot(run, '6-miss-search', [page.getByRole('dialog', { name: '搜索和命令' }).locator('.pal-in')])
      await page.keyboard.press('Escape')
    }

    // 7 AI 写笔记一轮：修后写进去的是 [[双链]]，找不到的那条回答下面标出来
    const msg2 = await ask(page, '记进清单')
    await expect(msg2).toContainText('记好了')
    await page.waitForTimeout(2500)
    await openNote(page, '课程清单')
    await page.waitForTimeout(800)
    await shot(run, '7-ai-wrote', [pane(page).locator('.cm-line', { hasText: '新版两课' }), msg2])
  } finally {
    await run.close()
  }
})

const PNG_BLUE = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAeAAAAC0EAIAAACTTrTUAAAFfklEQVR42u3dva1mRRAE0H6iPYSIhFjwyIIAsNackXDw7w2BNdgwMLDJAGkd8PlpjJtAjfXpSedEMOaoVap6+/Dh06fPnwsAAAh0rbrq46ufAQAA70PPnrt+fvUzAADgfehadY0LNAAARHp23SIcAACQ6VojAw0AAKGeVffIQAMAQKRru0ADAECqZ8lAAwBAqmtr4QAAgFTP0gMNAAApS4QAAHDg7YffP/7zxxevfgYAALwPzxKhCAcAAEQsEQIAwAFLhAAAcOBZIvSBBgCASNeuS40dAABkutbIQAMAQKjHEiEAAMRcoAEA4EDPkoEGAIBU19bCAQAAqR490AAAEOvadYtwAABApmeNFg4AAAh1rdLCAQAAoZ5dMtAAABDqWnOPDDQAAERcoAEA4IAlQgAAONCzSgsHAACE9EADAMABS4QAAHCga9UtwgEAAJmuPZcIBwAAZHosEQIAQKxra+EAAIBUjx5oAACIda2SgQYAgFDPHi0cAAAQei7QPtAAABDp2Vo4AAAg1bXmGhloAACI6IEGAIADXVsGGgAAUj1rbhEOAADIuEADAMABS4QAAHCga9VlSAUAADJPD7QMNAAARLrWyEADAECoyxIhAADEeiwRAgBArMsSIQAAxHr0QAMAQKxrza3GDgAAMs8FWgYaAAAiXZYIAQAg1mOJEAAAYnqgAQDgQM8aGWgAAAh17dLCAQAAoecC7QMNAACRZ4lQhAMAACI9WwsHAACk9EADAMCBZ4nQBxoAACJdq+6RgQYAgIgWDgAAOGCJEAAADnSt0cIBAAChnq0HGgAAUl1LCwcAAKR61twiHAAAkOnadYlwAABApscSIQAAxLp2aeEAAIBQz9IDDQAAqa41MtAAABDq2aWFAwAAQs8F2gcaAAAizxKhDzQAAES6Vl0jAw0AABE90AAAcOBZIvSBBgCAyNt3f//0529/vfoZAADwPrhAAwDAgS5LhAAAEOtZcxlSAQCATNeu25Q3AABkeiwRAgBArGvVLcIBAACZHi0cAAAQ61ojAw0AACEXaAAAOCADDQAAB54WDhEOAACIPD3QLtAAABCxRAgAAAdcoAEA4MDbt59//PLXr1/9DAAAeB+61mjhAACAkB5oAAA48CwR+kADAECka9c1eqABACDSs7RwAABAqmuNDDQAAIR6dt0iHAAAkHGBBgCAAz2WCAEAINa16jKkAgAAmZ41d8lAAwBApMsSIQAAxHrW3CIcAACQcYEGAIADzxKhDDQAAES61mjhAACAkB5oAAA48CwRinAAAECkZ5cWDgAACHUtLRwAAJDqWiMDDQAAoZ5d18hAAwBApGtp4QAAgFTPHhloAAAIdS0tHAAAkOrRAw0AALEuS4QAABDrWXWJcAAAQKZrzy3CAQAAmR5LhAAAEOtao4UDAABCPdsFGgAAUs8SoQw0AABELBECAMABS4QAAHDAEiEAABywRAgAAAe6LBECAECsZ48LNAAAhLpWyUADAECoxxIhAADEuiwRAgBArGdp4QAAgFTXnmtkoAEAIOICDQAAB7rWyEADAECoZ9ctwgEAAJmnB9oFGgAAIj3LEiEAAKS6dl2GVAAAIPO0cMhAAwBApGtr4QAAgFTPqluEAwAAMnqgAQDgQNeWgQYAgFTP0sIBAACprq0HGgAAUj2rLhEOAADIdK3RwgEAAKGeXVo4AAAg1LVKBhoAAEI9e66RgQYAgIgLNAAAHOixRAgAALGuXVo4AAAgpAcaAAAOWCIEAIADPasuEQ4AAMh0rblFOAAAIGOJEAAADnQtLRwAAJDq2XqgAQAg9SwRykADAEDk7Zuvvv/vl39f/QwAAHgfenbpgQYAgFDX0sIBAACpnq0HGgAAUl2WCAEAIPY/3Jkdph+/oo8AAAAASUVORK5CYII=', 'base64')
const PICS = [
  '# 看图',
  '',
  '剪藏时存下来的几张图，文件名里带括号、【】和空格：',
  '',
  '![截图](../附件/项目/看图/图(1).png)',
  '',
  '![](../附件/项目/看图/【SVM】第%201%20页.png)',
  '',
  '![带空格](<../附件/项目/看图/带 空格(2).png>)',
  '',
].join('\n')

test('交付图第二轮：编辑器里文件名带括号的图、搜索结果那一小段', async () => {
  test.setTimeout(120_000)
  const run = await launch(
    { ...files, '项目/看图.md': PICS, '附件/项目/看图/图(1).png': PNG_BLUE, '附件/项目/看图/【SVM】第 1 页.png': PNG_BLUE, '附件/项目/看图/带 空格(2).png': PNG_BLUE },
    {},
    look,
  )
  const { page } = run
  try {
    await run.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setSize(1440, 900))
    await page.waitForTimeout(400)
    await openNote(page, '看图')
    await page.waitForTimeout(800)
    await shot(run, '8-images', [pane(page).locator('.cm-content')])
    await page.keyboard.press('Meta+k')
    const pal = page.getByRole('dialog', { name: '搜索和命令' })
    await pal.getByRole('textbox', { name: '搜索笔记、输入网址或命令' }).fill('可以先看着')
    const row = pal.locator('.pal-row').filter({ has: page.locator('.sn') }).first()
    await expect(row).toBeVisible({ timeout: 15_000 })
    await page.waitForTimeout(600)
    await shot(run, '9-search', [row])
    await page.keyboard.press('Escape')
  } finally {
    await run.close()
  }
})
