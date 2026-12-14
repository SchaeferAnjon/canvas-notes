/**
 * 梦游预览和失效链接：交付页第二版用的图（2026-11-27 用户「要定的事给对比」「设计页格式」）。
 * - 要定的四件，每件用同一个例子截出各个选项的结果（选项 2 是在无头窗口里改 DOM 摆出来的样子，不改产品代码）：
 *   1 链到一节时底条框多大；2 文档里左键点链接；3 预览框带不带「新标签打开」「拷贝」；4 浮窗在链接上面还是下面。
 * - GIF 的一帧帧：左键点链接（改前、改后各跑一遍，CN_SHOTS_TAG=修前|修后）、失效链接那一组（只有改后）。
 * CN_SHOTS_DIR=<放图的文件夹>；没给不跑。窗口不上屏（CN_E2E=1），假 AI（CN_AI_FAKE=1），自造样本库（同 dream-fix-shots.spec.ts）。
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, type Locator, type Page, test } from '@playwright/test'
import { launch, leftView, openNote, pane, type Running } from './app'
import { AURORA, AURORA_MD, DREAM2_VAULT, prepareDream2 } from './fixtures/dream2'

const DIR = process.env.CN_SHOTS_DIR
const TAG = process.env.CN_SHOTS_TAG ?? '修后'
const NOTE_NAME = 'YitingWei_2026_C72_BST-GATNet_driver_stress_EMBC 笔记'
const ANCHOR = `[[${NOTE_NAME}#第 3 页 · 每一步的数据形状|数据形状]]`
const BROKEN_MD = ['# 冰岛地理', '', '![[Geography of Iceland]]', '', '看 [[没写的那篇|别名]]，再看 [[也没有#某一段]] 和 [[还是没有^b8]]。', '', `韩文名字：[[${'없는 노트'.normalize('NFD')}]]`, '', '库里有的：[[极光预报]]。', ''].join('\n')
const VAULT = {
  ...DREAM2_VAULT,
  [AURORA]: AURORA_MD + `\n相关：${ANCHOR}\n`,
  '写作/读书计划.md': `# 读书计划\n\n先读 ${ANCHOR}，再动手做实验。\n\n第二段：数据先按被试分好。\n`,
  '课程/冰岛地理.md': BROKEN_MD,
}

test.skip(!DIR, '没给 CN_SHOTS_DIR')
test.setTimeout(240_000)

/** 交付页画框用：这几样东西在窗口里的位置（CSS 像素） */
async function rects(page: Page, marks: Record<string, string>) {
  return page.evaluate((m) => {
    const out: Record<string, number[]> = {}
    for (const [k, sel] of Object.entries(m)) {
      const els = [...document.querySelectorAll(sel)].filter((e) => e.getClientRects().length)
      if (!els.length) continue
      const rs = els.map((e) => e.getBoundingClientRect())
      const x = Math.min(...rs.map((r) => r.left))
      const y = Math.min(...rs.map((r) => r.top))
      out[k] = [x, y, Math.max(...rs.map((r) => r.right)) - x, Math.max(...rs.map((r) => r.bottom)) - y].map(Math.round)
    }
    return out
  }, marks)
}

const MARKS = {
  peek: '.pk',
  bar: '.pk-hitbar',
  head: '.pk-head',
  card: '[role="dialog"][aria-label="引用"]',
  link: '[data-testid="dream-tab"]:not([hidden]) .cm-merge-b .cm-wikilink[data-target^="YitingWei"], .pane:not([hidden]) .cm-wikilink[data-target^="YitingWei"]',
  acts: '[data-testid="dream-tab"]:not([hidden]) [data-testid="dream-head"] .acts',
  broken: '[data-testid="dream-detail"]',
  brokenView: '[data-testid="dream-broken"]',
}

