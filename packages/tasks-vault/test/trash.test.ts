import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { listTrash, pruneMine, restoreTrash, trashItems } from '../src/trash'
import { TaskVault } from '../src/vault'

const DOC = ['# 待办', '', '- [ ] 交作业 📅 2026-12-18 15:00 🆔 6zawme', '- [ ] 准备组会', '    - [ ] 写汇报提纲', '- 📅 2026-12-18 14:00–15:00 组会 🆔 7g7p9a', '- [ ] 买菜', ''].join('\n')
const NOW = new Date(2026, 11, 18, 10, 0, 0).getTime()

let root: string
let v: TaskVault
let wrote: { paths: string[]; message: string }[]
beforeEach(async () => {
  root = mkdtempSync(join(tmpdir(), 'ct-trash-'))
  writeFileSync(join(root, '待办.md'), DOC)
  v = new TaskVault(root)
  wrote = []
  v.onWrote = (paths, message) => wrote.push({ paths, message })
  await v.scan()
})
afterEach(() => rmSync(root, { recursive: true, force: true }))

const read = (p: string) => readFileSync(join(root, p), 'utf8')

it('删几条：同一次改动里删掉、记进本机那份 jsonl，一次提交；撤销两样都回去', async () => {
  const r = await trashItems(
    v,
    [
      { path: '待办.md', line: 3, raw: '- [ ] 准备组会' },
      { path: '待办.md', line: 5, raw: '- 📅 2026-12-18 14:00–15:00 组会 🆔 7g7p9a' },
      { path: '待办.md', line: 9, raw: '- [ ] 不在了' },
    ],
    { device: 'MacBook', by: 'agent', who: 'Claude Code', now: NOW },
    '画布今日：删掉「准备组会」「组会」（Claude Code）',
  )
  expect(r.entries.map((e) => e.title).sort()).toEqual(['准备组会', '组会'])
  expect(r.missing).toEqual([{ path: '待办.md', line: 9, raw: '- [ ] 不在了' }])
  expect(read('待办.md')).toBe(['# 待办', '', '- [ ] 交作业 📅 2026-12-18 15:00 🆔 6zawme', '- [ ] 买菜', ''].join('\n'))
  expect(read('.canvas-tasks/最近删除/MacBook.jsonl').trim().split('\n')).toHaveLength(2)
  expect(wrote).toEqual([{ paths: ['待办.md', '.canvas-tasks/最近删除/MacBook.jsonl'], message: '画布今日：删掉「准备组会」「组会」（Claude Code）' }])
  expect((await listTrash(v, '2026-12-18')).map((e) => e.who)).toEqual(['Claude Code', 'Claude Code'])

  expect(await v.undo(r.undo!)).toBe('ok')
  expect(read('待办.md')).toBe(DOC)
  expect(await listTrash(v, '2026-12-18')).toEqual([])
})

it('放回原处：别的设备删的也能在这台放回；放回后不再列出', async () => {
  const del = await trashItems(v, [{ path: '待办.md', line: 3, raw: '- [ ] 准备组会' }], { device: 'iPhone', by: 'reminders', now: NOW }, '画布今日：在提醒事项里删掉了「准备组会」')
  // 外面在上面加了一行
  writeFileSync(join(root, '待办.md'), read('待办.md').replace('# 待办\n', '# 待办\n- [ ] 新加的\n'))
  const back = await restoreTrash(v, del.entries[0]!.key, { device: 'MacBook', now: NOW + 60_000, today: '2026-12-18' }, (e) => `画布今日：放回「${e.title}」`)
  expect(back).toMatchObject({ where: 'after-prev', line: 4 })
  expect(read('待办.md')).toBe(DOC.replace('# 待办\n', '# 待办\n- [ ] 新加的\n'))
  expect(read('.canvas-tasks/最近删除/MacBook.jsonl')).toContain('"op":"restore"')
  expect(await listTrash(v, '2026-12-18')).toEqual([])
  expect(await restoreTrash(v, del.entries[0]!.key, { device: 'MacBook', now: NOW, today: '2026-12-18' }, () => 'x')).toBeNull()
})

it('过了 30 天：不再列出，本机那份整理时拿掉', async () => {
  mkdirSync(join(root, '.canvas-tasks/最近删除'), { recursive: true })
  await trashItems(v, [{ path: '待办.md', line: 6, raw: '- [ ] 买菜' }], { device: 'MacBook', by: 'app', now: NOW }, '画布今日：删掉「买菜」')
  expect(await listTrash(v, '2027-01-17')).toHaveLength(1)
  expect(await listTrash(v, '2027-01-18')).toHaveLength(0)
  await pruneMine(v, 'MacBook', '2027-01-18')
  expect(read('.canvas-tasks/最近删除/MacBook.jsonl')).toBe('')
})
