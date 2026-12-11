// 往笔记里插东西的所有入口 × 光标位置（task-b9xuk，用户：「我发现光标会出现在这里，将这个问题泛化到任何插入场景 查清楚哪里有问题」）。
// 样本照用户真实的视频笔记（e2e/insert-matrix.ts）：视频卡、三张时刻卡、AI 回答块、图、表格，中间夹着自己写的字。
// 每个入口一条测试，四种光标位置（AI 回答块里、表格格子里、两张卡之间的块缝、文末）各插一次，插完查六项（checkInsert）；
// 一格挂了不停，四格都跑完再报。视频站是本机假的（fixtures/fake-video.ts），AI 是假的（CN_AI_FAKE）。
import { expect, test, type Page } from '@playwright/test'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import type { Server } from 'node:http'
import { dirname, join } from 'node:path'
import { launch, openAi, openNote, pane, rail, type Running } from './app'
import { openWeb, pressInPage, selectPara } from './clip-web'
import { d2l, type D2l, P1 } from './fixtures/d2l-pandas'
import { solidPng } from './fixtures/png'
import { FAKE_VIDEO_ID, startFakeVideoSite } from './fixtures/fake-video'
import { type Cell, cellLine, checkInsert, mainContent, momentBlock, snap, noteOf, placeCursor, pointOf, type Pos, POSITIONS, record, sampleVault, titleOf } from './insert-matrix'
import { pairWith } from './pair-web'

let server: Server
let base: string
test.beforeAll(async () => {
  ;({ server, base } = await startFakeVideoSite())
})
test.afterAll(() => server.close())

const JPG = readFileSync(join(__dirname, 'fixtures/mc-frame.jpg'))
const env = () => ({ CN_AI_FAKE: '1', CN_AI_FAKE_DELAY_MS: '150', CN_AI_FAKE_ASK_MS: '600', CN_VIDEO_TEST_ORIGIN: base })
const web = (page: Page) => page.getByRole('complementary', { name: '网页' })
const strip = (page: Page) => web(page).getByRole('region', { name: '视频条' })
const watch = () => `${base}/watch?v=${FAKE_VIDEO_ID}`

function guest(page: Page, code: string): Promise<unknown> {
  return page.evaluate((c) => (document.querySelector('.right.web webview.on') as unknown as { executeJavaScript(c: string): Promise<unknown> }).executeJavaScript(c), code)
}

async function openVideo(page: Page) {
  if (await strip(page).isVisible()) return
  if (!(await web(page).isVisible())) await rail(page).getByRole('button', { name: '网页', exact: true }).click()
  const addr = web(page).getByRole('textbox', { name: '网址' })
  await addr.fill(watch())
  await addr.press('Enter')
  await expect(strip(page)).toBeVisible({ timeout: 15_000 })
  await expect(strip(page).getByRole('button', { name: '字幕', exact: true })).toContainText('英→中', { timeout: 15_000 })
}

async function seek(page: Page, sec: number) {
  await guest(page, `(() => { const v = document.querySelector('video'); v.currentTime = ${sec}; v.pause(); return true })()`)
  await expect.poll(async () => Math.round(Number(await guest(page, 'document.querySelector("video").currentTime')))).toBe(sec)
}

