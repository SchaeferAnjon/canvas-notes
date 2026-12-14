/**
 * task-k0v8u 梦游界面重新设计，底层 A 线的数据（不画界面，界面线另测）：窗口不上屏（CN_E2E=1），假 AI（CN_AI_FAKE=1、CN_FAKE_WIKI=1），
 * demo 那份样本库（e2e/fixtures/dream205.ts），梦游的「现在」定在 2026-11-26 01:30。
 * - 现在梦游 → 报告里冲突 2 条（基线用哪套数据、酸面包水量：几句按先后、没跟着改的那句、AI 一句、时间线 id）、双链 / 归类 / 重复的原句、链到的那一句、
 *   AI 一句、逐句比；统计（AI 调用按模型、引用校验失败 0）；「查看日志」在访达里显示那一晚的日志；
 * - 时间线：「基线用哪套数据」6 处，点开就有（不问 AI）；
 * - 小论文计划开在编辑器里、在别的行打着字，调「编辑」改第 4 行 → 文件真变了、git 多一次「梦游：更新 小论文计划 第 4 行」、
 *   编辑器拿到新字、打的字还在；时间线 7 处；
 * - 撤回 → 文件那一行回去、时间线回到 6 处、这条回到待处理。
 */
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test } from '@playwright/test'
import { editorText, launch, openNote, pane, type Running, waitSaved } from './app'
import { BCN, BCN_CLIP, DAY24, DREAM205_LAST, MEET20, MEET24, PLAN, prepareDream205, RECIPE, REVIEW, STARTER, dream205Settings } from './fixtures/dream205'

const git = (vault: string, ...a: string[]) => execFileSync('git', ['-C', vault, '-c', 'core.quotepath=false', ...a], { encoding: 'utf8' })
const read = (vault: string, p: string) => readFileSync(join(vault, p), 'utf8')
const FIXED = '先用地面气象站的数据跑基线，站点数据已下好。'

let run: Running
test.afterEach(async () => run?.close())

