import { describe, expect, it } from 'vitest'
import { completeTask } from '../src/recur'
import { editLine, scanTasks } from '../src/file'
import { setDate, setTitle } from '../src/edit'
import {
  detachOccurrence,
  formatWhen,
  isEventLine,
  newEventLine,
  occurrenceId,
  occurrences,
  parseEventLine,
  setEventId,
  setEventLocation,
  setEventRemind,
  setEventRepeat,
  setEventTitle,
  setEventWhen,
  setException,
} from '../src/event'
import { parseTaskLine } from '../src/line'

const MEET = '- 📅 2026-12-18 14:00–15:00 组会 [地点:: 3 号楼 201] 🔔 提前10分钟 🔁 每周五 🆔 b0g23f'
const MOVE = '- 📅 2026-12-20 全天 搬家 🆔 c1d2e3'
const NIGHT = '- 📅 2026-12-18 22:00 – 2026-12-19 06:00 夜班 🆔 f4g5h6'

describe('认日程行（规格第 10 节的三种写法）', () => {
  it('定时的：时间、标题、地点、提醒、重复、编号', () => {
    const e = parseEventLine(MEET)!
    expect(e).toMatchObject({
      allDay: false,
      date: '2026-12-18',
      endDate: '2026-12-18',
      start: '14:00',
      end: '15:00',
      title: '组会',
      location: '3 号楼 201',
      remind: '提前10分钟',
      repeat: '每周五',
      id: 'b0g23f',
      except: [],
      origin: null,
    })
    expect(MEET.slice(e.titleStart, e.titleEnd)).toBe('组会')
    expect(MEET.slice(e.whenStart, e.whenEnd)).toBe('2026-12-18 14:00–15:00')
    const id = e.fields.find((f) => f.kind === 'id')!
    expect(MEET.slice(id.valueStart, id.valueEnd)).toBe('b0g23f')
  })

  it('全天的', () => {
    expect(parseEventLine(MOVE)).toMatchObject({ allDay: true, date: '2026-12-20', endDate: '2026-12-20', start: null, end: null, title: '搬家', id: 'c1d2e3' })
  })

  it('跨天的', () => {
    expect(parseEventLine(NIGHT)).toMatchObject({ allDay: false, date: '2026-12-18', endDate: '2026-12-19', start: '22:00', end: '06:00', title: '夜班' })
  })

  it('几天的全天', () => {
    expect(parseEventLine('- 📅 2026-12-20 – 2026-12-22 全天 旅行')).toMatchObject({ allDay: true, date: '2026-12-20', endDate: '2026-12-22', title: '旅行' })
  })

  it('连接号也认「-」「到」，钟点可以不补零', () => {
    expect(parseEventLine('- 📅 2026-12-18 9:00-10:30 早会')).toMatchObject({ start: '09:00', end: '10:30', title: '早会' })
    expect(parseEventLine('- 📅 2026-12-18 14:00到15:00 组会')).toMatchObject({ start: '14:00', end: '15:00' })
    expect(parseEventLine('- 📅 2026-12-18 22:00 到 2026-12-19 06:00 夜班')).toMatchObject({ endDate: '2026-12-19' })
  })

  it('同一天结束不晚于开始：算第二天结束', () => {
    expect(parseEventLine('- 📅 2026-12-18 22:00–06:00 夜班')).toMatchObject({ endDate: '2026-12-19', end: '06:00' })
  })

  it('引用块、缩进、* 列表也认', () => {
    expect(parseEventLine('> - 📅 2026-12-18 14:00–15:00 组会')).toMatchObject({ quote: '> ', title: '组会' })
    expect(parseEventLine('    * 📅 2026-12-18 全天 休息')).toMatchObject({ indent: '    ', bullet: '*' })
  })

  it('不认的：只有日子、只有开始钟点、有方框、日子不对、结束早于开始', () => {
    for (const l of [
      '- 📅 2026-12-18 组会',
      '- 📅 2026-12-18 14:00 组会',
      '- [ ] 📅 2026-12-18 14:00–15:00 组会',
      '- [ ] 组会 📅 2026-12-18 14:00',
      '- 📅 2026-13-40 全天 搬家',
      '- 📅 2026-12-20 – 2026-12-18 全天 搬家',
      '- 📅 2026-12-18 14:00 – 2026-12-18 13:00 组会',
      '- 📅 2026-12-18 全天的事',
      '📅 2026-12-18 全天 搬家',
      '- 搬家 📅 2026-12-18 全天',
    ])
      expect(isEventLine(l), l).toBe(false)
  })

  it('除了、原为', () => {
    expect(parseEventLine(MEET.replace(' 🔔', ' [除了:: 2026-12-25, 2027-01-01] 🔔'))!.except).toEqual(['2026-12-25', '2027-01-01'])
    expect(parseEventLine('- 📅 2026-12-25 15:00–16:00 组会 [原为:: b0g23f 2026-12-25] 🆔 x1')!.origin).toEqual({ id: 'b0g23f', date: '2026-12-25' })
  })
})

