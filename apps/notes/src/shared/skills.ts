/**
 * 技能（task-1n6dq，设计页「技能联动」方案 1）：一个技能就是库里一个文件夹，里面一份和 Claude Code 官方一样的 SKILL.md
 * （https://code.claude.com/docs/en/skills ；名字最多 64 个字符、只能小写英文数字连字符，说明最多 1024 个字符），
 * 旁边可以放模板、脚本、参考资料。存在库的 .claude/skills/（库就是 Claude Code 的工作目录，在库里开终端也能读到；跟 Git 同步到 iPad）。
 * 画布笔记自己要记的（中文名、第几版、在哪能用、写到哪、怎么跑、规矩的依据和勾掉的）写在 metadata 里，Claude Code 不管它。
 * 「我的命令」和技能合成一套：AI 对话、/ 菜单、设置里都当一样东西用（skillAiCmd 换成 AiCmd）。
 * 纯函数，主进程、界面、测试都用；不依赖 Electron。
 */
import type { AiCmd, AiRule, BarOut, Where, Write } from './ai-cmds'
import type { ReplyOut, ReplyPlace } from './replies'
import { t } from './i18n'
import { withBridgeSection } from './course-bridge'
import type { SkillSource } from './skill-source'

/** 技能都在库里这个文件夹下面，一个技能一个子文件夹（名字就是技能的正式名字） */
export const SKILLS_DIR = '.claude/skills'
export const SKILL_FILE = 'SKILL.md'
export const skillDir = (slug: string) => `${SKILLS_DIR}/${slug}`
export const skillPath = (slug: string) => `${skillDir(slug)}/${SKILL_FILE}`

/** 一个技能文件夹里的一份文件（不含 SKILL.md）；content 只在起草、保存时带着 */
export interface SkillFile {
  path: string
  content?: string
}

/** 一个技能和它在全局技能文件夹里的样子：linked 挂出去了，off 用户关了，taken 那里已有同名的（不是软件建的，没挂出） */
export type SkillLink = 'linked' | 'off' | 'taken'
export interface SkillInfo {
  skill: Skill
  link: SkillLink
}

/** 技能怎么跑：chat 交给 AI 对话这一轮去做（能写文件、跑代码，子 Agent 做出来的那种）；cmd 照「我的命令」那套只改一篇 */
export type SkillRun = 'chat' | 'cmd'

/** 写在 metadata.canvas-notes 里的那几样（JSON 一行） */
export interface SkillMeta {
  /** / 菜单藏起、换顺序认的编号 */
  id: string
  where: Where[]
  write: Write
  run: SkillRun
  out?: BarOut
  prompt?: string
  reply?: { where: ReplyPlace[]; out: ReplyOut }
  from?: AiCmd['from']
  /** 规矩的依据：步骤那句 → 依据 */
  evidence?: Record<string, string>
  /** 勾掉了的规矩（不写进步骤，存着好再勾回来） */
  off?: string[]
  /** 有勾掉的时：所有规矩原来的先后（勾掉的回到原来的位置） */
  order?: string[]
  /** 课件桥（第二期 A 路，shared/course-bridge.ts）：它做的 HTML 在画布笔记里打开就能问 AI、记录到笔记、读所在的文件夹 */
  bridge?: true
}

export interface Skill {
  slug: string
  /** 打 / 时显示的名字（metadata.display-name；没有就是 slug） */
  name: string
  /** 官方的 description：做什么、什么时候用 */
  description: string
  version: number
  /** 关掉了：disable-model-invocation、user-invocable: false（Claude Code 也不用它） */
  enabled: boolean
  steps: string[]
  checks: string[]
  /** 正文里除了标题、说明、步骤、检查标准、文件以外的几节，原样留着 */
  rest: string[]
  /** 文件夹里别的文件（相对技能文件夹） */
  files: SkillFile[]
  meta: SkillMeta
  /** frontmatter 里不认识的几行（allowed-tools 这些），原样留着 */
  extra: string[]
}

const RESERVED = /claude|anthropic/

