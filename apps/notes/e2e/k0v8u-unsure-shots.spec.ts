/**
 * 待定列不完的去处（用户 11-27 晚追问「剩下那些没把握的应该怎么办」）：同一晚并排几种去处给他定，只截图不改代码。
 * dream205 样本库假 AI 梦游一次，再把真 AI 那一晚的 17 条待定（scratchpad/real3.log）写进报告文件；界面风格 A、薄荷、1440×900、左栏默认宽。
 * 去处 1 是现在的代码（每篇 1 条、一晚 5 条，其余只进统计）；去处 2、3 还没做，往页面里塞 DOM 截出来（示意）。
 * 只在 CN_SHOTS=<目录> 时跑，图存到那个目录。
 */
import { expect, type Page, test } from '@playwright/test'
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { DreamItem, DreamReport } from '../src/shared/api'
import { launch, type Running } from './app'
import { BAGUETTE, BCN_CLIP, DAY23, DAY25, DREAM205_LAST, dream205Settings, MEET24, PLAN, prepareDream205, RECIPE, REVIEW } from './fixtures/dream205'

const OUT = process.env.CN_SHOTS ?? ''
const LIST = '项目/热岛论文/数据清单.md'
const RS = '阅读/遥感入门 笔记.md'
const CLIM = '阅读/气候学讲义 笔记.md'
const SCV = '阅读/空间交叉验证 笔记.md'
const D22 = '日记/2026-11-22.md'
const D19 = '日记/2026-11-19.md'
const OVEN = '生活/烘焙/烤箱温度.md'
const STATIONS = '项目/热岛论文/站点列表.md'
const D26 = '日记/2026-11-26.md'

/** 真 AI 那一晚的 17 条待定（原句、AI 一句照 real3.log；链到哪、把握是照原句配的） */
const U: [string, number, string, string, string, string, string?][] = [
  [PLAN, 4, '先读完城市热岛综述再定用卫星还是站点。', REVIEW, '综述的读书笔记', '卫星看到的是地表温度，不等于两米高的气温。'],
  [DAY23, 3, '读城市热岛综述读到地表温度那一章，才知道卫星看到的不是气温。', REVIEW, '就是这篇笔记', '卫星看到的是地表温度，不等于两米高的气温。', '§4 地表温度和气温'],
  [REVIEW, 9, '卫星看到的是地表温度，不等于两米高的气温。', RS, '讲卫星怎么反演地表温度', '卫星的热红外波段能反演地表温度。'],
  [LIST, 3, '卫星地表温度', REVIEW, '这一节专讲它', '卫星看到的是地表温度，不等于两米高的气温。', '§4 地表温度和气温'],
  [RS, 3, '卫星的热红外波段能反演地表温度。', REVIEW, '这一节讲地表温度', '卫星看到的是地表温度，不等于两米高的气温。', '§4 地表温度和气温'],
  [CLIM, 3, '气温指离地两米高的空气温度。', REVIEW, '这一节讲气温和地表温度的区别', '卫星看到的是地表温度，不等于两米高的气温。', '§4 地表温度和气温'],
  [MEET24, 5, '想先用卫星地表温度做全市的图，站点数据只拿来校验。', REVIEW, '这一节讲地表温度', '卫星看到的是地表温度，不等于两米高的气温。', '§4 地表温度和气温'],
  [LIST, 3, '卫星地表温度', RS, '讲卫星地表温度的来源', '卫星的热红外波段能反演地表温度。'],
  [SCV, 3, '按空间分块划分，避免相邻样本泄漏，见 随机森林 笔记。', REVIEW, '都在讲按空间留出验证', '每次留出一个气象站做测试，其余站点训练，看模型能不能推广到没见过的街区。', '§3.2 留一站点验证'],
  [D22, 3, '看了 马德里美术馆，订巴塞罗那的车票。', BCN_CLIP, '像是同一趟巴塞罗那行程', '第一天去圣家堂，要提前在官网订票。'],
  [D19, 3, '读完 城市热岛综述 笔记 前三章，翻了 气候学讲义 笔记。', PLAN, '都在围绕城市热岛综述的阅读', '先读完城市热岛综述再定用卫星还是站点。'],
  [OVEN, 3, '家里烤箱比标的低 10 度，见 酸面包配方。', '日记/2026-11-14.md', '都讲照酸面包配方烤面包', '照 酸面包配方 烤了第一炉，底有点糊。'],
  [RS, 3, '卫星的热红外波段能反演地表温度。', MEET24, '讲的是同一个概念', '周老师说卫星地表温度不等于气温，先用地面气象站的数据跑基线。'],
  [RS, 3, '卫星的热红外波段能反演地表温度。', LIST, '都在讲卫星地表温度', '卫星地表温度'],
  [DAY25, 3, '站点数据下好了，37 个站，缺 3 个站的夏天。', STATIONS, '像是同一批站点数据', '全市 40 个站。'],
  [SCV, 3, '按空间分块划分，避免相邻样本泄漏，见 随机森林 笔记。', PLAN, '计划里用到了空间划分', '用站点数据跑基线：按留一站点验证划分，结果写进笔记。'],
  [BAGUETTE, 5, '水太多，面团摊开了，下次少放一点。', RECIPE, '可能是后续，但没提法棍', '高筋粉 500 克，水 375 克，盐 10 克，酵种 100 克。'],
]
/** 第二晚新判出来的两条 */
const NEW: typeof U = [
  [D26, 3, '把留一站点验证的结果整理成一张表。', REVIEW, '这一节讲留一站点验证', '每次留出一个气象站做测试，其余站点训练，看模型能不能推广到没见过的街区。', '§3.2 留一站点验证'],
  [RECIPE, 5, '烤箱 230 度，前 20 分钟盖盖子。', OVEN, '都在讲烤箱温度', '家里烤箱比标的低 10 度，见 酸面包配方。'],
]

