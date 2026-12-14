/**
 * 梦游对照往下滚，顶上几行不叠在一起（task-1wlgb）：条目头（「双链 · 1/7」、标题、收下 / 丢掉）一直露着，
 * 正文里的「完整差异」那一行、并排 / 合一、对照的两列抬头、文件条滚上去时不从条目头底下透出来、不压在它上面。
 * 样本库照 x7mk6（e2e/fixtures/dream2.ts），「极光」的封面换成 1:4 的高图（对照长到要滚）。
 * 薄荷（浅）、墨夜（深）各一套，窗口 1440、1200、960 宽；三种条目：补双链（点开「完整差异」）、可视化（整页对照，有吸顶的文件条和两列抬头）、
 * 归类（点开「完整差异」，这条改的几个文件）。每条滚到顶、四分之一、一半、四分之三、底五处，量：
 * - 条目头里的三块（第一行、标题、按钮）和正文里看得见的每一块（「完整差异」那一行、差异头、两列抬头、文件条、正文每一行）两两不相交；
 * - 吸顶的文件条和两列抬头两两不相交；
 * - 条目头三块的正中点下去，点到的是条目头自己（没有别的东西画在它上面）；最后滚到底真点「收下」，收得下。
 * CN_SHOTS=<目录> 时另截交付图，CN_TAG=before|after 写进文件名（修前用开发版编好的那一份，CN_E2E_MAIN）。
 */
import { expect, type Locator, type Page, test } from '@playwright/test'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { launch, type Running } from './app'
import { AURORA, AURORA_MD, DREAM2_VAULT, prepareDream2 } from './fixtures/dream2'
import { solidPng } from './fixtures/png'

const DIR = process.env.CN_SHOTS
const TAG = process.env.CN_TAG ?? 'after'
const VAULT = { ...DREAM2_VAULT, [AURORA]: AURORA_MD, '附件/视频/极光/封面.png': solidPng(400, 1600, [220, 80, 20]) }
const SIZES = [
  [1440, 900],
  [1200, 800],
  [960, 720],
] as const
const dtab = (page: Page) => page.locator('[data-testid="dream-tab"]:not([hidden])')

type Box = { s: string; l: number; t: number; r: number; b: number }
type Probe = { head: Box[]; body: Box[]; pinned: Box[]; onTop: { s: string; ok: boolean; hit: string }[]; at: number; max: number }

/** 在一个滚的位置量一次：每块只算看得见的那一截（裁到每一层会裁的祖先里） */
const probe = (view: Locator, frac: number) =>
  view.evaluate(async (view, frac) => {
    view.scrollTop = Math.round((view.scrollHeight - view.clientHeight) * frac)
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))
    const tab = view.closest('[data-testid="dream-tab"]')!
    const seen = (e: Element, s: string): Box | null => {
      const q = e.getBoundingClientRect()
      let l = q.left, t = q.top, r = q.right, b = q.bottom
      for (let p = e.parentElement; p && p !== tab; p = p.parentElement) {
        const cs = getComputedStyle(p)
        if (cs.overflowX === 'visible' && cs.overflowY === 'visible') continue
        const c = p.getBoundingClientRect()
        l = Math.max(l, c.left), t = Math.max(t, c.top), r = Math.min(r, c.right), b = Math.min(b, c.bottom)
      }
      return r - l > 0.5 && b - t > 0.5 ? { s, l, t, r, b } : null
    }
    const all = (sel: string) => [...tab.querySelectorAll(sel)].map((e) => seen(e, `${e.tagName.toLowerCase()}.${(e.getAttribute('class') ?? '').trim().split(/\s+/).join('.')}`)).filter((x): x is Box => !!x)
    const HEAD = ['.dr-head .k', '.dr-head h1', '.dr-head .acts2']
    const head = HEAD.flatMap((s) => all(s))
    const body = all('.dr-body :is(.dfold-h, .dtools, .dt-cols, .dv-fh, .dt-files, .dlbl, .ddl, .dq, .cm-line, .cm-image, .dv-empty)')
    // 贴在顶上的那几条（文件条、两列抬头）：现在正贴着的
    const pinned = [...tab.querySelectorAll('.dr-body :is(.dv-fh, .dt-cols)')]
      .filter((e) => getComputedStyle(e).position === 'sticky')
      .map((e) => seen(e, e.className))
      .filter((x): x is Box => !!x)
    const onTop = HEAD.map((s) => {
      const e = tab.querySelector(s)!
      const q = e.getBoundingClientRect()
      const hit = document.elementFromPoint(q.left + Math.min(q.width / 2, 20), q.top + q.height / 2)
      return { s, ok: !!hit && !!hit.closest('.dr-head'), hit: hit ? `${hit.tagName}.${String(hit.getAttribute('class') ?? '')}` : 'null' }
    })
    return { head, body, pinned, onTop, at: view.scrollTop, max: view.scrollHeight - view.clientHeight }
  }, frac) as Promise<Probe>

const meet = (a: Box, b: Box) => Math.min(a.r, b.r) - Math.max(a.l, b.l) > 0.5 && Math.min(a.b, b.b) - Math.max(a.t, b.t) > 0.5
const fmt = (b: Box) => `${b.s} [${Math.round(b.l)},${Math.round(b.t)} – ${Math.round(b.r)},${Math.round(b.b)}]`

