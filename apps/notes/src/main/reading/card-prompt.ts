/**
 * 出卡交给 AI 的话（task-tz7y3）。不碰 Electron：主进程的 cards.ts、单元测试、真 AI 出卡的测试都用这一份。
 *
 * 出卡规矩照用户自己的 ChatCards（~/Documents/Projects/anki-learn 的 Core/Sources/AnkiLearnCore/CardMaker.swift 的 systemPrompt）：
 * 一张卡一个点、问题离开原文也看得懂、答案尽量不超过 40 字、带一句原文出处。ANKI_LEARN_RULES 是那边「卡片的写法」里一字不差的原话，
 * READING_RULES 是读 PDF 问过的才有的补充。两边保持一致：test/cards.test.ts 在这台 Mac 上有 anki-learn 时逐条核对原话还在那边，
 * 那边改了一个字，这边的测试就不过，照着改这一份。
 * 一问一张（不像 ChatCards 从整段材料里挑值得记的）；AI 一行回一张 JSON，改好一张界面就显示一张。
 */
import type { DoubtItem } from '@cn/format'
import { CARDS_RULE } from '../../shared/prompts'

/** 卡片的写法那几条原话搬进了提示词登记表（shared/prompts.ts，设置 › 个性化「出卡」能改），这里接着导出给测试核对 */
export { ANKI_LEARN_RULES, CARDS_RULE, READING_RULES } from '../../shared/prompts'

/** 出卡的系统提示：卡片的写法是设置 › 个性化「出卡」那一段（rules，关了就不写这一节），JSON 的格式软件写死在后面 */
// 不翻：给 AI 的提示词
export const cardSystem = (rules: string) => `你帮人把他读 PDF 课件时问过的问题做成 Anki 记忆卡片：每一问做一张，用 JSON 输出。

材料：每一问给你它在哪（课程、PDF、第几页、这一轮的小标题和一句小结）、他问的原话（旁支还有他在回答里选中问的那一句）、AI 当时的回答原文，有的还有这一页 PDF 上的字。
${rules ? `\n卡片的写法：\n${rules}\n` : '' /* 不翻：给 AI 的提示词 */}
只输出 JSON，一问一行，按给你的顺序，不要代码块，不要别的字：
{"id":"编号","q":"问题","a":"答案","more":"补充说明，一行一条，没有就空字符串","quote":"原文摘句"}`

export const CARD_SYSTEM = cardSystem(CARDS_RULE)

/** 一问的材料（交给 AI 的话里的一块）；回答、PDF 上的字太长截掉 */
export function cardMaterial(n: number, it: DoubtItem, o: { course: string; pageText?: string }): string {
  const s = it.section
  const stem = (it.pdf.split('/').pop() ?? it.pdf).replace(/\.[^.]+$/, '')
  const lines = [
    `【第 ${n} 问】编号：${n}`, // 不翻：给 AI 的提示词
    `课程：${o.course || '（没有）'}　PDF：${stem}　第 ${s.page} 页　这一轮：${s.title}`, // 不翻：给 AI 的提示词
    ...(s.recap ? [`这一轮的小结：${s.recap}`] : []), // 不翻：给 AI 的提示词
    `他问的原话：${(s.doubts[0] ?? s.title).replace(/\s+/g, ' ')}`, // 不翻：给 AI 的提示词
    ...(it.quote ? [`（旁支）他在回答里选中问的那一句：${it.quote}`] : []), // 不翻：给 AI 的提示词
    'AI 当时的回答：', // 不翻：给 AI 的提示词
    (it.answer ?? [s.good, ...s.points].join('\n')).trim().slice(0, 4000),
  ]
  if (o.pageText?.trim()) lines.push('这一页 PDF 上的字：', o.pageText.trim().slice(0, 2000)) // 不翻：给 AI 的提示词
  return lines.join('\n')
}

export const cardPrompt = (blocks: string[]) => `下面是他问过的 ${blocks.length} 问，每一问做一张卡。\n\n${blocks.join('\n\n')}` // 不翻：给 AI 的提示词
