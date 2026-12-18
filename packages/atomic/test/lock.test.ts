/**
 * 写文件的短锁（task-d0gjb，规格第 7 节）：两个程序连着各往同一篇加 200 条，加成了的一条都不能丢。
 * 不锁时实测丢 26 到 43 条（「再比一眼」和「改名」之间另一个程序换上了自己的一份）；锁住以后没有悄悄丢的，
 * 撞上 5 次的那几条明确报错（调用的人知道没加成）。
 */
import { execFile } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, afterEach, describe, expect, it } from 'vitest'
import { atomicWrite, atomicWriteSync, ChangedOutsideError, getLockDir, isWriteClash, LockTimeoutError, readStamped, readStampedSync, setLockDir } from '../src'

const root = mkdtempSync(join(tmpdir(), 'cn-lock-'))
afterAll(() => rmSync(root, { recursive: true, force: true }))
afterEach(() => setLockDir(null))

const adder = join(import.meta.dirname, 'fixtures/race-adder.mjs')

function run(target: string, tag: string, n: number, lock: string | null): Promise<{ ok: number; failed: number }> {
  return new Promise((resolve, reject) => {
    execFile(process.execPath, [adder, target, tag, String(n), lock ?? '-'], { timeout: 120_000 }, (err, out) => {
      if (err) reject(err)
      else resolve(JSON.parse(out.trim().split('\n').pop()!) as { ok: number; failed: number })
    })
  })
}

/** 两个程序同时各加 n 条：加成的、明确报错的、文件里实际有的、悄悄丢的 */
async function race(name: string, n: number, lock: string | null) {
  const target = join(root, name)
  writeFileSync(target, '# 待办\n\n')
  const [a, b] = await Promise.all([run(target, 'A', n, lock), run(target, 'B', n, lock)])
  const lines = readFileSync(target, 'utf8')
    .split('\n')
    .filter((l) => l.startsWith('- [ ] '))
  const ok = a.ok + b.ok
  return { ok, failed: a.failed + b.failed, lines: lines.length, lost: ok - lines.length, dupes: lines.length - new Set(lines).size }
}

describe('写文件的短锁', () => {
  it('两个程序同时往同一篇各加 200 条：加成的条条都在，没有悄悄丢的', async () => {
    const r = await race('locked.md', 200, join(root, 'locks'))
    // 没锁时的对照（实测丢 26 到 43 条）在报告里，不在这里断言：丢多少看机器忙不忙
    expect(r.lost).toBe(0)
    expect(r.dupes).toBe(0)
    expect(r.ok + r.failed).toBe(400)
    expect(r.lines).toBe(r.ok)
    // 锁用完就拿掉，不留在锁目录里
    expect(readdirSync(join(root, 'locks'))).toEqual([])
  }, 180_000)

  it('没设锁目录时不锁（和原来一样）', async () => {
    expect(getLockDir()).toBeNull()
    const p = join(root, 'plain.md')
    await atomicWrite(p, 'a', { expect: null })
    expect(readFileSync(p, 'utf8')).toBe('a')
  })

  it('锁被别人拿着：等到放开再写；一直不放，2 秒后报 ELOCKED，原文件不动、不留临时文件', async () => {
    const dir = join(root, 'locks-held')
    setLockDir(dir)
    const p = join(root, 'held.md')
    writeFileSync(p, '原样')
    const cur = (await readStamped(p))!
    // 先写一次，拿到锁名（写完锁就放了）
    await atomicWrite(p, '一', { expect: cur.stamp })
    const now = (await readStamped(p))!
    // 装成一个活着的进程（自己）拿着锁
    const hash = (await import('node:crypto')).createHash('sha1').update(p).digest('hex')
    mkdirSync(join(dir, hash))
    writeFileSync(join(dir, hash, 'owner'), `${process.pid} x\n`)
    const t0 = Date.now()
    await expect(atomicWrite(p, '二', { expect: now.stamp })).rejects.toBeInstanceOf(LockTimeoutError)
    expect(Date.now() - t0).toBeGreaterThanOrEqual(1900)
    expect(readFileSync(p, 'utf8')).toBe('一')
    expect(readdirSync(root).filter((f) => f.endsWith('.tmp'))).toEqual([])
    // 同步版一样
    expect(() => atomicWriteSync(p, '三', { expect: now.stamp })).toThrow(LockTimeoutError)
    // 放开以后能写
    rmSync(join(dir, hash), { recursive: true })
    await atomicWrite(p, '四', { expect: now.stamp })
    expect(readFileSync(p, 'utf8')).toBe('四')
  }, 20_000)

  it('残留的锁（超过 5 秒、写它的进程已经不在）：清掉再写；进程还在的不清', async () => {
    const dir = join(root, 'locks-stale')
    setLockDir(dir)
    const p = join(root, 'stale.md')
    writeFileSync(p, '原样')
    const hash = (await import('node:crypto')).createHash('sha1').update(p).digest('hex')
    const lock = join(dir, hash)
    mkdirSync(lock, { recursive: true })
    // 一个肯定不在的进程号
    writeFileSync(join(lock, 'owner'), '999999 x\n')
    const old = new Date(Date.now() - 10_000)
    utimesSync(lock, old, old)
    const cur = (await readStamped(p))!
    await atomicWrite(p, '新', { expect: cur.stamp })
    expect(readFileSync(p, 'utf8')).toBe('新')
    expect(existsSync(lock)).toBe(false)
  })

  it('同步的读改写（ParaRead 配对笔记）：readStampedSync 读时的样子，外面先写了就 ChangedOutsideError，isWriteClash 认得它和等不到锁', () => {
    setLockDir(join(root, 'locks-sync'))
    const p = join(root, 'paired.md')
    expect(readStampedSync(p)).toBeNull()
    writeFileSync(p, '\uFEFF# 配对\n')
    const got = readStampedSync(p)!
    expect(got.bytes.toString('utf8')).toBe('\uFEFF# 配对\n')
    writeFileSync(p, '\uFEFF# 配对\n画布笔记里刚打的字\n')
    let err: unknown
    try {
      atomicWriteSync(p, '盖掉', { expect: got.stamp })
    } catch (e) {
      err = e
    }
    expect(err).toBeInstanceOf(ChangedOutsideError)
    expect(isWriteClash(err)).toBe(true)
    expect(isWriteClash(new LockTimeoutError(p))).toBe(true)
    expect(isWriteClash(new Error('x'))).toBe(false)
    expect(readFileSync(p, 'utf8')).toContain('刚打的字')
  })
})