/** 一个入口跑四种光标位置；每格先开那一篇、放光标（真点），go 做插入，checkInsert 查；四格都跑完，有挂的一起报 */
async function matrix(
  entry: string,
  o: {
    video?: boolean
    /** 这篇和这个网站配对（剪藏、问） */
    pair?: () => string
    sig: string | RegExp
    /** 插在光标处（第 3 项适用）；拖进来的插在松手的地方，不看光标 */
    cursor?: boolean
    /** 这个入口不动光标（记下这一刻按时间排）：第 3 项只看光标不在缝里 */
    keep?: boolean
    /** 第 7 项（插在光标那一块后面）适用；时刻按时间排（第 4 项）、旁支挂在问的那块下面，不看这一项 */
    at?: boolean
    positions?: readonly Pos[]
    setup?: (run: Running) => Promise<void>
    go: (run: Running, pos: Pos) => Promise<void>
  },
) {
  test.setTimeout(300_000)
  // CN_MATRIX_SKIN=sky / petrol：截图用的浅色、深色主题
  const skin = process.env.CN_MATRIX_SKIN
  const run = await launch(sampleVault(base, JPG), env(), (v) => {
    if (!skin) return
    mkdirSync(join(dirname(v), 'user-data'), { recursive: true })
    writeFileSync(join(dirname(v), 'user-data', 'settings.json'), JSON.stringify({ appearance: { followSystem: false, skin } }))
  })
  const cells: Cell[] = []
  try {
    await run.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setContentSize(1440, 900))
    await o.setup?.(run)
    for (const pos of o.positions ?? POSITIONS) {
      await openNote(run.page, titleOf(pos))
      if (o.video) await pairWith(run, noteOf(pos), watch())
      if (o.pair) await pairWith(run, noteOf(pos), o.pair())
      const before = await placeCursor(run.page, pos)
      try {
        await o.go(run, pos)
        cells.push(await checkInsert(run, { entry, pos, path: noteOf(pos), before, sig: o.sig, base, title: titleOf(pos), cursor: o.cursor !== false, at: o.at !== false, keep: o.keep === true }))
      } catch (e) {
        const msg = String((e as Error).message ?? e).split('\n')[0]!
        const na = /^不适用：/.test(msg) ? msg.replace(/^不适用：/, '') : undefined
        const c: Cell = na ? { entry, pos, ok: true, na, checks: { 1: null, 2: null, 3: null, 4: null, 5: null, 6: null, 7: null }, caret: '—', landed: '—' } : { entry, pos, ok: false, checks: { 1: null, 2: null, 3: null, 4: null, 5: `插的时候出错：${msg}`, 6: null, 7: null }, caret: '—', landed: '没插进去' }
        record(c)
        cells.push(c)
        await run.page.keyboard.press('Escape').catch(() => {})
      }
    }
  } finally {
    await run.close()
  }
  const bad = cells.filter((c) => !c.ok).map(cellLine)
  console.log(cells.map(cellLine).join('\n'))
  expect(bad, bad.join('\n')).toEqual([])
}

// ---------------------------------------------------------------- 视频那一处

test('记下这一刻（视频条按钮）', async () => {
  await matrix('记下这一刻', {
    video: true,
    at: false,
    keep: true,
    sig: `<!-- moment video=youtube:${FAKE_VIDEO_ID} t=12 -->`,
    go: async ({ page }) => {
      await openVideo(page)
      await seek(page, 12)
      await strip(page).getByRole('button', { name: '记下这一刻' }).click()
      await expect(page.locator('.vtoast')).toContainText('00:12', { timeout: 15_000 })
    },
  })
})

test('框一块问记进笔记（⌥D）', async () => {
  await matrix('框一块问', {
    video: true,
    sig: '这块网格怎么变',
    go: async ({ page }) => {
      await openVideo(page)
      await seek(page, 12)
      await page.keyboard.press('Alt+KeyD')
      await expect.poll(() => guest(page, `!!document.getElementById('cn-video-host').shadowRoot.querySelector('.box')`)).toBe(true)
      const wv = (await web(page).locator('webview.on').boundingBox())!
      await page.mouse.move(wv.x + 40, wv.y + 30)
      await page.mouse.down()
      await page.mouse.move(wv.x + 200, wv.y + 120, { steps: 6 })
      await page.mouse.up()
      const ask = web(page).getByRole('dialog', { name: '问 AI' })
      await expect(ask).toBeVisible()
      const input = ask.getByRole('textbox', { name: '想问什么' })
      await input.fill('这块网格怎么变')
      await input.press('Enter')
      await expect(ask.getByRole('button', { name: /已记进/ }).or(ask.getByText(/已记进/)).first()).toBeVisible({ timeout: 30_000 })
      await page.keyboard.press('Escape')
      await page.keyboard.press('Escape')
    },
  })
})

// ---------------------------------------------------------------- AI

const chat = (page: Page) => page.getByRole('complementary', { name: 'AI 对话' })

test('AI 回答插进文档（回答下面那排按钮）', async () => {
  await matrix('AI 回答插进文档', {
    sig: '下周要把论文计划',
    go: async ({ page }) => {
      await openAi(page)
      const box = chat(page).getByRole('textbox', { name: '问 AI' })
      await box.fill('把这周总结成三句话')
      await box.press('Enter')
      await expect(chat(page).getByRole('button', { name: '发送' })).toBeVisible({ timeout: 30_000 })
      const last = chat(page).getByTestId('ai-msg').last()
      await expect(last.locator('.txt')).toContainText('下周要把论文计划')
      await last.hover()
      await last.getByTestId('ai-ans-acts').getByRole('button', { name: '插进文档' }).click()
      await expect(page.getByText(/已插入《/).first()).toBeVisible()
    },
  })
})

