/**
 * 设置 › 个性化（task-9pkxa，方向 A）存在库里的几样东西：怎么存、怎么读、怎么拼进给 AI 的话。纯数据和纯函数，主进程、界面、单元测试共用。
 *
 * 存法（设计页「存成什么文件」，跟着 Git 同步到 iPad）：
 * - 自定义指令：.canvas-notes/AI/自定义指令.md，用户写的原文，一字不加；
 * - 改过的提示词：.canvas-notes/AI/提示词/<名字>.md（shared/prompts.ts 的 promptPath），只有改过的才有；
 * - 记忆：.canvas-notes/AI/记忆.md，一条一行「- 记下的话 <!-- 2026-12-12 · 对话《随手记》 -->」，后面那段是哪天、从哪记的；
 * - 开关：.canvas-notes/AI/设置.json（开关不是用户写的字，不放进 Markdown）；
 * - 文件夹指令：那个文件夹里的「.AI 指令.md」，文件树不显示，移动、重命名文件夹时跟着走。
 * 打开再保存文件不变：记忆只动改的那一行，别的行、空行、换行符原样留着（test/personal.test.ts 守着）。
 */
import type { AnswerUsed, UsedRow } from '@cn/ai-chat/host'
import { AI_DIR, textHash } from './prompts'

/** 自定义指令能用在哪些功能（「更改」里那几项）：写给用户看的都带，翻译默认不带（已定 3） */
/** 功能名（「更改」里那一列；界面上翻，scripts/i18n.mjs 照这张表登记） */
export const FEATURE_NAMES = {
  chat: 'AI 对话',
  pdf: '读 PDF',
  video: '视频提问',
  selbar: '选中工具栏',
  cmd: '/ 命令',
  dream: '梦游',
  course: '课程笔记',
  cards: '出卡送 Anki',
  translate: '翻译',
} as const
export const FEATURES = Object.entries(FEATURE_NAMES) as [keyof typeof FEATURE_NAMES, string][]
export type Feature = keyof typeof FEATURE_NAMES
export const FEATURE_IDS = FEATURES.map(([id]) => id) as Feature[]
export const CUSTOM_USES_DEFAULT: Feature[] = FEATURE_IDS.filter((f) => f !== 'translate')
export const featureName = (f: Feature) => FEATURE_NAMES[f]

export const CUSTOM_PATH = `${AI_DIR}/自定义指令.md`
export const MEMORY_PATH = `${AI_DIR}/记忆.md`
export const SETTINGS_PATH = `${AI_DIR}/设置.json`
/** 文件夹指令的文件名（放在那个文件夹里，点开头的文件文件树不显示） */
export const FOLDER_FILE = '.AI 指令.md'
export const folderFile = (folder: string) => (folder ? `${folder}/${FOLDER_FILE}` : FOLDER_FILE)

export interface PromptState {
  /** 关了的：AI 收不到这一段 */
  on?: boolean
  /** 改的时候默认是哪一版（textHash）：软件更新了默认，这个对不上就标「默认有更新」 */
  base?: string
  /** 改的时间（毫秒） */
  at?: number
}

export interface PersonalSettings {
  custom: { on: boolean; uses: Feature[] }
  prompts: Record<string, PromptState>
  /** 记忆三个开关（照 Claude）：参考以前的对话、从对话中生成记忆、记住敏感话题（默认关） */
  memory: { ref: boolean; gen: boolean; sens: boolean }
  /** 文件夹指令关了的（文件夹路径 → false） */
  folders: Record<string, boolean>
}

export const PERSONAL_DEFAULT: PersonalSettings = { custom: { on: true, uses: CUSTOM_USES_DEFAULT }, prompts: {}, memory: { ref: true, gen: true, sens: false }, folders: {} }

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)
const bool = (v: unknown, d: boolean) => (typeof v === 'boolean' ? v : d)

