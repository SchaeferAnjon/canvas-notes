/**
 * 用技能和越用越好（task-1n6dq 第二期 B 路，设计页「技能联动」第 3、5 节）：纯数据和纯函数，主进程、界面、单元测试共用，不依赖 Electron。
 *
 * - 每次用技能记一条（SkillUse）：用在哪、哪个模型、做出了哪些文件、有没有反馈。存在这台 Mac 的软件设置目录（main/skill-use.ts），
 *   不进库、不出现在文件树里；设置 › 个性化 › 技能那一行的「使用 N 次 · 上次：…」、详情页「用过」、梦游的「技能可以这样改」都读它。
 * - 「改进技能…」：用户说一句这次哪里不好，AI 只改技能（步骤、检查标准、何时用、已有的模板），不动这次的产出；
 * - 梦游「技能可以这样改」：看用户事后手动改了技能做出的文件哪里，起草一版技能；
 * - 文件夹的默认技能：存在那个文件夹的 .AI 指令.md 开头（「技能: lab-courseware」那几行），跟着文件夹走。
 */
import { type Skill, type SkillFile, skillMd } from './skills'
import { t } from './i18n'

// ---------------------------------------------------------------- 使用记录

/** 怎么用上的：/ 菜单或打 /名字、文件树右键「使用技能」、AI 自己调了技能（Claude Code 的 Skill 那一步） */
export type SkillHow = 'slash' | 'menu' | 'auto'

export interface SkillUse {
  id: string
  /** 什么时候（毫秒） */
  at: number
  slug: string
  /** 那时的中文名、第几版 */
  name: string
  version: number
  /** 用在哪篇（库里的路径）；没有对象是 null */
  where: string | null
  /** 谁做的（「Claude Code · Opus 5.5」） */
  by: string
  how: SkillHow
  /** 这一轮新建、改了的文件（库里的路径） */
  out: string[]
  /** 这一轮的提交（梦游从它往后找用户手改的） */
  commit?: string
  /** 对话里是哪一条（「改进技能…」改的是这一条的记录） */
  chat?: { key: string; msg: number }
  /** 点过「改进技能…」：说的那句、收下后记成第几版（丢掉了没有 version） */
  feedback?: { text: string; at: number; version?: number }
}

/** 一个库最多记多少条（旧的先丢） */
export const USES_MAX = 500

/** 记一条之前查一遍（界面交来的）：不对的字段扔掉，缺了的抛错 */
export function cleanUse(raw: unknown, id: string, at: number): SkillUse {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  const str = (v: unknown) => (typeof v === 'string' ? v : '')
  if (!str(r.slug) || !str(r.name)) throw new Error('参数不对')
  const how: SkillHow = r.how === 'menu' || r.how === 'auto' ? r.how : 'slash'
  const out = Array.isArray(r.out) ? r.out.filter((p): p is string => typeof p === 'string' && !!p).slice(0, 50) : []
  const chat = r.chat && typeof r.chat === 'object' ? (r.chat as Record<string, unknown>) : null
  return {
    id,
    at,
    slug: str(r.slug),
    name: str(r.name),
    version: typeof r.version === 'number' && r.version > 0 ? Math.floor(r.version) : 1,
    where: str(r.where) || null,
    by: str(r.by),
    how,
    out,
    ...(str(r.commit) ? { commit: str(r.commit) } : {}),
    ...(chat && typeof chat.key === 'string' && typeof chat.msg === 'number' ? { chat: { key: chat.key, msg: chat.msg } } : {}),
  }
}

/** 「今天 21:12」「昨天」「12月10日」（设置里的行、详情页「用过」） */
export function dayOf(at: number, now = Date.now(), time = false): string {
  const d = new Date(at)
  const n = new Date(now)
  const hm = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
  if (d.toDateString() === n.toDateString()) return time ? t('今天 {hm}', { hm }) : t('今天')
  const y = new Date(n.getFullYear(), n.getMonth(), n.getDate() - 1)
  if (d.toDateString() === y.toDateString()) return time ? t('昨天 {hm}', { hm }) : t('昨天')
  return t('{m}月{d}日', { m: d.getMonth() + 1, d: d.getDate() })
}