/** 左上角的标签（修前、修后、选项 1……）和一只假鼠标（无头窗口截图里没有光标；按住 ⌘ 时旁边写「⌘」，按下时一圈） */
async function decorate(page: Page, tag: string) {
  await page.evaluate((tag) => {
    document.getElementById('cn-shot-tag')?.remove()
    const el = document.createElement('div')
    el.id = 'cn-shot-tag'
    el.textContent = tag
    const color = tag === '修前' ? '#c2410c' : tag === '修后' ? '#15803d' : '#1d4ed8'
    el.style.cssText = `position:fixed;left:84px;top:8px;z-index:99999;padding:4px 14px;border-radius:8px;font:600 20px/28px -apple-system,sans-serif;color:#fff;background:${color};box-shadow:0 2px 8px rgba(0,0,0,.25);pointer-events:none`
    document.body.appendChild(el)
    if (document.getElementById('cn-cursor')) return
    const c = document.createElement('div')
    c.id = 'cn-cursor'
    c.style.cssText = 'position:fixed;left:-60px;top:-60px;z-index:100000;pointer-events:none'
    c.innerHTML =
      '<svg width="22" height="26" viewBox="0 0 22 26"><path d="M2 2 L2 21 L7 16.5 L10.5 24 L13.5 22.6 L10 15.4 L17 15.4 Z" fill="#111" stroke="#fff" stroke-width="1.6" stroke-linejoin="round"/></svg>' +
      '<span id="cn-cursor-k" style="display:none;position:absolute;left:20px;top:18px;padding:1px 6px;border-radius:5px;background:#111;color:#fff;font:600 13px/18px -apple-system,sans-serif">⌘</span>' +
      '<span id="cn-cursor-ring" style="display:none;position:absolute;left:-12px;top:-12px;width:26px;height:26px;border-radius:50%;border:3px solid #2563eb"></span>'
    document.body.appendChild(c)
    window.addEventListener('pointermove', (e) => ((c.style.left = e.clientX + 'px'), (c.style.top = e.clientY + 'px')), true)
    const k = () => document.getElementById('cn-cursor-k')!
    window.addEventListener('keydown', (e) => e.key === 'Meta' && (k().style.display = 'block'), true)
    window.addEventListener('keyup', (e) => e.key === 'Meta' && (k().style.display = 'none'), true)
    window.addEventListener(
      'pointerdown',
      () => {
        const r = document.getElementById('cn-cursor-ring')!
        r.style.display = 'block'
        setTimeout(() => (r.style.display = 'none'), 260)
      },
      true,
    )
  }, tag)
}

async function snap(page: Page, name: string, cursor = false) {
  await page.evaluate((on) => {
    const c = document.getElementById('cn-cursor')
    if (c) c.style.visibility = on ? 'visible' : 'hidden'
  }, cursor)
  writeFileSync(join(DIR!, `${name}.json`), JSON.stringify(await rects(page, MARKS)))
  await page.screenshot({ path: join(DIR!, `${name}.png`) })
}

/** GIF 的一帧：截图 + 这一帧停多久（毫秒），按顺序记进 <name>.frames.json */
function frames(name: string) {
  const list: { file: string; ms: number }[] = []
  let i = 0
  return {
    async add(page: Page, ms: number) {
      const file = `${name}-${String(i++).padStart(2, '0')}.png`
      await page.screenshot({ path: join(DIR!, file) })
      list.push({ file, ms })
    },
    save() {
      writeFileSync(join(DIR!, `${name}.frames.json`), JSON.stringify(list))
    },
  }
}

async function dreamed(): Promise<{ run: Running; page: Page; panel: Locator; dtab: Locator }> {
  mkdirSync(DIR!, { recursive: true })
  const run = await launch(VAULT, { CN_AI_FAKE: '1' }, prepareDream2)
  const { page } = run
  const card = page.getByTestId('dream-card')
  await card.getByRole('button', { name: '立即梦游' }).click()
  await expect(card.getByTestId('dream-card-left')).toContainText('条待处理', { timeout: 60_000 })
  await card.getByRole('button', { name: '查看报告' }).click()
  const panel = page.getByRole('complementary', { name: '梦游报告' })
  const dtab = page.locator('[data-testid="dream-tab"]:not([hidden])')
  return { run, page, panel, dtab }
}

async function openAurora(page: Page, panel: Locator, dtab: Locator) {
  await panel.getByTestId('dream-item').filter({ hasText: '↔ [[极光预报]]' }).click()
  const link = dtab.locator('.cm-merge-b .cm-wikilink', { hasText: '数据形状' })
  await expect(link).toBeVisible({ timeout: 10_000 })
  await page.waitForTimeout(1200)
  return link
}

async function blank(page: Page) {
  const b = (await pane(page).boundingBox())!
  await page.mouse.click(b.x + 12, b.y + b.height - 12)
}