test('梦游一次的数据：冲突、原句、链到的那一句、AI 一句、重复、统计、时间线；编辑没跟着改的那句一次提交、时间线多一处、撤回回去', async () => {
  test.setTimeout(240_000)
  run = await launch(DREAM205_LAST, { CN_AI_FAKE: '1', CN_FAKE_WIKI: '1', CN_DREAM_NOW: '2026-11-26T01:30:00+01:00' }, (v) => (dream205Settings(v), prepareDream205(v)))
  const { page, vault } = run

  const r = await page.evaluate(() => window.cn.dreamNow())
  const groups = r.items.map((i) => i.group)
  // demo 那 11 条：冲突 2、词条 1、双链 3、归类 2、重复 1、周记 1、待定 1（词条、周记是底层 B 线的）
  expect(groups.filter((g) => g === 'clash')).toHaveLength(2)
  expect(groups.filter((g) => g === 'link')).toHaveLength(3)
  expect(groups.filter((g) => g === 'unsure')).toHaveLength(1)
  expect(groups.filter((g) => g === 'file')).toHaveLength(2)
  expect(groups.filter((g) => g === 'dup')).toHaveLength(1)
  expect(groups[0]).toBe('clash')

  // 冲突
  const [c1, c2] = r.items.filter((i) => i.group === 'clash')
  expect(c1!.title).toBe('基线用哪套数据')
  expect(c1!.commit).toBeNull()
  expect(c1!.say).toBe('已改为地面站，小论文计划第 4 行未更新')
  expect(c1!.clash).toMatchObject({ topic: '基线用哪套数据', change: '卫星 → 地面站' })
  expect(c1!.clash!.quotes.map((q) => `${q.path}:${q.line}${q.stale ? ' 未更新' : ''}`)).toEqual([`${MEET24}:5`, `${PLAN}:4 未更新`, `${MEET24}:9`])
  expect(c1!.clash!.quotes.every((q) => typeof q.when === 'number')).toBe(true)
  expect(c1!.clash!.timeline).toBeTruthy()
  expect(c2!.title).toBe('酸面包水量')
  expect(c2!.clash!.change).toBe('75% → 72%')
  expect(c2!.clash!.quotes.map((q) => `${q.path}:${q.line}${q.stale ? ' 未更新' : ''}`)).toEqual([`${RECIPE}:3 未更新`, `${DAY24}:3`])

  // 双链：你的原句、链到的那一句、AI 一句
  const l3 = r.items.find((i) => i.group === 'link' && i.own?.path === PLAN)!
  expect(l3.own).toMatchObject({ line: 3, words: ['留一站点验证'] })
  expect(l3.target).toMatchObject({ path: REVIEW, heading: '§3.2 留一站点验证', line: 5 })
  expect(l3.say).toBe('这一节专讲它')
  expect(r.items.filter((i) => i.group === 'link' && i.own?.path === DAY24).map((i) => i.say)).toEqual(['就是这篇', '就是这篇'])
  expect(r.items.find((i) => i.group === 'unsure')!.say).toBe('可能只是随口一提')
  // 归类、重复
  const f1 = r.items.find((i) => i.move?.from === STARTER)!
  expect(f1.own).toMatchObject({ path: STARTER, line: 3 })
  expect(f1.say).toBe('和《酸面包配方》同类')
  const d = r.items.find((i) => i.group === 'dup')!
  expect(d.files).toEqual([BCN, BCN_CLIP])
  expect(d.dup).toEqual({ same: ['第一天去圣家堂，要提前在官网订票。', '第二天走哥特区和兰布拉大道。'], onlyA: [], onlyB: ['第三天去奎尔公园。'] })

  // 统计
  expect(r.stats!.calls).toBeGreaterThan(5)
  expect(r.stats!.byModel.reduce((n, x) => n + x.n, 0)).toBe(r.stats!.calls)
  expect(r.stats!.voided).toBe(0)
  expect(r.stats!.cut).toBe(0)
  await page.evaluate(() => window.cn.dreamShowLog())
  const shown = await run.app.evaluate(() => (globalThis as unknown as { cnScreen: string[] }).cnScreen.join('\n'))
  // 一晚早上 6 点换天：11-26 01:30 算 11-25 那一晚
  const logFile = /在访达中显示 (.*\/2026-11-25\.log)/.exec(shown)?.[1]
  expect(logFile).toBeTruthy()
  expect(readFileSync(logFile!, 'utf8').trim().split('\n')).toHaveLength(r.stats!.calls)

  // 时间线：点开就有，6 处
  const infos = await page.evaluate(() => window.cn.dreamTimelines())
  expect(infos.map((t) => t.name).sort()).toEqual(['地表温度', '基线用哪套数据', '酸面包水量'].sort())
  const t1 = (await page.evaluate((id) => window.cn.dreamTimeline(id), c1!.clash!.timeline!))!
  expect(t1.nodes.map((n) => `${n.path}:${n.line} ${n.step}`)).toEqual([`${MEET20}:7 raise`, `${MEET24}:5 change`, `${PLAN}:4 open`, `${MEET24}:9 change`, `日记/2026-11-25.md:3 keep`, `${PLAN}:3 change`])

  // 编辑没跟着改的那句：小论文计划开着；第 5 行末尾打的字已经存了（界面点「保存」前先存所有开着的），标题后面又打了几个字还没存
  await openNote(page, '小论文计划')
  await pane(page).locator('.cm-line').filter({ hasText: '等周老师看完数据清单' }).click()
  await page.keyboard.press('End')
  await page.keyboard.type('（补）')
  await waitSaved(page)
  await pane(page).locator('.cm-line').filter({ hasText: /^小论文计划$/ }).click()
  await page.keyboard.press('End')
  await page.keyboard.type('草稿')
  const before = read(vault, PLAN)
  const { report, commit } = await page.evaluate(([id, text]) => window.cn.dreamFixLine(id, text), [c1!.id, FIXED] as const)
  expect(commit).toBeTruthy()
  expect(git(vault, 'log', '-1', '--format=%s', commit!).trim()).toBe('梦游：更新 小论文计划 第 4 行')
  // 那次提交只改了第 4 行（和时间线）：存了的「（补）」先提交了，没存的「草稿」不在里面
  const diff = git(vault, 'show', commit!, '--', PLAN)
  expect(diff).toContain('+- ' + FIXED)
  expect(diff).not.toContain('草稿')
  expect(git(vault, 'show', '--name-only', '--format=', commit!).trim().split('\n').sort()).toEqual(['.canvas-notes/梦游/时间线.json', PLAN].sort())
  const fixed = report.items.find((i) => i.id === c1!.id)!
  expect(fixed.state).toBe('taken')
  expect(fixed.taken).toBe(commit)
  expect(fixed.clash!.fixed).toBe(FIXED)
  // 编辑器拿到新字，正在打的字还在；存盘以后都在文件里
  await expect.poll(() => editorText(page)).toContain('- ' + FIXED)
  expect(await editorText(page)).toContain('# 小论文计划草稿')
  expect(await editorText(page)).toContain('等周老师看完数据清单再定先跑哪一套。（补）')
  await waitSaved(page)
  await expect.poll(() => read(vault, PLAN)).toContain('草稿')
  expect(read(vault, PLAN).split('\n')[3]).toBe('- ' + FIXED)
  expect(before.split('\n')[3]).toBe('- 先读完城市热岛综述再定用卫星还是站点。')
  // 时间线 7 处，最后一处是刚改的那句
  const t1b = (await page.evaluate((id) => window.cn.dreamTimeline(id), c1!.clash!.timeline!))!
  expect(t1b.nodes).toHaveLength(7)
  expect(t1b.nodes[6]).toMatchObject({ path: PLAN, line: 4, quote: FIXED, step: 'change', fresh: true })
  expect(t1b.now).toBe('地面站（11-24 组会）')

  // 撤回：那一行回去（打的字照留着），时间线回到 6 处，这条回到待处理
  const back = await page.evaluate(([id, taken]) => window.cn.dreamUndo({ ids: [id], taken }), [c1!.id, commit!] as const)
  expect(back.commit).toBeTruthy()
  expect(read(vault, PLAN).split('\n')[3]).toBe('- 先读完城市热岛综述再定用卫星还是站点。')
  expect(read(vault, PLAN)).toContain('（补）')
  expect(read(vault, PLAN)).toContain('草稿')
  expect((await page.evaluate((id) => window.cn.dreamTimeline(id), c1!.clash!.timeline!))!.nodes).toHaveLength(6)
  const again = back.report.items.find((i) => i.id === c1!.id)!
  expect(again.state).toBe('pending')
  expect(again.clash!.fixed).toBeUndefined()
  // 撤回由监听报给编辑器；机器忙时监听对账要好几秒（几条线一起跑时 5 秒等不到）
  await expect.poll(() => editorText(page), { timeout: 20_000 }).toContain('- 先读完城市热岛综述再定用卫星还是站点。')
})