const item = (u: (typeof U)[number], k: number, conf: number, idp = 'zu'): DreamItem => {
  const [path, line, text, to, say, quote, heading] = u
  const title = path.split('/').pop()!.replace(/\.md$/, '')
  return {
    id: `${idp}${k}`,
    group: 'unsure',
    title,
    sub: '',
    why: '',
    say,
    by: 'Claude Code · Sonnet · Medium',
    commit: null,
    files: [path],
    state: 'pending',
    judged: { level: 'unsure', confidence: conf, a: { path, quote: '' }, b: { path: to, quote } },
    own: { path, line, text },
    target: { path: to, line: 3, quote, ...(heading ? { heading } : {}) },
  }
}

/** 17 条按把握从高到低（0.74 起每条低 0.014）；每篇 1 条、前 5 条是这晚列的 */
const ALL = U.map((u, k) => item(u, k, Math.round((0.74 - k * 0.014) * 1000) / 1000))
function capped(list: DreamItem[]) {
  const per = new Set<string>()
  const keep: DreamItem[] = []
  for (const it of [...list].sort((a, b) => b.judged!.confidence - a.judged!.confidence)) {
    if (keep.length >= 5 || per.has(it.own!.path)) continue
    per.add(it.own!.path)
    keep.push(it)
  }
  return { keep, rest: list.filter((i) => !keep.includes(i)) }
}

function reportFile(run: Running): string {
  const d = join(run.userData, 'dream')
  return join(d, readdirSync(d).find((n) => /^[0-9a-f]{16}\.json$/.test(n))!)
}

/** 报告里的待定换成 unsure 这几条，统计照这晚的 */
function writeUnsure(run: Running, unsure: DreamItem[], left: number) {
  const f = reportFile(run)
  const r = JSON.parse(readFileSync(f, 'utf8')) as DreamReport
  const firstUnsure = r.items.findIndex((i) => i.group === 'unsure')
  r.items = r.items.filter((i) => i.group !== 'unsure')
  r.items.splice(firstUnsure < 0 ? r.items.length : firstUnsure, 0, ...unsure)
  r.stats = { ...(r.stats ?? { calls: 74, byModel: [{ by: 'Claude Code · Sonnet · Medium', n: 74 }], ms: 291_000, excluded: 47, voided: 0, skipped: 3, cut: 0 }), unsureLeft: left }
  writeFileSync(f, JSON.stringify(r))
}

async function openReport(page: Page) {
  await page.reload()
  await expect(page.locator('.vault b')).toHaveText('测试库')
  await page.getByRole('button', { name: '首页', exact: true }).first().click()
  await page.getByTestId('dream-card').getByRole('button', { name: '查看报告' }).click()
  const panel = page.getByRole('complementary', { name: '梦游报告' })
  await expect(panel.getByTestId('dream-item').first()).toBeVisible()
  // 待定那一组滚进左栏、开第一条待定
  const first = panel.locator('[data-testid="dream-item"][data-group="unsure"]').first()
  await first.scrollIntoViewIfNeeded()
  await first.click()
  await expect(page.getByTestId('dream-head')).toBeVisible()
  await page.waitForTimeout(400)
  await page.mouse.move(1, 1)
  return panel
}

