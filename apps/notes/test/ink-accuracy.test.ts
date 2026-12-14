// 手写转成文字的准确率（task-276m4）：拿识别评估 41mg 的 78 个样本（公开数据集里真人写的笔画），走软件里同一套：
// 笔画照 笔迹.ink 的写法编好 → board-ink.ts 的 inkLines、inkReadPng 画给识别的图 → AI 用 ink-read.ts 的 INK_PROMPT、INK_SYSTEM，
// 参数照 @cn/ai-engines 的 claudeArgs（和 askImage 走 claudeEngine 时一样：只聊天、不给工具、带一张图）；Vision 用 visionRead（细线 + 没汉字只开英文）。
// 要联网、花额度（Sonnet 78 块约 0.4 美元），平时跳过：
//   CN_INK_ACC=sonnet|opus|vision CN_INK_SAMPLES=<评估目录>/samples.json CN_INK_OUT=<出结果的文件> npx vitest run test/ink-accuracy.test.ts
// CN_INK_IDS：只跑这几个（逗号隔开，Opus 只看提示词过不过拦截时用）。分数用评估的 score.py 同一套算（交付页「准确率」一节）。
import { spawn } from 'node:child_process'
import { appendFileSync, readFileSync } from 'node:fs'
import { describe, expect, it, vi } from 'vitest'
import { encodePoints } from '@cn/format'

vi.mock('electron', () => ({ ipcMain: { handle: () => undefined }, shell: {}, app: { getPath: () => '/tmp', getVersion: () => '0', isPackaged: false } }))

const WHICH = process.env.CN_INK_ACC ?? ''
const { inkLines, inkReadPng } = await import('../src/main/agent/board-ink')
const { INK_PROMPT, INK_SYSTEM, readAnswer, visionRead } = await import('../src/main/ink-read')
const { claudeArgs, claudeImageMessage } = await import('@cn/ai-engines')

type Sample = { id: string; cat: string; truth: string; strokes: [number, number][][] }

/** 一个样本写成一块白板的笔迹（一组，钢笔中档 3.4，同评估） */
function inkOf(s: Sample): string {
  const lines = ['{"ink":1}', '{"g":"g1","x":0,"y":0}']
  s.strokes.forEach((pts, i) => {
    if (!pts.length) return
    const p = encodePoints(pts.map(([x, y], k) => ({ x, y, w: 3.4, f: 1, t: k * 8, az: 0, al: Math.PI / 2, h: 3.4, o: 1 })))
    lines.push(`{"id":"s${i}","g":"g1","pen":"pen","c":"#1d2421","p":"${p}"}`)
  })
  return lines.join('\n') + '\n'
}

/** 问一次 claude（和软件同样的参数），交回回答、用时、标价金额 */
function askClaude(model: string, png: Buffer): Promise<{ text: string; ms: number; cost: number | null; error: string | null }> {
  const img = { mime: 'image/png' as const, data: png.toString('base64'), path: '' }
  const args = claudeArgs({ system: INK_SYSTEM, model, images: [img] })
  const t0 = Date.now()
  return new Promise((resolve) => {
    const p = spawn('claude', args, { stdio: ['pipe', 'pipe', 'pipe'] })
    let out = ''
    let err = ''
    p.stdout.on('data', (d) => (out += d))
    p.stderr.on('data', (d) => (err += d))
    const timer = setTimeout(() => p.kill('SIGTERM'), 300_000)
    p.on('close', () => {
      clearTimeout(timer)
      const evs = out
        .split('\n')
        .filter(Boolean)
        .map((l) => {
          try {
            return JSON.parse(l) as { type?: string; result?: string; total_cost_usd?: number; is_error?: boolean }
          } catch {
            return null
          }
        })
      const r = evs.find((e) => e?.type === 'result')
      resolve({ text: r?.result ?? '', ms: Date.now() - t0, cost: r?.total_cost_usd ?? null, error: r?.is_error || !r ? (r?.result ?? err.slice(0, 300)) || 'no result' : null })
    })
    p.stdin.end(claudeImageMessage(INK_PROMPT, [img]))
  })
}

async function pool<T>(items: T[], n: number, f: (x: T) => Promise<void>) {
  let i = 0
  await Promise.all(Array.from({ length: n }, async () => {
    while (i < items.length) await f(items[i++]!)
  }))
}

describe.runIf(!!WHICH)('手写转成文字准确率', () => {
  it(
    `${WHICH} 跑一遍评估样本`,
    async () => {
      const all = JSON.parse(readFileSync(process.env.CN_INK_SAMPLES!, 'utf8')) as Sample[]
      const only = process.env.CN_INK_IDS?.split(',')
      const samples = only ? all.filter((s) => only.includes(s.id)) : all
      const out = process.env.CN_INK_OUT!
      await pool(samples, WHICH === 'vision' ? 1 : 3, async (s) => {
        const lines = inkLines(inkOf(s), new Map())
        if (WHICH === 'vision') {
          const t0 = Date.now()
          const text = await visionRead(lines)
          appendFileSync(out, JSON.stringify({ id: s.id, cat: s.cat, text, ms: Date.now() - t0 }) + '\n')
          return
        }
        const model = WHICH === 'opus' ? 'claude-opus-5-5' : 'sonnet'
        const r = await askClaude(model, inkReadPng(lines)!)
        appendFileSync(out, JSON.stringify({ id: s.id, cat: s.cat, text: readAnswer(r.text), raw: r.text, ms: r.ms, cost: r.cost, error: r.error }) + '\n')
      })
      expect(readFileSync(out, 'utf8').trim().split('\n').length).toBeGreaterThanOrEqual(samples.length)
    },
    60 * 60_000,
  )
})