/** 正式名字（文件夹名）哪里不对；对是 null */
export function slugProblem(slug: string): string | null {
  if (!slug) return t('文件夹名不能为空')
  if (slug.length > 64) return t('文件夹名最多 64 个字符')
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug)) return t('文件夹名只能用小写英文、数字和连字符')
  if (RESERVED.test(slug)) return t('文件夹名不能含 claude 或 anthropic')
  if (slug === 'synced') return t('文件夹名不能叫 synced')
  return null
}

/** 随便一句变成能用的正式名字（AI 没给、给的不对时）：只留小写英文数字，空白变连字符；一个都不剩用 skill-xxxx */
export function slugOf(s: string, seed = ''): string {
  const out = s
    .toLowerCase()
    .replace(/claude|anthropic/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48)
    .replace(/-+$/, '')
  if (out && !slugProblem(out)) return out
  let h = 0
  for (const ch of seed || s) h = (h * 31 + ch.charCodeAt(0)) >>> 0
  return `skill-${h.toString(36).slice(0, 6) || 'new'}`
}

// ---------------------------------------------------------------- SKILL.md 读写

const q = (s: string) => JSON.stringify(s)

/** frontmatter 里一个值：双引号（JSON 写法，YAML 也认）、单引号、裸的 */
function scalar(raw: string): string {
  const v = raw.trim()
  if (v.startsWith('"')) {
    try {
      return JSON.parse(v) as string
    } catch {
      return v.slice(1, -1)
    }
  }
  if (v.startsWith("'") && v.endsWith("'")) return v.slice(1, -1).replace(/''/g, "'")
  return v
}

// 不翻：正文的小节名是写进文件的格式，读的时候中英都认
const STEPS = ['步骤', 'Steps']
const CHECKS = ['检查标准', 'Checks']
const FILES = ['文件', 'Files']

