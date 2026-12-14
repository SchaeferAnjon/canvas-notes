/**
 * 交付页的图（task-h8qlh「AI 回答图头挤成竖条」）：H8QLH_SHOTS=<目录> 才跑。照用户的路：假 AI 出一张能拖的图，从图上面一段拖选到图下面一段开旁支，
 * 旁支开着、指着图时截图上下那一块；深浅两套主题、右栏 380 宽和拉宽各一张。H8QLH_TAG=修前 / 修后 写进文件名
 * （修前拿开发版编好的那份跑：CN_E2E_MAIN=<开发版 out/main/index.js>）。两次都跑过以后，修后那次顺手把「原型 | 修前 | 修后」拼成一张。
 */
import { chromium, expect, type Page, test } from '@playwright/test'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { launch, openAi, openNote, type Running, sendButton, widenRight } from './app'

const SHOTS = process.env.H8QLH_SHOTS
const TAG = process.env.H8QLH_TAG ?? '修后'
test.skip(!SHOTS, '只在做交付页时跑（H8QLH_SHOTS=<目录>）')
test.setTimeout(300_000)

const PROTO = 'file://' + join(process.env.HOME!, '.dispatch/run/relay-from-dage/AI回答排版和出图/proto-a.html')
const NOTE = '情绪识别/进度与计划.md'
const chat = (page: Page) => page.getByRole('complementary', { name: 'AI 对话' })

const SPLIT_FIG = [
  '<!doctype html><html><head><meta charset="utf-8"><title>三种分法对比</title><style>',
  'body{margin:0;font:13px/1.5 -apple-system,sans-serif;color:var(--cn-text)}',
  '.bt{display:flex;gap:6px;margin:4px 0}.bt button{font:inherit}',
  '#legend{display:flex;gap:12px;margin:6px 0;color:var(--cn-text-2)}',
  '.g{display:grid;grid-template-columns:repeat(12,14px);gap:3px}.g i{height:14px;border:1px solid var(--cn-text-2);border-radius:2px}.g i.t{background:var(--cn-c2)}',
  '</style></head><body><div class="bt"><button>K 折（K=4）</button><button>留一段视频</button><button>留一个人</button></div>',
  '<div id="legend"><span>■ 训练</span><span>■ 测试</span><span>□ 这一轮不用</span></div><div class="g" id="g"></div>',
  "<script>const g=document.getElementById('g');for(let i=0;i<72;i++){const c=document.createElement('i');if(i%12===0)c.className='t';g.appendChild(c)}</script>",
  '</body></html>',
].join('')

const FIG_TEXT = [
  '所以留一就是 K 等于样本数的交叉验证，不是另一种方法。',
  '',
  '真正要看的是「留出去的那一份是什么」。下图画的是三种分法，每一格是一个人看的一段视频（示意图，只画了 6 个人、每人 12 段）：',
  '',
  '```html',
  SPLIT_FIG,
  '```',
  '',
  '切换上面三个按钮，再拖「第几轮」，看每一轮哪些格子拿去训练、哪一块拿去测试。',
].join('\n')

async function start(tone: 'light' | 'dark'): Promise<Running> {
  const dir = mkdtempSync(join(tmpdir(), 'cn-h8qlh-shots-'))
  const script = join(dir, 'script.json')
  writeFileSync(script, JSON.stringify([{ say: '三种分法画个图', steps: [{ say: FIG_TEXT }] }]))
  const run = await launch({ [NOTE]: '# 进度与计划\n\n读 ASCERTAIN 的 7.1 节。\n' }, { CN_AI_FAKE: '1', CN_FAKE_SCRIPT: script, CN_FAKE_SAY_MS: '0', CN_AI_FAKE_ASK_MS: '0' }, (v) => {
    const ud = join(v, '..', 'user-data')
    mkdirSync(ud, { recursive: true })
    writeFileSync(join(ud, 'settings.json'), JSON.stringify({ appearance: { followSystem: false, skin: tone === 'dark' ? 'pine' : 'mint', frame: 'b' } }))
  })
  await run.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setContentSize(1440, 900))
  await openNote(run.page, '进度与计划')
  await openAi(run.page)
  return run
}

/** 图上面一段、图、图下面一段那一块（窗口坐标，两倍像素截） */
async function shot(run: Running, file: string) {
  const a = chat(run.page).getByTestId('ai-msg').first()
  const fig = a.getByTestId('ai-fig')
  await fig.scrollIntoViewIfNeeded()
  const r = (await fig.boundingBox())!
  await run.page.mouse.move(r.x + 5, r.y + Math.min(r.height - 10, 80))
  await expect.poll(() => fig.locator('.fb').evaluate((e) => getComputedStyle(e).opacity)).toBe('1')
  const box = await a.evaluate((el) => {
    const f = el.querySelector('[data-testid="ai-fig"]')!
    const rs = [f.previousElementSibling, f, f.nextElementSibling].filter(Boolean).map((e) => e!.getBoundingClientRect())
    const l = Math.min(...rs.map((x) => x.left)) - 12
    const t = Math.min(...rs.map((x) => x.top)) - 12
    return { x: Math.round(l), y: Math.round(t), width: Math.round(Math.max(...rs.map((x) => x.right)) - l + 12), height: Math.round(Math.max(...rs.map((x) => x.bottom)) - t + 12) }
  })
  await run.page.waitForTimeout(400)
  const b64 = await run.app.evaluate(async ({ BrowserWindow }, c) => (await BrowserWindow.getAllWindows()[0]!.webContents.capturePage(c)).toPNG().toString('base64'), box)
  writeFileSync(join(SHOTS!, file), Buffer.from(b64, 'base64'))
}

