/**
 * 手写转成文字的识别（task-276m4；怎么选是识别评估 queue/41mg 的结论）。这里只有不碰 Electron 的几样，准确率脚本和单元测试直接用：
 * - 画给识别的图：board-ink.ts 的 inkLines、inkReadPng（白底黑色、每笔 1 点粗、2 倍像素，不照真实笔宽和颜色）；
 * - 交给 AI 看图的那句话（INK_PROMPT）和读回答（readAnswer）；
 * - 没有 AI 时 macOS 自带的 Vision（ocr.ts，同一段 JXA）：细线图认一遍，认出来没汉字再只开英文、用正常粗细的线认一遍。
 * 选哪个认、问 AI、写卡在 ink-text.ts。
 */
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { inkReadPng, type Line } from './agent/board-ink'
import { ocrImage } from './ocr'

/**
 * 交给 AI 的话（图跟在后面）。评估时第一版（「逐张把手写原样转成文字……看不清的字写最可能的那个」）被 Opus 5.5 的安全拦截当成「要内部推理」拦下，
 * 换成「识别…输出识别结果」这种说法以后通过；这一版 2026-12-14 拿 Opus 5.5、Sonnet 实测过（test/ink-read.test.ts 记着结果），改了要重测
 */
// 不翻：给 AI 的话
export const INK_PROMPT = `识别图里的手写字，输出识别结果。
- 按图里的分行，一行写一行；
- 数学公式写成 LaTeX：夹在字里的用 $…$，单独一行的整个公式用 $$…$$；
- 只输出识别结果，不加说明，不加引号或代码块；
- 图里没有字时只输出 <none>。`

// 不翻：给 AI 的话（照评估时的系统提示）
export const INK_SYSTEM = '你把白板上的手写转成文字。'

/** 认不出字（一幅画）时 AI 回的那个记号 */
export const NONE = '<none>'

/** AI 的回答 → 识别出的字（去掉包着的代码块、开头「识别结果：」这类话）；没字是空串 */
export function readAnswer(answer: string): string {
  let s = answer.replace(/\r\n?/g, '\n').trim()
  const fence = /^```[\w-]*\n([\s\S]*?)\n?```$/.exec(s)
  if (fence) s = fence[1]!.trim()
  s = s.replace(/^(识别结果|识别出的文字|Recognized text|Result)\s*[:：]\s*\n?/i, '').trim()
  if (!s || s === NONE || s.replace(/[<>]/g, '').trim().toLowerCase() === 'none') return ''
  return s
}

const HAN = /\p{Script=Han}/u

/** 给 Vision 的图写进临时文件夹认一遍（osascript 只认文件），认完删掉 */
async function ocrPng(png: Buffer, ocr: (path: string, langs?: readonly string[]) => Promise<string>, langs?: readonly string[]): Promise<string> {
  const dir = mkdtempSync(join(tmpdir(), 'cn-ink-'))
  try {
    const p = join(dir, 'ink.png')
    writeFileSync(p, png)
    return (await ocr(p, langs)).trim()
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

/**
 * macOS 自带的 Vision 认这几笔（评估 41mg 3.1、3.2）：细线（1 点）图、中文英文一起认；认出来没有汉字时，
 * 只开英文、线照评估主实验的粗细（2.8 点）再认一遍（英文 82% → 99%）。公式出不了 LaTeX
 */
export async function visionRead(lines: Line[], ocr: (path: string, langs?: readonly string[]) => Promise<string> = ocrImage): Promise<string> {
  const thin = inkReadPng(lines, { width: 1 })
  if (!thin) return ''
  const first = await ocrPng(thin, ocr)
  if (HAN.test(first)) return first
  const en = await ocrPng(inkReadPng(lines, { width: 2.8 })!, ocr, ['en-US'])
  return en || first
}
