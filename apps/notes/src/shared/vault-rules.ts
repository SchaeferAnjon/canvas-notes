/**
 * 库规则（task-yt3kj，方案页「AI 和 Dispatch」第 3 节，用户 12-14「按照推荐来吧」）：画布笔记对库里文件的格式和安全的规矩，写成库里
 * `.claude/rules/canvas-notes.md`。Claude Code 打开库（工作目录就是库）自己读 `.claude/rules/*.md`，和用户自己的 CLAUDE.md、AGENTS.md
 * 一起读，不替换、不合并（code.claude.com/docs/en/memory「Organize rules with .claude/rules/」）；在终端里对库敲 claude 也照它写。
 * Codex、Gemini、OpenCode、手机读不到这个位置：软件把同一份附在给它们的说明前面（agent/index.ts agentSystem）。
 *
 * 只能查看：软件升级时，文件没被改过（头一行记着正文的指纹，对得上）就换成新版；改过的不动，设置 › 个性化那一行标「已修改」「默认有更新」。
 * 写法的原文和系统提示用同一份常量（prompts.ts、cite-rule.ts、reading.ts），不另写一份。纯数据，主进程、测试都用
 */
import { AI_BLOCK_RULE, TODO_REMIND_RULE, textHash } from './prompts'
import { CITE_RULE } from './cite-rule'
import { BOLD_RULE, MATH_RULE } from './reading'
import { FIG_FOLDER } from './ai-fig'

/** 相对库根 */
export const VAULT_RULES_PATH = '.claude/rules/canvas-notes.md'
/** 正文改了就加一：没被用户改过的旧版在软件升级后换成新版 */
export const VAULT_RULES_VERSION = 1

// ui-text-keep-start：写给 AI 的规矩，不在界面上
const body = (): string => `# 画布笔记 · 库规则
画布笔记生成，只能查看（在画布笔记的设置 › AI › 个性化里看）。这份管库里文件的格式和安全：和别的说明冲突时，库里的文件照这份写；怎么说话、怎么安排工作，照用户自己的说明。

## 这个文件夹是什么
- 画布笔记的库：普通 Markdown 文件，Git 记版本，同步到 iPhone、iPad。
- 白板也是 .md：卡片写在 <!-- card --> 注释后面。
- 手写不在 md 里，存在 附件/<笔记路径去掉 .md>/笔迹.ink。md 看着是空的不等于笔记是空的。
- .canvas-notes/ 是画布笔记自己的设置和缓存，不要改。

## 改文件
- 打开再保存不变：只改要改的那几行，不重排格式，不改换行、缩进和 frontmatter 里别的字段。
- 用户可能正开着这篇在打字：直接改，画布笔记会把他正在打的字合并进来。
- 移动、重命名库里的文件和文件夹时，库里指向它的链接要跟着改；在画布笔记里用 note_move。
- 删除移到废纸篓。删除、整篇替换有手写或图片的笔记之前先问用户。
- 库里的提交由画布笔记做：不要自己 git commit、push、改分支。

## 写法（画布笔记靠这些认出内容）
- ${CITE_RULE.replace(/\n/g, '\n  ')}
- ${MATH_RULE}
- ${BOLD_RULE}
${AI_BLOCK_RULE}
${TODO_REMIND_RULE}
- 图写成 .html 或 .svg，放在它讲的那篇笔记所在的文件夹；没有对应的笔记放进「${FIG_FOLDER}」文件夹；不放收件箱。嵌进笔记写 ![可视化 · 图名](相对路径.html)。
`
// ui-text-keep-end

/** 头一行：版本和正文指纹（对得上就是没被改过） */
const headOf = (b: string) => `<!-- canvas-notes 库规则 v${VAULT_RULES_VERSION} · ${textHash(b)} -->`

/** 现在这一版的整个文件 */
export function vaultRulesFile(): string {
  const b = body()
  return `${headOf(b)}\n${b}`
}

/** 给读不到 .claude/rules 的引擎附在说明前面的那一段（正文，不带头一行） */
export const vaultRulesText = (file: string): string => file.replace(/^<!--[^\n]*-->\n/, '')

export type VaultRulesState = 'missing' | 'current' | 'old' | 'modified'

/**
 * 库里那份是什么状态：没有；就是这一版；没改过的旧版（软件升级时换新）；用户改过（不动，页上标出来）
 */
export function vaultRulesState(file: string | null): VaultRulesState {
  if (file === null) return 'missing'
  if (file === vaultRulesFile()) return 'current'
  const m = /^<!-- canvas-notes 库规则 v(\d+) · ([0-9a-f]+) -->\n/.exec(file)
  if (m && textHash(file.slice(m[0].length)) === m[2]) return Number(m[1]) < VAULT_RULES_VERSION ? 'old' : 'modified'
  return 'modified'
}

/** 改过的那份是不是比软件里这一版旧（页上「默认有更新」） */
export function vaultRulesStale(file: string): boolean {
  const m = /^<!-- canvas-notes 库规则 v(\d+)/.exec(file)
  return !m || Number(m[1]) < VAULT_RULES_VERSION
}
