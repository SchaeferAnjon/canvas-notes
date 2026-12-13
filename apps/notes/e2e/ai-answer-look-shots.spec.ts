// AI 回答排版和出图（task-5rk3i）交付页的截图：同一段 SVM 回答（照用户给的验收目标图打的那段，e2e/fixtures/svm-answer.ts），
// 右栏 AI（380 宽）、AI 占满整个窗口、插进文档以后三处，浅色薄荷、深色松林各一套。假 AI 照原样吐（CN_FAKE_SCRIPT），窗口不上屏（CN_E2E=1）。
// 平时跳过：CN_SHOTS=<目录> [CN_SHOT_TAG=修前|修后] npx playwright test e2e/ai-answer-look-shots.spec.ts
// 修前图拿开发版编好的那一份跑同一个脚本：CN_E2E_MAIN=<开发版>/out/main/index.js
import { chromium, expect, test, type Page } from '@playwright/test'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { acts, launch, openAi, openNote, pane, type Running } from './app'
import { FIG_ANSWER, MATH_ANSWER, TEX_ANSWER } from './fixtures/svm-answer'

const PROTO = 'file://' + join(process.env.HOME!, '.dispatch/run/relay-from-dage/AI回答排版和出图/proto-a.html')

const SHOTS = process.env.CN_SHOTS
const TAG = process.env.CN_SHOT_TAG ?? '修后'
test.skip(!SHOTS, '截交付图才跑：CN_SHOTS=<目录>')
test.setTimeout(5 * 60_000)

const NOTE = '机器学习/SVM 复习.md'
const BODY = '# SVM 复习\n\n间隔、支持向量、软间隔、核函数。这一篇记上课没听懂的地方。\n\n上课说「路宽是 2/‖w‖」，没想明白为什么要最小化 ‖w‖。\n'
const chat = (page: Page) => page.getByRole('complementary', { name: 'AI 对话' })

function skin(name: string) {
  return (v: string) => {
    const ud = join(v, '..', 'user-data')
    mkdirSync(ud, { recursive: true })
    writeFileSync(join(ud, 'settings.json'), JSON.stringify({ appearance: { followSystem: false, skin: name, frame: 'b' } }))
  }
}

async function ask(page: Page, q: string) {
  const box = chat(page).getByRole('textbox', { name: '问 AI' })
  const n = await chat(page).getByTestId('ai-msg').count()
  await box.fill(q)
  await box.press('Enter')
  await expect(chat(page).getByTestId('ai-msg')).toHaveCount(n + 1)
  await expect(chat(page).getByRole('button', { name: '发送' })).toBeVisible({ timeout: 30_000 })
  await page.waitForTimeout(500)
}

/** 窗口截一张（capturePage，两倍像素） */
async function winShot(run: Running, file: string, clip?: { x: number; y: number; width: number; height: number }) {
  await run.page.waitForTimeout(400)
  const b64 = await run.app.evaluate(async ({ BrowserWindow }, c) => (await BrowserWindow.getAllWindows()[0]!.webContents.capturePage(c ?? undefined)).toPNG().toString('base64'), clip ?? null)
  writeFileSync(join(SHOTS!, file), Buffer.from(b64, 'base64'))
}