/** 原型（用户认可的 demo，proto-a.html）里那张图悬停时的样子 */
async function protoFig(tone: 'light' | 'dark'): Promise<Buffer> {
  const b = await chromium.launch()
  try {
    const p = await b.newPage({ viewport: { width: 1440, height: 887 }, deviceScaleFactor: 2 })
    await p.goto(`${PROTO}#size=1440x887&scene=a1&hover=1`)
    if (tone === 'dark')
      await p.evaluate(() => {
        document.documentElement.dataset.theme = 'dark'
        ;(window as unknown as { paint?: () => void }).paint?.()
      })
    await p.waitForTimeout(1200)
    return await p.locator('#f1').first().screenshot()
  } finally {
    await b.close()
  }
}

/** 几张左右拼成一张，每张上面写是什么 */
async function row(file: string, parts: [string, Buffer][]) {
  const b = await chromium.launch()
  try {
    const p = await b.newPage({ viewport: { width: 400, height: 300 } })
    const img = (x: Buffer) => `data:image/png;base64,${x.toString('base64')}`
    await p.setContent(
      `<body style="margin:0;background:#777;font:28px -apple-system;color:#fff"><div style="display:flex;gap:40px;align-items:flex-start;padding:12px">${parts.map(([k, v]) => `<div><div style="margin-bottom:8px">${k}</div><img src="${img(v)}"></div>`).join('')}</div></body>`,
    )
    await p.waitForTimeout(300)
    writeFileSync(join(SHOTS!, file), await p.screenshot({ fullPage: true }))
  } finally {
    await b.close()
  }
}

for (const tone of ['light', 'dark'] as const) {
  const toneName = tone === 'light' ? '浅色' : '深色'
  test(`旁支高亮包着图（${toneName}，${TAG}）`, async () => {
    mkdirSync(SHOTS!, { recursive: true })
    const run = await start(tone)
    const { page } = run
    try {
      const box = chat(page).getByRole('textbox', { name: '问 AI' }).last()
      await box.fill('三种分法画个图')
      await box.press('Enter')
      await expect(sendButton(chat(page)).last()).toBeVisible({ timeout: 30_000 })
      const a = chat(page).getByTestId('ai-msg').first()
      await expect(a.getByTestId('ai-fig')).toBeVisible()
      // 从图上面一段拖到图下面一段，询问 AI，问一句
      const bar = page.getByRole('toolbar', { name: '选中内容' })
      // 选区偶尔没起来（回答还在跟着滚）：最多拖三次
      for (let i = 0; i < 3 && !(await bar.isVisible()); i++) {
        const pts = await a.locator('.txt').first().evaluate((root) => {
          const find = (s: string) => {
            const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
            while (w.nextNode()) if ((w.currentNode as Text).data.includes(s)) return w.currentNode as Text
            return null
          }
          const s = find('真正要看的是')!
          const e = find('拿去测试。')!
          s.parentElement!.scrollIntoView({ block: 'start' })
          const r = document.createRange()
          r.setStart(s, s.data.indexOf('真正要看的是'))
          r.setEnd(e, e.data.indexOf('拿去测试。') + 5)
          const rs = r.getClientRects()
          const f = rs[0]!
          const l = rs[rs.length - 1]!
          return [f.left + 1, f.top + f.height / 2, l.right - 1, l.top + l.height / 2]
        })
        await page.mouse.move(pts[0]!, pts[1]!)
        await page.mouse.down()
        await page.mouse.move(pts[2]!, pts[3]!, { steps: 10 })
        await page.mouse.up()
        await bar.waitFor({ timeout: 2000 }).catch(() => undefined)
      }
      await bar.getByRole('button', { name: '询问 AI' }).click({ timeout: 10_000 })
      const sbox = chat(page).getByRole('region', { name: '旁支' }).getByRole('textbox', { name: '问 AI' })
      await sbox.fill('不是有个问题，比方说 K 折叠吧')
      await sbox.press('Enter')
      await expect(chat(page).getByRole('region', { name: '旁支' }).getByTestId('side-msg').last()).toBeVisible({ timeout: 20_000 })
      await expect(sendButton(chat(page)).last()).toBeVisible({ timeout: 20_000 })
      await shot(run, `${TAG}-窄右栏-${toneName}.png`)
      await widenRight(page, 360)
      await page.waitForTimeout(500)
      await shot(run, `${TAG}-宽右栏-${toneName}.png`)
    } finally {
      await run.close()
    }
    // 修后这次：修前也在时拼成「原型 | 修前 | 修后」
    if (TAG !== '修后') return
    for (const w of ['窄右栏', '宽右栏']) {
      const before = join(SHOTS!, `修前-${w}-${toneName}.png`)
      if (!existsSync(before)) continue
      await row(`对比-${w}-${toneName}.png`, [
        ['原型', await protoFig(tone)],
        ['修前', readFileSync(before)],
        ['修后', readFileSync(join(SHOTS!, `修后-${w}-${toneName}.png`))],
      ])
    }
  })
}
