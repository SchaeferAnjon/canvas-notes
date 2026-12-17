/**
 * 设置 › 个性化在主进程这一半（task-9pkxa）：自定义指令、改过的提示词、记忆、文件夹指令都存在库里（shared/personal.ts 的存法），
 * 各功能拿「当前生效的那一份」都走这里：
 * - promptNow(id)：一段提示词现在生效的字（关了是空串；改过的是库里那份；没改过的是 shared/prompts.ts 的默认）；
 * - customFor(feature)：自定义指令带不带进这个功能（「更改」里勾的那几项），带就给原文；
 * - personalHead(feature, path)：拼在一问最前面的那几段（自定义指令、文件夹指令、记忆）和回答头「指令 N · 记忆 N」要的那张单子（只列用户自己的）。
 * 读文件按修改时间缓存（几个小文件，每问都读）；写都是原子写；库里这几样被外面改了（iPad 同步下来、别的编辑器）发 personal:changed，设置页当场跟上。
 * 第一次打开新版：这台 Mac 上存着的自定义指令（软件设置目录 ai/settings.json 的 prompt）和课程笔记写作规范（plugins/course-notes/spec.txt）
 * 搬进库里，原处的不删。
 */
import { app, type BrowserWindow, dialog, ipcMain, shell } from 'electron'
import { existsSync, type FSWatcher, readdirSync, readFileSync, statSync, watch } from 'node:fs'
import { mkdir, unlink } from 'node:fs/promises'
import { dirname, join, relative, sep } from 'node:path'
import { atomicWrite } from '@cn/atomic'
import { ensureVaultRules, vaultRulesView } from './vault-rules'
import { followUser } from './agent/follow'
import type { AnswerUsed } from '@cn/ai-chat/host'
import { AI_DIR, PROMPTS, type PromptDef, promptDef, promptPath, textHash } from '../shared/prompts'
import {
  appendMemory,
  CUSTOM_PATH,
  customLine,
  editMemory,
  type Feature,
  folderDropped,
  headOf,
  MEMORY_MAX,
  promptEdited,
  promptKept,
  promptReset,
  FOLDER_FILE,
  folderChain,
  folderFile,
  importMemories,
  type Memory,
  MEMORY_PATH,
  memoryLine,
  memoryRefusal,
  mergePersonal,
  normalizePersonal,
  type PersonalPatch,
  type PersonalSettings,
  type PersonalSnapshot,
  personalJson,
  type PersonalPrompt,
  parseMemories,
  SETTINGS_PATH,
} from '../shared/personal'
import { t, tv } from '../shared/i18n'
import { folderSkillLine, folderSkillOf, withFolderSkill, withFolderText } from '../shared/skill-use'
import { parseSkillMd, skillPath, slugProblem } from '../shared/skills'

export interface PersonalDeps {
  root(): string | null
  win(): BrowserWindow | null
  /** 这台 Mac 上以前存的自定义指令（搬进库里用） */
  oldCustom(): string
  /** 软件设置目录（以前课程笔记写作规范存在 plugins/course-notes/spec.txt） */
  userData: string
}

let deps: PersonalDeps | null = null

const root = () => deps?.root() ?? null
const abs = (r: string, rel: string) => join(r, ...rel.split('/'))

// ---------- 读（按修改时间缓存） ----------

const cache = new Map<string, { mtime: number; size: number; text: string | null }>()

/** 库里一个文件的字；没有是 null */
function readRel(rel: string): string | null {
  const r = root()
  if (!r) return null
  const p = abs(r, rel)
  let st
  try {
    st = statSync(p)
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT' || (e as NodeJS.ErrnoException).code === 'ENOTDIR') {
      cache.delete(p)
      return null
    }
    throw e
  }
  const c = cache.get(p)
  if (c && c.mtime === st.mtimeMs && c.size === st.size) return c.text
  const text = readFileSync(p, 'utf8')
  cache.set(p, { mtime: st.mtimeMs, size: st.size, text })
  return text
}

