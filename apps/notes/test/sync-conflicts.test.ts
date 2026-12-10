/**
 * 同步冲突的主进程这一半（main/sync-conflicts.ts，task-urq7b 审查返修）：
 * - 第 2 条：完成合并前核对两版的指纹，打开解决页之后又改过就不写；笔迹选一边时冲突以后又画的笔不抹掉；笔迹那份进废纸篓；
 * - 第 6 条：同步正在写工作区（记号在）、记录还没提交时，副本暂时不在不算「用户删了副本」，记录不删；
 * - 第 8 条：两台都叫 Mac 时按设备编号认哪边是这台。
 * 用真 git 的两台（mac、ipad）和一个远程造冲突，内容都是编的。
 */
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { commitAll, git, sync } from '@cn/git'
import { conflictDetail, conflictStamp, listConflicts, mineSide, resolveConflict, setThisDevice } from '../src/main/sync-conflicts'

let root: string
let a: string
let b: string
let trash: string
const deps = () => ({ trash: async (abs: string) => renameSync(abs, join(trash, `${Date.now()}-${basename(abs)}`)) })
function put(dir: string, rel: string, text: string) {
  mkdirSync(join(dir, rel, '..'), { recursive: true })
  writeFileSync(join(dir, rel), text)
}
const read = (dir: string, rel: string) => readFileSync(join(dir, rel), 'utf8')
async function clone(to: string, name: string, email: string) {
  await git(root, ['clone', '-q', join(root, 'remote.git'), to])
  await git(to, ['config', 'user.name', name])
  await git(to, ['config', 'user.email', email])
}
const TRAVEL = '第一段。\n\n第二段，去冰岛。\n\n第三段。\n'
const stroke = (id: string, c = '#1d2421') => `{"id":"${id}","g":"g1","pen":"pen","c":"${c}","p":"0,0,250,500,0;100,100,250,500,8"}`
const INK = '附件/白板/笔迹.ink'
const inkOf = (...lines: string[]) => ['{"ink":1}', '{"g":"g1","x":0,"y":0}', ...lines].join('\n') + '\n'

beforeEach(async () => {
  root = mkdtempSync(join(tmpdir(), 'cn-sc-'))
  trash = join(root, 'trash')
  mkdirSync(trash)
  await git(root, ['init', '-q', '--bare', '-b', 'main', join(root, 'remote.git')])
  a = join(root, 'mac')
  b = join(root, 'ipad')
  await clone(a, 'Test', 'test@example.com')
  put(a, '旅行.md', TRAVEL)
  put(a, INK, inkOf(stroke('s1'), stroke('s2')))
  await commitAll(a, '第一次')
  await git(a, ['push', '-q', '-u', 'origin', 'main'])
  await clone(b, '小明（iPad）', 'ipad@canvas-notes.local')
  setThisDevice('macaaaa1')
})
afterEach(() => {
  setThisDevice(null)
  rmSync(root, { recursive: true, force: true })
})

/** 造一个笔记的冲突：iPad 改成挪威，Mac 改成芬兰 */
async function mdConflict() {
  put(b, '旅行.md', TRAVEL.replace('冰岛', '挪威'))
  await commitAll(b, 'iPad 改')
  await git(b, ['push', '-q'])
  put(a, '旅行.md', TRAVEL.replace('冰岛', '芬兰'))
  await commitAll(a, 'Mac 改')
  const r = await sync(a, { device: 'Mac', deviceId: 'macaaaa1' })
  if (r.kind !== 'ok' || r.conflicts.length !== 1) throw new Error('没出冲突')
  return r.conflicts[0]!
}
const parseKept = (text: string) => (JSON.parse(text) as { keptFrom: { device: string } }).keptFrom.device
const idOf = (record: string) => record.slice(record.lastIndexOf('/') + 1, -5)