/** 设置.json 读出来的东西一项一项查，不对的用默认 */
export function normalizePersonal(raw: unknown): PersonalSettings {
  const r = isObj(raw) ? raw : {}
  const c = isObj(r.custom) ? r.custom : {}
  const m = isObj(r.memory) ? r.memory : {}
  const uses = Array.isArray(c.uses) ? (c.uses.filter((x) => (FEATURE_IDS as string[]).includes(String(x))) as Feature[]) : CUSTOM_USES_DEFAULT
  const prompts: Record<string, PromptState> = {}
  if (isObj(r.prompts))
    for (const [k, v] of Object.entries(r.prompts)) {
      if (!isObj(v)) continue
      prompts[k] = { ...(typeof v.on === 'boolean' ? { on: v.on } : {}), ...(typeof v.base === 'string' ? { base: v.base } : {}), ...(typeof v.at === 'number' ? { at: v.at } : {}) }
    }
  const folders: Record<string, boolean> = {}
  if (isObj(r.folders)) for (const [k, v] of Object.entries(r.folders)) if (typeof v === 'boolean') folders[k] = v
  return {
    custom: { on: bool(c.on, true), uses },
    prompts,
    memory: { ref: bool(m.ref, true), gen: bool(m.gen, true), sens: bool(m.sens, false) },
    folders,
  }
}

/** 改开关（设置页、iPad 设置页同一个合法，task-iyrl6）：只合进去改的那几项，再查一遍 */
export type PersonalPatch = { custom?: Partial<PersonalSettings['custom']>; memory?: Partial<PersonalSettings['memory']>; prompts?: Record<string, PromptState>; folders?: Record<string, boolean> }
export function mergePersonal(s: PersonalSettings, p: PersonalPatch): PersonalSettings {
  return normalizePersonal({
    ...s,
    ...(p.custom ? { custom: { ...s.custom, ...p.custom } } : {}),
    ...(p.memory ? { memory: { ...s.memory, ...p.memory } } : {}),
    ...(p.prompts ? { prompts: { ...s.prompts, ...Object.fromEntries(Object.entries(p.prompts).map(([k, v]) => [k, { ...s.prompts[k], ...v }])) } } : {}),
    ...(p.folders ? { folders: { ...s.folders, ...p.folders } } : {}),
  })
}

/** 设置.json 写成什么样（两格缩进，好读、好合并；iPad 那份 CanvasCore MobilePersonal 照它一字不差地写） */
export const personalJson = (s: PersonalSettings) => JSON.stringify(s, null, 2) + '\n'

/** 改了一段提示词：记下改的时候默认是哪一版（base，默认更新了页上标「默认有更新」）、什么时候改的 */
export const promptEdited = (s: PersonalSettings, id: string, base: string, at: number): PersonalSettings => ({ ...s, prompts: { ...s.prompts, [id]: { ...s.prompts[id], base, at } } })
/** 恢复默认：开关留着，base、at 拿掉 */
export function promptReset(s: PersonalSettings, id: string): PersonalSettings {
  const { base: _b, at: _a, ...rest } = s.prompts[id] ?? {}
  return { ...s, prompts: { ...s.prompts, [id]: rest } }
}
/** 「默认有更新」看过了、留着自己改的：记下现在的默认是哪一版 */
export const promptKept = (s: PersonalSettings, id: string, base: string): PersonalSettings => ({ ...s, prompts: { ...s.prompts, [id]: { ...s.prompts[id], base } } })
/** 删了一个文件夹的指令：它的开关也拿掉 */
export function folderDropped(s: PersonalSettings, folder: string): PersonalSettings {
  const { [folder]: _x, ...rest } = s.folders
  return { ...s, folders: rest }
}

// ---------- 记忆 ----------

export interface Memory {
  /** 这一行的指纹（同样的行出现两次时后面带 ~2） */
  id: string
  text: string
  /** 哪天记的（YYYY-MM-DD） */
  date?: string
  /** 从哪记的（「对话《随手记》」「读 PDF《第 3 周》」「手动添加」） */
  from?: string
}

const MEM_RE = /^[ \t]*[-*][ \t]+(.*?)[ \t]*(?:<!--[ \t]*(.*?)[ \t]*-->)?[ \t]*\r?$/