/** 设置 › 个性化 › 技能那一行右边：「使用 12 次 · 上次：昨天 · 改进过 1 次」；没用过是 null */
export function useLine(uses: readonly SkillUse[], now = Date.now()): string | null {
  if (!uses.length) return null
  const last = uses.reduce((a, b) => (b.at > a.at ? b : a))
  const better = uses.filter((u) => u.feedback?.version).length
  const parts = [t('使用 {n} 次', { n: uses.length }), t('上次：{when}', { when: dayOf(last.at, now) })]
  if (better) parts.push(t('改进过 {n} 次', { n: better }))
  return parts.join(' · ')
}

// ---------------------------------------------------------------- 用户事后手改过产出（详情页「用过」、梦游）

/** 软件自己的提交（AI、梦游、技能、样本）：不算用户手改 */
// 不翻：认提交说明的开头（库里提交说明照库语言写，中英都认）
export const MACHINE_SUBJECT = /^(AI[：:]|梦游[：:]|技能[：:]|Dream[：:]|Skill[：:]|样本$)/

// ---------------------------------------------------------------- 「改进技能…」

/** 交给 AI 的模板、脚本最多带多少字（一份） */
const FILE_MAX = 6000
const cut = (s: string, n: number) => (s.length > n ? s.slice(0, n) + '\n…（后面没给）' : s)

/** 回答头一行「技能 实验课件 v3」、改动卡头上那一句：技能的中文名和第几版 */
export const skillTag = (name: string, version: number) => t('技能 {name} v{n}', { name, n: version })

export function improvePrompt(o: { skill: Skill; feedback: string; files: SkillFile[]; answer?: string }): string {
  const s = o.skill
  const files = o.files.filter((f) => f.content !== undefined).map((f) => `<file path="${f.path}">\n${cut(f.content!, FILE_MAX)}\n</file>`).join('\n')
  // ui-text-keep：写给 AI 的提示词，不在界面上
  return `命令：改进技能

用户用技能「${s.name}」（${s.slug}，v${s.version}）做了一次，觉得这次有不好的地方：
<feedback>
${o.feedback.trim()}
</feedback>
${o.answer ? `\n那一次 AI 最后说的话（看用户说的是哪里）：\n${cut(o.answer, 2000)}\n` : ''}
请只改技能，让以后再用它时不再这样：可以改步骤、检查标准、何时用（description），或者改现有的模板文件；不动这次已经做好的东西。改得越少越好，只改和用户这句话有关的地方。

现在的 SKILL.md：
<skill>
${skillMd(s)}
</skill>
${files ? `\n技能文件夹里的模板、脚本：\n${files}\n` : ''}
只输出一个 JSON：{"say":"一句话说改了什么","description":"…","steps":["…"],"checks":["…"],"files":[{"path":"…","content":"…"}]}
没改的字段照原样给；files 只放改了的那几份，path 必须是上面已有的。`
}

