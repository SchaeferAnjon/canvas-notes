/**
 * 日程行和系统日历「画布今日」双向同步（规格 task-4wcw1 第 12 节「日历」、第 15 节第 7 条）：
 * 两边加、改、删，整个日历被删，一次少很多，邀请，只改一天，都用假日历走一遍。sync() 照画布今日主进程一步步走。
 */
import { describe, expect, it } from 'vitest'
import { applyEventWriteBacks, type CalBase, type CalFields, type CalItem, claimEventId, eventUrl, type EventSource, idFromEvent, planCal } from '../src/cal-sync'
import { occurrenceId, parseEventLine } from '../src/event'
import { splitLines } from '../src/file'
import { ruleKey } from '../src/rem-import'
import { trashBlock } from '../src/trash'

const PATH = '收件箱/待办.md'
const NOTE = (path: string, line: number) => `canvas-notes://open?file=${encodeURIComponent(path)}&line=${line}`
const T0 = 1_795_300_000_000

interface World {
  text: string
  items: CalItem[]
  base: Record<string, CalBase>
  seq: number
  noteAt: number
}

const sources = (w: World): EventSource[] =>
  splitLines(w.text).flatMap((l, line) => {
    const ev = parseEventLine(l)
    return ev ? [{ id: ev.id, ev, path: PATH, line, modified: w.noteAt }] : []
  })

const fieldsToItem = (f: Partial<CalFields>): Partial<CalItem> => {
  const o: Partial<CalItem> = { ...f } as Partial<CalItem>
  delete (o as { notes?: unknown }).notes
  if (f.notes !== undefined) o.notes = f.notes
  return o
}

function sync(w: World, now: number) {
  const p = planCal({ events: sources(w), items: w.items, base: w.base, now, noteUrl: NOTE, inbox: PATH })
  const before = w.text
  w.text = applyEventWriteBacks(w.text, p.writeBack).text
  for (const t of p.writeBack) {
    if (t.op !== 'trash') continue
    const at = splitLines(w.text).findIndex((l) => parseEventLine(l)?.id === t.id)
    if (at >= 0) w.text = trashBlock(w.text, at, { path: PATH, at: '2026-12-18T10:00:00', by: 'calendar', device: 'MacBook' }).text
  }
  if (w.text !== before) w.noteAt = now
  for (const u of p.update) {
    w.items = w.items.map((x) => (x.eid === u.eid && (x.occurrence ?? undefined) === u.occurrence ? ({ ...x, ...fieldsToItem(u.patch), modified: now } as CalItem) : x))
  }
  for (const r of p.remove) w.items = w.items.filter((x) => !(x.eid === r.eid && (r.span === 'future' || x.occurrence === r.occurrence)))
  for (const [id, b] of p.base) {
    if (b) w.base[id] = b
    else delete w.base[id]
  }
  for (const c of p.create) {
    const eid = `ev${++w.seq}`
    w.items.push({ eid, external: `ext-${eid}`, attendees: false, created: now, modified: now, ...c.fields })
    w.base[c.id] = { eid, external: `ext-${eid}`, title: c.fields.title, when: `${c.fields.allDay ? 'all' : 'time'}|${c.fields.start}|${c.fields.end}`, location: c.fields.location, rules: JSON.stringify([]), notes: c.fields.notes, at: now }
    if (c.fields.rules.length) w.base[c.id]!.rules = planCalRuleKey(c.fields)
  }
  for (const d of p.detach) {
    const s = w.items.find((x) => x.eid === d.eid && !x.occurrence)!
    w.items = w.items.filter((x) => !(x.eid === d.eid && x.occurrence === d.date))
    w.items.push({ ...s, ...d.fields, rules: [], occurrence: d.date, created: now, modified: now })
    w.base[d.id] = { eid: d.eid, external: s.external, title: d.fields.title, when: `${d.fields.allDay ? 'all' : 'time'}|${d.fields.start}|${d.fields.end}`, location: d.fields.location, rules: JSON.stringify([]), notes: d.fields.notes, at: now, occurrence: d.date }
  }
  return p
}

const planCalRuleKey = (f: CalFields) => ruleKey(f.rules)

function settle(w: World, now: number) {
  for (let i = 0; i < 6; i++) {
    const before = JSON.stringify([w.text, w.items])
    sync(w, now + i * 1000)
    if (JSON.stringify([w.text, w.items]) === before) return
  }
}

const MEET = '- 📅 2026-12-18 14:00–15:00 组会 [地点:: 3 号楼 201] 🆔 7g7p9a'
const world = (text: string): World => ({ text, items: [], base: {}, seq: 0, noteAt: T0 })
const ours = (w: World) => w.items.filter((r) => idFromEvent(r.url, r.notes))