for (const [tone, skinName] of [
  ['light', 'mint'],
  ['dark', 'pine'],
] as const) {
  test(`回答排版截图（${tone}）`, async () => {
    mkdirSync(SHOTS!, { recursive: true })
    const tmp = mkdtempSync(join(tmpdir(), 'cn-5rk3i-'))
    const script = join(tmp, 'script.json')
    writeFileSync(
      script,
      JSON.stringify([
        { say: '讲讲软间隔', steps: [{ say: MATH_ANSWER }] },
        { say: '讲讲支持向量机', steps: [{ say: FIG_ANSWER }] },
      ]),
    )
    const run = await launch({ [NOTE]: BODY }, { CN_AI_FAKE: '1', CN_FAKE_SCRIPT: script, CN_FAKE_SAY_MS: '0' }, skin(skinName))
    const { page, app } = run
    try {
      await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setContentSize(1440, 900))
      await page.waitForTimeout(300)
      await openNote(page, 'SVM 复习')
      await openAi(page)
      await ask(page, '讲讲软间隔')
      const col = page.locator('.win .dcol').filter({ has: page.getByTestId('dtab-ai') })
      const msgs = chat(page).locator('.msgs')
      // 右栏 380 宽：从回答开头、「第四步」那里各截一屏
      const shotCol = async (name: string, head: string) => {
        await msgs.evaluate((el, h) => {
          const t = [...el.querySelectorAll<HTMLElement>('.md-h, h2, h3')].find((x) => x.textContent?.includes(h))
          if (t) el.scrollTop += t.getBoundingClientRect().top - el.getBoundingClientRect().top - 12
        }, head)
        const b = (await col.boundingBox())!
        await winShot(run, name, { x: Math.round(b.x), y: Math.round(b.y), width: Math.round(b.width), height: Math.round(b.height) })
      }
      const w = await col.evaluate((el) => el.getBoundingClientRect().width)
      console.log(`右栏宽 ${w}`)
      await shotCol(`右栏-上-${TAG}-${tone}.png`, '第三步')
      await shotCol(`右栏-下-${TAG}-${tone}.png`, '第四步')

      // AI 占满整个窗口
      await page.locator('.dhead:has([data-testid="dtab-ai"]) .maxbtn').click()
      await page.waitForTimeout(500)
      console.log('占满', JSON.stringify(await msgs.evaluate((el) => {
        const cs = getComputedStyle(el)
        const md = el.querySelector('.md')!.getBoundingClientRect()
        const p = el.querySelector<HTMLElement>('.md .md-p')!
        return { w: el.getBoundingClientRect().width, fs: cs.fontSize, pl: cs.paddingLeft, pr: cs.paddingRight, mdL: md.left, mdW: md.width, pFs: getComputedStyle(p).fontSize, pLh: getComputedStyle(p).lineHeight, parentW: el.parentElement!.getBoundingClientRect().width, elL: el.getBoundingClientRect().left }
      })))
      await shotCol(`占满-上-${TAG}-${tone}.png`, '第三步')
      await shotCol(`占满-下-${TAG}-${tone}.png`, '第四步')
      await page.locator('.dhead:has([data-testid="dtab-ai"]) .maxbtn').click()
      await page.waitForTimeout(500)

      // 插进文档：写成 AI 块
      const last = chat(page).getByTestId('ai-msg').last()
      await last.hover()
      await last.getByRole('button', { name: '插进文档' }).click()
      await page.waitForTimeout(800)
      const center = page.locator('main.center')
      const shotDoc = async (name: string, head: string) => {
        await center.locator('.cm-scroller').evaluate((el, h) => {
          const t = [...el.querySelectorAll<HTMLElement>('.cm-line')].find((x) => x.textContent?.includes(h))
          if (t) el.scrollTop += t.getBoundingClientRect().top - el.getBoundingClientRect().top - 40
        }, head)
        const b = (await center.boundingBox())!
        await winShot(run, name, { x: Math.round(b.x), y: Math.round(b.y), width: Math.round(b.width), height: Math.round(b.height) })
      }
      await shotDoc(`笔记-上-${TAG}-${tone}.png`, '第三步')
      await shotDoc(`笔记-下-${TAG}-${tone}.png`, '第四步')
    } finally {
      await run.close()
    }
  })
}

/** 原型（用户认可的 demo，proto-a.html）同尺寸、同深浅截一张 */
async function protoShot(scene: string, tone: 'light' | 'dark'): Promise<Buffer> {
  const b = await chromium.launch()
  try {
    const p = await b.newPage({ viewport: { width: 1440, height: 887 }, deviceScaleFactor: 2 })
    await p.goto(`${PROTO}#size=1440x887&scene=${scene}`)
    if (tone === 'dark')
      await p.evaluate(() => {
        document.documentElement.dataset.theme = 'dark'
        ;(window as unknown as { paint?: () => void }).paint?.()
      })
    await p.waitForTimeout(1200)
    return await p.screenshot()
  } finally {
    await b.close()
  }
}

