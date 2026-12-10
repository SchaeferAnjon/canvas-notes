/**
 * 交付图（task-xickf 表格三件 + AI 回复链接两件）。只在截图时跑：CN_SHOTS=目录，CN_SHOT_TONE=dark 截深湖（不给是樱花，和用户一样的浅色主题）。
 * 修前修后用同一份脚本、同一个虚构库、同一个窗口大小（1440×900）：
 * 1 点表格右边空白（m1 点之前、m2 点之后）；2 整张表选中以后点一格（s1、s2）；3 ⌘点格子里的双链（l1、l2）；4 AI 回答里的网址和笔记链接（a1）。
 * 每张旁边记一份要框的地方（boxes-<tone>.json，屏幕像素）。
 */
import { expect, type Locator, type Page, test } from '@playwright/test'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { launch, openAi, openNote, pane, type Running } from './app'
import { sampleFiles } from './xickf-sample'

const DIR = process.env.CN_SHOTS
const DARK = process.env.CN_SHOT_TONE === 'dark'
test.skip(!DIR, '只在截交付图时跑（CN_SHOTS=目录）')
test.setTimeout(5 * 60_000)
const tone = DARK ? 'dark' : 'light'
const look = (vault: string) => {
  const ud = join(dirname(vault), 'user-data')
  mkdirSync(ud, { recursive: true })
  writeFileSync(join(ud, 'settings.json'), JSON.stringify({ appearance: { followSystem: false, skin: DARK ? 'petrol' : 'sakura', frame: 'b', winBg: 'aurora' } }))
}

type Box = { x: number; y: number; width: number; height: number }
async function shot(run: Running, name: string, marks: (Locator | Box)[] = []) {
  await run.page.waitForTimeout(500)
  const f = join(DIR!, `boxes-${tone}.json`)
  const all = existsSync(f) ? JSON.parse(readFileSync(f, 'utf8')) : {}
  all[name] = []
  for (const m of marks) {
    const b = 'x' in m ? m : (await m.first().boundingBox())!
    all[name].push([b.x, b.y, b.width, b.height].map((v) => Math.round(v * 2)))
  }
  writeFileSync(f, JSON.stringify(all))
  const b64 = await run.app.evaluate(async ({ BrowserWindow }) => (await BrowserWindow.getAllWindows()[0]!.webContents.capturePage()).toPNG().toString('base64'))
  writeFileSync(join(DIR!, `${name}-${tone}.png`), Buffer.from(b64, 'base64'))
}

const table = (page: Page) => pane(page).locator('[data-part="表格"]').first()
const cell = (page: Page, row: number, col: number) => table(page).locator(`[data-row="${row}"][data-col="${col}"]`)

async function open(env: Record<string, string> = {}) {
  const run = await launch(sampleFiles(), env, look)
  await run.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setContentSize(1440, 900))
  await openNote(run.page, '周会纪要')
  await expect(table(run.page).locator('tbody tr')).toHaveCount(11)
  await run.page.waitForTimeout(400)
  return run
}

test('表格：点右边空白、整张表选中后点一格、⌘点格子里的双链', async () => {
  const run = await open()
  const { page } = run
  try {
    const scroller = pane(page).locator('.body').first()
    await scroller.evaluate((e) => (e.scrollTop = 260))
    const row = (await cell(page, 6, 4).boundingBox())!
    const tb = (await table(page).boundingBox())!
    const content = (await pane(page).locator('.cm-content').first().boundingBox())!
    const x = Math.max(tb.x + tb.width, content.x + content.width) + 24
    const y = row.y + row.height / 2
    // 1 点右边空白：点之前框出点的地方，点之后框整张表那一栏
    await shot(run, 'm1', [{ x: x - 14, y: y - 14, width: 28, height: 28 }])
    await page.mouse.click(x, y)
    await page.waitForTimeout(400)
    await shot(run, 'm2', [{ x: x - 14, y: y - 14, width: 28, height: 28 }])

    // 2 整张表选中（上面一段行尾按 Delete），再点一格
    await page.keyboard.press('Escape')
    await page.keyboard.press('Escape')
    await scroller.evaluate((e) => (e.scrollTop = 0))
    await pane(page).locator('.cm-line', { hasText: '按顺序补' }).click()
    await page.keyboard.press('Meta+ArrowRight')
    await page.keyboard.press('Delete')
    await scroller.evaluate((e) => (e.scrollTop = 0))
    await shot(run, 's1', [table(page)])
    await cell(page, 3, 3).click()
    await page.waitForTimeout(300)
    await shot(run, 's2', [cell(page, 3, 3)])

    // 3 单击格子里的「P31」（进格子打字），再 ⌘点它
    await page.keyboard.press('Escape')
    await page.keyboard.press('Escape')
    const p31 = cell(page, 1, 2).locator('.cm-wikilink', { hasText: 'P31' })
    await p31.click()
    await page.waitForTimeout(300)
    await shot(run, 'l0', [cell(page, 1, 2)])
    await page.keyboard.press('Escape')
    await page.keyboard.press('Escape')
    await page.keyboard.down('Meta')
    await p31.hover()
    await page.waitForTimeout(300)
    await shot(run, 'l1', [p31])
    await p31.click()
    await page.keyboard.up('Meta')
    await page.waitForTimeout(600)
    await shot(run, 'l2', [page.getByTestId('tab-on')])
  } finally {
    await run.close()
  }
})

