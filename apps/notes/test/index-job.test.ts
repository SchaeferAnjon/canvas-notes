// 底栏「后台在做的事」里建索引那一件（renderer/shell/index-job.tsx）：在建时写「建索引 N/M」带细进度和在建哪一层，下模型时一句百分比，闲着时没有；
// 详情里「已用」「约剩」的说法
import { expect, it } from 'vitest'
import { addSample, eta, indexJobText, spent, type Samples } from '../src/renderer/shell/index-job'
import { t } from '../src/shared/i18n'
import type { EmbedModelStatus, SearchStatus } from '../src/shared/search'

const s = (phase: SearchStatus['phase'], done = 0, total = 0): SearchStatus => ({ phase, done, total, files: 0 })
const e = (phase: EmbedModelStatus['phase'], o: Partial<EmbedModelStatus> = {}): EmbedModelStatus => ({ phase, model: 'e5', semantic: true, got: 0, size: 0, done: 0, total: 0, ...o })

it('建索引时写 N/M 和在建哪一层；下模型一句百分比；闲着、只是在等时没有', () => {
  expect(indexJobText(s('text', 3, 18), e('e5'), t)).toEqual({ icon: 'search', layer: 'text', text: '建索引 3/18', progress: { done: 3, total: 18 } })
  expect(indexJobText(s('embed', 320, 1000), e('e5'), t)).toEqual({ icon: 'search', layer: 'embed', text: '建索引 320/1000', progress: { done: 320, total: 1000 } })
  // 报过头了也不写超过总数
  expect(indexJobText(s('embed', 1003, 1000), e('e5'), t)?.text).toBe('建索引 1000/1000')
  expect(indexJobText(s('ready'), e('downloading', { got: 242, size: 605 }), t)).toEqual({ icon: 'cloud-download', text: '下载本机模型 40%', progress: { done: 242, total: 605 } })
  expect(indexJobText(s('ready'), e('verifying'), t)?.text).toBe('校验本机模型')
  expect(indexJobText(s('ready'), e('indexing', { done: 5, total: 10 }), t)).toMatchObject({ layer: 'big', text: '建索引 5/10', progress: { done: 5, total: 10 } })
  // 还没切出段数：不写一直不动的 0，也不画进度
  expect(indexJobText(s('embed', 0, 0), e('indexing', { done: 0, total: 0 }), t)).toEqual({ icon: 'search', layer: 'big', text: '建索引…' })
  expect(indexJobText(s('ready'), e('ready'), t)).toBeNull()
  expect(indexJobText(s('embed', 0, 0), e('e5'), t)).toBeNull()
  expect(indexJobText(s('loading'), null, t)).toBeNull()
  expect(indexJobText(s('off'), e('e5', { semantic: false }), t)).toBeNull()
})

it('已用多久：秒、分秒、小时分', () => {
  expect(spent(42_400, t)).toBe('42 秒')
  expect(spent(200_000, t)).toBe('3 分 20 秒')
  expect(spent(3_900_000, t)).toBe('1 小时 5 分')
})

it('暂停着：底栏写「已暂停」，带 paused', () => {
  const p = (phase: SearchStatus['phase'], done: number, total: number): SearchStatus => ({ ...s(phase, done, total), paused: true })
  expect(indexJobText(p('embed', 193, 3000), e('e5'), t)).toMatchObject({ text: '建索引 193/3000 · 已暂停', paused: true, progress: { done: 193, total: 3000 } })
  expect(indexJobText(p('ready', 0, 0), e('indexing', { done: 5, total: 10 }), t)).toMatchObject({ text: '建索引 5/10 · 已暂停', paused: true })
  expect(indexJobText(p('ready', 0, 0), e('indexing'), t)).toMatchObject({ text: '建索引 · 已暂停', paused: true })
  expect(indexJobText(s('embed', 193, 3000), e('e5'), t)?.paused).toBeUndefined()
})

it('约剩：按最近半分钟的快慢估；这一阶段量了不到 15 秒不估（不写），开头慢不拖累后面', () => {
  const m = { first: 0, samples: [[0, 0]] as Samples }
  // 头 20 秒很慢（模型刚载好、导入还在提交），之后每秒 10 段
  addSample(m, 10_000, 5)
  expect(eta(m, 3000, t)).toBeNull()
  addSample(m, 20_000, 10)
  for (let s = 21; s <= 60; s++) addSample(m, s * 1000, 10 + (s - 20) * 10)
  // 窗口只留最近半分钟（外面留一个起点）：每秒 10 段，还剩 2590 段 ≈ 4.3 分钟
  expect(m.samples[0]![0]).toBeGreaterThanOrEqual(29_000)
  expect(eta(m, 3000, t)).toBe('5 分钟')
  // 同一条轨迹按整段平均（60 秒 410 段）会估成 7 分钟：开头慢把它拖多了
  expect(eta({ first: 0, samples: [[0, 0], [60_000, 410]] }, 3000, t)).toBe('7 分钟')
  // 最近半分钟没往前走：不估
  expect(eta({ first: 0, samples: [[30_000, 500], [60_000, 500]] }, 3000, t)).toBeNull()
  expect(eta({ first: 0, samples: [[0, 0], [60_000, 2990]] }, 3000, t)).toBe('不到 1 分钟')
  expect(eta({ first: 0, samples: [[0, 100], [60_000, 101]] }, 1000, t)).toBe('15 小时')
})
