// 设置 › 个性化（task-9pkxa）交付页的截图：和设计页「修前」同一尺寸（窗口 1440 × 900，两倍像素）、同主题（浅色薄荷、深色松林），
// 编的样本库照原型里的字（自定义指令、改过的讲解的写法、十条记忆、两个文件夹指令），假 AI（CN_FAKE_SCRIPT）照原型那段回答吐、记一条记忆。窗口不上屏（CN_E2E=1）。
// 平时跳过：CN_SHOTS=<目录> npx playwright test e2e/9pkxa-shots.spec.ts
import { expect, test, type Page } from '@playwright/test'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { launch, openAi, openNote, type Running } from './app'
import { EXPLAIN_RULE, textHash } from '../src/shared/prompts'

const SHOTS = process.env.CN_SHOTS
test.skip(!SHOTS, '截交付图才跑：CN_SHOTS=<目录>')
test.setTimeout(5 * 60_000)

const today = new Date()
const day = (back: number) => {
  const d = new Date(today.getTime() - back * 86_400_000)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}
const at1740 = new Date(today.getFullYear(), today.getMonth(), today.getDate(), 17, 40).getTime()

const MEMORIES = [
  ['考试是 1月15日', 12, '对话《第 5 讲 特征值》'],
  ['英文论文先看双语对照，术语保留英文原词', 11, '读 PDF《Attention Is All You Need》'],
  ['平时用 MacBook 和 iPad，iPad 上用 Apple Pencil 记手写笔记', 9, '对话《首页》'],
  ['笔记里的公式用 LaTeX，不用图片', 7, '对话《首页》'],
  ['用 Anki 复习，卡片正面写问题、背面一句话答案', 6, '出卡送 Anki'],
  ['线性代数用 3Blue1Brown 的几何讲法更容易懂', 4, '对话《第 5 讲 特征值》'],
  ['不喜欢「总而言之」「值得注意的是」这类话', 3, '对话《第 5 讲 特征值》'],
  ['讲解时喜欢先听一个日常的比方，再看公式', 2, '读 PDF《第 3 周 支持向量机》'],
  ['在学吴恩达的《机器学习专项课程》，现在是第 2 门课第 3 周', 0, '对话《第 3 周 支持向量机》'],
] as const

const files: Record<string, string> = {
  '随手记.md': '# 随手记\n\n周五要交机器学习的编程作业。\n',
  '第 5 讲 特征值.md': '# 第 5 讲 特征值\n\n特征向量是变换后方向不变的向量。\n',
  '课程/机器学习/第 3 周 支持向量机.md': '# 第 3 周 支持向量机\n\n间隔最大化、支持向量、软间隔。\n',
  '写作/小论文/开题.md': '# 开题\n\n研究问题。\n',
  '.canvas-notes/AI/自定义指令.md': '用中文回答，先说结论。\n讲公式时先代一组具体的数。\n我在学吴恩达的《机器学习专项课程》，基础是高中数学和一点线性代数。\n',
  '.canvas-notes/AI/提示词/讲解的写法.md': EXPLAIN_RULE.replace('先用一个日常的比方讲清它在干什么，', '先用一个日常的比方讲清它在干什么，比方最好来自打篮球，'),
  '.canvas-notes/AI/设置.json': JSON.stringify({ prompts: { explain: { base: textHash(EXPLAIN_RULE), at: at1740 } } }, null, 2) + '\n',
  '.canvas-notes/AI/记忆.md': MEMORIES.map(([t, back, from]) => `- ${t} <!-- ${day(back)} · ${from} -->`).join('\n') + '\n',
  '课程/机器学习/.AI 指令.md': '这门课用吴恩达的记号：上标 [l] 是第 l 层，上标 (i) 是第 i 个样本，别换成别的写法。\n讲到神经网络时，和第 1 门课的逻辑回归对上。\n引用课程笔记时写到第几周第几集。\n',
  '写作/小论文/.AI 指令.md': '用学术写法，引用写成（作者, 年份）。\n改我的句子时只改语病和用词，不改观点，改过的地方说一句为什么。\n',
}

const ANSWER = [
  '**结论：**间隔最大化就是在两类点之间修一条最宽的马路，路中间那条线就是分界线。',
  '',
  '## 第一步：先打个比方',
  '',
  '篮球场上两队各站一边，裁判要画一条线把两队分开。离两队都最远的那条线最稳：谁往前挪一小步都不会越线。',
  '',
  '## 第二步：代一组数',
  '',
  '假设离线最近的红点距离是 1.2，蓝点是 0.8，间隔就是 0.8。把线往蓝点那边挪开 0.2，两边都是 1.0，间隔变大了。',
].join('\n')

function prep(skin: string) {
  return (v: string) => {
    const ud = join(v, '..', 'user-data')
    mkdirSync(ud, { recursive: true })
    writeFileSync(join(ud, 'settings.json'), JSON.stringify({ appearance: { followSystem: false, skin, frame: 'b' } }))
  }
}

async function winShot(run: Running, file: string, clip?: { x: number; y: number; width: number; height: number }) {
  await run.page.waitForTimeout(500)
  const b64 = await run.app.evaluate(async ({ BrowserWindow }, c) => (await BrowserWindow.getAllWindows()[0]!.webContents.capturePage(c ?? undefined)).toPNG().toString('base64'), clip ?? null)
  writeFileSync(join(SHOTS!, file), Buffer.from(b64, 'base64'))
}