/** 读 AI 改好的：比原来多一版；什么都没改、读不出来时抛错（卡上写原因） */
export function parseImprove(text: string, s: Skill, files: SkillFile[] = []): { say: string; next: Skill; files: SkillFile[] } {
  const j = /\{[\s\S]*\}/.exec(text)?.[0]
  if (!j) throw new Error(t('AI 没有给出改好的技能'))
  let o: Record<string, unknown>
  try {
    o = JSON.parse(j) as Record<string, unknown>
  } catch {
    throw new Error(t('AI 给的技能改动读不出来'))
  }
  const strs = (v: unknown, keep: string[]) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string').map((x) => x.trim()).filter(Boolean).slice(0, 20) : keep)
  const steps = strs(o.steps, s.steps)
  if (!steps.length) throw new Error(t('AI 改出的技能里没有步骤'))
  const description = typeof o.description === 'string' && o.description.trim() ? o.description.trim().slice(0, 1024) : s.description
  const have = new Map(files.map((f) => [f.path, f.content]))
  const changed = (Array.isArray(o.files) ? o.files : [])
    .map((f) => ({ path: String((f as { path?: unknown })?.path ?? ''), content: (f as { content?: unknown })?.content }))
    .filter((f): f is { path: string; content: string } => have.has(f.path) && typeof f.content === 'string' && f.content.length <= 400_000 && f.content !== have.get(f.path))
  // 勾掉的步骤（存在 metadata.off）照留着；AI 改了的句子原来的依据对不上了就不带
  const ev = s.meta.evidence ?? {}
  const evidence = Object.fromEntries(Object.entries(ev).filter(([k]) => steps.includes(k)))
  const next: Skill = {
    ...s,
    description,
    steps,
    checks: strs(o.checks, s.checks),
    version: s.version + 1,
    meta: { ...s.meta, ...(Object.keys(evidence).length ? { evidence } : {}) },
  }
  if (!Object.keys(evidence).length) delete next.meta.evidence
  if (skillMd(next) === skillMd({ ...s, version: next.version }) && !changed.length) throw new Error(t('AI 没有改动这个技能'))
  const say = typeof o.say === 'string' && o.say.trim() ? o.say.trim().slice(0, 200) : t('改了技能「{name}」', { name: s.name })
  return { say, next, files: changed }
}

/** 测试用的假 AI（CN_AI_FAKE）：第 2 步后面接一句「一格代码最多 8 行，多了拆成两格」（只有一步的接在那一步后面） */
export function fakeImprove(prompt: string): string {
  const md = /<skill>\n([\s\S]*?)\n<\/skill>/.exec(prompt)?.[1] ?? ''
  const steps = [...md.matchAll(/^\d+\.\s+(.+)$/gm)].map((m) => m[1]!.trim())
  const i = Math.min(1, steps.length - 1)
  // 不翻：测试用的假回答
  if (i >= 0) steps[i] = steps[i]!.replace(/[。.]?$/, '；一格代码最多 8 行，多了拆成两格')
  return JSON.stringify({ say: `改了第 ${i + 1} 条步骤：一格代码最多 8 行，多了拆成两格`, steps })
}

// ---------------------------------------------------------------- 梦游「技能可以这样改」

/** 一次用技能做出的东西，用户事后手改了哪里（梦游交给 AI 的依据） */
export interface HandEdit {
  use: SkillUse
  /** 改了的那几个文件（库里的路径） */
  files: string[]
  /** 用户自己的那几次提交 */
  commits: string[]
  /** 从做好那一版到用户最后一次改的 diff（截短） */
  diff: string
}

/** 至少几份产出被手改过才提（一次手改可能只是这一份的事） */
export const DREAM_MIN_EDITS = 2
const DIFF_MAX = 4000

export function skillDreamPrompt(o: { skill: Skill; edits: HandEdit[] }): string {
  const s = o.skill
  const parts = o.edits.map((e, i) => `${i + 1}. ${e.files.join('、')}（${new Date(e.use.at).toISOString().slice(0, 10)} 用 v${e.use.version} 做的${e.use.where ? `，用在《${e.use.where}》` : ''}）\n\`\`\`diff\n${cut(e.diff, DIFF_MAX)}\n\`\`\``)
  // ui-text-keep：写给 AI 的提示词，不在界面上
  return `命令：技能可以这样改

技能「${s.name}」（${s.slug}，v${s.version}）最近做出的几份东西，用户事后都自己动手改了。下面是每一份做好以后用户改的地方：

${parts.join('\n\n')}

请看这几处改法里有没有一条以后每次都该照做的。有：改技能的步骤（只改一两处，别的字一字不动），title 是一句标题（10 到 20 字，说改哪），why 是一句依据（哪几份、用户都改了什么）；没有：只回 {"skip":"为什么"}。

现在的 SKILL.md：
<skill>
${skillMd(s)}
</skill>

只输出一个 JSON：{"title":"…","why":"…","steps":["…"],"checks":["…"],"description":"…"}`
}