/** 五个位置都量；返回每处的说明，哪一处叠了就记一句。mustScroll：这一条的对照长到整页要滚（不然量了等于没量） */
async function checkAll(page: Page, what: string, mustScroll = false) {
  const view = dtab(page).getByTestId('dream-view')
  const bad: string[] = []
  let scrolled = 0
  for (const frac of [0, 0.25, 0.5, 0.75, 1]) {
    const p = await probe(view, frac)
    scrolled = Math.max(scrolled, p.max)
    for (const h of p.head) for (const b of p.body) if (meet(h, b)) bad.push(`${what} 滚到 ${p.at}/${p.max}：条目头 ${fmt(h)} 和正文 ${fmt(b)} 叠在一起`)
    for (let i = 0; i < p.pinned.length; i++) for (let j = i + 1; j < p.pinned.length; j++) if (meet(p.pinned[i]!, p.pinned[j]!)) bad.push(`${what} 滚到 ${p.at}/${p.max}：吸顶的 ${fmt(p.pinned[i]!)} 和 ${fmt(p.pinned[j]!)} 叠在一起`)
    for (const o of p.onTop) if (!o.ok) bad.push(`${what} 滚到 ${p.at}/${p.max}：${o.s} 上面画着 ${o.hit}`)
  }
  if (mustScroll) expect(scrolled, `${what} 能往下滚`).toBeGreaterThan(100)
  return bad
}

async function shot(run: Running, name: string) {
  if (!DIR) return
  mkdirSync(DIR, { recursive: true })
  await run.page.waitForTimeout(500)
  const b64 = await run.app.evaluate(async ({ BrowserWindow }) => (await BrowserWindow.getAllWindows()[0]!.webContents.capturePage()).toPNG().toString('base64'))
  writeFileSync(join(DIR, `${name}.png`), Buffer.from(b64, 'base64'))
}

/** 「完整差异」点开、没改的几段全展开（对照长到整页要滚） */
async function openWhole(page: Page) {
  await dtab(page).getByTestId('dream-whole').click()
  await expect(dtab(page).getByTestId('dream-whole-diff')).toBeVisible()
  const view = dtab(page).getByTestId('dream-view')
  const folds = dtab(page).locator('.cm-collapsedLines')
  for (let i = 0; i < 100; i++) {
    if (await folds.count()) {
      await folds.first().click()
      continue
    }
    if (await view.evaluate((el) => (el.scrollTop + el.clientHeight >= el.scrollHeight - 1 ? true : ((el.scrollTop += el.clientHeight), false)))) break
  }
}

for (const tone of ['light', 'dark'] as const)
  test(`梦游对照往下滚，条目头和正文不叠 · ${tone}`, async () => {
    test.setTimeout(300_000)
    const run = await launch(VAULT, { CN_AI_FAKE: '1' }, (vault) => {
      prepareDream2(vault)
      const ud = join(dirname(vault), 'user-data')
      mkdirSync(ud, { recursive: true })
      const f = join(ud, 'settings.json')
      let s: Record<string, unknown> = {}
      try {
        s = JSON.parse(readFileSync(f, 'utf8'))
      } catch {}
      writeFileSync(f, JSON.stringify({ ...s, appearance: { followSystem: false, skin: tone === 'light' ? 'mint' : 'ink' } }))
    })
    const { page, app } = run
    const bad: string[] = []
    try {
      await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setContentSize(1440, 900))
      const card = page.getByTestId('dream-card')
      await card.getByRole('button', { name: '立即梦游' }).click()
      await expect(card.getByTestId('dream-card-left')).toContainText('条待处理', { timeout: 120_000 })
      await card.getByRole('button', { name: '查看报告' }).click()
      const panel = page.getByRole('complementary', { name: '梦游报告' })
      const open = async (name: string) => {
        await panel.getByTestId('dream-item').filter({ hasText: name }).first().click()
        await expect(dtab(page).getByTestId('dream-head').locator('h1')).toBeVisible()
        await page.waitForTimeout(400)
      }
      for (const [w, h] of SIZES) {
        await app.evaluate(({ BrowserWindow }, [w, h]) => BrowserWindow.getAllWindows()[0]!.setContentSize(w, h), [w, h] as const)
        await page.waitForTimeout(500)
        // 补双链：「完整差异」点开
        await open('极光预报')
        if (!(await dtab(page).getByTestId('dream-whole-diff').count())) await openWhole(page)
        bad.push(...(await checkAll(page, `${w} 宽 · 补双链`, true)))
        if (w === 1440 || w === 960) {
          // 交付图：往下滚一截，「完整差异」那一行正好滚到条目头那里（修前从条目头底下透出来）
          await dtab(page).getByTestId('dream-view').evaluate((el) => (el.scrollTop = 150))
          await shot(run, `${TAG}-${tone}-${w}`)
        }
        // 可视化：整页对照，文件条、两列抬头吸顶
        await open('旋转矩阵')
        bad.push(...(await checkAll(page, `${w} 宽 · 可视化`)))
        // 归类：「完整差异」点开（这条改的几个文件）
        await open('极光 2')
        if (!(await dtab(page).getByTestId('dream-whole-diff').count())) await dtab(page).getByTestId('dream-whole').click()
        await expect(dtab(page).getByTestId('dream-whole-diff')).toBeVisible()
        bad.push(...(await checkAll(page, `${w} 宽 · 归类`)))
      }
      expect(bad.length, `叠了 ${bad.length} 处：\n${bad.slice(0, 12).join('\n')}`).toBe(0)
      // 照用户的路：滚到底再点条目头上的「收下」，点得到、收得下
      await open('极光预报')
      await dtab(page).getByTestId('dream-view').evaluate((el) => (el.scrollTop = el.scrollHeight))
      await dtab(page).getByTestId('dream-head').getByRole('button', { name: '收下', exact: true }).click()
      await expect(dtab(page).getByTestId('dream-head').getByTestId('dream-state')).toContainText('已收下', { timeout: 30_000 })
    } finally {
      await run.close()
    }
  })