/** 记忆文件里的每一条（列表项那几行；标题、空行、别的字不算） */
export function parseMemories(md: string): Memory[] {
  const seen = new Map<string, number>()
  const out: Memory[] = []
  for (const line of md.split('\n')) {
    const m = MEM_RE.exec(line)
    if (!m || !m[1]) continue
    const base = textHash(line.replace(/\r$/, ''))
    const n = (seen.get(base) ?? 0) + 1
    seen.set(base, n)
    const meta = (m[2] ?? '').split('·').map((s) => s.trim())
    const date = /^\d{4}-\d{2}-\d{2}$/.test(meta[0] ?? '') ? meta[0] : undefined
    const from = (date ? meta.slice(1) : meta).join(' · ').trim() || undefined
    out.push({ id: n > 1 ? `${base}~${n}` : base, text: m[1], ...(date ? { date } : {}), ...(from ? { from } : {}) })
  }
  return out
}

/** 一条记忆的话：一行，不带注释的记号 */
export const memoryText = (s: string) => s.replace(/\s*\n\s*/g, ' ').replace(/<!--|-->/g, '').trim()

export const memoryLine = (text: string, date: string, from: string) => `- ${memoryText(text)} <!-- ${date} · ${memoryText(from)} -->`

/** 在最后加一条；原来的字一个不动（最后没换行的先补一个） */
export function appendMemory(md: string, line: string): string {
  return md === '' ? `${line}\n` : `${md}${md.endsWith('\n') ? '' : '\n'}${line}\n`
}

/** 改 / 删一条：只动那一行（id 对不上的原样返回）。text 为 null 是删 */
export function editMemory(md: string, id: string, text: string | null): string {
  const lines = md.split('\n')
  const seen = new Map<string, number>()
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!
    const m = MEM_RE.exec(line)
    if (!m || !m[1]) continue
    const base = textHash(line.replace(/\r$/, ''))
    const n = (seen.get(base) ?? 0) + 1
    seen.set(base, n)
    if ((n > 1 ? `${base}~${n}` : base) !== id) continue
    if (text === null) {
      lines.splice(i, 1)
      return lines.join('\n')
    }
    const start = line.indexOf(m[1])
    lines[i] = line.slice(0, start) + memoryText(text) + line.slice(start + m[1].length)
    return lines.join('\n')
  }
  return md
}

/** 身份证号、银行卡号这类永远不记（照 Claude）；敏感话题（健康、宗教、政治……）在「记住敏感话题」开着时才记 */
const NEVER_RE = /\b\d{15,19}\b|\b\d{17}[\dXx]\b|密码|password|api[ _-]?key/i
const SENSITIVE_RE = /病|症|药|医院|怀孕|抑郁|焦虑|心理|诊断|宗教|信仰|佛教|基督|伊斯兰|政治|政党|选举|性取向|同性|health|diagnos|religio|politic/i
export type MemoryRefusal = 'never' | 'sensitive' | 'empty'
export function memoryRefusal(text: string, sens: boolean): MemoryRefusal | null {
  const t = memoryText(text)
  if (!t) return 'empty'
  if (NEVER_RE.test(t)) return 'never'
  if (!sens && SENSITIVE_RE.test(t)) return 'sensitive'
  return null
}

/** 从 Claude、ChatGPT 导出的记忆或一份 Markdown 里取出一条条：列表项、编号项、一行一条的字都算；标题、空行不算 */
export function importMemories(text: string): string[] {
  const out: string[] = []
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim()
    if (!line || /^#/.test(line) || /^```/.test(line) || /^[-=*_]{3,}$/.test(line)) continue
    const m = /^(?:[-*+•]|\d+[.)、])\s+(.*)$/.exec(line)
    const t = memoryText((m ? m[1]! : line).replace(/<!--.*?-->/g, ''))
    if (t && !out.includes(t)) out.push(t)
  }
  return out
}

// ---------- 拼进给 AI 的话 ----------

// ui-text-keep-start：写给 AI 的话（提示词），不在界面上
/** 自定义指令：放在每条消息最前面（AI 对话、读 PDF、iPhone / iPad 一样；系统提示一个会话里定死，改了要下一问就用上） */
export const customLine = (text: string) => `【自定义指令】每一问都照这个来：\n${text}\n`

/** 文件夹指令：在这个文件夹（和它下面的）里提问时，接在自定义指令后面，越靠后越优先 */
export const folderLine = (folder: string, text: string) => `【文件夹指令 · ${folder}】在这个文件夹里提问时照这个来，和前面的说法冲突时听这一段：\n${text}\n`

/** 记忆：以前对话里记下的 */
export const memoriesLine = (list: string[]) => `【记忆】以前的对话里记下的，用得上就用，用不上别提：\n${list.map((m) => `- ${m}`).join('\n')}\n`