/** 读梦游的建议；AI 说没有（skip）、读不出、没改动是 null */
export function parseSkillDream(text: string, s: Skill): { title: string; why: string; next: Skill } | null {
  const j = /\{[\s\S]*\}/.exec(text)?.[0]
  if (!j) return null
  let o: Record<string, unknown>
  try {
    o = JSON.parse(j) as Record<string, unknown>
  } catch {
    return null
  }
  if (typeof o.skip === 'string' || typeof o.title !== 'string' || !o.title.trim()) return null
  try {
    const r = parseImprove(JSON.stringify({ say: o.title, ...(o.description ? { description: o.description } : {}), steps: o.steps, checks: o.checks }), s)
    const why = typeof o.why === 'string' ? o.why.trim().slice(0, 300) : ''
    return { title: o.title.trim().slice(0, 40), why, next: r.next }
  } catch {
    return null
  }
}

/** 测试用的假 AI（CN_AI_FAKE）：步骤里有「三层」的改成「两层」；没有就说没看出来 */
export function fakeSkillDream(prompt: string): string {
  const md = /<skill>\n([\s\S]*?)\n<\/skill>/.exec(prompt)?.[1] ?? ''
  const steps = [...md.matchAll(/^\d+\.\s+(.+)$/gm)].map((m) => m[1]!.trim())
  const n = (prompt.match(/^\d+\. .+（\d{4}-\d{2}-\d{2} 用 v\d+ 做的/gm) ?? []).length
  // 不翻：测试用的假回答
  if (!steps.some((x) => x.includes('三层'))) return JSON.stringify({ skip: '没看出共同的改法' })
  return JSON.stringify({ title: '提示从三层改成两层', why: `最近 ${n} 份课件，你都把最后一步的提示从三层减到两层`, steps: steps.map((x) => x.replace('三层', '两层')) })
}

// ---------------------------------------------------------------- 文件夹的默认技能

/**
 * .AI 指令.md 开头那几行（YAML 开头，「技能: lab-courseware」）：读出默认技能和下面的正文（交给 AI、设置页里编辑的是正文）。
 * 没有开头那几行的照原样是正文；开头里别的键原样留着（写回去不丢）
 */
// 不翻：写进文件的键，中英都认（写的时候照库语言，中文库写「技能」）
const SKILL_KEYS = ['技能', 'skill']
const FM = /^---\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/