test('AI 回答里的网址和笔记链接', async () => {
  const run = await open({ CN_AI_FAKE: '1' })
  const { page } = run
  try {
    await openAi(page)
    const chat = page.getByRole('complementary', { name: 'AI 对话' })
    const ta = chat.getByRole('textbox', { name: '问 AI' })
    await ta.fill('这个我已经看完了，下一步学什么？直接给我链接吧')
    await ta.press('Enter')
    const msg = chat.getByTestId('ai-msg').last()
    await expect(msg).toContainText('数据泄漏', { timeout: 15_000 })
    await expect(chat.getByRole('button', { name: '停下' })).toHaveCount(0, { timeout: 15_000 })
    await page.mouse.move(5, 450)
    const name = msg.locator('a.cite', { hasText: /^周会纪要$/ })
    const url = msg.locator('.md-p, li').filter({ hasText: '交叉验证' }).first()
    await shot(run, 'a1', [name, url])
    // 回答那一块单独框出来（拼图时裁这一块放大看）
    const b = (await msg.boundingBox())!
    const f = join(DIR!, `boxes-${tone}.json`)
    const all = JSON.parse(readFileSync(f, 'utf8'))
    all.a1msg = [[b.x, b.y, b.width, b.height].map((v) => Math.round(v * 2))]
    // 四个网址各框一个（拼图时编上 1 到 4）
    all.a1u = []
    for (const u of await msg.locator('li').filter({ hasText: /https?:/ }).all()) {
      const t = await u.evaluate((li) => {
        const r = document.createRange()
        const text = li.textContent ?? ''
        const at = text.indexOf('http')
        // 网址那一截的屏幕范围（修前是纯字、修后是链接，两边都量字本身）
        const walker = document.createTreeWalker(li, NodeFilter.SHOW_TEXT)
        let pos = 0
        let start: [Node, number] | null = null
        let end: [Node, number] | null = null
        const stop = text.slice(at).search(/[\s，。]|$/) + at
        for (let n = walker.nextNode(); n; n = walker.nextNode()) {
          const len = n.textContent!.length
          if (!start && at < pos + len) start = [n, at - pos]
          if (start && stop <= pos + len) {
            end = [n, stop - pos]
            break
          }
          pos += len
        }
        r.setStart(start![0], start![1])
        r.setEnd(end![0], end![1])
        const b = r.getBoundingClientRect()
        return [b.x, b.y, b.width, b.height]
      })
      all.a1u.push(t.map((v) => Math.round(v * 2)))
    }
    writeFileSync(f, JSON.stringify(all))
    // 要用户定的「链接用什么颜色」：选项 2 固定的蓝（像 Orca），只是截图时临时换上，软件里没有这一套
    if (process.env.CN_SHOT_BLUE) {
      await page.addStyleTag({ content: `:is(.am .txt, .sa .sat) :is(a.cite, a.pg) { color: ${DARK ? '#6ea8fe' : '#1f6feb'} !important; }` })
      await shot(run, 'a1blue', [name, url])
      const all2 = JSON.parse(readFileSync(f, 'utf8'))
      all2.a1bluemsg = all2.a1msg
      writeFileSync(f, JSON.stringify(all2))
    }
  } finally {
    await run.close()
  }
})