async function writeRel(rel: string, text: string) {
  const r = root()
  if (!r) throw new Error(t('未打开库'))
  const p = abs(r, rel)
  await mkdir(dirname(p), { recursive: true })
  await atomicWrite(p, text)
  cache.delete(p)
  mine.set(rel, Date.now())
}

async function removeRel(rel: string) {
  const r = root()
  if (!r) return
  try {
    await unlink(abs(r, rel))
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e
  }
  cache.delete(abs(r, rel))
  mine.set(rel, Date.now())
}

export function personalSettings(): PersonalSettings {
  migrate()
  const raw = readRel(SETTINGS_PATH)
  if (raw === null) return normalizePersonal({})
  try {
    return normalizePersonal(JSON.parse(raw))
  } catch {
    // 手改坏了：照默认用，不覆盖那个文件（用户可能正在改）
    return normalizePersonal({})
  }
}

/** 改开关：只合进去改的那几项，写回 设置.json（两格缩进，好读、好合并） */
async function patchSettings(f: (s: PersonalSettings) => PersonalSettings) {
  const next = f(personalSettings())
  await writeRel(SETTINGS_PATH, personalJson(next))
}

// ---------- 提示词 ----------

/** 用户改过的那份（库里有、和默认不一样）；没改过是 null。个性化页的「已修改」和回答头的「已修改」都认它 */
function promptOwn(def: PromptDef): string | null {
  if (def.kind !== 'edit') return null
  const own = readRel(promptPath(def))
  return own !== null && own !== def.text ? own : null
}

/** 一段提示词现在生效的字：关了是空串；只能查看的那几段永远是默认 */
export function promptNow(id: string): string {
  const def = promptDef(id)
  if (!def) throw new Error(`没有登记这段提示词：${id}`)
  if (def.kind !== 'edit') return def.text
  const s = personalSettings().prompts[id]
  if (s?.on === false) return ''
  return readRel(promptPath(def)) ?? def.text
}

/** 自定义指令：开着、这个功能勾着、写了字才给原文 */
export function customFor(feature: Feature): string {
  const s = personalSettings()
  if (!s.custom.on || !s.custom.uses.includes(feature)) return ''
  return (readRel(CUSTOM_PATH) ?? '').trim()
}

/** 系统提示后面接自定义指令（梦游、出卡、视频提问、选中工具栏、/ 命令、翻译、课程笔记这些一问一答的） */
export const withCustom = (system: string, feature: Feature) => {
  const c = customFor(feature)
  return c ? `${system}\n\n${customLine(c)}` : system
}

export function memoriesNow(): Memory[] {
  return parseMemories(readRel(MEMORY_PATH) ?? '')
}

/** 这一篇往上每一层写了、开着的文件夹指令（越靠后越近、越优先） */
export function folderRules(path: string | null | undefined): { folder: string; text: string }[] {
  const off = personalSettings().folders
  const out: { folder: string; text: string }[] = []
  for (const f of folderChain(path)) {
    if (off[f] === false) continue
    // 开头「技能: …」那几行不交给 AI（默认技能另起一段，folderSkillFor）
    const text = folderSkillOf(readRel(folderFile(f)) ?? '').text.trim()
    if (text) out.push({ folder: f, text })
  }
  return out
}

/**
 * 这一篇往上最近一层设了默认技能的文件夹（task-1n6dq 第二期）：文件夹指令关着的那一层不算；技能不在库里、关着的不算。
 * 默认技能存在 .AI 指令.md 开头（「技能: lab-courseware」），跟着文件夹走
 */
export function folderSkillFor(path: string | null | undefined): { folder: string; slug: string; name: string; description: string; version: number } | null {
  const off = personalSettings().folders
  for (const f of folderChain(path).reverse()) {
    if (off[f] === false) continue
    const slug = folderSkillOf(readRel(folderFile(f)) ?? '').skill
    if (!slug || slugProblem(slug)) continue
    const s = parseSkillMd(slug, readRel(skillPath(slug)) ?? '')
    if (s?.enabled) return { folder: f, slug, name: s.name, description: s.description, version: s.version }
  }
  return null
}