test('AI 动手插一段（AI 对话里说「在光标处插入」，doc_insert）', async () => {
  await matrix('AI 动手插一段', {
    sig: 'AI 动手插的一段',
    go: async ({ page }) => {
      await openAi(page)
      const box = chat(page).getByRole('textbox', { name: '问 AI' })
      await box.fill('在光标处插入「AI 动手插的一段」')
      await box.press('Enter')
      await expect(chat(page).getByTestId('ai-msg').last().locator('.txt')).toHaveText('插好了。', { timeout: 30_000 })
    },
  })
})

test('旁支记进笔记（AI 回答块里选一句「问这句」）', async () => {
  await matrix('旁支记进笔记', {
    sig: '> [!side]',
    cursor: false,
    at: false,
    positions: ['块里'],
    go: async ({ page }) => {
      // 真拖选 AI 回答块里的一句，小框「询问 AI」，旁支里问一句，回答写进这篇
      const ed = mainContent(page)
      const line = ed.getByText('矩阵的两列就是 i-hat 和 j-hat 变换以后落到的地方。')
      await line.scrollIntoViewIfNeeded()
      const b = (await line.boundingBox())!
      await page.mouse.move(b.x + 2, b.y + b.height / 2)
      await page.mouse.down()
      await page.mouse.move(b.x + b.width - 2, b.y + b.height / 2, { steps: 8 })
      await page.mouse.up()
      const bar = page.getByRole('toolbar', { name: '选中内容' })
      await expect(bar).toBeVisible()
      await bar.getByRole('button', { name: '询问 AI' }).click()
      await expect.poll(() => page.evaluate(() => !!document.activeElement?.closest('.side-inl[role="region"]') && /^(TEXTAREA|INPUT)$/.test(document.activeElement!.tagName))).toBe(true)
      await page.keyboard.insertText('落到哪是什么意思')
      await page.keyboard.press('Enter')
      await expect(pane(page).getByRole('region', { name: '旁支' }).getByTestId('side-msg').last()).toContainText('旁支的回答', { timeout: 15_000 })
      await page.keyboard.press('Escape')
    },
  })
})

test('「/」AI 写一段', async () => {
  await matrix('斜杠 AI 写一段', {
    sig: /\[!ai\] AI 写的/,
    go: async ({ page }) => {
      await openSlashMenu(page)
      await page.keyboard.type('AI 写一段')
      await page.keyboard.press('Enter')
      // 等问的小框出来、光标进了它的输入框再打字（用户看见框才打）。小框下一帧才画出来，回车后马上打的第一个字
      // 落进正文（「接」留在文末，AI 写的那块插在它前面，光标停在「接」前面），机器忙时 12 遍挂 3 遍
      await expect(page.getByRole('textbox', { name: '让 AI 写什么' })).toBeFocused()
      await page.keyboard.type('接着写一句')
      await page.keyboard.press('Enter')
      // 等它写完（字边收边写，写完「停下 esc」那一颗收起）再查：写到一半时光标在正在长的那一段里
      await expect.poll(async () => (await snap(page)).text.includes('[!ai] AI 写的'), { timeout: 30_000 }).toBe(true)
      await expect(pane(page).getByTestId('ai-spot-bar').getByRole('button', { name: '停下 esc' })).toHaveCount(0, { timeout: 30_000 })
    },
  })
})

// ---------------------------------------------------------------- 剪藏

let site: D2l
test.describe('剪藏', () => {
  test.beforeAll(async () => {
    site = await d2l()
  })
  test.afterAll(() => site.close())

  test('剪藏一段（网页里选一段 ⌘S）', async () => {
    await matrix('剪藏一段', {
      pair: () => site.base,
      sig: P1.slice(0, 16),
      go: async (run) => {
        const { page } = run
        await openWeb(page, site.pandas)
        await selectPara(page, 'p1')
        await pressInPage(run, 'S', ['meta'])
        await expect(page.getByTestId('toast')).toContainText('剪藏到', { timeout: 15_000 })
      },
    })
  })
})

// ---------------------------------------------------------------- 图

const PNG = solidPng(64, 40, [40, 120, 200]).toString('base64')
const NEW_IMG = /!\[[^\]]*\]\((?!附件\/(图|视频)\/)[^)]*\.(png|jpg)\)/

test('粘贴截图（⌘V 一张图）', async () => {
  await matrix('粘贴截图', {
    sig: NEW_IMG,
    go: async ({ page }) => {
      // 剪贴板里只有一张图：发一个带图的粘贴事件给有焦点的那一处（和按 ⌘V 一样走编辑器的 paste）
      await page.evaluate((b64) => {
        const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))
        const dt = new DataTransfer()
        dt.items.add(new File([bytes], '截图.png', { type: 'image/png' }))
        const el = document.activeElement as HTMLElement
        el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }))
      }, PNG)
    },
  })
})

