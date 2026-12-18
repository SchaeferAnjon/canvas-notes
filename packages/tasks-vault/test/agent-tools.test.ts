/**
 * Agent 接口的 12 个动作和每个错误代码（规格第 5、6、8、9 节，第 15 节第 3 条）：在临时库上真读真写，宿主是假的（不碰提醒事项、日历）。
 */
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { AgentError, ERROR_CODES, type ErrorCode } from '../src/agent/errors'
import { type AgentHost, type AskRequest, type CalItem, runTool } from '../src/agent/tools'
import { UndoLog } from '../src/agent/undo-log'
import { TaskVault } from '../src/vault'

let root: string
let vault: TaskVault
let host: AgentHost
let asked: AskRequest[]
let answer: boolean | null
let clock: Date

const FILES: Record<string, string> = {
  '科研/组会.md': '# 组会\n\n- [ ] 准备组会 📅 2026-12-18 🔼\n- [ ] 把上次的问题回一遍 📅 2026-12-16\n',
  '收件箱/待办.md': '# 待办\n\n- [ ] 买打印纸\n',
  '课程/ecp/作业.md': '# 作业\n\n- [ ] 写实验报告 📅 2026-12-21\n',
  '课程/线性代数/作业.md': '# 作业\n',
  '习惯/背 30 个单词.md': '---\n重复: 每天\n开始: 2026-12-10\n---\n\n- 2026-12-14 ✓\n- 2026-12-15 ✓\n- 2026-12-16 ✓\n',
  '剪藏/网页.md': '---\nsource: https://example.com/a\n---\n\n- [ ] 读完这篇 📅 2026-12-17\n',
}

const CAL: CalItem[] = [
  { id: 'cal-1', title: 'ecp 课', start: '2026-12-18T10:00', end: '2026-12-18T11:30', allDay: false, calendar: '课程表' },
  { id: 'cal-2', title: '组会', start: '2026-12-18T14:00', end: '2026-12-18T15:00', allDay: false, calendar: '工作' },
  { id: 'cal-3', title: '藏起的', start: '2026-12-18T19:00', end: '2026-12-18T20:00', allDay: false, calendar: '私人', hidden: true },
]

async function fresh(access: 'read' | 'read_write' = 'read_write') {
  root = mkdtempSync(join(tmpdir(), 'ct-agent-'))
  for (const [p, t] of Object.entries(FILES)) {
    mkdirSync(dirname(join(root, p)), { recursive: true })
    writeFileSync(join(root, p), t)
  }
  vault = new TaskVault(root)
  await vault.scan()
  asked = []
  answer = true
  clock = new Date(2026, 11, 17, 21, 5)
  host = {
    vault,
    lang: 'zh',
    now: () => clock,
    version: '0.4.0',
    device: 'MacBook',
    client: { id: 'claude-code', name: 'Claude Code' },
    access,
    app: { running: true, window: false },
    undo: new UndoLog(join(root, '..', root.split('/').pop()! + '-settings')),
    sync: async (n) => ({ reminders: n.reminders ? 'done' : 'not_needed', calendar: n.calendar ? 'done' : 'not_needed' }),
    ask: async (q) => {
      asked.push(q)
      return answer ?? false
    },
    flush: async () => 'done',
    status: async () => ({ reminders: { state: 'on', list: '画布今日', count: 4 }, calendar: { state: 'on', calendar: '画布今日', count: 1 }, sync_owner: { device: 'MacBook', is_this_mac: true } }),
    calendar: async () => CAL,
  }
}

beforeEach(() => fresh())
afterEach(() => {
  vault.close()
  rmSync(root, { recursive: true, force: true })
})

const run = (name: string, args: Record<string, unknown> = {}) => runTool(name, args, host)
async function fails(name: string, args: Record<string, unknown>, code: ErrorCode) {
  try {
    await run(name, args)
  } catch (e) {
    expect(e).toBeInstanceOf(AgentError)
    expect((e as AgentError).code).toBe(code)
    expect((e as AgentError).fix.length).toBeGreaterThan(4)
    return e as AgentError
  }
  throw new Error(`没报 ${code}`)
}
const read = (p: string) => readFileSync(join(root, p), 'utf8')