describe('笔记这边加、改、删：日历跟着', () => {
  it('加：建一个日程，网址带编号，备注写来自哪篇', () => {
    const w = world(`# 待办\n\n${MEET}\n`)
    settle(w, T0)
    expect(w.items).toHaveLength(1)
    expect(w.items[0]).toMatchObject({ title: '组会', start: '2026-12-18T14:00', end: '2026-12-18T15:00', allDay: false, location: '3 号楼 201', url: eventUrl('7g7p9a'), rules: [] })
    expect(w.items[0]!.notes!.split('\n')[0]).toBe('来自《待办》· 收件箱')
  })
  it('没编号的补一个固定的编号再建', () => {
    const w = world('- 📅 2026-12-20 全天 搬家\n')
    settle(w, T0)
    const id = parseEventLine(w.text.split('\n')[0]!)!.id!
    expect(id).toMatch(/^[a-z0-9]{6}$/)
    expect(w.items[0]).toMatchObject({ allDay: true, start: '2026-12-20', end: '2026-12-20', url: eventUrl(id) })
  })
  it('重复的写成规则', () => {
    const w = world('- 📅 2026-12-18 14:00–15:00 组会 🔁 每周五 🆔 7g7p9a\n')
    settle(w, T0)
    expect(w.items[0]!.rules).toEqual([{ freq: 'weekly', interval: 1, days: [{ day: 6, week: 0 }] }])
  })
  it('改时间、标题：日历跟着改', () => {
    const w = world(`${MEET}\n`)
    settle(w, T0)
    w.text = w.text.replace('14:00–15:00 组会', '16:00–17:30 周会')
    w.noteAt = T0 + 300_000
    settle(w, T0 + 300_000)
    expect(w.items).toHaveLength(1)
    expect(w.items[0]).toMatchObject({ title: '周会', start: '2026-12-18T16:00', end: '2026-12-18T17:30' })
  })
  it('删：日历里也删', () => {
    const w = world(`${MEET}\n`)
    settle(w, T0)
    w.text = ''
    settle(w, T0 + 300_000)
    expect(w.items).toEqual([])
    expect(w.base).toEqual({})
  })
})

describe('日历这边加、改、删：写回笔记', () => {
  it('加（手机上加的，没有网址）：收进 收件箱/待办.md，编号照外部编号算，补上网址', () => {
    const w = world('# 待办\n')
    const r: CalItem = { eid: 'phone-1', external: 'EXT-1', url: null, title: '看牙', allDay: false, start: '2026-12-21T09:00', end: '2026-12-21T10:00', location: '口腔医院', notes: null, rules: [], attendees: false, created: T0, modified: T0 }
    w.items = [r]
    settle(w, T0 + 60_000)
    const id = claimEventId(r)
    expect(w.text).toBe(`# 待办\n\n- 📅 2026-12-21 09:00–10:00 看牙 [地点:: 口腔医院] 🆔 ${id}\n`)
    expect(w.items).toHaveLength(1)
    expect(w.items[0]!.url).toBe(eventUrl(id))
  })
  it('改：拖到别的时间、改名写回那一行，别的字不动', () => {
    const w = world(`${MEET}\n`)
    settle(w, T0)
    w.items = w.items.map((x) => ({ ...x, start: '2026-12-19T10:00', end: '2026-12-19T11:00', title: '组会（改）', modified: T0 + 300_000 }))
    settle(w, T0 + 400_000)
    expect(w.text).toBe('- 📅 2026-12-19 10:00–11:00 组会（改） [地点:: 3 号楼 201] 🆔 7g7p9a\n')
  })
  it('删：头一次不见先等，隔一分钟两次都不在才删那一行（进最近删除）', () => {
    const w = world(`${MEET}\n- [ ] 买菜\n`)
    settle(w, T0)
    w.items = []
    const p1 = sync(w, T0 + 100_000)
    expect(w.text).toContain('组会')
    expect(p1.notices).toEqual([])
    const p2 = sync(w, T0 + 170_000)
    expect(p2.notices).toEqual([{ kind: 'deleted', id: '7g7p9a', title: '组会' }])
    expect(w.text).toBe('- [ ] 买菜\n')
  })
  it('日程挪到很远（不在今天前后一年里）：调用的人按 eventIdentifier 补查到了，就是改期，不删', () => {
    const w = world(`${MEET}\n`)
    settle(w, T0)
    w.items = w.items.map((x) => ({ ...x, start: '2028-03-01T14:00', end: '2028-03-01T15:00', modified: T0 + 300_000 }))
    settle(w, T0 + 400_000)
    expect(w.text).toBe('- 📅 2028-03-01 14:00–15:00 组会 [地点:: 3 号楼 201] 🆔 7g7p9a\n')
  })
  it('两边都改、差不到一分钟：以笔记为准，提示一次', () => {
    const w = world(`${MEET}\n`)
    settle(w, T0)
    w.text = w.text.replace('组会', '笔记里改的')
    w.noteAt = T0 + 300_000
    w.items = w.items.map((x) => ({ ...x, title: '日历里改的', modified: T0 + 310_000 }))
    const p = sync(w, T0 + 320_000)
    expect(p.notices).toEqual([{ kind: 'conflict', id: '7g7p9a', title: '笔记里改的' }])
    settle(w, T0 + 330_000)
    expect(w.items[0]!.title).toBe('笔记里改的')
  })
})

