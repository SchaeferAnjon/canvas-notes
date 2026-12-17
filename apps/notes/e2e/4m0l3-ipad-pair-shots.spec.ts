// iPad 补齐第三批「文档」（task-4m0l3）交付页的 Mac 对照图：和 iPad UI 测试（apps/apple/CanvasNotesUITests/DocBatch3ShotTests.swift）同一批笔记，
// 窗口 1180 × 820（iPad Air 11 英寸横着的大小），天青（浅）、深湖（深）各一套。只在 CN_SHOTS=<目录> 时跑；图用 CN_IMG_DIR 里那几张。
import { expect, test } from '@playwright/test'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { acts, launch, openNote, pane, type Running } from './app'

const DIR = process.env.CN_SHOTS
const IMGS = process.env.CN_IMG_DIR ?? ''
test.skip(!DIR || !IMGS, '只在截对照图时跑（CN_SHOTS、CN_IMG_DIR）')

const img = (n: string) => (IMGS ? readFileSync(join(IMGS, n)) : '')
const link = 'canvas-notes://chat?key=file%3A%E9%A1%B9%E7%9B%AE%2F12%20%E6%95%B0%E6%8D%AE%E6%B3%84%E9%9C%B2.md'

let long = '# 长文\n\n开头一段。\n'
for (let n = 1; n <= 12; n++) {
  long += `\n## 第 ${n} 节\n`
  for (let k = 1; k <= 4; k++) long += `\n第 ${n} 节的第 ${k} 段，写得长一点，让这一篇比屏幕高很多，跳过去才看得出来滚没滚。\n`
}

const SIDE = [
  '# 12 数据泄露',
  '',
  '数据泄露：测试集的信息在训练时漏了进去，分数好看、上线就掉。',
  '',
  '### fit 是什么',
  '',
  `> [!ai] AI 回答 · Claude Code · Opus 5.5 · [回到 AI 对话](${link}&msg=1000000002)`,
  '> fit 在 scikit-learn 里的意思是「从数据里学东西」。训练模型是 fit，但预处理里也有 fit：',
  '>',
  '> - 标准化时算平均值和标准差，这是 fit；',
  '> - 补缺失值时算填进去的那个平均值，这是 fit；',
  '> - 特征选择时判断哪 20 个特征有用，也是 fit。',
  '>',
  '> 所以「只在训练集上 fit」，说的是这三步都只看训练集，测试集只做 transform。',
  '',
  '> [!side] 这个库是干嘛的',
  '> > scikit-learn',
  '>',
  '> scikit-learn 是 Python 里最常用的机器学习工具包，平时简写成 sklearn。课上学的那些算法它都写好了，直接拿来用就行。',
  '>',
  '> - 现成的模型：线性回归、逻辑回归、决策树、随机森林、SVM。',
  '> - 数据切分和交叉验证：K 折、GroupKFold、LeaveOneGroupOut。',
  '> - 预处理：标准化、补缺失值、特征选择。',
  '>',
  `> —— [回到 AI 对话](${link}&msg=1000000004)`,
  '',
  '> [!side] 它能跑深度学习吗',
  '>',
  '> 不太行。scikit-learn 只有很简单的神经网络（MLPClassifier），不用 GPU。深度学习用 PyTorch。',
  '>',
  `> —— [回到 AI 对话](${link}&msg=1000000006)`,
  '',
  '> [!side] sklearn 和 pandas 是什么关系',
  '> > scikit-learn',
  '>',
  '> pandas 管读表、清洗数据；scikit-learn 管建模。',
  '>',
  `> —— [回到 AI 对话](${link}&msg=1000000008)`,
  '',
  '> [!side] 为什么只在训练集上算',
  '> > 标准化',
  '>',
  '> 测试集的平均值、标准差要当成不知道：拿全部数据算，测试集的信息就漏进了训练。',
  '>',
  `> —— [回到 AI 对话](${link}&msg=1000000010)`,
  '',
  '我的理解：先切开，再 fit。',
  '',
].join('\n')

