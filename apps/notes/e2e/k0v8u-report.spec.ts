/**
 * 梦游界面重新设计（task-k0v8u，demo proto.html#dir=b 方案 2 照收件箱）：像用户那样真点一遍。
 * 首页「现在梦游」→ 四步一步步打勾 →「查看报告」→ 左栏按组一行一条 → 点一条双链 ⌘↵ 收下 → 这条收进「已处理 · 1」、计数变、0.7 秒到下一条 →
 * 展开已处理点撤回回来 → 统计弹层 → 归类那条改去处 →「完整差异」展开 → 出处号码点开预览浮窗。
 * 样本库 e2e/fixtures/dream205.ts，假 AI；冲突编辑、词条预览、周记原话等底层线合进来再补。
 */
import { expect, type Page, test } from '@playwright/test'
import { acts, launch } from './app'
import { DREAM205_LAST, dream205Settings, prepareDream205 } from './fixtures/dream205'

const panelOf = (page: Page) => page.getByRole('complementary', { name: '梦游报告' })

test('梦游报告照收件箱：首页四步打勾、一行一条、收下收走、撤回、统计、改去处、完整差异、出处号码', async () => {
  test.setTimeout(180_000)
  const run = await launch(DREAM205_LAST, { CN_AI_FAKE: '1', CN_FAKE_WIKI: '1', CN_DREAM_NOW: '2026-11-26T01:30:00+01:00' }, (v) => (dream205Settings(v), prepareDream205(v)))
  const { page } = run
  try {
    // ---------- 首页梦游卡：现在梦游 → 四步一步步打勾 ----------
    await page.getByRole('button', { name: '首页', exact: true }).first().click()
    const card = page.getByTestId('dream-card')
    await expect(card.getByTestId('dream-step')).toHaveCount(4)
    await expect(card.getByTestId('dream-step')).toHaveText(['·读取', '·查找链接', '·检查冲突', '·写入梦游分支'])
    // 记下跑的时候四步的样子（每变一次记一笔）
    await page.evaluate(() => {
      const w = window as unknown as { stepLog: string[] }
      w.stepLog = []
      const box = document.querySelector('[data-testid="dream-steps"]')!
      const snap = () => w.stepLog.push([...box.querySelectorAll('[data-testid="dream-step"]')].map((e) => (e as HTMLElement).dataset.state).join(','))
      new MutationObserver(snap).observe(box, { subtree: true, attributes: true, attributeFilter: ['data-state'] })
      // 跑的时候每一步写的字（读完写「读取 N 篇 · M 篇有改动」、查完冲突写「检查冲突 · N 处」）
      const w2 = window as unknown as { stepText: string[] }
      w2.stepText = []
      new MutationObserver(() => w2.stepText.push([...box.querySelectorAll('[data-testid="dream-step"]')].map((e) => `${(e as HTMLElement).dataset.state}:${e.textContent}`).join('|'))).observe(box, { subtree: true, childList: true, characterData: true, attributes: true })
    })
    await card.getByRole('button', { name: '立即梦游' }).click()
    await expect(card.getByRole('button', { name: '查看报告' })).toBeVisible({ timeout: 60_000 })
    // 假 AI 判双链时几路并行，一晚连上的条数不固定：照报告里的数比
    const rep = (await page.evaluate(() => window.cn.dreamReport()))!
    const n = rep.items.length
    const nLink = rep.items.filter((i) => i.group === 'link').length
    expect(rep.items.filter((i) => i.group === 'file')).toHaveLength(2)
    await expect(card.getByTestId('dream-card-left')).toHaveText(`${n} 条待处理`)
    await expect(card.getByTestId('dream-card-when')).toContainText('完成')
    await expect(card.locator('[data-testid="dream-step"][data-state="done"]')).toHaveCount(4)
    await expect(card.getByTestId('dream-step').nth(1)).toContainText('查找链接 · AI 调用')
    // 第一步「读取 36 篇 · 9 篇有改动」、第三步「检查冲突 · 2 处」（demo mainHome）：跑完照报告
    const clashN = rep.items.filter((i) => i.group === 'clash').length
    expect(rep.scan!.read).toBeGreaterThan(0)
    await expect(card.getByTestId('dream-step').nth(0)).toHaveText(`读取 ${rep.scan!.read} 篇 · ${rep.scan!.changed} 篇有改动`)
    await expect(card.getByTestId('dream-step').nth(2)).toHaveText(`检查冲突 · ${clashN} 处`)
    // 跑着的时候：读完那一刻第一步就写上数（还在跑），查完冲突那一刻第三步写上几处
    const texts = await page.evaluate(() => (window as unknown as { stepText: string[] }).stepText)
    expect(texts.some((x) => x.startsWith(`run:·读取 ${rep.scan!.read} 篇 · ${rep.scan!.changed} 篇有改动`) || x.startsWith(`run:读取 ${rep.scan!.read} 篇`))).toBe(true)
    expect(texts.some((x) => x.includes(`done:检查冲突 · ${clashN} 处|run:`))).toBe(true)
    const log = await page.evaluate(() => (window as unknown as { stepLog: string[] }).stepLog)
    // 跑的时候先后出现过「第 1 步在跑」「第 2 步在跑、第 1 步打勾」……（一步步打勾，不是一下全勾上）
    const running = log.filter((l) => l.includes('run'))
    expect(running.some((l) => l.startsWith('run,'))).toBe(true)
    expect(running.some((l) => l.startsWith('done,run') || l.startsWith('done,done,run'))).toBe(true)

    // ---------- 查看报告：左栏按组一行一条 ----------
    await card.getByRole('button', { name: '查看报告' }).click()
    const panel = panelOf(page)
    await expect(panel.getByTestId('dream-item')).toHaveCount(n)
    // 左栏默认 252 宽：头上「梦游报告 昨天 01:30 到 01:34」不把关闭按钮挤出去，关闭按钮整个在左栏里、离右边 8
    const pbox = (await panel.boundingBox())!
    const xbox = (await panel.getByRole('button', { name: '关闭梦游报告' }).boundingBox())!
    const rhead = (await panel.locator('.rhead').boundingBox())!
    expect(pbox.width).toBeLessThan(260)
    expect(Math.abs(rhead.x + rhead.width - 8 - (xbox.x + xbox.width)), JSON.stringify({ pbox, rhead, xbox })).toBeLessThanOrEqual(1)
    expect(xbox.width).toBe(28)
    await expect(panel.getByTestId('dream-count')).toHaveText(new RegExp(`${n} 未处理\\s*0\\s*0`))
    // 提醒类：冲突、重复、词条（词条夜里起草好了也有提交）和没有提交的
    const body = rep.items.filter((i) => i.commit && !['clash', 'dup', 'entry'].includes(i.group)).length
    await expect(panel.getByTestId('dream-summary')).toContainText(`修改 ${body} · 提醒 ${n - body}`)
    await expect(panel.getByTestId('dream-summary')).toContainText(`新链接 ${nLink + rep.items.filter((i) => i.group === 'unsure').length} · 在生长图中查看`)
    // 组按 demo 的先后：冲突、词条、双链、归类、重复、周记、待定（这晚有的才出）
    const names: Record<string, string> = { clash: '冲突', entry: '＋词条', link: '双链', file: '→归类', dup: '≈重复', week: '＋周记', unsure: '待定' }
    const order = ['clash', 'entry', 'link', 'file', 'dup', 'week', 'unsure'].filter((g) => rep.items.some((i) => i.group === g))
    await expect(panel.getByTestId('dream-group')).toHaveText(order.map((g) => `${names[g]}· ${rep.items.filter((i) => i.group === g).length}${g === 'file' ? '在文件树中显示' : ''}`))
    // 一行：标题 → 链到哪；第二行原句；没看过的小圆点
    const first = panel.locator('[data-testid="dream-item"][data-group="link"]').first()
    // 底层记下的原句（own）和链到的那一句（target）：标题是原句那篇，「→ 链到哪」，第二行是原句（变成链接的字淡底）
    const l1 = rep.items.find((i) => i.group === 'link')!
    const own = l1.own!
    const tg = l1.target!
    const name = (p: string) => p.replace(/\.md$/, '').split('/').pop()!
    const l1Title = name(own.path)
    const l1To = name(tg.path)
    await expect(first.locator('.r1 .t')).toHaveText(l1Title)
    await expect(first.locator('.r1 .to')).toHaveText(l1To + (tg.heading ? ' ' + tg.heading.split(' ')[0] : ''))
    await expect(first.locator('.r2')).toHaveText(own.after ?? own.text)
    await expect(first.locator('.r2 mark')).toHaveText(own.words ?? [])
    const before = await page.evaluate((p) => window.cn.readNote(p).then((n) => n.text), own.path)
    const second = panel.locator('[data-testid="dream-item"][data-group="link"]').nth(1)
    await expect(second.locator('.unread')).toHaveCount(1)

    // ---------- 点一条双链，⌘↵ 收下：收进「已处理 · 1」、计数变、0.7 秒到下一条 ----------
    await first.click()
    const head = page.getByTestId('dream-head')
    const at = order.filter((g) => g === 'clash' || g === 'entry').reduce((k, g) => k + rep.items.filter((i) => i.group === g).length, 0)
    await expect(head.getByTestId('dream-k')).toHaveText(`双链 · ${at + 1}/${n}`)
    await expect(head.locator('h1')).toHaveText(l1Title)
    await expect(head.getByTestId('dream-hint')).toHaveText('⌘↵ 收下　⌘⌫ 丢掉')
    await expect(page.getByTestId('dream-own').locator('.old')).toHaveText(own.text)
    await expect(page.getByTestId('dream-own').locator('.new')).toHaveText(own.after!)
    await expect(page.getByTestId('dream-own').locator('.new u')).toHaveText(own.words!)
    await expect(page.getByTestId('dream-target')).toHaveText(tg.quote)
    await expect(page.getByTestId('dream-ai')).toContainText(l1.say!)
    const pressed = Date.now()
    await page.keyboard.press('Meta+Enter')
    await expect(panel.getByTestId('dream-count')).toHaveText(new RegExp(`${n - 1} 未处理\\s*1\\s*0`))
    await expect(panel.getByTestId('dream-item')).toHaveCount(n - 1)
    await expect(panel.getByTestId('dream-done-head')).toHaveText('已处理 · 1')
    await expect(head.getByTestId('dream-state')).toContainText(/已收下\s*·\s*[0-9a-f]{7}/)
    const next = await panel.locator('[data-testid="dream-item"][data-group="link"]').first().locator('.r1 .t').textContent()
    // 收下做完 0.7 秒后才走到下一条（不是当场换；同一篇的两条标题一样，看「i/n」）
    await expect(head.getByTestId('dream-k')).toHaveText(`双链 · ${at + 2}/${n}`)
    expect(Date.now() - pressed).toBeGreaterThanOrEqual(700)
    await expect(head.locator('h1')).toHaveText(next!)
    await expect(panel.locator('.srow.on .r1 .t')).toHaveText(next!)
    // 这一条在 main 上真提交了
    await expect.poll(() => run.page.evaluate((p) => window.cn.readNote(p).then((n) => n.text), own.path)).toMatch(new RegExp(`\\[\\[[^\\]]*${own.words![0]}`))

    // ---------- 展开已处理，点撤回：回到列表 ----------
    await panel.getByTestId('dream-done-head').click()
    await expect(panel.getByTestId('dream-done')).toHaveCount(1)
    await expect(panel.getByTestId('dream-done')).toContainText(l1Title)
    await panel.getByTestId('dream-done').getByRole('button', { name: '撤销' }).click()
    await expect(panel.getByTestId('dream-count')).toHaveText(new RegExp(`${n} 未处理\\s*0\\s*0`))
    await expect(panel.getByTestId('dream-item')).toHaveCount(n)
    await expect(panel.getByTestId('dream-done-head')).toHaveCount(0)
    await expect.poll(() => run.page.evaluate((p) => window.cn.readNote(p).then((n) => n.text), own.path)).toBe(before)

    // ---------- 统计弹层 ----------
    await panel.getByTestId('dream-stats').click()
    const pop = page.getByTestId('dream-stats-pop')
    await expect(pop).toBeVisible()
    await expect(pop).toContainText('AI 调用')
    await expect(pop).toContainText('用时')
    await expect(pop).toContainText('已排除')
    await expect(pop).toContainText('引用校验失败')
    await expect(page.getByRole('dialog', { name: '统计' }).getByRole('button', { name: '查看日志' })).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(pop).toHaveCount(0)

    // ---------- 归类那条改去处 ----------
    const starter = panel.locator('[data-testid="dream-item"][data-group="file"]', { hasText: '天然酵种喂养' })
    await expect(starter.locator('.r2')).toHaveText('收件箱 → 生活/烘焙')
    await starter.click()
    await expect(head.locator('h1')).toHaveText('天然酵种喂养')
    await expect(page.getByTestId('dream-own')).toHaveText('冬天室温低，酵种一天喂一次，面粉和水一比一，放在烤箱里开着灯保温。')
    const dest = page.getByTestId('dream-dest')
    await expect(dest).toHaveText('生活/烘焙/')
    await dest.click()
    const picker = page.locator('.movepick')
    await expect(picker).toBeVisible()
    await picker.getByRole('searchbox').fill('生活')
    await picker.getByRole('menuitem', { name: /^生活$/ }).click()
    await expect(picker).toHaveCount(0)
    await expect(dest).toHaveText('生活/')
    await expect(starter.locator('.r2')).toHaveText('收件箱 → 生活')

    // 归类那条 AI 一句右边写模型名
    await expect(page.getByTestId('dream-ai').locator('.who')).not.toHaveText('')

    // ---------- 「完整差异」展开：历史那一套对比 ----------
    await first.click()
    await expect(head.locator('h1')).toHaveText(l1Title)
    await expect(page.getByTestId('dream-whole-diff')).toHaveCount(0)
    // 标签条右端只有状态字「未处理」（同 demo）；并排 / 合一、上一处 / 下一处点开以后才有，在差异头上
    await expect(acts(page).getByTestId('page-note')).toHaveText('未处理')
    for (const name of ['并排', '合一']) await expect(acts(page).getByRole('tab', { name })).toHaveCount(0)
    for (const name of ['上一处', '下一处']) await expect(acts(page).getByRole('button', { name })).toHaveCount(0)
    await expect(page.getByTestId('dream-diff-tools')).toHaveCount(0)
    await page.getByTestId('dream-whole').click()
    await expect(page.getByTestId('dream-whole-diff').locator('.dv-diff')).toBeVisible()
    await expect(page.getByTestId('dream-whole-diff')).toContainText(own.words![0]!)
    const tools = page.getByTestId('dream-diff-tools')
    for (const name of ['并排', '合一']) await expect(tools.getByRole('tab', { name })).toBeVisible()
    await tools.getByRole('tab', { name: '合一' }).click()
    await expect(page.getByTestId('dream-whole-diff').locator('.dv-unified')).toBeVisible()
    await tools.getByRole('tab', { name: '并排' }).click()
    await expect(page.getByTestId('dream-whole-diff').locator('.dv-split')).toBeVisible()
    await tools.getByRole('button', { name: '下一处' }).click()
    // 差异头和下面的差异一样宽、右边齐
    const tb = (await tools.boundingBox())!
    const wb = (await page.getByTestId('dream-whole-diff').boundingBox())!
    expect(Math.abs(tb.x + tb.width - (wb.x + wb.width))).toBeLessThanOrEqual(1)
    await page.getByTestId('dream-whole').click()
    await expect(tools).toHaveCount(0)

    // ---------- 出处号码：点一下出预览浮窗 ----------
    const cite = page.getByTestId('dream-ai').getByTestId('dream-cite')
    await expect(cite).toHaveText('1')
    await cite.click()
    const peek = page.getByTestId('peek')
    await expect(peek).toBeVisible()
    await expect(peek).toContainText(l1To)
  } finally {
    await run.close()
  }
})