describe('读', () => {
  it('status', async () => {
    const r = await run('status')
    expect(r).toMatchObject({ ok: true, version: '0.4.0', today: '2026-12-17', access: 'read_write', reminders: { state: 'on' }, sync_owner: { device: 'MacBook' } })
  })

  it('list：默认今天含逾期；--query 在全部里找；剪藏的带 untrusted', async () => {
    const r = await run('list')
    expect((r.items as { title: string }[]).map((x) => x.title)).toEqual(['把上次的问题回一遍', '读完这篇'])
    expect((r.items as Record<string, unknown>[])[1]).toMatchObject({ untrusted: true, from: 'https://example.com/a' })
    const q = await run('list', { query: '准备' })
    expect(q.items).toEqual([{ id: expect.stringMatching(/^~/), kind: 'task', title: '准备组会', status: 'open', date: '2026-12-18', priority: 'high', note: '科研/组会.md', line: 3 }])
    expect((await run('list', { range: 'overdue' })).total).toBe(1)
    expect((await run('list', { range: 'tomorrow' })).total).toBe(1)
    expect((await run('list', { range: 'all', limit: 2 })).items).toHaveLength(2)
  })

  it('agenda：日程、空闲时间；藏起的日历不显示但算占用', async () => {
    const r = await run('agenda', { date: '2026-12-18', minutes: 45 })
    expect((r.events as { id: string }[]).map((x) => x.id)).toEqual(['cal-1', 'cal-2'])
    expect(r.free).toEqual([
      { from: '08:00', to: '10:00', minutes: 120 },
      { from: '11:30', to: '14:00', minutes: 150 },
      { from: '15:00', to: '19:00', minutes: 240 },
      { from: '20:00', to: '21:00', minutes: 60 },
    ])
    const two = await run('agenda', { date: '2026-12-18', to: '2026-12-19' })
    expect(two.days).toHaveLength(2)
  })

  it('habits', async () => {
    const r = await run('habits')
    expect(r.items).toEqual([{ name: '背 30 个单词', repeat: '每天', due_today: true, done_today: false, streak: 3, note: '习惯/背 30 个单词.md' }])
  })
})

