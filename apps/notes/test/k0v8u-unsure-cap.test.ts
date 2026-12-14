/**
 * 待定一晚列多少（用户 11-27 晚定）：每篇最多 1 条、一晚最多 5 条，把握高的在前；补双链判断、Wiki 化、词条链回三路合起来算。
 * 没列的记进统计（stats.unsureLeft）。
 */
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { type Ask, capUnsure, runDream, UNSURE_MAX } from '../src/main/dream'
import { fakeDreamAsk } from '../src/main/dream-fake'
import { isJudgePrompt } from '../src/main/dream-judge'
import type { DreamItem } from '../src/shared/api'
import { DREAM205_NOW, DREAM205_SETTINGS, makeDream205 } from './dream205-lib'

const u = (id: string, a: string, conf: number): DreamItem => ({ id, group: 'unsure', title: a, sub: '', why: '', commit: 'c' + id, files: [a], state: 'pending', judged: { level: 'unsure', confidence: conf, a: { path: a, quote: '' }, b: { path: 'b' + id, quote: '' } } })

describe('待定一晚列多少', () => {
  it('每篇最多 1 条（留把握最高的）、每晚最多 5 条（把握高的在前）；扣着的链回一起算；别的组不动', () => {
    const items: DreamItem[] = [
      u('1', 'a.md', 0.6), u('2', 'a.md', 0.7), u('3', 'b.md', 0.55), u('4', 'c.md', 0.74), u('5', 'd.md', 0.5), u('6', 'e.md', 0.65), u('7', 'f.md', 0.52), u('8', 'g.md', 0.51),
      { ...u('9', 'x.md', 0.9), group: 'link' },
    ]
    const held = { e1: [u('h1', 'c.md', 0.73), u('h2', 'h.md', 0.72)] }
    const left = capUnsure(items, held)
    // 排名：4（c 0.74）、h1（c，同一篇，不要）、h2（h 0.72）、2（a 0.7）、1（a，同一篇）、6（e 0.65）、3（b 0.55）……前 5 条到 3 为止
    expect(items.filter((i) => i.group === 'unsure').map((i) => i.id)).toEqual(['4', '2', '6', '3'])
    // 扣着的 h2 占了一个位置；c.md 那篇留把握高的 4，扣着的 h1 拿掉
    expect(held.e1.map((i) => i.id)).toEqual(['h2'])
    expect(UNSURE_MAX).toBe(5)
    // 一共 10 条待定，列了 5 条
    expect(left).toBe(5)
    expect(items.find((i) => i.id === '9')).toBeTruthy()
  })
})

describe('dream205 上一晚很多待定', { timeout: 180_000 }, () => {
  it('补双链判断几十对拿不准：报告里待定每篇最多 1 条、一共最多 5 条，统计里记着没列几条', async () => {
    const base = mkdtempSync(join(tmpdir(), 'cn-cap-'))
    try {
      const root = makeDream205(base)
      const ask: Ask = async (s, p) => {
        if (isJudgePrompt(p)) {
          const n = (p.match(/^=== B\d+ ===$/gm) ?? []).length
          return '```json\n' + JSON.stringify(Array.from({ length: n }, (_x, i) => ({ b: i + 1, kind: '拿不准', reason: '可能讲同一件事，也可能只是顺带提到', quote_a: '', quote_b: '', confidence: 0.5 + i * 0.05, say: '可能只是顺带提到' }))) + '\n```'
        }
        return fakeDreamAsk(p) ?? '这周在读城市热岛综述。'
      }
      const r = await runDream({ root, scratch: join(base, 's'), ask, trigger: 'manual', now: DREAM205_NOW, settings: DREAM205_SETTINGS })
      const unsure = r.items.filter((i) => i.group === 'unsure')
      expect(unsure.length).toBe(5)
      const notes = unsure.map((i) => i.judged!.a.path)
      expect(new Set(notes).size).toBe(notes.length)
      const conf = unsure.map((i) => i.judged!.confidence)
      expect([...conf].sort((a, b) => b - a)).toEqual(conf)
      expect(r.stats!.unsureLeft).toBeGreaterThan(0)
    } finally {
      rmSync(base, { recursive: true, force: true })
    }
  })
})