/** 原型里一块（选择器）截出来，两倍像素 */
async function protoPart(scene: string, tone: 'light' | 'dark', sel: string, hover = false): Promise<Buffer> {
  const b = await chromium.launch()
  try {
    const p = await b.newPage({ viewport: { width: 1440, height: 887 }, deviceScaleFactor: 2 })
    await p.goto(`${PROTO}#size=1440x887&scene=${scene}${hover ? '&hover=1' : ''}`)
    if (tone === 'dark')
      await p.evaluate(() => {
        document.documentElement.dataset.theme = 'dark'
        ;(window as unknown as { paint?: () => void }).paint?.()
      })
    await p.waitForTimeout(1200)
    return await p.locator(sel).first().screenshot()
  } finally {
    await b.close()
  }
}

/** 两张小图左右拼（原样大小） */
async function pairParts(file: string, left: Buffer, right: Buffer) {
  const b = await chromium.launch()
  try {
    const p = await b.newPage({ viewport: { width: 400, height: 300 } })
    const img = (x: Buffer) => `data:image/png;base64,${x.toString('base64')}`
    await p.setContent(`<body style="margin:0;background:#777;font:28px -apple-system;color:#fff"><div style="display:flex;gap:40px;align-items:flex-start;padding:12px"><div><div>原型</div><img src="${img(left)}"></div><div><div>软件</div><img src="${img(right)}"></div></div></body>`)
    await p.waitForTimeout(300)
    writeFileSync(join(SHOTS!, file), await p.screenshot({ fullPage: true }))
  } finally {
    await b.close()
  }
}

/** 左原型、右软件拼成一张（同尺寸），上面一行写哪边是哪边 */
async function pair(file: string, left: Buffer, right: Buffer) {
  const b = await chromium.launch()
  try {
    const p = await b.newPage({ viewport: { width: 1440 * 2 + 24, height: 887 + 32 } })
    const img = (x: Buffer) => `data:image/png;base64,${x.toString('base64')}`
    const col = (t: string, x: Buffer) => `<div><div style="height:32px;line-height:32px;color:#fff;padding-left:8px">${t}</div><img src="${img(x)}" style="width:1440px;height:887px;display:block"></div>`
    await p.setContent(`<body style="margin:0;background:#777;font:14px -apple-system"><div style="display:flex;gap:24px">${col('原型（设计页 demo）', left)}${col('软件', right)}</div></body>`)
    await p.waitForTimeout(300)
    writeFileSync(join(SHOTS!, file), await p.screenshot())
  } finally {
    await b.close()
  }
}