test('拖图片文件进来（访达里的图）', async () => {
  await matrix('拖图片进来', {
    sig: NEW_IMG,
    cursor: false,
    go: async ({ page }, pos) => {
      const at = await pointOf(page, pos)
      await page.evaluate(
        ([b64, x, y]) => {
          const bytes = Uint8Array.from(atob(b64 as string), (c) => c.charCodeAt(0))
          const dt = new DataTransfer()
          dt.items.add(new File([bytes], '拖进来的图.png', { type: 'image/png' }))
          const el = document.elementFromPoint(x as number, y as number)!
          for (const type of ['dragenter', 'dragover', 'drop'])
            el.dispatchEvent(new DragEvent(type, { dataTransfer: dt, clientX: x as number, clientY: y as number, bubbles: true, cancelable: true }))
        },
        [PNG, at.x, at.y],
      )
    },
  })
})

// ---------------------------------------------------------------- 「/」和「+」插块

/** 打「/」开菜单；这里不出菜单（AI 回答块里、表格格子里）记成不适用 */
async function openSlashMenu(page: Page) {
  await page.keyboard.type('/')
  const shown = await expect(page.locator('.slash-menu')).toBeVisible({ timeout: 3000 }).then(() => true, () => false)
  if (!shown) throw new Error('不适用：这里打「/」不出菜单，插不了')
}

async function slash(page: Page, name: string) {
  await openSlashMenu(page)
  await page.keyboard.type(name)
  await page.keyboard.press('Enter')
}

test('「/」插表格', async () => {
  await matrix('斜杠插表格', { sig: /\| 列 1 \|/, go: ({ page }) => slash(page, '表格') })
})

test('「/」插数据库', async () => {
  await matrix('斜杠插数据库', { sig: /```base/, go: ({ page }) => slash(page, '数据库') })
})

test('「/」插白板卡（新建白板）', async () => {
  await matrix('斜杠插白板卡', {
    sig: /\[\[未命名白板[^\]]*\]\]/,
    go: async ({ page }) => {
      await slash(page, '白板链接')
      await expect(page.locator('.slash-menu')).toBeVisible()
      await page.keyboard.press('Enter')
    },
  })
})

test('左边「+」插表格', async () => {
  await matrix('加号插表格', {
    sig: /\| 列 1 \|/,
    go: async ({ page }, pos) => {
      // 指着那一块（AI 回答块、表格、00:09 那张卡、最后一段），点左边的「+」，选表格
      const ed = mainContent(page)
      const target =
        pos === '块里'
          ? ed.getByText('任何一个向量都能写成')
          : pos === '格子里'
            ? ed.locator('.cm-table').first()
            : pos === '块缝'
              ? ed.locator('.cm-vwrap').filter({ hasText: '▶ 00:09' }).first()
              : ed.getByText('最后一句：下次看 3D 的情况。')
      await target.scrollIntoViewIfNeeded()
      await target.hover()
      const add = page.locator('.blk-bar:not([hidden]) .blk-add')
      await expect(add).toBeVisible()
      await add.click()
      await expect(page.locator('.slash-menu')).toBeVisible()
      await page.keyboard.type('表格')
      await page.keyboard.press('Enter')
    },
  })
})

test('卡片插进两张卡中间后马上打字：字落在这张卡下面新起的一段，不在缝里、不劈开卡', async () => {
  const run = await launch(sampleVault(base, JPG), env())
  const { page, vault } = run
  try {
    await openNote(page, titleOf('块缝'))
    await placeCursor(page, '块缝')
    // 贴一张图（00:09 和 00:15 两张时刻卡中间）：图插进来、被选中，不补空段落
    await page.evaluate((b64) => {
      const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))
      const dt = new DataTransfer()
      dt.items.add(new File([bytes], '截图.png', { type: 'image/png' }))
      ;(document.activeElement as HTMLElement).dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }))
    }, PNG)
    await expect.poll(async () => NEW_IMG.test((await snap(page)).text)).toBe(true)
    await page.waitForTimeout(300)
    await page.keyboard.type('图下面的字')
    await expect.poll(() => readFileSync(join(vault, noteOf('块缝')), 'utf8'), { timeout: 10_000 }).toContain('图下面的字')
    const md = readFileSync(join(vault, noteOf('块缝')), 'utf8')
    const img = NEW_IMG.exec(md)![0]
    // 00:09 那张卡、一道缝、图、一道缝、打的字、一道缝、00:15 那张卡
    expect(md).toContain(`${momentBlock(base, 9)}\n\n${img}\n\n图下面的字\n\n${momentBlock(base, 15)}`)
  } finally {
    await run.close()
  }
})
