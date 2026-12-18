import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { applyEdit } from '../src/edits'
import { TaskVault } from '../src/vault'

// 日程行（规格 task-4wcw1 第 10 节）：现在的画布今日扫库、改旁边的待办时原样跳过，不当待办、一个字不动
const EVENTS = ['- 📅 2026-12-18 14:00–15:00 组会 [地点:: 3 号楼 201] 🔔 提前10分钟 🔁 每周五 🆔 b0g23f', '- 📅 2026-12-20 全天 搬家 🆔 c1d2e3', '- 📅 2026-12-18 22:00 – 2026-12-19 06:00 夜班 🆔 f4g5h6']
const DOC = ['# 待办', '', '- [ ] 吃药 📅 2026-12-18 08:00 🔁 每天 🆔 dm0o45', ...EVENTS, '- [ ] 买菜', ''].join('\n')

let root: string
let v: TaskVault
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'ct-event-'))
  writeFileSync(join(root, '待办.md'), DOC)
  v = new TaskVault(root)
})
afterEach(() => rmSync(root, { recursive: true, force: true }))

it('扫库不收日程行，勾掉、改名旁边的待办时日程行原样留着', async () => {
  await v.scan()
  expect(v.snapshot().tasks.map((t) => t.title)).toEqual(['吃药', '买菜'])
  const tick = await applyEdit(v, { path: '待办.md', line: 2, raw: '- [ ] 吃药 📅 2026-12-18 08:00 🔁 每天 🆔 dm0o45', edit: { op: 'done', done: true } }, '2026-12-18')
  expect(tick.ok).toBe(true)
  const text = readFileSync(join(root, '待办.md'), 'utf8')
  const lines = text.split('\n')
  const buy = lines.findIndex((l) => l === '- [ ] 买菜')
  expect(await applyEdit(v, { path: '待办.md', line: buy, raw: '- [ ] 买菜', edit: { op: 'title', title: '买水果' } }, '2026-12-18')).toMatchObject({ ok: true })
  const after = readFileSync(join(root, '待办.md'), 'utf8').split('\n')
  for (const e of EVENTS) expect(after.filter((l) => l === e)).toHaveLength(1)
  expect(after).toContain('- [ ] 买水果')
  expect(after.filter((l) => l.includes('吃药'))).toHaveLength(2)
})

it('events() 列出库里的日程行（同步到日历、日历页显示用），待办行和代码块里的不算', async () => {
  writeFileSync(join(root, '代码.md'), ['```', '- 📅 2026-12-18 09:00 不是日程', '```', ''].join('\n'))
  await v.scan()
  const evs = v.events()
  expect(evs.map((e) => [e.path, e.line, e.ev.title])).toEqual([
    ['待办.md', 3, '组会'],
    ['待办.md', 4, '搬家'],
    ['待办.md', 5, '夜班'],
  ])
  expect(evs[0]!.raw).toBe(EVENTS[0])
  expect(evs[0]!.ev).toMatchObject({ date: '2026-12-18', start: '14:00', end: '15:00', id: 'b0g23f' })
})
