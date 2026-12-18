/**
 * 几条 AI 命令里不分界面、主进程的那几样（写成文章的提示词和草稿放哪、现在梦游跑完那一句、梦游报告的组名）：
 * Mac 右栏 AI（renderer/AiPanel.tsx）和手机交给 Mac 跑的整个库的命令（main/mobile-ai/lib.ts）用同一份。不依赖 Electron
 */
import type { DreamGroup, DreamReport } from './api'
import { t } from './i18n'
import { INBOX, titleOf } from './layout'
import { BRAND } from './brand'
import { BOLD_RULE, MATH_RULE } from './reading'
import { CITE_RULE } from './cite-rule'
import { answerRule } from './answer-lang'

export const GROUPS: Record<DreamGroup, string> = {
  attach: '附件',
  file: '归类和重命名',
  viz: '可视化',
  link: '补上的双链',
  unsure: t('待确认'),
  recheck: t('旧「相关：」复查'),
  dup: '可能重复',
  broken: t('失效链接'),
  week: '本周小结',
  alias: t('建议加的别名'),
  entry: t('可以建的词条页'),
  clash: t('冲突'),
  skill: t('技能可以这样改'),
}

/** /现在梦游 跑完的一句话：整理了几条、分几组、每组几条 */
export function dreamSummary(report: DreamReport, labels: Record<string, string>): { text: string; items: number; groups: number } {
  const counts = new Map<string, number>()
  for (const it of report.items) counts.set(it.group, (counts.get(it.group) ?? 0) + 1)
  const parts = [...counts].map(([g, n]) => t('{group}{n}', { group: labels[g] ?? g, n }))
  const head = report.items.length
    ? t('梦游已完成：已整理 {n} 条，分为 {k} 组（{parts}）。改动位于 {branch} 分支，收下后生效。', { n: report.items.length, k: counts.size, parts: parts.join(' · '), branch: report.branch })
    : t('梦游已完成，无需整理。')
  const notes = report.notes.length ? `\n${report.notes.join('\n')}` : ''
  return { text: head + notes, items: report.items.length, groups: counts.size }
}

export function articlePrompt(path: string, text: string): string {
  // 不翻：给 AI 的提示词
  return `命令：写成文章\n文件：${path}\n\n把下面这块白板按从左到右、从上到下的顺序写成一篇文章草稿（Markdown）。
第一行是「# 标题」，按内容分几个「## 小节」。剪来的素材（> 引文 加「—— [标题](网址)」那种）原样保留成引文和来源行，不要改写原文。
不要输出排版注释（<!-- -->），不要加文章以外的说明。\n\n<board>\n${text}\n</board>`
}

/**
 * /写成文章 的草稿放在哪：白板所在的文件夹（「在哪个文件夹里做的就放哪个文件夹」）；白板在库最外层时进收件箱（新笔记先进收件箱），
 * 在收件箱里的本来就在收件箱。重名由主进程 vault.create 加「 2」，不覆盖
 */
export function draftPath(boardPath: string): string {
  const at = boardPath.lastIndexOf('/')
  // 不翻：写进库里的文件名
  return `${at > 0 ? boardPath.slice(0, at) : INBOX}/${titleOf(boardPath)}：文章草稿.md`
}

export function draftText(boardPath: string, article: string): string {
  return `---\ndraft: true\nfrom: "[[${titleOf(boardPath)}]]"\n---\n${article.replace(/<!--[\s\S]*?-->\n?/g, '').trim()}\n`
}

/** 回答的语言跟界面语言（task-zojmg），所以每次现取；提到库里的东西写成链接（task-3e53q） */
// 不翻：给 AI 的提示词 ui-text-keep
export const system = () => `你是 ${BRAND.name} 笔记软件里的助手，帮一个人整理和写作自己的笔记。
${answerRule()}；平实、直接，不客套，不重复问题。笔记内容在用户消息里，只根据这些内容回答，不编造没有的事。
${MATH_RULE}
${BOLD_RULE}
${CITE_RULE}`