/** 系统提示里讲记忆怎么记、怎么忘（从对话中生成记忆开着时才加） */
export function memoryRule(o: { gen: boolean; sens: boolean; ref: boolean }): string {
  const lines: string[] = []
  if (o.gen) {
    lines.push('- 记忆：用户说「记住……」，或者聊出了以后每次都用得上的事（他在学什么、偏好的讲法、要交的作业和考试日期），用 memory_add 记一条：一句话，写成第三人称的事实，不带「用户说」。用户说「忘掉……」「别记……」用 memory_forget 删掉。一次对话最多记两三条，已经记着的不重复记。')
    lines.push(o.sens ? '- 健康、宗教、政治这类话题，用户明着要记才记。身份证号、银行卡号、密码永远不记。' : '- 健康、宗教、政治这类敏感话题不记；身份证号、银行卡号、密码永远不记。')
  }
  if (o.ref) lines.push('- 用户提到「上次说过的」「以前问过的」，用 chats_search 搜以前的对话再答。')
  return lines.join('\n')
}
// ui-text-keep-end

/** 开头一句（列表的「- 」不要），回答头小卡里每样一行 */
export const firstLine = (s: string) => s.split('\n').map((l) => l.trim().replace(/^[-*]\s+/, '')).find(Boolean)?.slice(0, 80) ?? ''

/**
 * 一问最前面的那几段和回答头的单子（main/personal.ts 的 personalHead 读好库里的几样交进来；iPad 云端那一路 CanvasCore MobilePersonal.head 照它拼，task-iyrl6）：
 * custom 是开着、这个功能勾着的自定义指令原文（没有是空串）；folders 是这一篇往上每一层开着、写了字的文件夹指令（越靠后越近）；
 * prompts 是这个功能用到、开着、用户改过的内置提示词（名字、改过的字）；memories 是要带的记忆（旧的在前）
 */
export function headOf(o: { custom: string; folders: { folder: string; text: string }[]; prompts: { id: string; name: string; own: string }[]; memories: string[] }): { text: string; used: AnswerUsed } {
  const rows: UsedRow[] = []
  const parts: string[] = []
  if (o.custom) {
    parts.push(customLine(o.custom))
    rows.push({ kind: 'custom', key: 'custom', lines: [firstLine(o.custom)] })
  }
  for (const f of o.folders) {
    parts.push(folderLine(f.folder, f.text))
    rows.push({ kind: 'folder', key: `folder:${f.folder}`, name: f.folder.split('/').join(' / '), lines: [firstLine(f.text)] })
  }
  for (const p of o.prompts) rows.push({ kind: 'prompt', key: `prompt:${p.id}`, name: p.name, mod: true, lines: [firstLine(p.own.replace(/^【[^】]*】\s*/, ''))] })
  if (o.memories.length) {
    parts.push(memoriesLine(o.memories))
    rows.push({ kind: 'memory', key: 'memory', count: o.memories.length, lines: o.memories.slice(-3).reverse() })
  }
  return { text: parts.join('\n'), used: ownUsed(rows) }
}

/** 记忆最多带多少条进一问（太长费钱；新的在后面，取最近的） */
export const MEMORY_MAX = 60

/**
 * 回答头「指令 N · 记忆 N」那张单子（task-5qtcl）：只留用户自己的，自定义指令、文件夹指令、改过的内置提示词（mod）、记忆；
 * 软件自带、没改过的内置提示词每次都带，不算。主进程拼一问时（main/personal.ts 的 personalHead）照它出单子，
 * 界面画 0.5.25 以前存下的回答（那时的单子里还有没改过的「讲解的写法」「出图」）也过一遍它。没有一样时两个数都是 0，回答头不出按钮。
 */
export function ownUsed(rows: readonly UsedRow[] | undefined): AnswerUsed {
  const own = (rows ?? []).filter((r) => r.kind !== 'prompt' || r.mod)
  const mem = own.find((r) => r.kind === 'memory')
  return { rules: own.filter((r) => r.kind !== 'memory').length, memories: mem ? (mem.count ?? mem.lines.length) : 0, rows: own }
}