/** 读一份 SKILL.md；不是技能（没有开头那几行）是 null */
export function parseSkillMd(slug: string, text: string, files: SkillFile[] = []): Skill | null {
  const m = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/.exec(text)
  if (!m) return null
  const top: Record<string, string> = {}
  const meta: Record<string, string> = {}
  const extra: string[] = []
  let inMeta = false
  let inExtra = false
  for (const line of m[1]!.split(/\r?\n/)) {
    if (!line.trim()) continue
    const kv = /^(\s*)([A-Za-z0-9_-]+):\s?(.*)$/.exec(line)
    if (kv && !kv[1]) {
      inMeta = kv[2] === 'metadata' && !kv[3]!.trim()
      inExtra = false
      if (inMeta) continue
      if (['name', 'description', 'disable-model-invocation', 'user-invocable'].includes(kv[2]!)) top[kv[2]!] = scalar(kv[3]!)
      else {
        extra.push(line)
        inExtra = true
      }
      continue
    }
    if (inMeta && kv) meta[kv[2]!] = scalar(kv[3]!)
    else if (inExtra) extra.push(line)
  }
  let cn: Partial<SkillMeta> = {}
  try {
    cn = meta['canvas-notes'] ? (JSON.parse(meta['canvas-notes']) as Partial<SkillMeta>) : {}
  } catch {
    cn = {}
  }
  // 正文：「# 名字」、说明、各节
  const body = m[2]!.replace(/\r\n/g, '\n')
  const parts = body.split(/^(?=## )/m)
  const head = parts[0] ?? ''
  const steps: string[] = []
  const checks: string[] = []
  const rest: string[] = []
  for (const p of parts.slice(1)) {
    const title = /^## (.+)$/m.exec(p)?.[1]?.trim() ?? ''
    const lines = p.split('\n').slice(1)
    if (STEPS.includes(title)) for (const l of lines) { const x = /^\s*\d+[.、)]\s*(.+)$/.exec(l); if (x) steps.push(x[1]!.trim()) }
    else if (CHECKS.includes(title)) for (const l of lines) { const x = /^\s*[-*]\s+(.+)$/.exec(l); if (x) checks.push(x[1]!.trim()) }
    else if (FILES.includes(title)) continue
    else rest.push(p.replace(/\n+$/, ''))
  }
  // 头里「# 名字」下面那段是说明的长写法，不当成别的；别的字（没有小节的外来技能）当成一节留着
  const headText = head.replace(/^#\s.*\n?/m, '').trim()
  if (headText && headText !== (top.description ?? '').trim() && !parts.slice(1).length) rest.unshift(headText)
  const where = Array.isArray(cn.where) && cn.where.length ? cn.where : (['doc'] as Where[])
  return {
    slug,
    name: (meta['display-name'] ?? '').trim() || top.name || slug,
    description: top.description ?? '',
    version: Math.max(1, parseInt(meta.version ?? '1', 10) || 1),
    enabled: !(top['disable-model-invocation'] === 'true' && top['user-invocable'] === 'false'),
    steps,
    checks,
    rest,
    files,
    meta: {
      id: typeof cn.id === 'string' && cn.id ? cn.id : `skill-${slug}`,
      where,
      write: cn.write ?? (files.length ? 'answer' : 'inplace'),
      run: cn.run ?? (steps.length && !files.length ? 'cmd' : 'chat'),
      ...(cn.out ? { out: cn.out } : {}),
      ...(cn.prompt ? { prompt: cn.prompt } : {}),
      ...(cn.reply ? { reply: cn.reply } : {}),
      ...(cn.from ? { from: cn.from } : {}),
      ...(cn.evidence ? { evidence: cn.evidence } : {}),
      ...(cn.off?.length ? { off: cn.off } : {}),
      ...(cn.order?.length ? { order: cn.order } : {}),
      ...(cn.bridge === true ? { bridge: true as const } : {}),
    },
    extra,
  }
}

/** 写成 SKILL.md：官方那几行 + metadata；正文是标题、说明、步骤、检查标准、文件，再接原样留着的几节 */
export function skillMd(s: Skill): string {
  const fm = [
    '---',
    `name: ${s.slug}`,
    `description: ${q(s.description.trim().slice(0, 1024))}`,
    ...(s.enabled ? [] : ['disable-model-invocation: true', 'user-invocable: false']),
    ...s.extra,
    'metadata:',
    `  display-name: ${q(s.name)}`,
    `  version: ${q(String(s.version))}`,
    '  made-by: "canvas-notes"',
    `  canvas-notes: ${q(JSON.stringify(s.meta))}`,
    '---',
  ]
  // 不翻：正文写进文件，跟库语言的小节名在 SKILLS_WORDS（中文库写中文）
  const body = [`# ${s.name}`, '', s.description.trim()]
  if (s.steps.length) body.push('', `## ${STEPS[0]}`, '', ...s.steps.map((x, i) => `${i + 1}. ${x}`))
  if (s.checks.length) body.push('', `## ${CHECKS[0]}`, '', ...s.checks.map((x) => `- ${x}`))
  if (s.files.length) body.push('', `## ${FILES[0]}`, '', ...s.files.map((f) => `- \`${f.path}\``))
  for (const r of s.rest) body.push('', r)
  return fm.join('\n') + '\n\n' + body.join('\n').replace(/\n{3,}/g, '\n\n').trim() + '\n'
}

/** SKILL.md 去掉开头那几行（交给 AI 照着做的就是这一段） */
export const skillBody = (text: string) => text.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n?/, '').trim()

// ---------------------------------------------------------------- 和「我的命令」合成一套

/** 技能当成一条自己的命令用（/ 菜单、AI 对话、设置）：规矩就是步骤，勾掉的接在后面 */
export function skillAiCmd(s: Skill): AiCmd {
  const ev = s.meta.evidence ?? {}
  const on: AiRule[] = s.steps.map((x) => ({ t: x, ...(ev[x] ? { e: ev[x] } : {}) }))
  const off: AiRule[] = (s.meta.off ?? []).map((x) => ({ t: x, ...(ev[x] ? { e: ev[x] } : {}), off: true }))
  // 勾掉的回到原来的位置（照 order）；外面新加的步骤接在后面
  const all = [...on, ...off]
  const ordered = s.meta.order?.length ? [...s.meta.order.flatMap((t) => all.filter((r) => r.t === t).slice(0, 1)), ...all.filter((r) => !s.meta.order!.includes(r.t))] : all
  const rules: AiRule[] = ordered
  return {
    id: s.meta.id,
    name: s.name,
    rules,
    where: s.meta.where,
    write: s.meta.write,
    store: 'vault',
    desc: firstSentence(s.description),
    ...(s.meta.from ? { from: s.meta.from } : {}),
    ...(s.meta.prompt ? { prompt: s.meta.prompt } : {}),
    ...(s.meta.out ? { out: s.meta.out } : {}),
    ...(s.meta.reply ? { reply: s.meta.reply } : {}),
    skill: { slug: s.slug, run: s.meta.run, version: s.version, enabled: s.enabled, description: s.description },
  }
}

/** / 菜单第二行：说明的头一句 */
export function firstSentence(s: string): string {
  const one = s.trim().split(/(?<=[。.!?！？])\s*/)[0] ?? ''
  return one.length > 80 ? one.slice(0, 79) + '…' : one
}

/** 一条命令（新的、改过的）写成技能：步骤是勾着的规矩，依据、勾掉的、在哪能用这些进 metadata；base 是原来那份技能（留着检查标准、文件、别的几节） */
export function skillOfCmd(c: AiCmd, o: { slug: string; description: string; base?: Skill | null; run?: SkillRun; checks?: string[]; files?: SkillFile[]; bridge?: boolean }): Skill {
  const kept = c.rules.filter((r) => r.t.trim())
  const evidence = Object.fromEntries(kept.filter((r) => r.e).map((r) => [r.t.trim(), r.e!]))
  const off = kept.filter((r) => r.off).map((r) => r.t.trim())
  const b = o.base
  const version = b ? b.version + 1 : 1
  // 课件桥：没说就照原来那份；开着的正文末尾那一节跟着名字、版本换
  const bridge = o.bridge ?? !!b?.meta.bridge
  return {
    slug: o.slug,
    name: c.name,
    description: o.description,
    version,
    enabled: b?.enabled ?? true,
    steps: kept.filter((r) => !r.off).map((r) => r.t.trim()),
    checks: o.checks ?? b?.checks ?? [],
    rest: withBridgeSection(b?.rest ?? [], bridge, { slug: o.slug, name: c.name, version }),
    files: o.files ?? b?.files ?? [],
    meta: {
      id: c.id,
      where: c.where,
      write: c.write,
      run: o.run ?? b?.meta.run ?? 'cmd',
      ...(c.out ? { out: c.out } : {}),
      ...(c.prompt ? { prompt: c.prompt } : {}),
      ...(c.reply ? { reply: c.reply } : {}),
      ...(c.from ? { from: c.from } : {}),
      ...(Object.keys(evidence).length ? { evidence } : {}),
      ...(off.length ? { off, order: kept.map((r) => r.t.trim()) } : {}),
      ...(bridge ? { bridge: true as const } : {}),
    },
    extra: b?.extra ?? [],
  }
}

// ---------------------------------------------------------------- 说一句就存

/**
 * 对话里说「把这个存成技能」「做成技能叫实验课件」「把这个 notebook 创建成 skill」「保存这个做法」：不交给 AI 聊，照说的那一份起草、
 * 开「存储为技能」那张表（偏好「说一句就能存成技能」）。认出来给 { name }（说了叫什么就是它，没说是空串）；不是这个意思是 null。
 * 只认这句话本身是在要存（问「技能是什么」「怎么存成技能」不算；「可以把这个存成技能吗？」是在要存）。「这个」指什么见 skill-source.ts
 */
// 不翻：认用户说的话，中英都认
const THING = '(?:一个|个|一份)?\\s*(?:(?:叫做?|名为)[^，。,\\s]{1,20}的)?\\s*(?:新的?|我的|自己的|可复用的?)?\\s*(?:Claude(?:\\s*Code)?\\s*(?:的\\s*)?)?(?:技能|skills?)(?!\\s*(?:树|图|表|清单|列表|点|卡|包|迁移|对比|分析|介绍|说明|文档|培训|学习|水平))'
// ui-text-keep：认用户说的话，不在界面上
const SAY = new RegExp(`(?:(?:存|存储|保存|做|变|转|改|写|弄|整理|沉淀|创建|新建|建|生成|制作|封装|打包)(?:成|为)|save (?:this |it )?as|(?:make|turn|convert) (?:it|(?:this|that|the)\\b[^,.;]{0,80}?) (?:in)?to|make (?:this |it ))\\s*(?:an?\\s+)?(?:new\\s+)?${THING}`, 'i')
const SAY2 = /(?:保存|存下|记住|save|keep)\s*(?:这个|这套|这次的?|this)\s*(?:做法|流程|方法|workflow|approach|recipe)/i
const SAY3 = new RegExp(`(?:创建|新建|建|做|写|生成|制作|create|make|write|build)\\s*(?:一个|个|一份|an?\\s)\\s*(?:new\\s+)?${THING}`, 'i')
const ASKING = /^(?:什么|怎么|怎样|如何|为什么|what|how|why)\b|^(?:什么|怎么|怎样|如何|为什么)|(?:是什么|什么是|怎么|怎样|如何|为什么|how (?:to|do))/i
/** 问号结尾也算在要存的：客气地请（「可以把…吗？」） */
const PLEASE = /把|将|帮我|给我|请|can you|could you|please/i
const NAMED = /(?:叫做?|名字叫|命名为|取名|named|called)\s*[「“"']?([^「」“”"'，。,.\s]{1,30})/i

/** 「存成技能」这几个字从哪里开始；没有是 -1 */
const sayAt = (s: string) => (SAY.exec(s) ?? SAY2.exec(s) ?? SAY3.exec(s))?.index ?? -1

export function sayToSkill(text: string): { name: string } | null {
  const s = text.trim()
  if (!s || s.startsWith('/') || s.length > 240 || ASKING.test(s) || (/[?？]\s*$/.test(s) && !PLEASE.test(s))) return null
  const at = sayAt(s)
  if (at < 0) return null
  // 名字只在「存成技能」这几个字里和后面找：前面「名字叫 a.ipynb 的那份」说的是文件
  return { name: NAMED.exec(s.slice(at))?.[1]?.replace(/的?(?:技能|skill)?[吧吗呢啊?？]*$/i, '') ?? '' }
}

/**
 * 这句话里说「这个」是什么的那一截，认照什么起草时只看它：「把这个 notebook 创建成 skill，步骤写细一点」只看前半句，
 * 后面的要求、起的名字（「叫论文三问」）不算在指文件。前半句没指着什么的（「保存这个做法」「创建一个 skill，用来把…」）看整句，名字去掉
 */
export function sayRef(text: string): string {
  const s = text.trim()
  const at = Math.max(0, sayAt(s))
  const before = s.slice(0, at)
  const lead = before.replace(/帮我|给我|麻烦|请|可以|能不能|能|你|我|想要?|please|can you|could you/gi, '').replace(/[\s，。,.]+/g, '')
  if (lead && !/^[把将]$/.test(lead)) return before
  const rest = before + s.slice(at).replace(NAMED, '')
  return SAY.test(s) || SAY2.test(s) ? rest : rest.replace(/[把将]/g, '')
}

/** 这句话去掉「存成技能」、名字和客气话还剩什么：什么都不剩的（「创建一个 skill」）没法照着起草 */
export const sayLeft = (text: string) =>
  text
    .replace(NAMED, '')
    .replace(SAY, '')
    .replace(SAY2, '')
    .replace(SAY3, '')
    .replace(/帮我|给我|麻烦|请|可以|能不能|能|你|我|吗|吧|把|将|想要?|please|can you|could you|for me/gi, '')
    .replace(/[\s，。,.!！?？；;：:]+/g, '')

// ---------------------------------------------------------------- 起草

export interface DraftInput {
  /** 照什么起草：一份文件、对话里相关的几轮、引用的材料，或者只照用户这句话（skill-source.ts 认的） */
  source: SkillSource
  /** 用户要存技能时说的那句（里面可能还有要求）；从「⋯」点的没有 */
  say?: string
  /** 从子 Agent 那一行存的：它叫什么、它写了哪些文件 */
  agent?: { name: string; files: string[] }
  /** 用户说了叫什么 */
  name?: string
}

export interface Draft {
  name: string
  slug: string
  description: string
  steps: { t: string; e: string }[]
  checks: string[]
  files: SkillFile[]
}

export const DRAFT_MAX = 16_000
const cut = (s: string, n: number) => (s.length > n ? s.slice(0, n) + '\n…（后面没给）' : s)

/** 给 AI 的那一段：只有认出来的那一份，对话里别的话题不带 */
function sourceText(x: DraftInput): { lead: string; body: string } {
  const s = x.source
  if (s.kind === 'file')
    return {
      // ui-text-keep：写给 AI 的提示词，不在界面上
      lead: `用户指着${s.files.length > 1 ? '这几份文件' : `文件「${s.files[0]!.name}」`}，要把它的做法存成一个技能：以后换一个题目、换一份材料，一句话就能照同样的做法、同样的编排再做出一份。只照文件里真有的内容起草，文件里没有的不要编。`,
      body: s.files.map((f) => `<file path="${f.path}">\n${f.text}\n</file>${f.cut ? '\n（文件太长，后面没给）' : ''}`).join('\n\n'),
    }
  if (s.kind === 'mats')
    return {
      // ui-text-keep：写给 AI 的提示词，不在界面上
      lead: '用户引用了下面这几段，要照它们存成一个技能，以后一句话就能照样再做一次。只照这几段起草。',
      body: s.items.map((m) => `<quote from="${m.src}">\n${cut(m.text, DRAFT_MAX)}\n</quote>`).join('\n\n'),
    }
  if (s.kind === 'say') return { lead: '用户要从头写一个技能，要做什么都在他说的那句话里。照那句话起草。', body: '' }
  // 太长时每轮的回答各留一截，最后一轮不会被挤掉
  const each = Math.max(1200, Math.floor(DRAFT_MAX / Math.max(1, s.rounds.length)))
  return {
    // ui-text-keep：写给 AI 的提示词，不在界面上
    lead: '用户在一段对话里让 AI 做成了一件满意的事，想把这次的做法存成一个技能，以后一句话就能照样再做一次。下面是对话里讲这件事的几轮，只照它们起草。',
    body: s.rounds.map((r) => `<round>\n用户：${cut(r.ask.trim(), 4000)}\nAI：${cut(r.answer.trim(), each)}\n</round>`).join('\n'),
  }
}

export function draftPrompt(x: DraftInput): string {
  const { lead, body } = sourceText(x)
  const agent = x.agent ? `\n做这件事的是子 Agent「${x.agent.name}」，它写了这些文件：${x.agent.files.join('、') || '（没有）'}\n` : ''
  // ui-text-keep：写给 AI 的提示词，不在界面上
  return `命令：起草技能

${lead}技能是 Claude Code 官方格式的 SKILL.md 文件夹。
${x.say ? `用户说的那句：「${x.say}」（里面有要求的照做）\n` : ''}请照这次的做法起草这个技能：
- name：中文名，2 到 8 个字，说做出来的是什么（比如「实验课件」）${x.name ? `；用户说了叫「${x.name}」，就用它` : ''}。
- slug：英文正式名字，只用小写英文、数字和连字符，最多 40 个字符，不含 claude、anthropic（比如 lab-courseware）。
- description：一两句话，先说做什么，再说什么时候用（用户会怎么说、对什么文件用），不超过 300 字。
- steps：照这次的做法写 3 到 8 步，每步一句能照着做的话；不写这一次特有的内容（这篇的标题、人名）；每步带依据 e，一句话说下面给的内容里哪里是这么做的。
- checks：做完怎么检查，1 到 4 条。
- files：这次用到、以后还要用的模板或脚本（没有就空数组）；path 是相对技能文件夹的路径（templates/、scripts/、references/ 下面），content 是全文。
只输出一个 JSON：{"name":"…","slug":"…","description":"…","steps":[{"t":"…","e":"…"}],"checks":["…"],"files":[{"path":"…","content":"…"}]}
${agent}${body ? `\n${body}` : ''}`
}

/** 读 AI 的回答：JSON 坏了、没有步骤时抛错（界面写「没起草成」，能再试一次） */
export function parseDraft(text: string, x: DraftInput): Draft {
  const j = /\{[\s\S]*\}/.exec(text)?.[0]
  if (!j) throw new Error(t('AI 没有给出技能草稿'))
  let o: Record<string, unknown>
  try {
    o = JSON.parse(j) as Record<string, unknown>
  } catch {
    throw new Error(t('AI 给的技能草稿读不出来'))
  }
  const str = (v: unknown, n: number) => (typeof v === 'string' ? v.trim().slice(0, n) : '')
  const steps = (Array.isArray(o.steps) ? o.steps : [])
    .map((s) => (typeof s === 'string' ? { t: s.trim(), e: '' } : { t: str((s as { t?: unknown }).t, 200), e: str((s as { e?: unknown }).e, 200) }))
    .filter((s) => s.t)
    .slice(0, 12)
  if (!steps.length) throw new Error(t('AI 起草的技能里没有步骤'))
  const name = x.name?.trim() || str(o.name, 30) || t('新技能')
  const files = (Array.isArray(o.files) ? o.files : [])
    .map((f) => ({ path: str((f as { path?: unknown }).path, 200).replace(/^\/+/, ''), content: typeof (f as { content?: unknown }).content === 'string' ? ((f as { content: string }).content) : '' }))
    .filter((f) => f.path && !f.path.split('/').includes('..') && f.path !== 'SKILL.md' && f.content.length <= 400_000)
    .slice(0, 8)
  return {
    name,
    slug: slugOf(str(o.slug, 64), name),
    description: str(o.description, 1024),
    steps,
    checks: (Array.isArray(o.checks) ? o.checks : []).map((c) => str(c, 200)).filter(Boolean).slice(0, 6),
    files,
  }
}

/** 测试用的假 AI 起的草（CN_AI_FAKE）：照问里有没有子 Agent、用户说了叫什么给一份 */
export function fakeDraft(prompt: string): string {
  const named = /用户说了叫「([^」]+)」/.exec(prompt)?.[1]
  const agent = /子 Agent「([^」]+)」/.exec(prompt)?.[1]
  const courseware = /课件/.test(prompt)
  // 不翻：测试用的假回答
  const d = courseware
    ? {
        name: named ?? '实验课件',
        slug: 'lab-courseware',
        description: '把一篇课程笔记或一份讲义做成单个 HTML 的实验课件。用户说「做成实验课件」「做个能运行的课件」时用。',
        steps: [
          { t: '读笔记或讲义，拆成 3 到 6 步，每步只讲一件事', e: `子 Agent${agent ? `「${agent}」` : ''}第 2 步写了 3 个分节` },
          { t: '每步左边放代码、右边用大白话讲这几行在干什么', e: '每格是左右两栏' },
          { t: '第一次出现的术语加悬停解释', e: '给 5 个词加了说明' },
          { t: '每步至少一处先猜再运行：先给选项，点运行再出结果', e: '做了 2 处选项' },
          { t: '每格代码先在用户的 Python 里运行，输出写在格子下面', e: '运行了 7 格 python3' },
        ],
        checks: ['每格代码都运行过、没有报错', '在浏览器里直接打开也能用'],
        files: [{ path: 'templates/course.html', content: '<!doctype html>\n<html lang="zh-CN"><head><meta charset="utf-8"><title>{{标题}}</title></head><body><main>{{步骤}}</main></body></html>\n' }],
      }
    : {
        name: named ?? '整理笔记',
        slug: 'tidy-notes',
        description: '照这次的样子整理一篇笔记：分节、加小标题、去掉口语。用户说「照上次那样整理」时用。',
        steps: [
          { t: '按内容分成几节，每节一个小标题', e: '回答里分了 3 节' },
          { t: '去掉口语和重复的话', e: '删除「然后」「就是」' },
          { t: '原来的要点一条不少', e: '要点数前后一样' },
        ],
        checks: ['原文的要点都在'],
        files: [],
      }
  return JSON.stringify(d)
}

/** 交给 AI 对话这一轮的话：照技能做（SKILL.md 正文、技能文件夹在哪），后面接用户补的话和正在看的那一篇 */
export function skillTurnPrompt(o: { name: string; slug: string; body: string; root: string; extra: string; note: string | null }): string {
  // ui-text-keep：写给 AI 的提示词，不在界面上
  return `照技能「${o.name}」做这件事。技能文件夹在 ${o.root}/${skillDir(o.slug)}/（里面的模板、脚本、参考资料要用时自己去读、去运行）。

<skill name="${o.slug}">
${o.body}
</skill>
${o.note ? `\n对象：《${o.note}》（库里的路径）。` : ''}${o.extra ? `\n补充：${o.extra}` : ''}`
}