test('GIF：梦游对照里按住 ⌘ 悬停、再左键点同一个链接', async () => {
  const { run, page, panel, dtab } = await dreamed()
  try {
    const link = await openAurora(page, panel, dtab)
    await decorate(page, TAG)
    const f = frames('gif-click')
    const r = (await link.boundingBox())!
    const at = { x: r.x + r.width / 2, y: r.y + r.height / 2 }
    await page.mouse.move(at.x - 260, at.y + 160)
    await f.add(page, 900)
    for (const k of [0.35, 0.7, 1]) {
      await page.mouse.move(at.x - 260 * (1 - k), at.y + 160 * (1 - k))
      await f.add(page, 140)
    }
    // 按住 ⌘：弹出浮窗，底条框着那一段
    await page.keyboard.down('Meta')
    await expect(page.locator('.pk').first()).toBeVisible()
    await page.waitForTimeout(600)
    await f.add(page, 2200)
    await page.keyboard.up('Meta')
    await page.mouse.click(at.x - 260, at.y + 160)
    await page.waitForTimeout(400)
    await f.add(page, 700)
    // 左键点同一个链接
    await page.mouse.move(at.x, at.y)
    await f.add(page, 400)
    await page.mouse.down()
    await f.add(page, 120)
    await page.mouse.up()
    await page.waitForTimeout(900)
    await f.add(page, 2600)
    // 再点一下收起
    await page.mouse.click(at.x, at.y)
    await page.waitForTimeout(500)
    await f.add(page, 1200)
    f.save()
  } finally {
    await run.close()
  }
})

test('GIF：失效链接那一组', async () => {
  test.skip(TAG !== '修后', '改前没有这一组')
  const { run, page, panel, dtab } = await dreamed()
  try {
    await decorate(page, TAG)
    const f = frames('gif-broken')
    const item = panel.getByTestId('dream-item').filter({ hasText: 'Geography of Iceland' })
    await item.scrollIntoViewIfNeeded()
    const r = (await item.boundingBox())!
    await page.mouse.move(r.x + 300, r.y - 120)
    await f.add(page, 900)
    await page.mouse.move(r.x + 80, r.y + 16, { steps: 4 })
    await f.add(page, 400)
    await item.click()
    await expect(dtab.getByTestId('dream-broken')).toBeVisible()
    await page.waitForTimeout(700)
    await f.add(page, 2600)
    // 中间那篇里点一个库里没有的链接
    const miss = dtab.getByTestId('dream-broken').locator('.cm-wikilink[data-target="没写的那篇"]').first()
    const m = (await miss.boundingBox())!
    await page.mouse.move(m.x + m.width / 2, m.y + m.height / 2, { steps: 4 })
    await f.add(page, 400)
    await miss.click()
    await page.waitForTimeout(700)
    await f.add(page, 2400)
    await page.keyboard.press('Escape')
    // 知道了
    const ok = dtab.getByTestId('dream-head').getByRole('button', { name: '好' })
    const o = (await ok.boundingBox())!
    await page.mouse.move(o.x + o.width / 2, o.y + o.height / 2, { steps: 4 })
    await f.add(page, 400)
    await ok.click()
    await page.waitForTimeout(900)
    await f.add(page, 2000)
    f.save()
  } finally {
    await run.close()
  }
})

