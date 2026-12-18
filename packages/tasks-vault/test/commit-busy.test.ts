/**
 * 画布今日的提交碰上库停在同步的半路上（task-c4nmt：0.5.15 时画布今日往分离的 HEAD 上记了 16 次）：
 * 画布笔记正在同步时这几篇先留着、过一会儿再提交；同步被打断留下的先修回同步前再提交；用户自己的 rebase 报出来、不提交。
 */
import { spawn } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import * as git from '@cn/git'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { Committer } from '../src'

let root: string
let dir: string
const sh = (...args: string[]) => git.git(dir, args)
beforeEach(async () => {
  root = mkdtempSync(join(tmpdir(), 'ct-busy-'))
  dir = join(root, 'v')
  await git.git(root, ['init', '-q', '-b', 'main', dir])
  await sh('config', 'user.name', 'T')
  await sh('config', 'user.email', 't@example.com')
  writeFileSync(join(dir, 'a.md'), '- [ ] 甲\n')
  await git.commitAll(dir, '第一次')
  // 停在 rebase 上：别的分支改了同一行
  await sh('checkout', '-q', '-b', 'other')
  writeFileSync(join(dir, 'a.md'), '- [ ] 甲（别处）\n')
  await git.commitAll(dir, '别处')
  await sh('checkout', '-q', 'main')
  writeFileSync(join(dir, 'a.md'), '- [ ] 甲（这里）\n')
  await git.commitAll(dir, '这里')
  await expect(sh('rebase', 'other')).rejects.toThrow()
})
afterEach(() => rmSync(root, { recursive: true, force: true }))

const committer = () => {
  const c = new Committer(dir, 10)
  const errors: string[] = []
  const done: (string | null)[] = []
  c.onError = (e) => errors.push(e.message)
  c.onDone = (h) => done.push(h)
  return { c, errors, done }
}

it('用户自己的 rebase 停在冲突上：不往分离的 HEAD 上提交，报出来；这几篇留着，下次一起提交', async () => {
  const head = (await sh('rev-parse', 'HEAD')).trim()
  writeFileSync(join(dir, 'b.md'), '- [x] 乙\n')
  const { c, errors, done } = committer()
  c.add(['b.md'], '画布今日：勾掉「乙」')
  await c.flush()
  expect(errors).toEqual([expect.stringMatching(/库正在变基/)])
  expect(done).toEqual([])
  expect((await sh('rev-parse', 'HEAD')).trim()).toBe(head)
  // 用户在终端里放弃了 rebase：下一次提交把留着的一起带上
  await sh('rebase', '--abort')
  writeFileSync(join(dir, 'c.md'), '- [ ] 丙\n')
  c.add(['c.md'], '画布今日：加了「丙」')
  await c.flush()
  expect(done).toHaveLength(1)
  expect((await sh('show', '--name-only', '--format=%s', 'HEAD')).trim().split('\n')).toEqual(['画布今日：勾掉「乙」；加了「丙」', '', 'b.md', 'c.md'])
})

it('画布笔记正在同步（记号上的进程还在）：先不提交、过一会儿再试；同步那边走完了照常提交', async () => {
  const other = spawn('sleep', ['30'])
  const since = Date.now()
  try {
    writeFileSync(join(dir, '.git', 'canvas-notes-sync.json'), JSON.stringify({ pid: other.pid, since, branch: 'main', before: null, at: since }))
    writeFileSync(join(dir, 'b.md'), '- [x] 乙\n')
    const { c, errors, done } = committer()
    c.add(['b.md'], '画布今日：勾掉「乙」')
    await c.flush()
    expect(errors).toEqual([])
    expect(done).toEqual([])
    // 同步做完了（这里由测试放弃 rebase、删掉记号）：重试时提交上
    await sh('rebase', '--abort')
    rmSync(join(dir, '.git', 'canvas-notes-sync.json'))
    await expect.poll(() => done.length, { timeout: 15_000 }).toBe(1)
    expect((await sh('log', '-1', '--format=%s')).trim()).toBe('画布今日：勾掉「乙」')
  } finally {
    other.kill()
  }
})