describe('写日程行', () => {
  it('三种写法写出来和规格一字不差，读回来一样', () => {
    expect(newEventLine({ title: '组会', date: '2026-12-18', start: '14:00', end: '15:00', location: '3 号楼 201', remind: '提前10分钟', repeat: '每周五', id: 'b0g23f' })).toBe(MEET)
    expect(newEventLine({ title: '搬家', date: '2026-12-20', id: 'c1d2e3' })).toBe(MOVE)
    expect(newEventLine({ title: '夜班', date: '2026-12-18', endDate: '2026-12-19', start: '22:00', end: '06:00', id: 'f4g5h6' })).toBe(NIGHT)
    expect(formatWhen({ date: '2026-12-18', endDate: '2026-12-20', start: '22:00', end: '06:00' })).toBe('2026-12-18 22:00 – 2026-12-20 06:00')
    expect(formatWhen({ date: '2026-12-20', endDate: '2026-12-22' })).toBe('2026-12-20 – 2026-12-22 全天')
  })

  it('改时间只换时间那一段', () => {
    expect(setEventWhen(MEET, { date: '2026-12-19', start: '15:00', end: '16:30' })).toBe(MEET.replace('2026-12-18 14:00–15:00', '2026-12-19 15:00–16:30'))
    expect(setEventWhen(MEET, { date: '2026-12-18', start: '14:00', end: '15:00' })).toBe(MEET)
    expect(setEventWhen(MOVE, { date: '2026-12-21', start: '09:00', end: '10:00' })).toBe('- 📅 2026-12-21 09:00–10:00 搬家 🆔 c1d2e3')
  })

  it('改标题、地点、提醒、重复、编号：别的字一个不动', () => {
    expect(setEventTitle(MEET, '周会')).toBe(MEET.replace('组会', '周会'))
    expect(setEventLocation(MEET, '图书馆')).toBe(MEET.replace('3 号楼 201', '图书馆'))
    expect(setEventLocation(MEET, null)).toBe(MEET.replace(' [地点:: 3 号楼 201]', ''))
    expect(setEventLocation(MOVE, '新家')).toBe('- 📅 2026-12-20 全天 搬家 [地点:: 新家] 🆔 c1d2e3')
    expect(setEventRemind(MEET, null)).toBe(MEET.replace(' 🔔 提前10分钟', ''))
    expect(setEventRepeat(MOVE, '每年')).toBe('- 📅 2026-12-20 全天 搬家 🔁 每年 🆔 c1d2e3')
    expect(setEventId('- 📅 2026-12-20 全天 搬家', 'zz9911')).toBe('- 📅 2026-12-20 全天 搬家 🆔 zz9911')
    expect(setEventTitle('- 📅 2026-12-18 只有日子', 'x')).toBe('- 📅 2026-12-18 只有日子')
  })

  it('重复日程只改一天：原行加 [除了::]，那天另写一行记 [原为::]', () => {
    const r = detachOccurrence(MEET, '2026-12-25', { start: '16:00', end: '17:00' })!
    expect(r.line).toBe(MEET.replace(' 🔔', ' [除了:: 2026-12-25] 🔔'))
    expect(r.single).toBe(`- 📅 2026-12-25 16:00–17:00 组会 [地点:: 3 号楼 201] [原为:: b0g23f 2026-12-25] 🔔 提前10分钟 🆔 ${occurrenceId('b0g23f', '2026-12-25')}`)
    // 两台设备写出同一行
    expect(detachOccurrence(MEET, '2026-12-25', { start: '16:00', end: '17:00' })).toEqual(r)
    expect(setException(r.line, '2027-01-01')).toContain('[除了:: 2026-12-25, 2027-01-01]')
    expect(setException(r.line, '2026-12-25', false)).toBe(MEET)
    expect(detachOccurrence(MOVE, '2026-12-20')).toBeNull()
  })
})

describe('展开重复', () => {
  it('每周五，跳过除了的那天', () => {
    const e = parseEventLine(MEET.replace(' 🔔', ' [除了:: 2026-12-25] 🔔'))!
    expect(occurrences(e, '2026-12-01', '2027-01-08').map((o) => o.start)).toEqual(['2026-12-18T14:00', '2027-01-01T14:00', '2027-01-08T14:00'])
  })
  it('不重复的只有一次；跨天的从前一天延进来也算', () => {
    const e = parseEventLine(NIGHT)!
    expect(occurrences(e, '2026-12-19', '2026-12-19')).toEqual([{ date: '2026-12-18', start: '2026-12-18T22:00', end: '2026-12-19T06:00', allDay: false }])
    expect(occurrences(e, '2026-12-20', '2026-12-31')).toEqual([])
  })
})

describe('现在的画布今日遇到日程行原样跳过', () => {
  const DOC = ['# 待办', '', '- [ ] 交作业 📅 2026-12-18 15:00 🔁 每天 🆔 6zawme', MEET, MOVE, NIGHT, '- 📅 2026-12-18 只有日子的一行', '- [ ] 买菜', ''].join('\n')

  it('不当待办', () => {
    for (const l of [MEET, MOVE, NIGHT]) expect(parseTaskLine(l)).toBeNull()
    expect(scanTasks(DOC).map((t) => t.task.title)).toEqual(['交作业', '买菜'])
  })

  it('勾掉、改旁边的待办，日程行一个字不动', () => {
    const done = completeTask(DOC, 2, '2026-12-18').text
    for (const l of [MEET, MOVE, NIGHT]) expect(done.split('\n')).toContain(l)
    const out = editLine(editLine(DOC, 7, (l) => setTitle(l, '买水果')), 2, (l) => setDate(l, '2026-12-19'))
    expect(out.split('\n').slice(3, 7)).toEqual(DOC.split('\n').slice(3, 7))
    // 待办的改法遇到日程行原样返回
    expect(setTitle(MEET, 'x')).toBe(MEET)
    expect(setDate(MOVE, '2027-01-01')).toBe(MOVE)
  })
})
