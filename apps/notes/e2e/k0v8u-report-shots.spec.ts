/**
 * 梦游界面重新设计（task-k0v8u）和 demo 并排比对用的截图：窗口 1440×866（demo 1440×900 去掉顶上 34 高的原型条），界面风格 A，
 * 浅色「薄荷」、深色「松林」（demo 的两套颜色）。真软件在样本库（e2e/fixtures/dream205.ts）上用假 AI 梦游一次，截同一条。
 * 只在 CN_SHOTS=<目录> 时跑（平时跳过），图存到那个目录：<主题>-<哪一屏>.png。左栏是默认宽（不设 cn.sideW，复审 11-27 照默认看）。
 * 最后多造到 40 条以上（manyData）再截左栏：<主题>-many-*.png（进度条连成一根、长标题和去向怎么让），顺便量收下后 0.7 秒左右两边是不是同一条。
 */
import { expect, test } from '@playwright/test'
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { DreamItem, DreamReport } from '../src/shared/api'
import { launch, type Running } from './app'
import { BAGUETTE, DAY23, DAY24, DAY25, DREAM205_LAST, dream205Settings, MEET20, MEET24, PLAN, prepareDream205, RECIPE, REVIEW, VERBS } from './fixtures/dream205'

const OUT = process.env.CN_SHOTS ?? ''
const at = (s: string) => new Date(`2026-${s}:00+01:00`).getTime()

/**
 * 底层线（冲突、词条预览、周记原话、原句和链到的那一句、统计）还没合进来：截图前把 demo 那几条的数据写进报告文件（软件设置目录 dream/<库>.json），
 * 只为和 demo 同一条并排比样子；字照 demo 的样本（proto.html 的 ITEMS、ENTRY）
 */