test('冲突：每句一行时间和位置、未更新那句「编辑」原地改，Esc 取消、回车保存是一次提交，提示「已保存 · 小论文计划 · 第 4 行」带时间线；撤回回去；忽略；统计弹层是这晚的数', async () => {
  test.setTimeout(180_000)
  const run = await launch(DREAM205_LAST, { CN_AI_FAKE: '1', CN_FAKE_WIKI: '1', CN_DREAM_NOW: '2026-11-26T01:30:00+01:00' }, (v) => (dream205Settings(v), prepareDream205(v)))
  const { page } = run
  try {
    const rep = await page.evaluate(() => window.cn.dreamNow())
    const c1 = rep.items.find((i) => i.group === 'clash' && i.clash?.topic === '基线用哪套数据')!
    const stale = c1.clash!.quotes.find((q) => q.stale)!
    await page.getByRole('button', { name: '首页', exact: true }).first().click()
    await page.getByTestId('dream-card').getByRole('button', { name: '查看报告' }).click()
    const panel = panelOf(page)
    // 冲突组排最上：「⚠ 冲突 · 2」，第一行标题、第二行「卫星 → 地面站 · 1 处未更新」
    await expect(panel.getByTestId('dream-group').first()).toHaveText('冲突· 2')
    const row = panel.locator('[data-testid="dream-item"][data-group="clash"]').first()
    await expect(row.locator('.r1 .t')).toHaveText('基线用哪套数据')
    await expect(row.locator('.r2')).toHaveText('卫星 → 地面站 · 1 处未更新')
    await row.click()
    const head = page.getByTestId('dream-head')
    await expect(head.getByTestId('dream-k')).toHaveText(`冲突 · 1/${rep.items.length}`)
    await expect(head.getByRole('button', { name: '忽略' })).toBeVisible()
    await expect(head.getByRole('button', { name: '确认' })).toBeVisible()
    // 提醒类不写快捷键提示
    await expect(head.getByTestId('dream-hint')).toHaveCount(0)
    const box = page.getByTestId('dream-clash')
    // 每句上方一行「时间 · 笔记 · 第 N 行」，没跟着改的那句「⚠ 未更新 · …」；句末出处号码
    // 照 demo 的先后：跟着改了的按时间，同一篇接着的一句只写「↓ 时间 · 第 N 行」，没跟着改的那句放最后
    await expect(box.locator('.dqh')).toHaveText([/^11-24 12:06 · 组会 11\.24· 第 5 行$/, /^11-24 13:05 · 第 9 行$/, /^未更新 · 11-24 12:30 · 小论文计划· 第 4 行$/])
    const shown = [...c1.clash!.quotes.filter((q) => !q.stale), stale]
    await expect(box.locator('.dq')).toHaveText(shown.map((q, k) => `${q.text}${k + 1}`))
    await expect(box.locator('.dq').last().getByTestId('dream-cite')).toHaveAttribute('data-href', `${encodeURI(stale.path)}#L${stale.line}`)
    await expect(page.getByTestId('dream-ai')).toContainText('已改为地面站，小论文计划第 4 行未更新')
    await expect(page.getByTestId('dream-timeline')).toHaveText('时间线')
    // 编辑：原地变输入框，Esc 取消
    await page.getByTestId('dream-edit').click()
    const input = page.getByTestId('dream-edit-input')
    await expect(input).toBeFocused()
    await expect(input).toHaveValue(stale.text)
    await expect(box.getByRole('button', { name: '保存' })).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(input).toHaveCount(0)
    expect((await page.evaluate((p) => window.cn.readNote(p), stale.path)).text).toContain(stale.text)
    // 再编辑，回车保存：main 上一次提交，这条算已修改、收进已处理，底栏提示带「时间线」
    await page.getByTestId('dream-edit').click()
    const FIXED = '先用地面气象站的数据跑基线，站点数据已下好。'
    await input.fill(FIXED)
    await input.press('Enter')
    await expect(page.getByTestId('toast')).toContainText('已保存 · 小论文计划 · 第 4 行')
    await expect(page.getByTestId('toast').getByRole('button', { name: '时间线' })).toBeVisible()
    await expect.poll(() => page.evaluate((p) => window.cn.readNote(p).then((n) => n.text), stale.path)).toContain('- ' + FIXED)
    await expect(panel.getByTestId('dream-done-head')).toHaveText('已处理 · 1')
    await expect(panel.locator('[data-testid="dream-item"][data-group="clash"]')).toHaveCount(1)
    await panel.getByTestId('dream-done-head').click()
    await panel.getByTestId('dream-done').filter({ hasText: '基线用哪套数据' }).getByRole('button', { name: '撤销' }).click()
    await expect.poll(() => page.evaluate((p) => window.cn.readNote(p).then((n) => n.text), stale.path)).toContain(stale.text)
    await expect(panel.locator('[data-testid="dream-item"][data-group="clash"]')).toHaveCount(2)
    // 忽略：另一条冲突写「已忽略」、收进已处理
    await panel.locator('[data-testid="dream-item"][data-group="clash"]').nth(1).click()
    await expect(head.locator('h1')).toHaveText('酸面包水量')
    await head.getByRole('button', { name: '忽略' }).click()
    await expect(head.getByTestId('dream-state')).toContainText('已忽略')
    // 统计弹层：这晚的 stats
    await panel.getByTestId('dream-stats').click()
    const pop = page.getByTestId('dream-stats-pop')
    await expect(pop.locator('li').first()).toContainText(`${rep.stats!.calls}AI 调用`)
    // 弹层 320 宽（demo .pop），数字一列右对齐
    expect(await page.getByRole('dialog', { name: '统计' }).evaluate((el) => Math.round(el.getBoundingClientRect().width))).toBe(320)
    const rights = await pop.locator('li b').evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().right)))
    expect(new Set(rights).size).toBe(1)
    await expect(pop).toContainText(`${rep.stats!.voided} 处引用校验失败`)
    // 待定每篇最多 1 条、一晚最多 5 条：这晚没列的有几条写一行「N 条 待定排到下一晚」，没有不写
    if (rep.stats!.unsureLeft) await expect(pop).toContainText(`${rep.stats!.unsureLeft} 条待定排到下一晚`)
    else await expect(pop).not.toContainText('待定排到下一晚')
  } finally {
    await run.close()
  }
})