for (const [tone, skinName] of [
  ['light', 'mint'],
  ['dark', 'pine'],
] as const) {
  test(`出图截图，和原型并排（${tone}）`, async () => {
    mkdirSync(SHOTS!, { recursive: true })
    const tmp = mkdtempSync(join(tmpdir(), 'cn-5rk3i-'))
    const script = join(tmp, 'script.json')
    const quiz = '<!doctype html><html lang=zh-CN><head><meta charset=utf-8><title>SVM 小测验</title><style>body{margin:0;color:var(--cn-text);font:13px/1.6 -apple-system,sans-serif}.q{padding:8px 10px;border:1px solid var(--cn-line);border-radius:8px;margin:6px 0}b{color:var(--cn-acc)}</style></head><body><div class=q><b>第 1 题</b> 路宽等于多少？</div><div class=q><b>第 2 题</b> C 变大，马路变宽还是变窄？</div><div class=q><b>第 3 题</b> 支持向量是哪几个点？</div></body></html>'
    writeFileSync(
      script,
      JSON.stringify([
        { say: '讲讲支持向量机', steps: [{ say: FIG_ANSWER }] },
        { say: '做个小测验', steps: [{ bash: `printf '%s' '${quiz}' > '机器学习/SVM 小测验.html'` }, { say: '做好了，三道题在《SVM 小测验》。' }] },
      ]),
    )
    const board = '机器学习/SVM 白板.md'
    const run = await launch(
      { [NOTE]: BODY, [board]: '---\ntype: board\n---\n# SVM 白板\n\n<!-- card id=a x=60 y=50 w=280 -->\n**间隔**\n两条路沿之间的空白，越宽越好。\n\n<!-- card id=b x=60 y=170 w=280 -->\n**支持向量**\n贴着路沿的那几个点，只有它们决定马路在哪。\n' },
      { CN_AI_FAKE: '1', CN_FAKE_SCRIPT: script, CN_FAKE_SAY_MS: '0' },
      skin(skinName),
    )
    const { page, app } = run
    try {
      await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setContentSize(1440, 887))
      await page.waitForTimeout(300)
      await openNote(page, 'SVM 复习')
      await openAi(page)
      await ask(page, '讲讲支持向量机')
      const msgs = chat(page).locator('.msgs')
      await msgs.evaluate((el) => (el.scrollTop = 0))
      const win = async () => {
        await page.waitForTimeout(600)
        const b64 = await app.evaluate(async ({ BrowserWindow }) => (await BrowserWindow.getAllWindows()[0]!.webContents.capturePage()).toPNG().toString('base64'))
        return Buffer.from(b64, 'base64')
      }
      // 1. 右栏回答里的图
      await pair(`出图-1-右栏有图-${tone}.png`, await protoShot('a1', tone), await win())
      writeFileSync(join(SHOTS!, `出图-右栏有图-${tone}.png`), await win())
      // 鼠标移到图上：头上那一条；和原型里那张图（.fig）逐处比
      const fig = chat(page).getByTestId('ai-fig')
      await fig.hover({ position: { x: 120, y: 12 } })
      writeFileSync(join(SHOTS!, `出图-头上那条-${tone}.png`), await win())
      await fig.evaluate((el) => el.scrollIntoView({ block: 'center' }))
      await fig.hover({ position: { x: 120, y: 12 } })
      const fb = (await fig.boundingBox())!
      const part = Buffer.from(
        await app.evaluate(async ({ BrowserWindow }, r) => (await BrowserWindow.getAllWindows()[0]!.webContents.capturePage(r)).toPNG().toString('base64'), { x: Math.floor(fb.x) - 1, y: Math.floor(fb.y) - 1, width: Math.ceil(fb.width) + 2, height: Math.ceil(fb.height) + 2 }),
        'base64',
      )
      await pairParts(`出图-1b-图逐处比-${tone}.png`, await protoPart('a1', tone, '#f1', true), part)
      await fig.getByRole('button', { name: '更多' }).click()
      writeFileSync(join(SHOTS!, `出图-更多菜单-${tone}.png`), await win())
      await page.keyboard.press('Escape')
      // 2. 插进文档：AI 块里原来的位置是这张图
      const msg = chat(page).getByTestId('ai-msg').last()
      await msg.hover()
      await msg.getByRole('button', { name: '插进文档' }).click()
      await expect(pane(page).locator('.cm-viz')).toHaveCount(1)
      await pane(page).locator('.cm-viz').scrollIntoViewIfNeeded()
      await page.waitForTimeout(600)
      writeFileSync(join(SHOTS!, `出图-2-插进文档-${tone}.png`), await win())
      // 3. 拖上白板
      await openNote(page, 'SVM 白板')
      await acts(page).getByRole('tab', { name: '白板' }).click()
      const bd = pane(page).getByTestId('doc-board')
      await expect(bd).toBeVisible()
      await msgs.evaluate((el) => (el.scrollTop = 0))
      await fig.hover({ position: { x: 120, y: 12 } })
      await fig.locator('.grip').dragTo(bd, { targetPosition: { x: 420, y: 120 } })
      await expect(bd.locator('.db-vz')).toHaveCount(1)
      await pair(`出图-3-白板-${tone}.png`, await protoShot('board', tone), await win())
      // 4. AI 写进库的网页：改动卡下面的预览框
      await ask(page, '做个小测验')
      await chat(page).getByTestId('ai-change').last().scrollIntoViewIfNeeded()
      await pair(`出图-4-AI写的网页-${tone}.png`, await protoShot('file', tone), await win())
      // 5. 在中间打开
      const qf = chat(page).getByTestId('ai-fig').last()
      await qf.hover({ position: { x: 120, y: 12 } })
      await qf.getByRole('button', { name: '在中间打开' }).click()
      await expect(pane(page).getByTestId('html-frame')).toBeVisible()
      writeFileSync(join(SHOTS!, `出图-5-在中间打开-${tone}.png`), await win())
    } finally {
      await run.close()
    }
  })
}