const VAULT = {
  '表格换行.md': '# 读论文\n\n| 问题 | 在 ASCERTAIN 里去哪找 |\n| --- | --- |\n| 任务是什么 | 摘要第一段<br>引言第二段 |\n| 怎么评价 | 第 5 节<br/>表 2 |\n\n后面一段。\n',
  '长文.md': long,
  '目录.md': '# 目录\n\n看 [[长文#第 9 节]] 那一节。\n\n再看 [几行](长文.md#L40-L42) 这几行。\n\n没有的一节 [[长文#没有这一节]]。\n',
  '图.md': '# 图\n\n![竖着的](附件/竖图.png)\n\n![小的](附件/小图.png)\n\n![横着的](附件/横图.png)\n\n后面。\n',
  '板.md': '---\ntype: board\n---\n# 板\n\n## 图\n\n![](附件/竖图.png)\n\n一张文字卡\n\n![](附件/横图.png)\n\n截图如下：\n\n![](附件/小图.png)\n',
  '附件/竖图.png': img('tall.png'),
  '附件/小图.png': img('small.png'),
  '附件/横图.png': img('wide.png'),
  '项目/12 数据泄露.md': SIDE,
}

async function shot(run: Running, name: string) {
  mkdirSync(DIR!, { recursive: true })
  await run.page.waitForTimeout(500)
  const b64 = await run.app.evaluate(async ({ BrowserWindow }) => (await BrowserWindow.getAllWindows()[0]!.webContents.capturePage()).toPNG().toString('base64'))
  writeFileSync(join(DIR!, `${name}.png`), Buffer.from(b64, 'base64'))
}

for (const [skin, tone] of [
  ['sky', 'light'],
  ['petrol', 'dark'],
] as const)
  test(`iPad 对照 · ${skin}`, async () => {
    test.setTimeout(180_000)
    const run = await launch(VAULT, {}, (vault) => {
      const ud = join(dirname(vault), 'user-data')
      mkdirSync(ud, { recursive: true })
      writeFileSync(join(ud, 'settings.json'), JSON.stringify({ appearance: { followSystem: false, skin } }))
    })
    const { page, app } = run
    try {
      await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setContentSize(1180, 820))
      // 45 表格一格里的换行
      await openNote(page, '表格换行')
      await expect(pane(page).locator('.cm-content table, .cm-content .cm-table').first()).toBeVisible()
      await shot(run, `mac-table-br-${tone}`)
      // 46 ⌘点双链跳到那一节
      await openNote(page, '目录')
      const wiki = pane(page).locator('.cm-wikilink').first()
      await expect(wiki).toBeVisible()
      await wiki.click({ modifiers: ['Meta'] })
      await expect(pane(page).locator('.cm-flashbar:not([hidden])')).toBeVisible()
      await page.waitForTimeout(300)
      await shot(run, `mac-jump-heading-${tone}`)
      // 52 文档里的图
      await openNote(page, '图')
      await expect(pane(page).locator('.cm-image img').first()).toBeVisible()
      await page.waitForTimeout(800)
      await shot(run, `mac-images-${tone}`)
      // 52 白板上的图卡
      await openNote(page, '板')
      await acts(page).getByRole('tab', { name: '白板' }).click()
      await page.waitForTimeout(1500)
      await shot(run, `mac-board-images-${tone}`)
      // 6 旁支卡
      await openNote(page, '12 数据泄露')
      const card = pane(page).locator('.side-card').last()
      await card.scrollIntoViewIfNeeded()
      await page.waitForTimeout(500)
      await shot(run, `mac-side-cards-${tone}`)
      await card.getByRole('button', { name: '折叠旁支' }).click()
      await page.waitForTimeout(400)
      await shot(run, `mac-side-folded-${tone}`)
      await card.getByRole('button', { name: '展开旁支' }).click()
    } finally {
      await run.close()
    }
  })