test('词条预览照建好的样子画（每篇一节原话带号码、已过时），「创建词条」就是收下、链回词条的几条冒出来；周记每天一节原话，收下真建那一篇', async () => {
  test.setTimeout(180_000)
  const run = await launch(DREAM205_LAST, { CN_AI_FAKE: '1', CN_FAKE_WIKI: '1', CN_DREAM_NOW: '2026-11-26T01:30:00+01:00' }, (v) => (dream205Settings(v), prepareDream205(v)))
  const { page } = run
  try {
    const rep = await page.evaluate(() => window.cn.dreamNow())
    const e1 = rep.items.find((i) => i.group === 'entry')!
    const secs = e1.entry!.sections!
    await page.getByRole('button', { name: '首页', exact: true }).first().click()
    await page.getByTestId('dream-card').getByRole('button', { name: '查看报告' }).click()
    const panel = panelOf(page)
    const head = page.getByTestId('dream-head')
    // 词条：一行「「地表温度」」+「N 篇提及」；中间「预览」是建好的样子
    const row = panel.locator('[data-testid="dream-item"][data-group="entry"]')
    await expect(row.locator('.r1 .t')).toHaveText(`「${e1.entry!.name}」`)
    await expect(row.locator('.r2')).toHaveText(`${e1.entry!.count} 篇提及`)
    await row.click()
    await expect(head.locator('h1')).toHaveText(`「${e1.entry!.name}」`)
    await expect(head.getByTestId('dream-hint')).toHaveCount(0)
    const pv = page.getByTestId('dream-entry-preview')
    await expect(pv.locator('.pt')).toHaveText(e1.entry!.name)
    await expect(pv.getByTestId('dream-ai')).toContainText(e1.entry!.lead!)
    await expect(pv.locator('h2')).toHaveCount(secs.length)
    const quotes = secs.flatMap((s) => s.quotes)
    await expect(pv.getByTestId('dream-cite')).toHaveText(quotes.map((_, k) => String(k + 1)))
    await expect(pv.locator('.tagc')).toHaveCount(quotes.filter((q) => q.stale).length)
    await expect(pv.getByTestId('dream-entry-timeline')).toHaveText('时间线')
    // 号码点一下出预览浮窗，是那一句所在的那篇
    await pv.getByTestId('dream-cite').first().click()
    await expect(page.getByTestId('peek')).toContainText(quotes[0]!.path.replace(/\.md$/, '').split('/').pop()!)
    await page.keyboard.press('Escape')
    // 创建词条 = 收下这一条：词条页进 main，收进已处理，链回词条的几条冒出来
    const accept = head.getByTestId('dream-change-bar').locator('[data-act="accept"]')
    await expect(accept).toHaveText('创建词条')
    await accept.click()
    // 底栏提示「已收下「地表温度」」：词条名外面不再套一层「」
    await expect(page.getByTestId('toast')).toContainText(`已收下「${e1.entry!.name}」`)
    await expect(page.getByTestId('toast')).not.toContainText('「「')
    await expect(panel.getByTestId('dream-done')).toHaveCount(0)
    await expect(panel.getByTestId('dream-done-head')).toHaveText('已处理 · 1')
    await expect(row).toHaveCount(0)
    const back = panel.locator('[data-testid="dream-item"]').filter({ has: page.locator('.r1 .to', { hasText: e1.entry!.name }) })
    await expect.poll(() => back.count(), { timeout: 30_000 }).toBeGreaterThan(0)
    const pagePath = e1.files.find((p) => p.endsWith(`${e1.entry!.name}.md`))!
    await expect.poll(() => page.evaluate((p) => window.cn.readNote(p).then((n) => n.text, () => ''), pagePath)).toContain(e1.entry!.name)

    // 周记：「＋ 新建 周记/2026-W48」，一页每天一节原话带号码和哪篇
    const w = rep.items.find((i) => i.group === 'week')!
    const wrow = panel.locator('[data-testid="dream-item"][data-group="week"]')
    await expect(wrow.locator('.r1 .t')).toHaveText('周记 W48')
    await wrow.click()
    const wk = page.getByTestId('dream-week')
    await expect(wk.locator('h2')).toHaveText(w.week!.days.map((d) => d.day))
    const wq = w.week!.days.flatMap((d) => d.quotes)
    await expect(wk.locator('.dq')).toHaveCount(wq.length)
    await expect(wk.locator('.dq .src')).toHaveText(wq.map((q) => q.path.replace(/\.md$/, '').split('/').pop()!))
    await expect(page.getByTestId('dream-body')).toContainText(`新建${w.files[0]!.replace(/\.md$/, '')}`)
    // 周记是新建的一页，没有「完整差异」
    await expect(page.getByTestId('dream-whole')).toHaveCount(0)
    await page.keyboard.press('Meta+Enter')
    await expect(head.getByTestId('dream-state')).toContainText('已收下')
    await expect.poll(() => page.evaluate((p) => window.cn.readNote(p).then((n) => n.text, () => ''), w.files[0]!)).toContain(wq[0]!.text)
  } finally {
    await run.close()
  }
})