describe('第 2 条：完成合并前核对', () => {
  it('打开解决页之后另一台接着改了原处、同步拉了下来：点「完成合并」不写、不提交，返回 changed；重读后再点照常写回', async () => {
    const c = await mdConflict()
    const id = idOf(c.record)
    const d = await conflictDetail(a, id)
    expect(d.mine).toBe('copy')
    // 用户想一会儿，这时 iPad 在原处接着写了一段，同步拉下来
    await git(b, ['pull', '-q'])
    put(b, '旅行.md', read(b, '旅行.md') + '\niPad 后来加的一段。\n')
    await commitAll(b, 'iPad 接着写')
    await git(b, ['push', '-q'])
    await sync(a, { device: 'Mac', deviceId: 'macaaaa1' })
    const head = (await git(a, ['rev-parse', 'HEAD'])).trim()
    const r = await resolveConflict(a, id, { kind: 'md', text: d.copyText!, stamp: d.stamp }, deps())
    expect(r).toEqual({ changed: true })
    expect(read(a, '旅行.md')).toContain('iPad 后来加的一段。')
    expect(existsSync(join(a, c.copy))).toBe(true)
    expect((await git(a, ['rev-parse', 'HEAD'])).trim()).toBe(head)
    // 重读：新的字在，再点就写回
    const d2 = await conflictDetail(a, id)
    expect(d2.kept).toContain('iPad 后来加的一段。')
    const ok = await resolveConflict(a, id, { kind: 'md', text: d2.kept!, stamp: d2.stamp }, deps())
    expect(ok).toMatchObject({ hash: expect.any(String) })
    expect(read(a, '旅行.md')).toContain('iPad 后来加的一段。')
    expect(existsSync(join(a, c.copy))).toBe(false)
    expect(readdirSync(trash)).toHaveLength(1)
  })

  it('笔迹选「这台的」：冲突以后两台又画的笔都留着（以前整份换成冲突那一刻的快照）；本机那份笔迹进废纸篓，不直接删', async () => {
    // 同一笔两边改了不同颜色：真冲突
    put(b, INK, inkOf(stroke('s1', '#ff0000'), stroke('s2')))
    await commitAll(b, 'iPad 改色')
    await git(b, ['push', '-q'])
    put(a, INK, inkOf(stroke('s1', '#00ff00'), stroke('s2')))
    await commitAll(a, 'Mac 改色')
    const r = await sync(a, { device: 'Mac', deviceId: 'macaaaa1' })
    if (r.kind !== 'ok') throw new Error('没同步')
    const c = r.conflicts.find((x) => x.kind === 'ink')!
    expect(c).toBeTruthy()
    // 冲突以后 Mac 上又画了一笔 s3
    put(a, INK, read(a, INK) + stroke('s3') + '\n')
    await commitAll(a, 'Mac 又画了一笔')
    const d = await conflictDetail(a, idOf(c.record))
    const res = await resolveConflict(a, idOf(c.record), { kind: 'pick', pick: 'mine', stamp: d.stamp }, deps())
    expect(res).toMatchObject({ hash: expect.any(String) })
    const now = read(a, INK)
    expect(now).toContain('"s3"')
    expect(now).toContain('#00ff00')
    expect(now).not.toContain('#ff0000')
    expect(existsSync(join(a, c.copy))).toBe(false)
    expect(readdirSync(trash).some((f) => f.endsWith('.ink'))).toBe(true)
  })

  it('笔迹选「这台的」、冲突以后没人再动：结果就是本机那一份', async () => {
    put(b, INK, inkOf(stroke('s1', '#ff0000'), stroke('s2')))
    await commitAll(b, 'iPad 改色')
    await git(b, ['push', '-q'])
    const mine = inkOf(stroke('s1', '#00ff00'), stroke('s2'))
    put(a, INK, mine)
    await commitAll(a, 'Mac 改色')
    const r = await sync(a, { device: 'Mac', deviceId: 'macaaaa1' })
    if (r.kind !== 'ok') throw new Error('没同步')
    const c = r.conflicts.find((x) => x.kind === 'ink')!
    const d = await conflictDetail(a, idOf(c.record))
    await resolveConflict(a, idOf(c.record), { kind: 'pick', pick: 'mine', stamp: d.stamp }, deps())
    expect(read(a, INK)).toBe(mine)
  })
})