/** 一篇文档往上每一层文件夹（「课程/机器学习/第 3 周.md」→「课程」「课程/机器学习」），文件夹指令按这个顺序叠：越靠后越优先 */
export function folderChain(path: string | null | undefined): string[] {
  if (!path) return []
  const parts = path.split('/').slice(0, -1).filter(Boolean)
  return parts.map((_, i) => parts.slice(0, i + 1).join('/'))
}

/** 「已修改 · 今天 17:40」那样的时间（今天写钟点，别的天写「12月10日」） */
export function whenText(at: number, now = Date.now()): string {
  const d = new Date(at)
  const n = new Date(now)
  const hm = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
  if (d.toDateString() === n.toDateString()) return `今天 ${hm}`
  return `${d.getMonth() + 1}月${d.getDate()}日`
}

/** 和默认比较：一行一行对（− 默认、+ 改的），相同的不列，最后数一下相同的几行（LCS，行数不多） */
export function lineDiff(a: string, b: string): { rows: { kind: 'del' | 'add'; text: string }[]; same: number } {
  const A = a.split('\n')
  const B = b.split('\n')
  const dp: number[][] = Array.from({ length: A.length + 1 }, () => new Array<number>(B.length + 1).fill(0))
  for (let i = A.length - 1; i >= 0; i--) for (let j = B.length - 1; j >= 0; j--) dp[i]![j] = A[i] === B[j] ? dp[i + 1]![j + 1]! + 1 : Math.max(dp[i + 1]![j]!, dp[i]![j + 1]!)
  const rows: { kind: 'del' | 'add'; text: string }[] = []
  let i = 0
  let j = 0
  let same = 0
  while (i < A.length || j < B.length) {
    if (i < A.length && j < B.length && A[i] === B[j]) {
      same++
      i++
      j++
    } else if (i < A.length && (j >= B.length || dp[i + 1]![j]! >= dp[i]![j + 1]!)) rows.push({ kind: 'del', text: A[i++]! })
    else rows.push({ kind: 'add', text: B[j++]! })
  }
  return { rows, same }
}

// ---------- 设置页拿的整份、界面调的 ----------

export interface PersonalPrompt {
  id: string
  name: string
  kind: 'edit' | 'format' | 'internal'
  uses: string[]
  plugin?: string
  /** 现在的字（关了照样给改过的那份，页上要显示） */
  text: string
  def: string
  modified: boolean
  on: boolean
  at?: number
  /** 改过以后软件更新了默认（照 base 对不上） */
  stale: boolean
}

export interface PersonalSnapshot {
  settings: PersonalSettings
  custom: string
  prompts: PersonalPrompt[]
  memories: Memory[]
  /** skill：这个文件夹的默认技能（.AI 指令.md 开头「技能: …」，task-1n6dq 第二期）；text 是开头那几行下面的正文 */
  folders: { folder: string; text: string; on: boolean; skill?: string }[]
}

export interface PersonalApi {
  get(): Promise<PersonalSnapshot>
  setCustom(text: string): Promise<void>
  setSettings(patch: PersonalPatch): Promise<void>
  /** text 为 null：恢复默认 */
  setPrompt(id: string, text: string | null): Promise<void>
  /** 「默认有更新」看过了，留着自己改的 */
  keepPrompt(id: string): Promise<void>
  /** 库规则（task-yt3kj）：在哪、全文、状态；不跟着这台电脑走时（测试实例用真家目录）给 null */
  vaultRules(): Promise<{ path: string; text: string; state: 'missing' | 'current' | 'old' | 'modified'; stale: boolean } | null>
  memAdd(text: string): Promise<Memory>
  /** text 为 null：删掉 */
  memEdit(id: string, text: string | null): Promise<void>
  memClear(): Promise<void>
  /** 导入了几条；取消是 null */
  memImport(): Promise<number | null>
  /** 存到哪了；取消是 null */
  memExport(): Promise<string | null>
  folderSet(folder: string, text: string): Promise<void>
  folderDel(folder: string): Promise<void>
  /** 文件夹的默认技能（null 拿掉） */
  folderSkill(folder: string, slug: string | null): Promise<void>
  /** 挑的文件夹（相对库根）；取消是 null */
  folderPick(): Promise<string | null>
  reveal(): Promise<void>
  /** 库里这几样被改了（外面改的、AI 记的） */
  onChanged(cb: () => void): () => void
}