function demoData(run: Running) {
  const f = reportFile(run)
  const r = JSON.parse(readFileSync(f, 'utf8')) as DreamReport
  const base = { why: '', state: 'pending' as const, by: 'Claude Code · Sonnet · Medium' }
  const links = r.items.filter((i) => i.group === 'link')
  const l1 = links[0]!
  if (!l1.own) Object.assign(l1, { own: { path: DAY24, line: 2, text: '上午改了小论文计划，下午烤了一炉。', after: '上午改了小论文计划，下午烤了一炉。', words: ['小论文计划'] }, target: { path: PLAN, line: 3, quote: '用站点数据跑基线：按留一站点验证划分，结果写进笔记。' }, say: '就是这篇' })
  const clash = (id: string, topic: string, change: string, say: string, quotes: NonNullable<DreamItem['clash']>['quotes']): DreamItem => ({ ...base, id, group: 'clash', title: topic, sub: '', say, commit: null, files: [...new Set(quotes.map((q) => q.path))], clash: { topic, change, quotes, timeline: id } })
  const c1 = clash('zc1', '基线用哪套数据', '卫星 → 地面站', '已改为地面站，小论文计划第 4 行未更新', [
    { path: MEET24, line: 5, text: '想先用卫星地表温度做全市的图，站点数据只拿来校验。', when: at('11-24T12:06') },
    { path: MEET24, line: 9, text: '周老师说卫星地表温度不等于气温，先用地面气象站的数据跑基线。', when: at('11-24T13:05') },
    { path: PLAN, line: 4, text: '先读完城市热岛综述再定用卫星还是站点。', when: at('11-24T12:30'), stale: true },
  ])
  const c2 = clash('zc2', '酸面包水量', '75% → 72%', '日记已降到 72%，配方仍是 75%', [
    { path: RECIPE, line: 3, text: '高筋粉 500 克，水 375 克，盐 10 克，酵种 100 克。', when: at('11-02T18:00'), stale: true },
    { path: DAY24, line: 3, text: '下午烤了一炉，照着酸面包配方把水量降到 72%。', when: at('11-24T16:20') },
  ])
  const e1: DreamItem = {
    ...base, id: 'ze1', group: 'entry', title: '地表温度', sub: '', say: '卫星量的地表温度 ≠ 气温', commit: null, files: [REVIEW, MEET24],
    entry: { name: '地表温度', count: 2, notes: [REVIEW, MEET24], lead: '卫星量的地表温度 ≠ 气温', sections: [
      { path: REVIEW, where: '§4 地表温度和气温', quotes: [{ path: REVIEW, line: 9, text: '卫星看到的是地表温度，不等于两米高的气温。' }, { path: REVIEW, line: 10, text: '夜里两者差得最多。' }] },
      { path: MEET24, where: '12:06 · 13:05', quotes: [{ path: MEET24, line: 5, text: '想先用卫星地表温度做全市的图，站点数据只拿来校验。', stale: true }, { path: MEET24, line: 9, text: '周老师说卫星地表温度不等于气温，先用地面气象站的数据跑基线。' }] },
    ] },
  }
  const u1: DreamItem = { ...links[1]!, id: 'zu1', group: 'unsure', say: '可能只是随口一提', judged: { level: 'unsure', confidence: 0.6, a: { path: DAY24, quote: '' }, b: { path: '', quote: '' } }, own: { path: DAY24, line: 4, text: '晚上复习了动词变位。', after: '晚上复习了动词变位。', words: ['动词变位'] }, target: { path: '学习/西班牙语/动词变位.md', line: 3, quote: 'hablar：hablo、hablas、habla。' } }
  const week = r.items.find((i) => i.group === 'week')
  if (week && !week.week) Object.assign(week, { say: '热岛论文 → 地面站；酸面包 → 72%', by: 'Claude Code · Sonnet · Medium', week: { days: [
    { day: '11-23 周一', quotes: [{ path: '日记/2026-11-23.md', line: 3, text: '读城市热岛综述读到地表温度那一章，才知道卫星看到的不是气温。' }] },
    { day: '11-24 周二', quotes: [{ path: MEET24, line: 9, text: '先用地面气象站的数据跑基线。' }, { path: DAY24, line: 3, text: '照着酸面包配方把水量降到 72%。' }] },
    { day: '11-25 周三', quotes: [{ path: '日记/2026-11-25.md', line: 3, text: '站点数据下好了，37 个站，缺 3 个站的夏天。' }] },
  ] } })
  const dup = r.items.find((i) => i.group === 'dup')!
  dup.say ??= '2 句相同 · 攻略多 1 天'
  // 底层 A 线已有的（冲突、待定、统计、归类的模型）用真数据；B 线的词条预览、周记原话还没有，写 demo 的
  if (!r.items.some((i) => i.group === 'clash')) r.items.push(c1, c2)
  if (!r.items.some((i) => i.group === 'entry')) r.items.push(e1)
  if (!r.items.some((i) => i.group === 'unsure')) r.items.push(u1)
  r.stats ??= { calls: 9, byModel: [{ by: 'Claude Code · Sonnet', n: 8 }, { by: 'Claude Code · Opus', n: 1 }], ms: 240_000, excluded: 14, voided: 2, skipped: 3, cut: 0 }
  writeFileSync(f, JSON.stringify(r))
}

/** 报告文件（软件设置目录 dream/<库>.json） */
function reportFile(run: Running): string {
  const d = join(run.userData, 'dream')
  return join(d, readdirSync(d).find((n) => /^[0-9a-f]{16}\.json$/.test(n))!)
}

/**
 * 多条目（复审 11-27：42 条时进度条成了 42 根细刻度）：照双链、待定那几条复制到 44 条，换 id、换原句那篇和链到的那篇（长短标题都有），
 * 只为看左栏；复制的几条和原来那条是同一次提交，不收它们（收下用原来那几条）
 */
function manyData(run: Running) {
  const f = reportFile(run)
  const r = JSON.parse(readFileSync(f, 'utf8')) as DreamReport
  const src = r.items.filter((i) => (i.group === 'link' || i.group === 'unsure') && i.own && i.target && i.state === 'pending')
  const owns = [MEET24, MEET20, REVIEW, '阅读/遥感反演地表温度方法综述与站点验证读书笔记.md', BAGUETTE, DAY25, DAY23, PLAN, RECIPE, VERBS]
  const tos = [PLAN, REVIEW, '项目/热岛论文/城市热岛效应与地表温度的季节变化.md', RECIPE, MEET24, VERBS]
  for (let k = 0; r.items.length < 44; k++) {
    const b = src[k % src.length]!
    const own = owns[k % owns.length]!
    r.items.push({ ...b, id: `zm${k}`, own: { ...b.own!, path: own }, target: { ...b.target!, path: tos[k % tos.length]! } })
  }
  writeFileSync(f, JSON.stringify(r))
  return r.items.length
}