describe('第 6 条：同步写工作区途中不删冲突记录', () => {
  it('记录写出来了、副本还没写出来（同步的记号在、记录还没进 HEAD）：不列、不删；同步做完副本出来就列上', async () => {
    const c = await mdConflict()
    // 造「写到一半」：副本先挪走、记号在
    const copyAbs = join(a, c.copy)
    const away = join(root, 'away.md')
    renameSync(copyAbs, away)
    writeFileSync(join(a, '.git', 'canvas-notes-sync.json'), JSON.stringify({ pid: process.pid, since: 0, branch: 'main', before: null, after: 'x', at: Date.now() }))
    expect(await listConflicts(a)).toEqual([])
    expect(existsSync(join(a, c.record))).toBe(true)
    rmSync(join(a, '.git', 'canvas-notes-sync.json'))
    renameSync(away, copyAbs)
    expect((await listConflicts(a)).map((x) => x.path)).toEqual(['旅行.md'])
  })

  it('记录还没提交（这次同步刚带来、HEAD 里没有）：副本不在也不删', async () => {
    const c = await mdConflict()
    const text = read(a, c.record)
    rmSync(join(a, c.record))
    await commitAll(a, '假装记录还没提交')
    put(a, c.record, text)
    rmSync(join(a, c.copy))
    expect(await listConflicts(a)).toEqual([])
    expect(existsSync(join(a, c.record))).toBe(true)
  })

  it('用户自己删了副本（没在同步、记录提交过）：算解决了，记录删掉', async () => {
    const c = await mdConflict()
    rmSync(join(a, c.copy))
    expect(await listConflicts(a)).toEqual([])
    expect(existsSync(join(a, c.record))).toBe(false)
  })
})

describe('第 8 条：哪边是这台', () => {
  const side = (deviceId?: string) => ({ device: 'Mac', at: '2026-12-10T09:00:00+08:00', ...(deviceId ? { deviceId } : {}) })
  it('两台都叫 Mac：按副本那边的设备编号认，是这台就是副本那边，不是就是原处那边', () => {
    expect(mineSide({ copyFrom: side('macaaaa1'), keptFrom: side() }, 'macaaaa1')).toBe('copy')
    expect(mineSide({ copyFrom: side('macbbbb2'), keptFrom: side() }, 'macaaaa1')).toBe('kept')
  })
  it('没编号的（以前的记录、iPad 写的）照设备名认', () => {
    expect(mineSide({ copyFrom: side(), keptFrom: { device: 'iPad', at: 'x' } }, 'macaaaa1')).toBe('copy')
    expect(mineSide({ copyFrom: { device: 'iPad', at: 'x' }, keptFrom: side() }, 'macaaaa1')).toBe('kept')
    expect(mineSide({ copyFrom: { device: 'iPad', at: 'x' }, keptFrom: { device: 'iPhone', at: 'x' } }, 'macaaaa1')).toBeNull()
  })
  it('两台 Mac：另一台发现的冲突，这台看是原处那边（左边是原处），列表、解决页都这么认；只有一台 Mac 和 iPad 时第三台设备哪边都不是', async () => {
    await git(b, ['config', 'user.name', '小明的 MacBook'])
    await git(b, ['config', 'user.email', 'me@example.com'])
    const c = await mdConflict()
    expect(parseKept(read(a, c.record))).toBe('Mac')
    setThisDevice('macbbbb2')
    const d = await conflictDetail(a, idOf(c.record))
    expect(d.mine).toBe('kept')
    expect((await listConflicts(a))[0]!.mine).toBe('kept')
    expect(conflictStamp(a, d)).toBe(d.stamp)
    setThisDevice('macaaaa1')
    expect((await conflictDetail(a, idOf(c.record))).mine).toBe('copy')
  })
})