/**
 * 一问最前面的那几段：自定义指令、文件夹指令（chat、pdf 这类有当前文档的）、记忆（AI 对话、读 PDF、iPhone / iPad），
 * 和回答头要的单子：只列用户自己的（shared/personal.ts 的 ownUsed，task-5qtcl）。内置提示词只列这个功能用到（登记表里的「用于」）、开着、用户改过的那几段，
 * 没改过的每次都带，不列。
 */
export function personalHead(feature: Feature, path: string | null | undefined, o: { memory?: boolean; usesLabel?: string } = {}): { text: string; used: AnswerUsed } {
  const s = personalSettings()
  const label = o.usesLabel ?? (feature === 'chat' ? 'AI 对话' : feature === 'pdf' ? '读 PDF' : '')
  const prompts: { id: string; name: string; own: string }[] = []
  for (const p of PROMPTS) {
    if (p.kind !== 'edit' || !label || !p.uses.includes(label) || !promptNow(p.id)) continue
    const own = promptOwn(p)
    if (own !== null) prompts.push({ id: p.id, name: p.name, own })
  }
  const memories = o.memory !== false && s.memory.gen ? memoriesNow().slice(-MEMORY_MAX).map((m) => m.text) : []
  const head = headOf({ custom: customFor(feature), folders: folderRules(path), prompts, memories })
  // 文件夹的默认技能（task-1n6dq 第二期）：AI 对话、读 PDF 在这个文件夹里问时带上一段「默认用哪个技能」，单子里那个文件夹那一行多写一句
  const sk = feature === 'chat' || feature === 'pdf' ? folderSkillFor(path) : null
  if (!sk) return head
  const line = t('默认技能：{name}', { name: sk.name })
  const key = `folder:${sk.folder}`
  const row = head.used.rows.find((r) => r.key === key)
  const rows = row ? head.used.rows.map((r) => (r === row ? { ...r, lines: [...r.lines, line] } : r)) : [...head.used.rows.filter((r) => r.kind !== 'memory'), { kind: 'folder' as const, key, name: sk.folder.split('/').join(' / '), lines: [line] }, ...head.used.rows.filter((r) => r.kind === 'memory')]
  return { text: [head.text, folderSkillLine(sk.folder, sk.name, skillPath(sk.slug), sk.description)].filter(Boolean).join('\n'), used: { ...head.used, rules: row ? head.used.rules : head.used.rules + 1, rows } }
}

// ---------- 记忆的写 ----------