test('要定的四件：同一个例子的各个选项', async () => {
  test.skip(TAG !== '修后', '只在改后这一版上拍')
  const { run, page, panel, dtab } = await dreamed()
  try {
    const link = await openAurora(page, panel, dtab)

    // ---- 1. 链到一节时底条框多大：选项 1 标题加下面第一段（现在），选项 2 整节（到下一个标题前）
    await link.hover()
    await page.keyboard.down('Meta')
    await expect(page.locator('.pk .pk-hitbar')).toBeVisible()
    await page.waitForTimeout(800)
    await page.keyboard.up('Meta')
    await page.mouse.move(5, 5)
    // 用户 11-27 选了选项 2（框整节），改好以后真软件里的样子
    await decorate(page, '修后')
    await snap(page, 'd1-done')
    await decorate(page, '选项 1')
    await snap(page, 'd1-1')
    await page.evaluate(() => {
      const pk = document.querySelector('.pk')!
      const bar = pk.querySelector<HTMLElement>('.pk-hitbar')!
      const ed = bar.parentElement!
      const lines = [...pk.querySelectorAll<HTMLElement>('.cm-content > *')]
      const first = pk.querySelector<HTMLElement>('.cm-line.pk-hit')!
      const i = lines.indexOf(first)
      let j = i + 1
      while (j < lines.length && !lines[j]!.classList.contains('cm-h2')) j++
      // 下一个标题前那一行（跳过标题上面压矮的空行）
      let k = j - 1
      while (k > i && lines[k]!.classList.contains('cm-gap')) k--
      const top = first.getBoundingClientRect().top - ed.getBoundingClientRect().top
      const bottom = lines[k]!.getBoundingClientRect().bottom - ed.getBoundingClientRect().top
      bar.style.top = `${top}px`
      bar.style.height = `${bottom - top}px`
    })
    await decorate(page, '选项 2')
    await snap(page, 'd1-2')
    await blank(page)

    // ---- 3. 预览框带不带那几颗按钮：选项 1 只有「打开」（现在），选项 2 加回「新标签打开」「拷贝」
    await link.click()
    await expect(page.locator('.pk .pk-open')).toBeVisible()
    await page.waitForTimeout(800)
    await page.mouse.move(5, 5)
    await decorate(page, '选项 1')
    await snap(page, 'd3-1')
    // ---- 4. 浮窗在上还是在下：选项 1 翻到上面（现在，盖住「不要 · 收下」），选项 2 下面放得下 240 就放下面、压矮
    await snap(page, 'd4-1')
    await page.evaluate(() => {
      const head = document.querySelector('.pk .pk-head')!
      const open = head.querySelector<HTMLElement>('.pk-open')!
      for (const [label, key] of [
        ['新标签打开', '⇧⌘点'],
        ['拷贝', ''],
      ]) {
        const b = open.cloneNode(true) as HTMLElement
        b.style.marginLeft = '0'
        b.textContent = label + ' '
        if (key) {
          const k = document.createElement('span')
          k.className = 'k'
          k.textContent = key
          b.appendChild(k)
        }
        head.appendChild(b)
      }
    })
    await decorate(page, '选项 2')
    await snap(page, 'd3-2')
    await page.evaluate(() => [...document.querySelectorAll('.pk .pk-head .pk-open')].slice(1).forEach((b) => b.remove()))
    await page.evaluate(() => {
      const pk = document.querySelector<HTMLElement>('.pk')!
      const l = [...document.querySelectorAll('[data-testid="dream-tab"]:not([hidden]) .cm-merge-b .cm-wikilink')].find((e) => e.textContent?.includes('数据形状'))!
      const r = l.getBoundingClientRect()
      const top = r.bottom + 6
      pk.style.bottom = ''
      pk.style.top = `${top}px`
      pk.style.maxHeight = `${innerHeight - top - 8}px`
    })
    await page.waitForTimeout(300)
    await decorate(page, '选项 2')
    await snap(page, 'd4-2')
    await blank(page)

    // ---- 2. 文档里左键点链接：选项 1 放光标（现在），选项 2 弹预览（同 ⌘ 悬停那个浮窗）
    await leftView(page, '最近')
    await openNote(page, '读书计划')
    const doc = pane(page).locator('.cm-wikilink', { hasText: '数据形状' })
    await expect(doc).toBeVisible()
    await decorate(page, '选项 1')
    const d = (await doc.boundingBox())!
    await page.mouse.click(d.x + d.width / 2, d.y + d.height / 2)
    await page.waitForTimeout(600)
    await snap(page, 'd2-1', true)
    await page.keyboard.press('ArrowDown')
    await page.keyboard.press('ArrowDown')
    await page.waitForTimeout(300)
    const d2 = (await pane(page).locator('.cm-wikilink', { hasText: '数据形状' }).boundingBox())!
    await page.mouse.move(d2.x + d2.width / 2, d2.y + d2.height / 2)
    await page.keyboard.down('Meta')
    await expect(page.locator('.pk').first()).toBeVisible()
    await page.waitForTimeout(800)
    await page.keyboard.up('Meta')
    await decorate(page, '选项 2')
    await snap(page, 'd2-2', true)
  } finally {
    await run.close()
  }
})