describe('保护', () => {
  const many = Array.from({ length: 6 }, (_, i) => `- 📅 2026-12-2${i} 全天 第${i}件 🆔 e${i}e${i}e${i}`).join('\n') + '\n'
  it('整个日历被删了（调用的人重建日历、清掉记录）：全部放回去，笔记不删', () => {
    const w = world(many)
    settle(w, T0)
    w.items = []
    w.base = {}
    settle(w, T0 + 300_000)
    expect(ours(w)).toHaveLength(6)
    expect(w.text).toBe(many)
  })
  it('一次少了 5 条以上而且超过一半（iCloud 还没传完）：不当删除，放回去，提示一次', () => {
    const w = world(many)
    settle(w, T0)
    w.items = w.items.slice(0, 1)
    const p = sync(w, T0 + 300_000)
    expect(p.notices).toEqual([{ kind: 'massGone', n: 5 }])
    expect(p.create).toHaveLength(5)
    sync(w, T0 + 400_000)
    expect(w.text).toBe(many)
    expect(ours(w)).toHaveLength(6)
  })
  it('邀请（有参与者）：不收进笔记，不改它', () => {
    const w = world('# 待办\n')
    const inv: CalItem = { eid: 'inv', external: 'EXT-INV', url: null, title: '项目评审', allDay: false, start: '2026-12-22T10:00', end: '2026-12-22T11:00', location: null, notes: null, rules: [], attendees: true, created: T0, modified: T0 }
    w.items = [inv]
    const p = sync(w, T0 + 60_000)
    expect(p.writeBack).toEqual([])
    expect(p.update).toEqual([])
    expect(w.items).toEqual([inv])
  })
  it('写不出的重复规则（每月第二个周二）：不收，只显示', () => {
    const w = world('# 待办\n')
    w.items = [{ eid: 'x', external: 'EXT-X', url: null, title: '例会', allDay: false, start: '2026-12-08T10:00', end: '2026-12-08T11:00', location: null, notes: null, rules: [{ freq: 'monthly', interval: 1, days: [{ day: 3, week: 2 }] }], attendees: false, created: T0, modified: T0 }]
    expect(sync(w, T0 + 60_000).writeBack).toEqual([])
  })
})

describe('重复日程只改一天', () => {
  const SERIES = '- 📅 2026-12-18 14:00–15:00 组会 🔁 每周五 🆔 b0g23f'
  it('日历里只改了 12-25 那一次：笔记原行加 [除了::]，下面写一行那一天，日历那一次的网址换成那一行的编号', () => {
    const w = world(`${SERIES}\n`)
    settle(w, T0)
    const s = w.items[0]!
    w.items.push({ ...s, start: '2026-12-25T16:00', end: '2026-12-25T17:00', rules: [], occurrence: '2026-12-25', created: T0 + 300_000, modified: T0 + 300_000 })
    settle(w, T0 + 400_000)
    const one = occurrenceId('b0g23f', '2026-12-25')
    expect(w.text).toBe(`- 📅 2026-12-18 14:00–15:00 组会 [除了:: 2026-12-25] 🔁 每周五 🆔 b0g23f\n- 📅 2026-12-25 16:00–17:00 组会 [原为:: b0g23f 2026-12-25] 🆔 ${one}\n`)
    expect(w.items.find((x) => x.occurrence)!.url).toBe(eventUrl(one))
    expect(w.items).toHaveLength(2)
  })
  it('笔记里只改一天（另写一行 [原为::]）：日历里那个系列的那一次改成这样', () => {
    const w = world(`${SERIES}\n`)
    settle(w, T0)
    const one = occurrenceId('b0g23f', '2026-12-25')
    w.text = `- 📅 2026-12-18 14:00–15:00 组会 [除了:: 2026-12-25] 🔁 每周五 🆔 b0g23f\n- 📅 2026-12-25 16:00–17:00 组会 [原为:: b0g23f 2026-12-25] 🆔 ${one}\n`
    w.noteAt = T0 + 300_000
    settle(w, T0 + 300_000)
    const d = w.items.find((x) => x.occurrence === '2026-12-25')!
    expect(d).toMatchObject({ eid: w.items[0]!.eid, start: '2026-12-25T16:00', url: eventUrl(one) })
    expect(w.items).toHaveLength(2)
  })
})