const today = () => {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

/** 记一条（AI 的 memory_add、设置页「添加」、导入）：开关、敏感话题在这里把关；返回新的那条 */
export async function memoryAdd(text: string, from: string, o: { force?: boolean } = {}): Promise<Memory> {
  const s = personalSettings()
  if (!o.force && !s.memory.gen) throw new Error(t('「从对话中生成记忆」已关闭'))
  const why = memoryRefusal(text, o.force ? true : s.memory.sens)
  if (why === 'empty') throw new Error(t('记忆不能为空'))
  if (why === 'never') throw new Error(t('身份证号、银行卡号、密码不记'))
  if (why === 'sensitive') throw new Error(t('「记住敏感话题」已关闭：健康、宗教、政治等话题不记'))
  const md = readRel(MEMORY_PATH) ?? ''
  const line = memoryLine(text, today(), from)
  const before = new Set(parseMemories(md).map((m) => m.id))
  const next = appendMemory(md, line)
  await writeRel(MEMORY_PATH, next)
  changed()
  return parseMemories(next).find((m) => !before.has(m.id))!
}

/** 改一条（null 是删）；找不到那一条报错 */
export async function memoryEdit(id: string, text: string | null) {
  const md = readRel(MEMORY_PATH) ?? ''
  const next = editMemory(md, id, text)
  if (next === md) throw new Error(t('这条记忆已经不在了'))
  await writeRel(MEMORY_PATH, next)
  changed()
}

/** 按话忘一条（AI 的 memory_forget）：字最像的那一条（包含要忘的那几个字） */
export async function memoryForget(what: string): Promise<Memory | null> {
  const q = what.trim()
  if (!q) return null
  const hit = memoriesNow().find((m) => m.text === q) ?? memoriesNow().find((m) => m.text.includes(q) || q.includes(m.text))
  if (!hit) return null
  await memoryEdit(hit.id, null)
  return hit
}

// ---------- 以前的对话 ----------

export type ChatsSearch = (q: string) => { label: string; at: number; ask: string; answer: string }[]
let searchChats: ChatsSearch = () => []
export const setChatsSearch = (f: ChatsSearch) => (searchChats = f)
export const chatsSearch = (q: string) => searchChats(q)

// ---------- 文件夹指令 ----------

const SKIP = new Set(['.git', 'node_modules', '.trash', '.obsidian', '.canvas-notes'])

/** 库里写了文件夹指令的文件夹（按路径排） */
export function folderList(): { folder: string; text: string; on: boolean }[] {
  const r = root()
  if (!r) return []
  const off = personalSettings().folders
  const out: { folder: string; text: string; on: boolean }[] = []
  const walk = (dir: string, depth: number) => {
    if (depth > 12) return
    let ents
    try {
      ents = readdirSync(dir, { withFileTypes: true })
    } catch {
      return
    }
    for (const e of ents) {
      if (e.isDirectory() && !SKIP.has(e.name) && !e.name.startsWith('.')) walk(join(dir, e.name), depth + 1)
      else if (e.isFile() && e.name === FOLDER_FILE) {
        const folder = relative(r, dir).split(sep).join('/')
        if (!folder) continue
        const raw = folderSkillOf(readRel(folderFile(folder)) ?? '')
        out.push({ folder, text: raw.text, on: off[folder] !== false, ...(raw.skill ? { skill: raw.skill } : {}) })
      }
    }
  }
  walk(r, 0)
  return out.sort((a, b) => a.folder.localeCompare(b.folder, 'zh'))
}

const okFolder = (f: unknown): string => {
  if (typeof f !== 'string') throw new Error(t('文件夹不对'))
  const x = f.trim().replace(/^\/+|\/+$/g, '')
  if (!x || x.split('/').some((p) => !p || p === '..' || p.startsWith('.'))) throw new Error(t('文件夹不对'))
  const r = root()
  if (!r || !existsSync(abs(r, x))) throw new Error(t('库里没有这个文件夹'))
  return x
}

// ---------- 搬家（第一次打开新版） ----------

let migrated: string | null = null
function migrate() {
  const r = root()
  if (!r || migrated === r || !deps) return
  migrated = r
  const old = deps.oldCustom()
  if (old.trim() && readRel(CUSTOM_PATH) === null) void writeRel(CUSTOM_PATH, old).catch((e) => console.error('自定义指令搬进库里没成', e))
  const spec = join(deps.userData, 'plugins', 'course-notes', 'spec.txt')
  const def = promptDef('course-notes:spec')!
  if (existsSync(spec) && readRel(promptPath(def)) === null) {
    const text = readFileSync(spec, 'utf8')
    if (text.trim() && text.trim() !== def.text.trim())
      void writeRel(promptPath(def), text)
        .then(() => patchSettings((s) => promptEdited(s, def.id, textHash(def.text), Date.now())))
        .catch((e) => console.error('课程笔记写作规范搬进库里没成', e))
  }
}

// ---------- 给设置页的整份 ----------

export function snapshot(): PersonalSnapshot {
  const s = personalSettings()
  return {
    settings: s,
    custom: readRel(CUSTOM_PATH) ?? '',
    prompts: PROMPTS.filter((p) => p.kind !== 'frame').map((p) => {
      const own = p.kind === 'edit' ? readRel(promptPath(p)) : null
      const mod = promptOwn(p)
      const st = s.prompts[p.id]
      return {
        id: p.id,
        name: p.name,
        kind: p.kind as PersonalPrompt['kind'],
        uses: p.uses,
        ...(p.plugin ? { plugin: p.plugin } : {}),
        text: own ?? p.text,
        def: p.text,
        modified: mod !== null,
        on: st?.on !== false,
        ...(st?.at ? { at: st.at } : {}),
        stale: own !== null && !!st?.base && st.base !== textHash(p.text),
      }
    }),
    memories: memoriesNow(),
    folders: folderList(),
  }
}

// ---------- 外面改了：设置页跟上 ----------

/** 自己刚写的（watch 报回来时不算外面改的） */
const mine = new Map<string, number>()
let watcher: FSWatcher | null = null
let watching: string | null = null
let tick: NodeJS.Timeout | null = null

function changed() {
  if (tick) clearTimeout(tick)
  tick = setTimeout(() => {
    tick = null
    deps?.win()?.webContents.send('personal:changed')
  }, 120)
}

/** 开了库、换了库：盯着库里的这几样 */
export function watchPersonal() {
  const r = root()
  if (r === watching) return
  watcher?.close()
  watcher = null
  watching = r
  if (!r) return
  try {
    watcher = watch(r, { recursive: true }, (_e, filename) => {
      if (!filename) return
      const rel = filename.split(sep).join('/')
      if (!rel.startsWith(AI_DIR + '/') && !rel.endsWith('/' + FOLDER_FILE)) return
      const at = mine.get(rel)
      if (at && Date.now() - at < 1500) return
      changed()
    })
  } catch (e) {
    console.error('盯个性化的文件没成', e)
  }
}

// ---------- 给界面的 ----------

const str = (v: unknown, max = 100_000) => {
  if (typeof v !== 'string' || v.length > max) throw new Error(t('参数不对'))
  return v
}

/** 只接上库（单元测试用；软件里 setupPersonal 一起登记给界面的） */
export function bindPersonal(d: PersonalDeps) {
  deps = d
  migrated = null
  cache.clear()
}

export function setupPersonal(d: PersonalDeps) {
  bindPersonal(d)
  ipcMain.handle('personal:get', () => (watchPersonal(), snapshot()))
  // 库规则（task-yt3kj）：跟着这台电脑走时才有（和右栏 AI 一样）；库里还没有就先建
  ipcMain.handle('personal:vaultRules', async () => {
    const root = d.root()
    if (!root || !followUser()) return null
    await ensureVaultRules(root)
    return vaultRulesView(root)
  })
  ipcMain.handle('personal:setCustom', async (_e, text: unknown) => {
    await writeRel(CUSTOM_PATH, str(text))
  })
  ipcMain.handle('personal:setSettings', async (_e, patch: unknown) => {
    if (!patch || typeof patch !== 'object') throw new Error(t('参数不对'))
    await patchSettings((s) => mergePersonal(s, patch as PersonalPatch))
  })
  // 改一段提示词（text 为 null：恢复默认，删掉库里那份）
  ipcMain.handle('personal:setPrompt', async (_e, id: unknown, text: unknown) => {
    const def = promptDef(str(id, 200))
    if (!def || def.kind !== 'edit') throw new Error(t('这段提示词不能修改'))
    if (text === null || text === def.text) {
      await removeRel(promptPath(def))
      await patchSettings((s) => promptReset(s, def.id))
      return
    }
    await writeRel(promptPath(def), str(text))
    await patchSettings((s) => promptEdited(s, def.id, textHash(def.text), Date.now()))
  })
  // 「默认有更新」看过了、留着自己改的：记下现在的默认是哪一版
  ipcMain.handle('personal:keepPrompt', async (_e, id: unknown) => {
    const def = promptDef(str(id, 200))
    if (!def) throw new Error(t('参数不对'))
    await patchSettings((s) => promptKept(s, def.id, textHash(def.text)))
  })
  ipcMain.handle('personal:memAdd', async (_e, text: unknown) => memoryAdd(str(text, 2000), t('手动添加'), { force: true }))
  ipcMain.handle('personal:memEdit', async (_e, id: unknown, text: unknown) => memoryEdit(str(id, 200), text === null ? null : str(text, 2000)))
  ipcMain.handle('personal:memClear', async () => {
    const md = readRel(MEMORY_PATH)
    if (md === null) return
    let next = md
    for (const m of parseMemories(md)) next = editMemory(next, m.id, null)
    await writeRel(MEMORY_PATH, next)
    changed()
  })
  ipcMain.handle('personal:memImport', async () => {
    const r = await dialog.showOpenDialog({ properties: ['openFile'], filters: [{ name: 'Markdown', extensions: ['md', 'txt', 'markdown'] }] })
    if (r.canceled || !r.filePaths[0]) return null
    const list = importMemories(readFileSync(r.filePaths[0], 'utf8'))
    const have = new Set(memoriesNow().map((m) => m.text))
    let md = readRel(MEMORY_PATH) ?? ''
    let n = 0
    for (const text of list) {
      if (have.has(text) || memoryRefusal(text, true) === 'never') continue
      md = appendMemory(md, memoryLine(text, today(), t('导入')))
      n++
    }
    if (n) await writeRel(MEMORY_PATH, md)
    changed()
    return n
  })
  ipcMain.handle('personal:memExport', async () => {
    const r = await dialog.showSaveDialog({ defaultPath: join(app.getPath('downloads'), `${t('记忆')}.md`), filters: [{ name: 'Markdown', extensions: ['md'] }] })
    if (r.canceled || !r.filePath) return null
    const md = memoriesNow().map((m) => `- ${m.text}`).join('\n')
    await atomicWrite(r.filePath, md ? md + '\n' : '')
    return r.filePath
  })
  ipcMain.handle('personal:folderSet', async (_e, folder: unknown, text: unknown) => {
    // 开头「技能: …」那几行一字不动（设置页里改的是正文）
    const rel = folderFile(okFolder(folder))
    await writeRel(rel, withFolderText(readRel(rel) ?? '', str(text)))
    changed()
  })
  // 文件夹的默认技能（task-1n6dq 第二期）：写在 .AI 指令.md 开头，正文不动；null 拿掉（只剩开头那几行时整个文件去掉）
  ipcMain.handle('personal:folderSkill', async (_e, folder: unknown, slug: unknown) => {
    const f = okFolder(folder)
    if (slug !== null && (typeof slug !== 'string' || slugProblem(slug))) throw new Error(t('技能名不对'))
    const rel = folderFile(f)
    const before = readRel(rel)
    // 不翻：写进文件的键，跟库语言（中文库写「技能」）
    const next = withFolderSkill(before ?? '', slug as string | null, tv('技能') === '技能' ? '技能' : 'skill')
    if (next === (before ?? '')) return
    if (!next && before !== null) await removeRel(rel)
    else if (next) await writeRel(rel, next)
    changed()
  })
  ipcMain.handle('personal:folderDel', async (_e, folder: unknown) => {
    const f = okFolder(folder)
    // 设了默认技能的：只去掉正文，开头那几行留着
    const raw = readRel(folderFile(f))
    if (raw !== null && folderSkillOf(raw).skill) await writeRel(folderFile(f), withFolderText(raw, ''))
    else await removeRel(folderFile(f))
    await patchSettings((s) => folderDropped(s, f))
    changed()
  })
  // 「选择文件夹…」：从库里挑一个文件夹（挑到库外的不认）
  ipcMain.handle('personal:folderPick', async () => {
    const r = root()
    if (!r) throw new Error(t('未打开库'))
    const res = await dialog.showOpenDialog({ defaultPath: r, properties: ['openDirectory'] })
    const p = res.filePaths[0]
    if (res.canceled || !p) return null
    const rel = relative(r, p).split(sep).join('/')
    if (!rel || rel.startsWith('..')) throw new Error(t('请选择库里的文件夹'))
    return okFolder(rel)
  })
  ipcMain.handle('personal:reveal', async () => {
    const r = root()
    if (!r) return
    await mkdir(abs(r, AI_DIR), { recursive: true })
    shell.showItemInFolder(abs(r, AI_DIR))
  })
}

