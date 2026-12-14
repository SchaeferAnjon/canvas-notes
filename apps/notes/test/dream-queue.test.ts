/**
 * 待定排队（task-1wlgb，用户 12-13 选「下一晚排队再列」）：一晚最多列 5 条，没列上的下一晚接着列；连着 3 晚没列上的进「已排除」；
 * 判过的下一晚不再问 AI。排队的账在库里 .canvas-notes/梦游/待定.json（状态文件，同步按条合）。
 */
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { type Ask, capUnsure, runDream } from '../src/main/dream'
import { fakeDreamAsk } from '../src/main/dream-fake'
import { isJudgePrompt } from '../src/main/dream-judge'
import { rememberChoice } from '../src/main/dream-links'
import { dropExcluded, emptyQueue, recordNight, UNSURE_FILE, type UnsureQueue, unsureKey } from '../src/main/dream-queue'
import type { DreamItem } from '../src/shared/api'
import { DREAM205_NOW, DREAM205_SETTINGS, makeDream205 } from './dream205-lib'

const u = (id: string, conf: number): DreamItem => ({ id, group: 'unsure', title: `${id}.md`, sub: '', why: '', commit: 'c' + id, files: [`${id}.md`], state: 'pending', judged: { level: 'unsure', confidence: conf, a: { path: `${id}.md`, quote: '' }, b: { path: `目标${id}.md`, quote: '' } } })

/** 一晚：已排除的拿掉、列 5 条、记账；返回列上的 id 和这晚的数 */
function night(q: UnsureQueue, pool: DreamItem[], name: string) {
  const items = pool.map((i) => ({ ...i }))
  dropExcluded(q, items)
  const all = [...items]
  capUnsure(items)
  const r = recordNight(q, all, new Set(items), name, Date.parse(name))
  return { listed: items.map((i) => i.id), ...r }
}

describe('待定排队（纯函数）', () => {
  // 8 条待定，把握 0.80 到 0.66，每条在不同的一篇
  const eight = Array.from({ length: 8 }, (_x, k) => u(`n${k + 1}`, 0.8 - k * 0.02))

  it('第 1 晚 8 条列 5 条，剩 3 条排队；第 2 晚前 5 条处理掉了，排队的 3 条和新来的 2 条一起列上', () => {
    const q = emptyQueue()
    const n1 = night(q, eight, '2026-11-25')
    expect(n1.listed).toEqual(['n1', 'n2', 'n3', 'n4', 'n5'])
    expect([n1.waiting, n1.excluded]).toEqual([3, 0])
    expect(q.pairs[unsureKey(eight[5]!)]).toMatchObject({ miss: 1, night: '2026-11-25' })
    expect(q.pairs[unsureKey(eight[0]!)]).toMatchObject({ miss: 0 })
    // 第 2 晚：n1–n5 已收下或丢掉（不再出现），新判出两条把握更高的
    const n2 = night(q, [...eight.slice(5), u('m1', 0.9), u('m2', 0.85)], '2026-11-26')
    expect(n2.listed).toEqual(['m1', 'm2', 'n6', 'n7', 'n8'])
    expect([n2.waiting, n2.excluded]).toEqual([0, 0])
    // 列上了就从头算
    expect(q.pairs[unsureKey(eight[5]!)]).toMatchObject({ miss: 0, night: '2026-11-26' })
  })

  it('一条连着 3 晚排不进前 5：第 3 晚记进「已排除」，第 4 晚不再列；同一晚梦游两次不重复算', () => {
    const q = emptyQueue()
    const low = u('low', 0.51)
    const top = Array.from({ length: 5 }, (_x, k) => u(`t${k}`, 0.9 - k * 0.01))
    expect(night(q, [...top, low], '2026-11-24')).toMatchObject({ waiting: 1, excluded: 0 })
    // 同一晚再梦游一次：还是 1 晚
    night(q, [...top, low], '2026-11-24')
    expect(q.pairs[unsureKey(low)]!.miss).toBe(1)
    expect(night(q, [...top, low], '2026-11-25')).toMatchObject({ waiting: 1, excluded: 0 })
    const n3 = night(q, [...top, low], '2026-11-26')
    expect([n3.waiting, n3.excluded]).toEqual([0, 1])
    expect(q.pairs[unsureKey(low)]).toMatchObject({ miss: 3, out: true })
    // 第 4 晚前 5 条都处理掉了，有空位也不再列它
    const n4 = night(q, [low, u('new', 0.6)], '2026-11-27')
    expect(n4.listed).toEqual(['new'])
    expect([n4.waiting, n4.excluded]).toEqual([0, 0])
  })

  it('中间哪一晚列上了，连着没列上的晚数从头算', () => {
    const q = emptyQueue()
    const mid = u('mid', 0.7)
    const top = Array.from({ length: 5 }, (_x, k) => u(`t${k}`, 0.9 - k * 0.01))
    night(q, [...top, mid], '2026-11-24')
    night(q, [...top, mid], '2026-11-25')
    expect(q.pairs[unsureKey(mid)]!.miss).toBe(2)
    expect(night(q, [mid], '2026-11-26').listed).toEqual(['mid'])
    expect(q.pairs[unsureKey(mid)]!.miss).toBe(0)
    night(q, [...top, mid], '2026-11-27')
    expect(q.pairs[unsureKey(mid)]).toMatchObject({ miss: 1 })
    expect(q.pairs[unsureKey(mid)]!.out).toBeUndefined()
  })
})