for (const theme of ['light', 'dark'] as const) {
  test(`梦游报告截图 · ${theme}`, async () => {
    test.skip(!OUT, '只在 CN_SHOTS=<目录> 时截')
    test.setTimeout(240_000)
    mkdirSync(OUT, { recursive: true })
    const skin = theme === 'light' ? 'mint' : 'pine'
    const run = await launch(DREAM205_LAST, { CN_AI_FAKE: '1', CN_FAKE_WIKI: '1', CN_DREAM_NOW: '2026-11-26T01:30:00+01:00' }, (v) => (dream205Settings(v, { appearance: { followSystem: false, skin, frame: 'a' } }), prepareDream205(v)))
    const { page } = run
    const shot = (name: string) => page.screenshot({ path: join(OUT, `${theme}-${name}.png`) })
    try {
      await run.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setContentSize(1440, 866))
      await expect.poll(() => page.evaluate(() => innerHeight)).toBe(866)
      await page.getByRole('button', { name: '首页', exact: true }).first().click()
      await page.waitForTimeout(500)
      await shot('home-before')
      await page.getByTestId('dream-card').getByRole('button', { name: '立即梦游' }).click()
      await expect(page.getByTestId('dream-card').getByRole('button', { name: '查看报告' })).toBeVisible({ timeout: 60_000 })
      await page.mouse.move(1, 1)
      await shot('home')
      demoData(run)
      await page.reload()
      await expect(page.locator('.vault b')).toHaveText('测试库')
      await page.getByRole('button', { name: '首页', exact: true }).first().click()
      await page.getByTestId('dream-card').getByRole('button', { name: '查看报告' }).click()
      const panel = page.getByRole('complementary', { name: '梦游报告' })
      await expect(panel.getByTestId('dream-item').first()).toBeVisible()
      const open = async (group: string, name: string) => {
        const row = panel.locator(`[data-testid="dream-item"][data-group="${group}"]`).first()
        if (!(await row.count())) return
        await row.click()
        await expect(page.getByTestId('dream-head')).toBeVisible()
        await page.waitForTimeout(400)
        await page.mouse.move(1, 1)
        await shot(name)
      }
      await open('clash', 'clash')
      await open('entry', 'entry')
      await open('link', 'link')
      await open('file', 'file')
      await open('dup', 'dup')
      await open('week', 'week')
      await open('unsure', 'unsure')
      // 「完整差异」点开：并排 / 合一、上一处 / 下一处在差异头上（demo 没画这一屏，没有并排的 demo 图）
      await open('link', 'link')
      await page.getByTestId('dream-whole').click()
      await expect(page.getByTestId('dream-diff-tools')).toBeVisible()
      await page.waitForTimeout(400)
      await page.mouse.move(1, 1)
      await shot('link-whole')
      await page.getByTestId('dream-whole').click()
      // 收下两条：已处理展开
      await open('link', 'link')
      await page.keyboard.press('Meta+Enter')
      // 0.7 秒后走到下一条（这当中点了别处就不走了），再展开「已处理」
      await page.waitForTimeout(1600)
      await panel.getByTestId('dream-done-head').click()
      await panel.getByTestId('dream-done').first().scrollIntoViewIfNeeded()
      await page.mouse.move(1, 1)
      await shot('done')
      await panel.getByTestId('dream-stats').click()
      await expect(page.getByTestId('dream-stats-pop')).toBeVisible()
      await shot('stats')
      await page.keyboard.press('Escape')

      // ---------- 多条目（44 条）：左栏 ----------
      const total = manyData(run)
      await page.reload()
      await expect(page.locator('.vault b')).toHaveText('测试库')
      await page.getByRole('button', { name: '首页', exact: true }).first().click()
      await page.getByTestId('dream-card').getByRole('button', { name: '查看报告' }).click()
      await expect.poll(() => panel.getByTestId('dream-item').count()).toBeGreaterThanOrEqual(total - 2)
      // 一格不到 8 宽：连成一根条，现在这条一个小点
      await expect(panel.getByTestId('dream-cells')).toHaveClass(/\bbar\b/)
      await expect(panel.getByTestId('dream-cells-dot')).toHaveCount(1)
      await page.mouse.move(1, 1)
      await shot('many-top')
      // 收下一条双链：0.7 秒后左栏跳到下一条，中间也是那一条（复审 11-27 第 9 条）
      const orig = panel.locator('[data-testid="dream-item"][data-group="link"]:not([data-id^="zm"])').first()
      await orig.click()
      await expect(page.getByTestId('dream-head')).toBeVisible()
      const tab = page.locator('[data-testid="dream-tab"]:not([hidden])')
      const takenId = await tab.getAttribute('data-item')
      // 按下 ⌘↵ 起每 50 毫秒在页面里记一次：左栏亮着哪条（id、标题）、中间开着哪条（id、标题、i/n）
      await page.evaluate(() => {
        const w = window as unknown as { advLog: string[] }
        w.advLog = []
        const t0 = performance.now()
        const tick = () => {
          const on = document.querySelector<HTMLElement>('.dream-panel .srow.on')
          const tab = document.querySelector<HTMLElement>('[data-testid="dream-tab"]:not([hidden])')
          w.advLog.push(`${Math.round(performance.now() - t0)}ms 左 ${on?.dataset.id} ${on?.querySelector('.t')?.textContent} | 中 ${tab?.dataset.item} ${tab?.querySelector('[data-testid="dream-k"]')?.textContent} ${tab?.querySelector('.dr-head h1')?.textContent}`)
          if (performance.now() - t0 < 1800) setTimeout(tick, 50)
        }
        tick()
      })
      await page.keyboard.press('Meta+Enter')
      await expect(page.getByTestId('dream-state')).toContainText('已收下')
      await page.waitForTimeout(2000)
      const onId = await panel.locator('.srow.on').getAttribute('data-id')
      expect(onId).not.toBe(takenId)
      await expect(tab).toHaveAttribute('data-item', onId!)
      const advLog = await page.evaluate(() => (window as unknown as { advLog: string[] }).advLog)
      // 左右不一致的那几刻（左栏亮着一条、中间开的是另一条）；收下的那条一收走左栏就没有亮的，0.7 秒后左右一起换到下一条
      const lit = advLog.filter((l) => !l.includes('左 undefined'))
      const off = lit.filter((l) => { const [a, b] = l.split(' | '); return a!.split(' ')[2] !== b!.split(' ')[1] })
      expect(off).toEqual([])
      writeFileSync(join(OUT, `${theme}-many-advance.txt`), [`收下的 ${takenId}，之后左栏亮的 ${onId}；记了 ${advLog.length} 次，左栏亮着一条而中间是另一条的 ${off.length} 次，左栏没有亮的（收下的那条已收走、还没走到下一条）${advLog.length - lit.length} 次`, '---', ...advLog].join('\n') + '\n')
      await page.mouse.move(1, 1)
      await shot('many-after-take')
      // 往下滚到长标题那几条
      await panel.locator('[data-testid="dream-item"][data-id="zm3"]').scrollIntoViewIfNeeded()
      await panel.locator('[data-testid="dream-item"][data-id="zm3"]').click()
      await page.waitForTimeout(400)
      await page.mouse.move(1, 1)
      await shot('many-long')
      // 左栏拖到最窄（200）：标题保不住 10 个字的那几行，去向挪到第二行行首
      await page.evaluate(() => localStorage.setItem('cn.sideW', '200'))
      await page.reload()
      await expect(page.locator('.vault b')).toHaveText('测试库')
      await page.getByRole('button', { name: '首页', exact: true }).first().click()
      await page.getByTestId('dream-card').getByRole('button', { name: '查看报告' }).click()
      const long = panel.locator('[data-testid="dream-item"][data-id="zm3"]')
      await long.scrollIntoViewIfNeeded()
      await expect(long).toHaveAttribute('data-wrap', 'true')
      await expect(long.locator('.r2 .to')).toBeVisible()
      await page.mouse.move(1, 1)
      await shot('many-narrow')
      await page.evaluate(() => localStorage.removeItem('cn.sideW'))
    } finally {
      await run.close()
    }
  })
}