/** 以前做的可视化：按系统深浅换色（系统是浅色时整页白底） */
const LEGACY = `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><title>梯度下降 · 拖学习率</title><style>
:root{--bg:#ffffff;--fg:#1f2328;--mut:#6b7280;--acc:#2f8f6b}
@media (prefers-color-scheme: dark){:root{--bg:#1d2125;--fg:#e6e8eb;--mut:#9aa3ad;--acc:#5fc39b}}
body{margin:0;background:var(--bg);color:var(--fg);font:13px/1.6 -apple-system,"PingFang SC",sans-serif}.w{padding:12px 16px}
svg{display:block;width:100%;height:auto}.row{display:flex;gap:10px;align-items:center;color:var(--mut)}input{flex:1;accent-color:var(--acc)}
</style></head><body><div class="w"><svg viewBox="0 0 400 150"><path d="M20 20 Q200 260 380 20" fill="none" stroke="var(--mut)" stroke-width="2"/><circle cx="110" cy="92" r="7" fill="var(--acc)"/><text x="200" y="140" text-anchor="middle" fill="var(--mut)" font-size="12">损失 J(w)</text></svg><div class="row">学习率<input type="range" value="40"><span>0.04</span></div></div></body></html>`

test('以前做的可视化在深色主题下（修前修后各跑一遍）', async () => {
  mkdirSync(SHOTS!, { recursive: true })
  const run = await launch({ '机器学习/梯度下降.md': '# 梯度下降\n\n沿着坡往下走，每一步走多远看学习率。\n\n![可视化 · 梯度下降](梯度下降.html)\n\n学习率太大会来回跳。\n', '机器学习/梯度下降.html': LEGACY }, {}, skin('pine'))
  const { page } = run
  try {
    await run.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setContentSize(1440, 900))
    await openNote(page, '梯度下降')
    await expect(pane(page).locator('.cm-viz iframe')).toBeVisible()
    await page.waitForTimeout(1200)
    const b = (await page.locator('main.center').boundingBox())!
    await winShot(run, `旧可视化-${TAG}-dark.png`, { x: Math.round(b.x), y: Math.round(b.y), width: Math.round(b.width), height: Math.round(Math.min(b.height, 620)) })
  } finally {
    await run.close()
  }
})

/**
 * 最后三件（用户「按照推荐」，修前修后各跑一遍：修前 CN_E2E_MAIN 指着改之前编好的那一份）：
 * 笔记里 AI 块的小标题、还没存的图点「在中间打开」、图里排公式。整个窗口截，浅色薄荷、深色松林各一套
 */