describe('待定排队（样本库梦游两晚）', { timeout: 240_000 }, () => {
  it('第 1 晚列 5 条、其余记进待定.json；丢掉列上的 5 条后第 2 晚接着列排队的，判过的不再送 AI', async () => {
    const base = mkdtempSync(join(tmpdir(), 'cn-queue-'))
    try {
      const root = makeDream205(base)
      const ledgerFile = join(base, 'ledger.json')
      let judgeAsks = 0
      const asked: string[] = []
      const ask: Ask = async (_s, p) => {
        if (isJudgePrompt(p)) {
          judgeAsks++
          asked.push(p)
          const n = (p.match(/^=== B\d+ ===$/gm) ?? []).length
          return '```json\n' + JSON.stringify(Array.from({ length: n }, (_x, i) => ({ b: i + 1, kind: '拿不准', reason: '可能讲同一件事，也可能只是顺带提到', quote_a: '', quote_b: '', confidence: 0.5 + i * 0.05, say: '可能只是顺带提到' }))) + '\n```'
        }
        return fakeDreamAsk(p) ?? '这周在读城市热岛综述。'
      }
      const settings = { ...DREAM205_SETTINGS, steps: { ...DREAM205_SETTINGS.steps, file: false, rename: false, week: false } }
      const run = (now: Date) => runDream({ root, scratch: join(base, 'scratch'), ask, trigger: 'manual', now, settings, ledgerFile })

      const r1 = await run(DREAM205_NOW)
      expect(judgeAsks).toBeGreaterThan(0)
      const first = r1.items.filter((i) => i.group === 'unsure')
      expect(first.length).toBe(5)
      const waiting1 = r1.stats!.unsureLeft!
      expect(waiting1).toBeGreaterThan(0)
      const q1 = JSON.parse(readFileSync(join(root, UNSURE_FILE), 'utf8')) as UnsureQueue
      expect(Object.values(q1.pairs).filter((p) => p.miss === 1).length).toBe(waiting1)

      // 列上的 5 条都丢掉（以后不再提）
      for (const it of first) await rememberChoice(ledgerFile, { ...it, state: 'dropped' }, 'drop')
      const askedNight1 = new Set(asked)
      judgeAsks = 0
      asked.length = 0
      const r2 = await run(new Date(DREAM205_NOW.getTime() + 24 * 3600_000))
      // 判过的一对（两篇都没改）不再问 AI：第 2 晚只问没判过的新一对（丢掉的几对不再当候选，空出的位置轮到新的），问过的一对都不再问
      const pairsOf = (p: string) => {
        const a = /=== A ===\n标题：(.+)/.exec(p)![1]!
        return [...p.matchAll(/=== B\d+ ===\n标题：(.+)/g)].map((m) => `${a}\0${m[1]}`)
      }
      const night1Pairs = new Set([...askedNight1].flatMap(pairsOf))
      for (const p of asked) for (const k of pairsOf(p)) expect(night1Pairs.has(k), k).toBe(false)
      const second = r2.items.filter((i) => i.group === 'unsure')
      // 第 2 晚列上的：第 1 晚排队的接着列（至少一条），没有第 1 晚列过、已丢掉的
      const queuedKeys = new Set(Object.entries(q1.pairs).filter(([, p]) => p.miss === 1).map(([k]) => k))
      expect(second.filter((i) => queuedKeys.has(unsureKey(i))).length).toBeGreaterThan(0)
      const firstKeys = new Set(first.map(unsureKey))
      for (const it of second) expect(firstKeys.has(unsureKey(it))).toBe(false)
      expect(second.length).toBeLessThanOrEqual(5)
    } finally {
      rmSync(base, { recursive: true, force: true })
    }
  })
})
