/**
 * 重复的待办交给系统重复（用户 12-18 选「交给系统重复」，规格 task-4wcw1 第 12 节「重复」）。
 * 苹果没写清楚在提醒事项里勾掉一条重复的提醒后数据怎么变（EventKit 文档只说「勾掉后下一次那一条才拿得到」），
 * 下面把可能的几种都用假提醒事项走一遍，每种都要收敛成：库里勾掉那一行、下面一行下一次，提醒事项里一条没勾的指着下一次。
 *   A 原来那条到期挪到下一次，另生成一条已完成的（提醒事项 App 自己勾的样子）
 *   B 原来那条勾上了（规则留着或没了），另生成一条没勾的下一次
 *   C 原来那条勾上了，没有下一次（系列到头）
 *   D 原来那条到期挪到下一次，没有已完成的那条
 */
import { describe, expect, it } from 'vitest'
import { scanTasks } from '../src/file'
import { applyWriteBacks, claimId, type MirrorBase, mirrorSource, type MirrorSource, mirrorUrl, planMirror, type RemItem } from '../src/mirror'
import { claimLines, ruleKey } from '../src/rem-import'
import { nextId } from '../src/recur'
import { appendLines } from '../src/file'

const NOTE = (path: string, line: number) => `canvas-notes://open?file=${encodeURIComponent(path)}&line=${line}`
const PATH = '收件箱/待办.md'
const T0 = 1_795_300_000_000
const DAILY = [{ freq: 'daily' as const, interval: 1 }]

function sources(text: string): MirrorSource[] {
  const ts = scanTasks(text)
  const done = new Set(ts.filter((t) => t.task.done || t.task.cancelled).map((t) => t.line))
  return ts.map((t) =>
    mirrorSource({ ...t.task, path: PATH, line: t.line, parent: t.parent === null ? null : `${PATH}#${t.parent}`, subs: t.children.map((n) => `${PATH}#${n}`) }, (k) => done.has(Number(k.split('#')[1])), T0, (k) => ts.find((x) => x.line === Number(k.split('#')[1]))?.task.title ?? null),
  )
}

interface World {
  text: string
  items: RemItem[]
  base: Record<string, MirrorBase>
  seq: number
}

function sync(w: World, now: number, today: string) {
  const p = planMirror({ tasks: sources(w.text), items: w.items, base: w.base, now, noteUrl: NOTE, today })
  w.text = applyWriteBacks(w.text, p.writeBack, today, () => 'zzzzzz').text
  for (const u of p.update) w.items = w.items.map((x) => (x.rid === u.rid ? ({ ...x, ...u.patch, modified: now } as RemItem) : x))
  const gone = new Set(p.remove.map((r) => r.rid))
  w.items = w.items.filter((x) => !gone.has(x.rid))
  for (const [id, b] of p.base) {
    if (b) w.base[id] = b
    else delete w.base[id]
  }
  for (const c of p.create) {
    const rid = `r${++w.seq}`
    w.items.push({ rid, ...c.fields, completedAt: null, created: now, modified: now })
    w.base[c.id] = { rid, title: c.fields.title, due: c.fields.due, done: false, priority: c.fields.priority, alarms: JSON.stringify(c.fields.alarms), notes: c.fields.notes, at: now, ...(c.fields.rules.length ? { rules: ruleKey(c.fields.rules) } : {}) }
  }
  return p
}

/** 跑到不再变（最多 5 遍） */
function settle(w: World, now: number, today: string) {
  for (let i = 0; i < 5; i++) {
    const before = JSON.stringify([w.text, w.items])
    sync(w, now + i * 1000, today)
    if (JSON.stringify([w.text, w.items]) === before) return
  }
}

const open = (w: World) => w.items.filter((r) => !r.completed)
const lines = (w: World) => w.text.split('\n').filter((l) => l.startsWith('- ['))

/** 在提醒事项里勾掉那一条重复的（几种可能的结果） */
function tickInReminders(w: World, how: 'A' | 'B' | 'C' | 'D', now: number) {
  const r = open(w)[0]!
  const next = '2026-12-19 08:00'
  const copy = (p: Partial<RemItem>): RemItem => ({ ...r, rid: `r${++w.seq}`, created: now, modified: now, ...p })
  const at = '2026-12-18T08:05'
  if (how === 'A') {
    w.items = w.items.map((x) => (x.rid === r.rid ? { ...x, due: next, modified: now } : x))
    w.items.push(copy({ completed: true, completedAt: at, rules: [] }))
  } else if (how === 'B') {
    w.items = w.items.map((x) => (x.rid === r.rid ? { ...x, completed: true, completedAt: at, rules: [], modified: now } : x))
    w.items.push(copy({ due: next }))
  } else if (how === 'C') {
    w.items = w.items.map((x) => (x.rid === r.rid ? { ...x, completed: true, completedAt: at, modified: now } : x))
  } else {
    w.items = w.items.map((x) => (x.rid === r.rid ? { ...x, due: next, modified: now } : x))
  }
}

const START = '# 待办\n\n- [ ] 吃药 📅 2026-12-18 08:00 🔔 准时 🔁 每天 🆔 dm0o45\n'
const fresh = (): World => ({ text: START, items: [], base: {}, seq: 0 })