for (const [tone, skinName] of [
  ['light', 'mint'],
  ['dark', 'pine'],
] as const) {
  test(`最后三件截图（${tone}）`, async () => {
    mkdirSync(SHOTS!, { recursive: true })
    const tmp = mkdtempSync(join(tmpdir(), 'cn-5rk3i-'))
    const script = join(tmp, 'script.json')
    writeFileSync(
      script,
      JSON.stringify([
        { say: '讲讲软间隔', steps: [{ say: MATH_ANSWER }] },
        { say: '讲讲支持向量机', steps: [{ say: FIG_ANSWER }] },
        { say: '路宽写成公式', steps: [{ say: TEX_ANSWER }] },
      ]),
    )
    const body = '# SVM 复习\n\n### 我记的：为什么要最小化 ‖w‖\n\n上课说「路宽是 2/‖w‖」，没想明白为什么要最小化 ‖w‖。\n'
    const run = await launch({ [NOTE]: body }, { CN_AI_FAKE: '1', CN_FAKE_SCRIPT: script, CN_FAKE_SAY_MS: '0' }, skin(skinName))
    const { page, app } = run
    const win = async (file: string) => {
      await page.waitForTimeout(600)
      const b64 = await app.evaluate(async ({ BrowserWindow }) => (await BrowserWindow.getAllWindows()[0]!.webContents.capturePage()).toPNG().toString('base64'))
      writeFileSync(join(SHOTS!, file), Buffer.from(b64, 'base64'))
    }
    try {
      await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setContentSize(1440, 887))
      await page.waitForTimeout(300)
      await openNote(page, 'SVM 复习')
      await openAi(page)
      // 1. 笔记里 AI 块的小标题：先截自己写的标题（插进去以后照样截一张），再插进文档，翻到「第三步」「第四步」
      /** 中间那篇真正在滚的那一层（编辑器外面一层），把含 h 的那一行滚到离顶 off；那一行还没画出来就一屏一屏往下滚着找 */
      const toLine = (h: string, off: number) =>
        page.locator('main.center .cm-content').evaluate(
          async (c, [x, o]) => {
            let sc: HTMLElement | null = c as HTMLElement
            while (sc && !(sc.scrollHeight > sc.clientHeight + 4 && /auto|scroll/.test(getComputedStyle(sc).overflowY))) sc = sc.parentElement
            if (!sc) return
            if (x === '') return void (sc.scrollTop = 0)
            for (let i = 0; i < 60; i++) {
              const t = [...c.querySelectorAll<HTMLElement>('.cm-line')].find((l) => l.textContent?.includes(x as string))
              if (t) return void (sc.scrollTop += t.getBoundingClientRect().top - sc.getBoundingClientRect().top - (o as number))
              sc.scrollTop += sc.clientHeight * 0.8
              await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))
            }
          },
          [h, off] as const,
        )
      await ask(page, '讲讲软间隔')
      const m1 = chat(page).getByTestId('ai-msg').last()
      await m1.hover()
      await m1.getByRole('button', { name: '插进文档' }).click()
      await page.waitForTimeout(800)
      await toLine('', 0)
      await win(`三件-1-自己的标题-${TAG}-${tone}.png`)
      await toLine('第三步', 120)
      await win(`三件-1-笔记标题-${TAG}-${tone}.png`)
      await toLine('', 0)
      await toLine('第四步', 120)
      await win(`三件-1-笔记标题-下-${TAG}-${tone}.png`)

      // 2. 还没存的图点「在中间打开」
      await ask(page, '讲讲支持向量机')
      const fig = chat(page).getByTestId('ai-fig').last()
      await fig.evaluate((el) => el.scrollIntoView({ block: 'center' }))
      await fig.hover({ position: { x: 120, y: 12 } })
      await fig.getByRole('button', { name: '在中间打开' }).click()
      await expect(pane(page).getByTestId('html-frame')).toBeVisible()
      await page.waitForTimeout(300)
      await win(`三件-2-在中间打开-${TAG}-${tone}.png`)

      // 3. 图里排公式
      await openNote(page, 'SVM 复习')
      await ask(page, '路宽写成公式')
      const tf = chat(page).getByTestId('ai-fig').last()
      await tf.evaluate((el) => el.scrollIntoView({ block: 'center' }))
      await page.waitForTimeout(800)
      await win(`三件-3-公式-${TAG}-${tone}.png`)
      const b = (await tf.boundingBox())!
      const part = Buffer.from(
        await app.evaluate(async ({ BrowserWindow }, r) => (await BrowserWindow.getAllWindows()[0]!.webContents.capturePage(r)).toPNG().toString('base64'), { x: Math.floor(b.x) - 1, y: Math.floor(b.y) - 1, width: Math.ceil(b.width) + 2, height: Math.ceil(b.height) + 2 }),
        'base64',
      )
      writeFileSync(join(SHOTS!, `三件-3-公式-图-${TAG}-${tone}.png`), part)
    } finally {
      await run.close()
    }
  })
}