for (const theme of ['light', 'dark'] as const) {
  test(`待定列不完的去处 · ${theme}`, async () => {
    test.skip(!OUT, '只在 CN_SHOTS=<目录> 时截')
    test.setTimeout(300_000)
    mkdirSync(OUT, { recursive: true })
    const skin = theme === 'light' ? 'mint' : 'pine'
    const run = await launch(DREAM205_LAST, { CN_AI_FAKE: '1', CN_FAKE_WIKI: '1', CN_DREAM_NOW: '2026-11-26T01:30:00+01:00' }, (v) => (dream205Settings(v, { appearance: { followSystem: false, skin, frame: 'a' } }), prepareDream205(v)))
    const { page } = run
    const shot = (name: string) => page.screenshot({ path: join(OUT, `${theme}-${name}.png`) })
    try {
      await run.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setContentSize(1440, 900))
      await expect.poll(() => page.evaluate(() => innerHeight)).toBe(900)
      await page.getByRole('button', { name: '首页', exact: true }).first().click()
      await page.getByTestId('dream-card').getByRole('button', { name: '立即梦游' }).click()
      await expect(page.getByTestId('dream-card').getByRole('button', { name: '查看报告' })).toBeVisible({ timeout: 60_000 })
      const n1 = capped(ALL)

      if (theme === 'light') {
        // ---------- 去处 1（现在的代码）：列 5 条，其余 12 条只进统计 ----------
        writeUnsure(run, n1.keep, n1.rest.length)
        const panel = await openReport(page)
        await shot('1-list')
        await panel.getByTestId('dream-stats').click()
        const pop = page.getByTestId('dream-stats-pop')
        await expect(pop).toBeVisible()
        // 统计弹层里还没有「待定排到下一晚」那一行时塞一行（示意，界面线照 stats.unsureLeft 画）
        await page.evaluate((n) => {
          const ul = document.querySelector('[data-testid="dream-stats-pop"]')!
          if ([...ul.querySelectorAll('li')].some((li) => li.textContent?.includes('待定排到下一晚'))) return
          const li = ul.querySelector('li')!.cloneNode(true) as HTMLElement
          li.querySelector('b')!.textContent = `${n} 条`
          li.querySelector('span')!.textContent = '待定排到下一晚'
          li.style.outline = '2px solid #e08a00'
          li.style.outlineOffset = '1px'
          ul.appendChild(li)
        }, n1.rest.length)
        await page.mouse.move(1, 1)
        await shot('1-stats')
        await page.keyboard.press('Escape')

        // ---------- 去处 2（示意）：没列的留到下一晚，和新判出来的一起按把握排 ----------
        await shot('2-night1')
        // 第二晚：第一晚列的 5 条处理完了；留下的 12 条加新判的 2 条一起排，每篇 1 条、一晚 5 条
        const fresh = NEW.map((u, k) => item(u, k, [0.67, 0.6][k]!, 'zn'))
        const n2 = capped([...n1.rest, ...fresh])
        writeUnsure(run, n2.keep, n2.rest.length)
        await openReport(page)
        // 留下来的几条在去向后面标「11-25」（哪一晚判的），新判的不标（示意）
        await page.evaluate((carried) => {
          for (const id of carried) {
            const row = document.querySelector(`[data-testid="dream-item"][data-id="${id}"] .r1`)
            if (!row || row.querySelector('.qd')) continue
            const tag = document.createElement('span')
            tag.className = 'qd'
            tag.textContent = '11-25'
            tag.style.cssText = 'margin-left:auto;font-size:11px;color:var(--dim, #888);flex-shrink:0;padding-left:6px;outline:2px solid #e08a00;outline-offset:1px'
            row.insertBefore(tag, row.querySelector('.unread'))
          }
        }, n2.keep.filter((i) => i.id.startsWith('zu')).map((i) => i.id))
        await page.mouse.move(1, 1)
        await shot('2-night2')
      }

      // ---------- 去处 3（示意）：列 5 条，其余合成一行「其余 12 条」，点开逐条看 ----------
      writeUnsure(run, [...n1.keep, ...n1.rest], 0)
      await openReport(page)
      const fold = async (open: boolean) =>
        page.evaluate(
          ({ ids, open }) => {
            document.querySelector('.qfold')?.remove()
            const rows = ids.map((id) => document.querySelector<HTMLElement>(`[data-testid="dream-item"][data-id="${id}"]`)!).filter(Boolean)
            for (const r of rows) {
              r.style.display = open ? '' : 'none'
              r.style.opacity = open ? '0.62' : ''
            }
            const head = document.createElement('button')
            head.className = 'srow qfold'
            head.innerHTML = `<span class="r1"><span class="t">其余 ${ids.length} 条</span><span style="margin-left:auto;opacity:.6">${open ? '⌄' : '›'}</span></span>`
            // 组头的条数只算列出来的 5 条
            for (const g of document.querySelectorAll('[data-testid="dream-group"]')) if (g.textContent?.includes('待定')) g.querySelector('.num')!.textContent = `· ${rows.length ? 5 : 0}`
            head.style.cssText = 'outline:2px solid #e08a00;outline-offset:-2px'
            rows[0]!.parentElement!.insertBefore(head, rows[0]!)
          },
          { ids: n1.rest.map((i) => i.id), open },
        )
      if (theme === 'light') {
        await fold(false)
        await page.mouse.move(1, 1)
        await shot('3-folded')
      }
      await fold(true)
      await page.locator('.qfold').scrollIntoViewIfNeeded()
      await page.mouse.move(1, 1)
      await shot('3-open')
    } finally {
      await run.close()
    }
  })
}