const dlg = (page: Page) => page.getByRole('dialog', { name: '设置' })
const chat = (page: Page) => page.getByRole('complementary', { name: 'AI 对话' })

for (const [tone, skin] of [
  ['light', 'mint'],
  ['dark', 'pine'],
] as const) {
  test(`个性化、提示词详情、记忆、文件夹指令、课程笔记写作规范、回答头（${tone}）`, async () => {
    const dir = mkdtempSync(join(tmpdir(), 'cn-9pkxa-shots-'))
    const script = join(dir, 'script.json')
    writeFileSync(script, JSON.stringify([{ say: '用大白话讲讲间隔最大化', steps: [{ tool: 'memory_add', args: { text: '周五要交机器学习的编程作业' } }, { say: ANSWER }] }]))
    const run = await launch(files, { CN_AI_FAKE: '1', CN_FAKE_SCRIPT: script, CN_FAKE_SAY_MS: '0' }, prep(skin))
    const { page, app } = run
    try {
      mkdirSync(SHOTS!, { recursive: true })
      await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setContentSize(1440, 900))
      await page.waitForTimeout(300)
      // 设置 › 个性化
      await page.keyboard.press('Meta+,')
      await dlg(page).getByRole('navigation', { name: '设置分页' }).getByRole('button', { name: '个性化', exact: true }).click()
      await expect(dlg(page).getByTestId('personal-page')).toBeVisible()
      await winShot(run, `修后-个性化-${tone}.png`)
      await dlg(page).getByTestId('pz-fmt').click()
      await dlg(page).getByRole('button', { name: '查看全部' }).click()
      await dlg(page).getByTestId('pz-fmt').scrollIntoViewIfNeeded()
      await winShot(run, `修后-个性化格式规则-${tone}.png`)
      await dlg(page).locator('[data-row="memRef"]').scrollIntoViewIfNeeded()
      await winShot(run, `修后-个性化记忆-${tone}.png`)
      // 讲解的写法：改过的，展开与默认比较
      await dlg(page).getByTestId('pz-prompt').filter({ hasText: '讲解的写法' }).click()
      await dlg(page).getByRole('button', { name: '与默认比较' }).click()
      await winShot(run, `修后-讲解的写法-${tone}.png`)
      await dlg(page).getByTestId('pz-back').click()
      // 课程笔记写作规范：个性化里点开，和插件设置里是同一张
      await dlg(page).getByTestId('pz-prompt').filter({ hasText: '课程笔记写作规范' }).click()
      await winShot(run, `修后-课程笔记写作规范-${tone}.png`)
      await dlg(page).getByTestId('pz-back').click()
      // 记忆列表
      await dlg(page).getByTestId('pz-mem-manage').click()
      await expect(dlg(page).getByTestId('pz-mem')).toHaveCount(9)
      await dlg(page).getByTestId('pz-mem').nth(1).hover()
      await winShot(run, `修后-记忆-${tone}.png`)
      await dlg(page).getByTestId('pz-back').click()
      // 文件夹指令
      await dlg(page).getByRole('button', { name: '课程 / 机器学习', exact: true }).click()
      await winShot(run, `修后-文件夹指令-${tone}.png`)
      await page.keyboard.press('Escape')
      await expect(dlg(page)).toBeHidden()
      // 回答头：右栏 AI 问一句，AI 记一条；「指令 · 记忆」点开
      await openNote(page, '第 3 周 支持向量机')
      await openAi(page)
      const box = chat(page).getByRole('textbox', { name: '问 AI' })
      await box.fill('用大白话讲讲间隔最大化')
      await box.press('Enter')
      await expect(chat(page).getByTestId('ai-remembered')).toBeVisible({ timeout: 30_000 })
      await expect(chat(page).getByRole('button', { name: '发送' })).toBeVisible({ timeout: 30_000 })
      const col0 = page.locator('.win .dcol').filter({ has: page.getByTestId('dtab-ai') })
      const b0 = (await col0.boundingBox())!
      await winShot(run, `修后-回答已记住-${tone}.png`, { x: Math.round(b0.x), y: Math.round(b0.y), width: Math.round(b0.width), height: Math.round(b0.height) })
      await chat(page).getByTestId('ai-used').last().click()
      await expect(chat(page).getByTestId('ai-used-pop')).toBeVisible()
      const col = page.locator('.win .dcol').filter({ has: page.getByTestId('dtab-ai') })
      const b = (await col.boundingBox())!
      await winShot(run, `修后-回答-${tone}.png`, { x: Math.round(b.x), y: Math.round(b.y), width: Math.round(b.width), height: Math.round(b.height) })
      await winShot(run, `修后-回答整窗-${tone}.png`)
      // 插件设置里的「写作规范」那一页
      await page.keyboard.press('Escape')
      await page.keyboard.press('Meta+,')
      await dlg(page).getByRole('navigation', { name: '设置分页' }).getByRole('button', { name: '插件', exact: true }).click()
      await page.getByRole('button', { name: '课程笔记 设置' }).first().click()
      await page.getByRole('dialog', { name: '课程笔记', exact: true }).getByRole('navigation').getByRole('button', { name: '写作规范', exact: true }).click()
      await expect(page.getByTestId('pz-prompt-card')).toBeVisible()
      await winShot(run, `修后-插件写作规范-${tone}.png`)
    } finally {
      await run.close()
    }
  })
}