describe('重复的写成系统的规则', () => {
  it('镜像出去：一条带「每天」规则的提醒；不按次各建一条', () => {
    const w = fresh()
    settle(w, T0, '2026-12-18')
    expect(w.items).toHaveLength(1)
    expect(w.items[0]!.rules).toEqual(DAILY)
  })
  it('「做完后」的系统没有：不写规则，只放下一次那一条', () => {
    const w: World = { ...fresh(), text: '- [ ] 浇花 📅 2026-12-18 09:00 🔔 准时 🔁 每3天（做完后） 🆔 jh7k2p\n' }
    settle(w, T0, '2026-12-18')
    expect(w.items[0]!.rules).toEqual([])
  })
})

describe('在提醒事项里勾掉一次：四种可能的结果都收敛成一行一条', () => {
  for (const how of ['A', 'B', 'C', 'D'] as const) {
    it(`结果 ${how}`, () => {
      const w = fresh()
      settle(w, T0, '2026-12-18')
      tickInReminders(w, how, T0 + 600_000)
      settle(w, T0 + 700_000, '2026-12-18')
      const y = nextId('dm0o45', '2026-12-19')
      expect(lines(w)).toEqual([`- [x] 吃药 📅 2026-12-18 08:00 🔔 准时 🔁 每天 🆔 dm0o45 ✅ 2026-12-18`, `- [ ] 吃药 📅 2026-12-19 08:00 🔔 准时 🔁 每天 🆔 ${y}`])
      // 提醒事项里没勾的只有一条，指着下一次、带着规则
      expect(open(w)).toHaveLength(1)
      expect(open(w)[0]).toMatchObject({ url: mirrorUrl(y), due: '2026-12-19 08:00', rules: DAILY })
      expect(Object.keys(w.base).filter((k) => !w.base[k]!.done)).toEqual([y])
      // 再同步几遍也不变
      const snap = JSON.stringify([w.text, w.items])
      settle(w, T0 + 900_000, '2026-12-18')
      expect(JSON.stringify([w.text, w.items])).toBe(snap)
    })
  }
  it('D 那种和手动改期分得开：到期挪到不是规则的下一次，是改期（写回日子，不勾）', () => {
    const w = fresh()
    settle(w, T0, '2026-12-18')
    w.items = w.items.map((x) => ({ ...x, due: '2026-12-18 10:00', modified: T0 + 600_000 }))
    settle(w, T0 + 700_000, '2026-12-18')
    expect(lines(w)).toEqual(['- [ ] 吃药 📅 2026-12-18 10:00 🔔 准时 🔁 每天 🆔 dm0o45'])
  })
})

describe('在画布今日里勾掉：提醒事项那一条换成指着下一次，不勾、不另建', () => {
  it('一条提醒、规则还在', () => {
    const w = fresh()
    settle(w, T0, '2026-12-18')
    const rid = w.items[0]!.rid
    // 画布今日勾掉（completeTask 写出下一次那一行）
    w.text = applyWriteBacks(w.text, [{ op: 'tick', id: 'dm0o45', path: PATH, line: 2, title: '吃药', date: '2026-12-18' }], '2026-12-18', () => 'x').text
    settle(w, T0 + 600_000, '2026-12-18')
    const y = nextId('dm0o45', '2026-12-19')
    expect(w.items).toHaveLength(1)
    expect(w.items[0]).toMatchObject({ rid, completed: false, url: mirrorUrl(y), due: '2026-12-19 08:00', rules: DAILY })
  })
})

describe('Siri 说的「每天」收进来不丢', () => {
  it('认领时照规则写 🔁', () => {
    const r: RemItem = { rid: 's1', title: '吃药', notes: null, url: null, due: '2026-12-18 08:00', completed: false, completedAt: null, priority: 0, alarms: [{ offset: 0 }], created: T0, modified: T0, rules: DAILY, external: 'EXT-SIRI' }
    const id = claimId(r)
    expect(claimLines(r, id)[0]).toBe(`- [ ] 吃药 📅 2026-12-18 08:00 🔔 准时 🔁 每天 🆔 ${id}`)
    expect(claimLines({ ...r, rules: [{ freq: 'monthly', interval: 1, days: [{ day: 3, week: 2 }] }] }, id)).toEqual([`- [ ] 吃药 📅 2026-12-18 08:00 🔔 准时 🆔 ${id}`, '    > 原来的重复：每月第2个周二'])
    expect(appendLines('', claimLines(r, id)).text).toContain('🔁 每天')
  })
})

describe('子任务自己有钟点：进提醒事项，备注写属于哪一条', () => {
  it('三个排好钟点的子任务都进去', () => {
    const w: World = { ...fresh(), text: '- [ ] 准备组会 📅 2026-12-18 ⏫\n    - [ ] 整理三张实验图 📅 2026-12-18 08:30 🔔 准时 🆔 n26eg2\n    - [ ] 写汇报提纲 📅 2026-12-18 11:30 🔔 准时 🆔 mhpj8t\n    - [ ] 对着幻灯片讲一遍 📅 2026-12-18 13:00 🔔 准时 🆔 sh4foj\n' }
    settle(w, T0, '2026-12-18')
    expect(w.items.map((r) => r.title)).toEqual(['整理三张实验图', '写汇报提纲', '对着幻灯片讲一遍'])
    expect(w.items.every((r) => r.notes!.startsWith('属于：准备组会\n'))).toBe(true)
  })
})