export function folderSkillOf(raw: string): { skill: string | null; text: string } {
  const m = FM.exec(raw)
  if (!m) return { skill: null, text: raw }
  const line = m[1]!.split(/\r?\n/).find((l) => SKILL_KEYS.some((k) => new RegExp(`^${k}\\s*:`).test(l)))
  const skill = line ? line.replace(/^[^:]+:\s*/, '').trim().replace(/^["']|["']$/g, '') : ''
  return { skill: skill || null, text: raw.slice(m[0].length) }
}

/** 换默认技能：开头的「技能:」换掉（null 拿掉；开头只剩它一行时整个拿掉）；正文、开头里别的键原样 */
export function withFolderSkill(raw: string, skill: string | null, key = '技能'): string {
  if (folderSkillOf(raw).skill === skill) return raw
  const m = FM.exec(raw)
  const body = m ? raw.slice(m[0].length) : raw
  // 换行照原来的（Windows 上写的 CRLF 不改成 LF）
  const nl = /\r\n/.test(m?.[0] ?? raw) ? '\r\n' : '\n'
  const lines = m ? m[1]!.split(/\r?\n/) : []
  const at = lines.findIndex((l) => SKILL_KEYS.some((k) => new RegExp(`^${k}\\s*:`).test(l)))
  if (at >= 0) lines.splice(at, 1, ...(skill ? [`${lines[at]!.replace(/:.*$/, '')}: ${skill}`] : []))
  else if (skill) lines.unshift(`${key}: ${skill}`)
  return lines.length ? `---${nl}${lines.join(nl)}${nl}---${nl}${body}` : body
}

// ui-text-keep-start：写给 AI 的话（提示词），不在界面上
/** 文件夹的默认技能：在这个文件夹里问 AI 时带上的一段（不会自己跑，用户要做这类事又没说用哪个技能时先照它） */
export const folderSkillLine = (folder: string, name: string, path: string, description: string) =>
  `【文件夹默认技能 · ${folder}】这个文件夹默认用技能「${name}」（${path}）：${description.trim()}\n用户要做这类事、又没说用哪个技能时，先读这份 SKILL.md 照着做；别的问题照常回答。\n`
// ui-text-keep-end

/** 换正文：开头那几行一字不动（设置页里改的是正文） */
export function withFolderText(raw: string, text: string): string {
  const m = FM.exec(raw)
  return (m ? m[0] : '') + text
}

// ---------------------------------------------------------------- 界面调的（preload 挂在 window.cnSkillUse）

/** 全局技能文件夹里的一项（「Claude Code 里已有的」）：same 是库里有同名的；link 是用户自己指向别处的链接 */
export interface ExternalSkill {
  name: string
  description: string
  same: boolean
  link: boolean
}

export interface CnSkillUseApi {
  /** 记一次用技能 */
  record(u: Omit<SkillUse, 'id' | 'at'>): Promise<SkillUse>
  /** 这个技能用过的每一次（新的在前）；edited：之后用户手改过产出 */
  list(slug?: string): Promise<(SkillUse & { edited: boolean })[]>
  /** 点了「改进技能…」说的那句；收下后记成第几版 */
  feedback(id: string, text: string, version?: number): Promise<void>
  /** 技能文件夹里的模板、脚本全文（交给 AI 改） */
  files(slug: string): Promise<SkillFile[]>
  /** 「改进技能…」收下：写进库、一次提交 */
  improve(next: Skill, files: SkillFile[]): Promise<{ hash: string | null }>
  /** 这一篇往上最近一层的默认技能 */
  folderSkill(path: string): Promise<{ folder: string; slug: string; name: string; description: string; version: number } | null>
  /** 「Claude Code 里已有的」 */
  external(): Promise<ExternalSkill[]>
  /** 导入到库 */
  /** 导入到库（先问一次；点了取消 canceled） */
  importSkill(name: string): Promise<{ hash: string | null; canceled?: boolean }>
}

// ---------------------------------------------------------------- 对话里存的（StoredMsg 上的两个字段）

/** 这条回答照哪个技能做的：回答头「技能 实验课件 v3」、快捷回复「改进技能…」；use 是那条使用记录 */
export interface MsgSkill {
  slug: string
  name: string
  version: number
  use?: string
}

/** 「改进技能…」AI 改好的那一版（改动卡）：收下前只在这条消息里，收下才写进库 */
export interface SkillEdit {
  slug: string
  name: string
  from: number
  to: number
  /** AI 说改了什么（卡收起时那一行） */
  say: string
  /** 用户说的那句 */
  feedback: string
  /** SKILL.md 改之前、改之后 */
  before: string
  after: string
  next: Skill
  /** 改了的模板、脚本 */
  files: { path: string; before: string; after: string }[]
  state: 'open' | 'taken' | 'dropped'
  /** 收下那次提交 */
  hash?: string
  /** 点了「恢复 vN-1」：恢复后记成第几版 */
  restored?: number
  use?: string
}