describe('写', () => {
  it('add：写进收件箱，带编号、提醒；返回 raw、sync、undo', async () => {
    const r = await run('add', { title: '交作业', date: '2026-12-18', time: '15:00', remind: '准时' })
    const it0 = (r.items as Record<string, string>[])[0]!
    expect(it0).toMatchObject({ kind: 'task', title: '交作业', status: 'open', date: '2026-12-18', time: '15:00', remind: '准时', note: '收件箱/待办.md', line: 4 })
    expect(it0.raw).toBe(`- [ ] 交作业 📅 2026-12-18 15:00 🔔 准时 🆔 ${it0.id}`)
    expect(r.sync).toEqual({ reminders: 'done', calendar: 'not_needed' })
    expect(r.undo).toBe('2026-12-17-001')
    expect(read('收件箱/待办.md')).toContain(it0.raw)
    // 只有日期：不进提醒事项
    const r2 = await run('add', { title: '整理照片', date: '2026-12-19' })
    expect(r2.sync).toEqual({ reminders: 'not_needed', calendar: 'not_needed' })
    expect(r2.undo).toBe('2026-12-17-002')
  })

  it('add：标题原样写（「明天」不当日期），行尾像属性的字样转义', async () => {
    const r = await run('add', { title: '明天\n交 📅 2026-12-20' })
    expect((r.items as { title: string }[])[0]!.title).toBe('`明天 交 📅 2026-12-20`')
    expect(read('收件箱/待办.md')).toContain('- [ ] `明天 交 📅 2026-12-20` 🆔')
  })

  it('add：一次几条带上级，一次提交、一个撤销；重叠给 OVERLAP', async () => {
    const parent = (await run('list', { query: '准备组会' })).items as { id: string }[]
    const items = [
      { parent: parent[0]!.id, title: '整理三张实验图', date: '2026-12-18', time: '08:30', minutes: 60, remind: '准时' },
      { parent: parent[0]!.id, title: '写汇报提纲', date: '2026-12-18', time: '10:30', minutes: 45, remind: '准时' },
    ]
    const r = await run('add', { items })
    expect(r.items).toHaveLength(2)
    expect((r.items as Record<string, unknown>[])[0]).toMatchObject({ note: '科研/组会.md', minutes: 60, raw: expect.stringMatching(/^ {4}- \[ \] 整理三张实验图 \[估时:: 1小时\] 📅 2026-12-18 08:30 🔔 准时 🆔/) })
    expect((r.warnings as { code: string; message: string }[]).map((w) => w.message)).toEqual(['和「ecp 课」10:00–11:30 重叠'])
    expect(read('科研/组会.md').split('\n').slice(2, 5).map((l) => /^( *)- \[ \] (\S+)/.exec(l)!.slice(1).join(''))).toEqual(['准备组会', '    整理三张实验图', '    写汇报提纲'])
  })

  it('add：同一家 10 分钟内一模一样的不再加，返回 existing', async () => {
    const a = await run('add', { title: '取快递', date: '2026-12-18' })
    const b = await run('add', { title: '取快递', date: '2026-12-18' })
    expect((b.items as Record<string, unknown>[])[0]).toMatchObject({ id: (a.items as { id: string }[])[0]!.id, existing: true })
    expect(read('收件箱/待办.md').match(/取快递/g)).toHaveLength(1)
    clock = new Date(clock.getTime() + 11 * 60_000)
    await run('add', { title: '取快递', date: '2026-12-18' })
    expect(read('收件箱/待办.md').match(/取快递/g)).toHaveLength(2)
  })

  it('event add：写日程行', async () => {
    const r = await run('event_add', { title: '组会', date: '2026-12-18', time: '14:00', end: '15:00' })
    const e = (r.items as Record<string, string>[])[0]!
    expect(e).toMatchObject({ kind: 'event', title: '组会', start: '2026-12-18T14:00', end: '2026-12-18T15:00', calendar: '画布今日', editable: true })
    expect(e.raw).toBe(`- 📅 2026-12-18 14:00–15:00 组会 🆔 ${e.id}`)
    expect(r.sync).toEqual({ reminders: 'not_needed', calendar: 'done' })
    const ag = await run('agenda', { date: '2026-12-18' })
    expect((ag.events as { id: string }[]).map((x) => x.id)).toContain(e.id)
  })

  it('update：改日期时间；临时编号的补正式编号；none 去掉；--move-to 连子任务一起', async () => {
    const add = await run('add', { title: '交作业', date: '2026-12-18', time: '15:00', remind: '准时' })
    const id = (add.items as { id: string }[])[0]!.id
    const r = await run('update', { id, date: '2026-12-19', time: '10:00' })
    expect((r.items as Record<string, unknown>[])[0]).toMatchObject({ id, date: '2026-12-19', time: '10:00', raw: `- [ ] 交作业 📅 2026-12-19 10:00 🔔 准时 🆔 ${id}` })
    const tmp = ((await run('list', { query: '买打印纸' })).items as { id: string }[])[0]!.id
    expect(tmp.startsWith('~')).toBe(true)
    const u = await run('update', { id: tmp, priority: 'highest' })
    expect((u.items as { id: string }[])[0]!.id).toMatch(/^[a-z0-9]{6}$/)
    const n = await run('update', { id, remind: 'none' })
    expect((n.items as Record<string, unknown>[])[0]!.remind).toBeUndefined()
    const m = await run('update', { id, move_to: '课程/ecp/作业.md' })
    expect((m.items as Record<string, unknown>[])[0]!.note).toBe('课程/ecp/作业.md')
    expect(read('课程/ecp/作业.md')).toContain('交作业')
    expect(read('收件箱/待办.md')).not.toContain('交作业')
  })

  it('update：重复日程只改一天', async () => {
    const e = await run('event_add', { title: '组会', date: '2026-12-18', time: '14:00', end: '15:00', repeat: '每周五' })
    const id = (e.items as { id: string }[])[0]!.id
    await run('update', { id, occurrence: '2026-12-25', time: '16:00', end: '17:00' })
    const text = read('收件箱/待办.md')
    expect(text).toContain('[除了:: 2026-12-25]')
    expect(text).toMatch(/- 📅 2026-12-25 16:00–17:00 组会 .*\[原为:: /)
  })

  it('done：重复的返回 next；--reopen；--cancel', async () => {
    const a = await run('add', { title: '吃药', date: '2026-12-18', time: '08:00', repeat: '每天', remind: '准时' })
    const id = (a.items as { id: string }[])[0]!.id
    const r = await run('done', { ids: [id] })
    expect((r.items as Record<string, unknown>[])[0]).toMatchObject({ id, status: 'done' })
    expect(r.next).toMatchObject({ title: '吃药', status: 'open', date: '2026-12-19', time: '08:00' })
    const back = await run('done', { ids: [id], reopen: true })
    expect((back.items as Record<string, unknown>[])[0]!.status).toBe('open')
    const c = await run('done', { ids: [id], cancel: true })
    expect((c.items as Record<string, unknown>[])[0]!.status).toBe('cancelled')
  })

  it('snooze：记在本机提醒记录里，返回 next_reminder', async () => {
    const a = await run('add', { title: '交作业', date: '2026-12-19', time: '10:00', remind: '准时' })
    const id = (a.items as { id: string }[])[0]!.id
    const r = await run('snooze', { id, for: '10m' })
    expect((r.items as Record<string, unknown>[])[0]).toMatchObject({ id, next_reminder: '2026-12-17 21:15' })
    expect(read('.canvas-tasks/提醒/MacBook/2026-12.jsonl')).toContain('"ev":"snooze","until":"2026-12-17T21:15"')
  })

  it('habit：打卡、--undo', async () => {
    const r = await run('habit', { name: '背 30 个单词' })
    expect(r.items).toEqual([{ name: '背 30 个单词', date: '2026-12-17', done: true, streak: 4, note: '习惯/背 30 个单词.md' }])
    expect(read('习惯/背 30 个单词.md')).toContain('- 2026-12-17 ✓')
    expect(read('.gitattributes')).toContain('习惯/*.md merge=union')
    const u = await run('habit', { name: '背 30 个单词', undo: true })
    expect((u.items as Record<string, unknown>[])[0]!.done).toBe(false)
  })

  it('delete：先问；允许后进最近删除，30 天内能放回；子任务一起列出来问', async () => {
    const p = ((await run('list', { query: '准备组会' })).items as { id: string }[])[0]!
    await run('add', { parent: p.id, title: '写汇报提纲' })
    const r = await run('delete', { ids: [p.id] })
    expect(asked).toHaveLength(1)
    expect(asked[0]).toMatchObject({ who: 'Claude Code', action: 'delete', items: [{ title: '准备组会', note: '科研/组会.md' }, { title: '写汇报提纲', sub: true }] })
    expect(r).toMatchObject({ ok: true, deleted: [{ title: '准备组会', note: '科研/组会.md' }], restore_until: '2027-01-16', undo: expect.stringMatching(/^2026-12-17-/) })
    expect(read('科研/组会.md')).not.toContain('准备组会')
    expect(read('.canvas-tasks/最近删除/MacBook.jsonl')).toContain('准备组会')
  })

  it('delete：拒绝了不删；1 分钟内同样的请求不再问，直接 USER_DECLINED', async () => {
    const id = ((await run('list', { query: '写实验报告' })).items as { id: string }[])[0]!.id
    answer = false
    await fails('delete', { ids: [id] }, 'USER_DECLINED')
    expect(asked).toHaveLength(1)
    await fails('delete', { ids: [id] }, 'USER_DECLINED')
    expect(asked).toHaveLength(1)
    expect(read('课程/ecp/作业.md')).toContain('写实验报告')
  })

  it('一次改 10 条以上先问；10 条以内不问', async () => {
    const r = await run('add', { items: Array.from({ length: 11 }, (_, i) => ({ title: `第 ${i} 条` })) })
    const ids = (r.items as { id: string }[]).map((x) => x.id)
    await run('done', { ids: ids.slice(0, 10) })
    expect(asked).toHaveLength(0)
    await run('done', { ids, reopen: true })
    expect(asked).toHaveLength(1)
    expect(asked[0]!.items).toHaveLength(11)
  })

  it('几条一起加：外面写的 note、date 给每一条当默认值，条目里写了的为准；外面的 title 不算', async () => {
    const r = await run('add', { note: '科研/组会', date: '2026-12-18', title: '不该加', items: [{ title: '整理三张实验图' }, { title: '写汇报提纲', date: '2026-12-19' }] })
    expect(r.items).toMatchObject([
      { title: '整理三张实验图', note: '科研/组会.md', date: '2026-12-18' },
      { title: '写汇报提纲', note: '科研/组会.md', date: '2026-12-19' },
    ])
    expect(read('科研/组会.md')).not.toContain('不该加')
    expect(read('收件箱/待办.md')).not.toContain('整理三张实验图')
  })

  it('undo：撤本家最近一次；撤销编号；--list；撤过的、别家的没有了', async () => {
    const a = await run('add', { items: [{ title: '整理三张实验图' }, { title: '写汇报提纲' }] })
    expect((await run('undo', { list: true })).items).toHaveLength(1)
    const u = await run('undo', { undo_id: a.undo })
    expect(u.undone).toBe('画布今日：加了「整理三张实验图」「写汇报提纲」（Claude Code）')
    expect(read('收件箱/待办.md')).not.toContain('整理三张实验图')
    await fails('undo', { undo_id: a.undo }, 'UNDO_GONE')
    const b = await run('add', { title: '只是 Claude Code 的' })
    host.client = { id: 'codex', name: 'Codex' }
    await fails('undo', { undo_id: b.undo }, 'UNDO_GONE')
  })

  it('undo：撤之前那一处又被改过、合不上：CHANGED', async () => {
    const a = await run('add', { title: '交作业' })
    const p = join(root, '收件箱/待办.md')
    writeFileSync(p, read('收件箱/待办.md').replace('交作业', '交作业（改过）'))
    await vault.scan()
    await fails('undo', { undo_id: a.undo }, 'CHANGED')
  })
})

describe('每个错误代码', () => {
  const covered = new Set<ErrorCode>()
  const expectCode = async (name: string, args: Record<string, unknown>, code: ErrorCode) => {
    covered.add(code)
    return fails(name, args, code)
  }

  it('参数类', async () => {
    const e = await expectCode('add', { title: '交作业', date: '明天', time: '15:00' }, 'BAD_DATE')
    expect(e.message).toBe('认不出日期「明天」')
    expect(e.fix).toBe('用 YYYY-MM-DD。今天是 2026-12-17，明天是 2026-12-18')
    await expectCode('add', { title: 'x', date: '2026-12-18', time: '25:00' }, 'BAD_TIME')
    await expectCode('add', { title: 'x', repeat: '偶尔' }, 'BAD_REPEAT')
    await expectCode('add', { title: 'x', priority: 'urgent' }, 'BAD_ARGS')
    await expectCode('add', {}, 'MISSING_TITLE')
    const id = ((await run('list', { query: '写实验报告' })).items as { id: string }[])[0]!.id
    await expectCode('snooze', { id }, 'MISSING_TIME')
    await expectCode('add', { title: 'x', time: '15:00' }, 'NEEDS_DATE')
    const ne = await expectCode('event_add', { title: '和导师谈论文', date: '2026-12-19', time: '10:00' }, 'NEEDS_END')
    expect(ne.fix).toBe('加上 --end，比如 --end 11:00；不知道多长就问用户')
    await expectCode('add', { items: Array.from({ length: 51 }, (_, i) => ({ title: `${i}` })) }, 'TOO_MANY')
  })

  it('找不到类', async () => {
    await expectCode('update', { id: 'zzzzzz', date: '2026-12-19' }, 'NOT_FOUND')
    await expectCode('add', { title: 'x', note: '没有这篇' }, 'NOTE_NOT_FOUND')
    const am = await expectCode('add', { title: '第三章习题', note: '作业' }, 'AMBIGUOUS_NOTE')
    expect(am.choices).toEqual(['课程/ecp/作业.md', '课程/线性代数/作业.md'])
    await expectCode('habit', { name: '跑步' }, 'HABIT_NOT_FOUND')
    await expectCode('undo', { undo_id: '2026-01-01-001' }, 'UNDO_GONE')
  })

  it('只读、权限、问用户', async () => {
    writeFileSync(join(root, '坏.md'), Buffer.from('- [ ] 一条\r坏换行\n'))
    await vault.scan()
    const id = ((await run('list', { query: '一条' })).items as { id: string }[])[0]!.id
    await expectCode('update', { id, date: '2026-12-19' }, 'READ_ONLY_NOTE')
    await expectCode('update', { id: 'cal-1', date: '2026-12-19' }, 'READ_ONLY_CALENDAR')
    // 上一个测试在同一时刻拒绝过同一条，拒绝的记忆是整个进程的：往后挪 2 分钟
    clock = new Date(clock.getTime() + 120_000)
    host.ask = null
    const tid = ((await run('list', { query: '写实验报告' })).items as { id: string }[])[0]!.id
    await expectCode('delete', { ids: [tid] }, 'NEEDS_APP')
    host.ask = async () => false
    await expectCode('delete', { ids: [tid] }, 'USER_DECLINED')
    host.access = 'read'
    await expectCode('add', { title: 'x' }, 'READ_ONLY_ACCESS')
    expect((await run('list')).ok).toBe(true)
  })

  it('CHANGED：认不出那一行（外面删了）', async () => {
    const id = ((await run('list', { query: '写实验报告' })).items as { id: string }[])[0]!.id
    // 索引还是旧的，文件里那一行已经没了
    writeFileSync(join(root, '课程/ecp/作业.md'), '# 作业\n')
    await expectCode('update', { id, date: '2026-12-22' }, 'CHANGED')
  })

  it('这几个由外层给（连接、钥匙、沙盒、内部错），在 agent-access 的测试里', () => {
    const outer: ErrorCode[] = ['ACCESS_OFF', 'BAD_KEY', 'SANDBOXED', 'INTERNAL']
    for (const c of ERROR_CODES) if (!outer.includes(c)) expect(covered.has(c) || c === 'READ_ONLY_NOTE' || c === 'READ_ONLY_CALENDAR' || c === 'NEEDS_APP' || c === 'USER_DECLINED' || c === 'READ_ONLY_ACCESS' || c === 'CHANGED', c).toBe(true)
  })
})
