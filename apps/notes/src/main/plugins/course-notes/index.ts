/**
 * 课程笔记插件的主进程这半（task-29yit，设计页「学习流程」课程笔记插件一节；界面那半 renderer/plugins/course-notes/）。
 *
 * - 认课程：读网页栏里用户已经登录的那份网页（coursera.ts，换网站只换那一个文件），列出每一周的视频、阅读、Jupyter Notebook。
 * - 生成：点了才做；一项一篇，照写作规范写（shared/course-notes-spec.ts，设置里能改），写完自检（note.ts 的 checkNote 第一层、
 *   另一个模型第二层），不合格重写一次，还不合格照样留下、标「待核对 · N 处」。同时做几项照设置（默认 2）。
 *   暂停：在做的做完就停；停止：在做的丢掉，做好的留着。
 * - 视频：字幕、画面从共享的「视频资料」那一层拿（main/video/material.ts），没有才去网页里取，取到的存进那一层（视频插件看过的那一集不再取）。
 *   画面在后台一个不显示的窗口里打开那一集、跳到那一秒截；写进笔记时拷进库里的附件（附件/视频/<那一集>/）。
 * - 一门课一个文件夹：<保存到>/<课名>/Week N/NN 名字.md，属性里 course-item 认是哪一项（「已生成」按它找）。
 */
import { commitPaths } from '@cn/git'
import { type EngineId, isCli, pickLabel } from '@cn/ai-engines/shared'
import { atomicWrite } from '@cn/atomic'
import { BrowserWindow, webContents } from 'electron'
import type { Dirent } from 'node:fs'
import { mkdir, readdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { type CourseItem, type CourseJob, type CourseKind, type CourseMade, type CourseOutline, type CourseView, FOLLOW, KINDS, leftOf, modelCost, type NoteModel } from '../../../shared/course-notes'
import { DEFAULT_SPEC } from '../../../shared/course-notes-spec'
import { COURSE_NOTES } from '../../../shared/plugins/course-notes'
import { attachDir, type Cue, relLink, safeTitle, timeSlug, timeUrl, videoCardMd, webVideoRef } from '../../../shared/video'
import { askFast } from '../../ai'
import { askWith, chatPick, engineInfo } from '../../agent'
import { grabJpeg, videoMaterial } from '../../video/material'
import { isOurWebview } from '../../web'
import type { MainPlugin, PluginHost } from '../host'
import { loggedIn } from '../translate/cli'
import * as coursera from './coursera'
import { docPrompt, keyLines, notebookSections, htmlSections, parseDoc, type DocSection } from './doc'
import { fakeDocNote, fakeJudge, fakeVideoNote } from './fake'
import { checkNote, judgePrompt, type NoteMeta, parseJudge, parseNote, type Problem, renderDocNote, renderVideoNote, rewritePrompt, type Section, systemPrompt, termsOf, videoPrompt } from './note'

export interface CourseSettings {
  /** 存到库里哪个文件夹下面（每门课再一个文件夹） */
  folder: string
  /** 三类默认要不要（小窗里勾了照这次的记下） */
  kinds: Record<CourseKind, boolean>
  /** 写笔记的模型：follow 跟随 AI 对话，或「claude:sonnet」 */
  model: string
  /** 写完核对（第二层另一个模型对字幕） */
  check: boolean
  /** 同时做几项 */
  parallel: number
  /** 写作规范（空 = 默认那一份） */
  spec: string
}

export const DEFAULTS: CourseSettings = { folder: '课程', kinds: { video: true, reading: true, lab: true }, model: FOLLOW, check: true, parallel: 2, spec: '' }

export function normalize(raw: unknown): CourseSettings {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Partial<CourseSettings>
  const k = (r.kinds && typeof r.kinds === 'object' ? r.kinds : {}) as Partial<Record<CourseKind, unknown>>
  const folder = typeof r.folder === 'string' ? r.folder.trim().replace(/^\/+|\/+$/g, '') : ''
  return {
    folder: folder && !folder.split('/').some((x) => x === '..' || x.startsWith('.')) ? folder : DEFAULTS.folder,
    kinds: Object.fromEntries(KINDS.map((x) => [x, typeof k[x] === 'boolean' ? k[x] : true])) as Record<CourseKind, boolean>,
    model: typeof r.model === 'string' && (r.model === FOLLOW || /^[a-z]+:[\w.:\-[\]/]{0,200}$/.test(r.model)) ? r.model : FOLLOW,
    check: typeof r.check === 'boolean' ? r.check : true,
    parallel: typeof r.parallel === 'number' && [1, 2, 3].includes(r.parallel) ? r.parallel : 2,
    spec: typeof r.spec === 'string' ? r.spec.slice(0, 40_000) : '',
  }
}

const fake = () => process.env.CN_AI_FAKE === '1'
const WEB_PARTITION = 'persist:web'

type Outline = CourseOutline & { courseId: string }

let host: PluginHost<CourseSettings>
let job: CourseJob | null = null
let jobCourse: Outline | null = null
/** 在做的那几项各自的停止开关 */
const running = new Map<string, AbortController>()
/** 认过的课（小窗问 view 时带着的那门；生成要 courseId） */
const outlines = new Map<string, Outline>()

const changed = () => host.emit('changed', null)

function setJob(patch: Partial<CourseJob>) {
  if (!job) return
  job = { ...job, ...patch }
  changed()
}

// ---------------------------------------------------------------- 库里

const courseDir = (c: Pick<CourseOutline, 'title'>) => `${host.settings().folder}/${safeTitle(c.title)}`
const itemKey = (c: Pick<CourseOutline, 'key'>, id: string) => `${c.key}:${id}`

/** 这门课在库里已经有的笔记：属性 course-item 对上的那几篇 */
async function madeOf(c: CourseOutline): Promise<CourseMade> {
  const v = host.vault()
  const out: CourseMade = {}
  const root = v.abs(courseDir(c))
  const walk = async (dir: string): Promise<void> => {
    let list: Dirent[]
    try {
      list = await readdir(dir, { withFileTypes: true })
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === 'ENOENT') return
      throw e
    }
    for (const d of list) {
      const p = join(dir, d.name)
      if (d.isDirectory()) await walk(p)
      else if (d.name.endsWith('.md')) {
        const head = (await readFile(p, 'utf8')).slice(0, 1200)
        const id = /^course-item:\s*(\S+)\s*$/m.exec(head)?.[1]
        if (!id?.startsWith(`${c.key}:`)) continue
        out[id.slice(c.key.length + 1)] = { path: v.rel(p), review: Number(/^review:\s*(\d+)/m.exec(head)?.[1] ?? 0) }
      }
    }
  }
  await walk(root)
  return out
}

/** 这门课已有笔记里写过的英文术语（核对「术语照抄」用的术语表） */
async function glossaryOf(c: CourseOutline, made: CourseMade): Promise<string[]> {
  const v = host.vault()
  const out = new Set<string>()
  for (const m of Object.values(made)) {
    const text = await readFile(v.abs(m.path), 'utf8').catch(() => '')
    for (const line of text.split('\n')) {
      const t = /^- ([A-Za-z][\w /.-]{1,40}?)（/.exec(line)?.[1]
      if (t) out.add(t.trim())
    }
  }
  return [...out]
}

// ---------------------------------------------------------------- 写笔记的模型

function pickOf(id: string): { engine: EngineId; model?: string } {
  if (id === FOLLOW) {
    const p = chatPick()
    return { engine: p.engine, ...(p.model ? { model: p.model } : {}) }
  }
  const [engine, ...rest] = id.split(':')
  return { engine: engine as EngineId, ...(rest.join(':') ? { model: rest.join(':') } : {}) }
}

/** 小窗、设置里列的：跟随 AI 对话，加上这台 Mac 上找到的每家（Claude Code 列每个模型，别家列它的默认模型）；没登录的写「未登录」 */
export function noteModels(): NoteModel[] {
  const chat = chatPick()
  const info = engineInfo()
  const label = (engine: EngineId, model?: string) => pickLabel({ engine, ...(model ? { model } : {}) }, info.find((e) => e.id === engine)?.models ?? [])
  const state = (engine: EngineId): 'ok' | 'login' => (fake() || !isCli(engine) || loggedIn(engine) ? 'ok' : 'login')
  const out: NoteModel[] = [{ id: FOLLOW, label: label(chat.engine, chat.model), state: 'ok', ...modelCost(chat.engine, label(chat.engine, chat.model)) }]
  for (const e of info) {
    if (!e.path) continue
    const models = e.id === 'claude' ? e.models : e.models.slice(0, 1)
    for (const m of models.length ? models : [{ id: '', label: '' }]) {
      const l = label(e.id, m.id || undefined)
      out.push({ id: `${e.id}:${m.id}`, label: l, state: state(e.id), ...modelCost(e.id, l) })
    }
  }
  return out
}

/** 假 AI 写一篇要多久（CN_COURSE_FAKE_MS，测试里让暂停、停止赶得上在做的那一项） */
const fakeWait = (signal: AbortSignal) =>
  new Promise<void>((r) => {
    const t = setTimeout(r, Number(process.env.CN_COURSE_FAKE_MS) || 0)
    signal.addEventListener('abort', () => (clearTimeout(t), r()))
  })

async function write(system: string, prompt: string, signal: AbortSignal): Promise<string> {
  return askWith(system, prompt, signal, () => undefined, pickOf(host.settings().model))
}

// ---------------------------------------------------------------- 后台窗口

/** 不显示的窗口打开这一项（网页栏的登录分区，带着用户在网页栏里登录的 Coursera） */
async function openHidden(url: string, signal: AbortSignal): Promise<BrowserWindow> {
  const w = new BrowserWindow({ show: false, width: 1280, height: 800, paintWhenInitiallyHidden: true, webPreferences: { partition: WEB_PARTITION, backgroundThrottling: false, sandbox: true, contextIsolation: true } })
  w.webContents.setAudioMuted(true)
  signal.addEventListener('abort', () => !w.isDestroyed() && w.destroy())
  try {
    await w.loadURL(url)
  } catch (e) {
    if (!w.isDestroyed()) w.destroy()
    throw signal.aborted ? Object.assign(new Error('已停止'), { name: 'AbortError' }) : e
  }
  return w
}

/** 等网页里的 <video> 有了时长（最多 20 秒）：时长（秒），没有视频是 0 */
async function videoReady(wc: Electron.WebContents): Promise<number> {
  for (let i = 0; i < 80; i++) {
    const d = (await wc.executeJavaScript(`(() => { const v = document.querySelector('video'); if (!v) return -1; v.muted = true; return v.readyState >= 1 && isFinite(v.duration) ? v.duration : 0 })()`).catch(() => -1)) as number
    if (d > 0) return d
    await new Promise((r) => setTimeout(r, 250))
  }
  return 0
}

/** 跳到第 t 秒，等画面到了再截 */
async function grabAt(wc: Electron.WebContents, t: number): Promise<Buffer | null> {
  const ok = (await wc
    .executeJavaScript(
      `new Promise((r) => { const v = document.querySelector('video'); if (!v) return r(false); const done = () => setTimeout(() => r(true), 120); v.addEventListener('seeked', done, { once: true }); v.currentTime = ${Math.max(0, t)}; setTimeout(() => r(true), 4000) })`,
    )
    .catch(() => false)) as boolean
  if (!ok) return null
  return grabJpeg(wc, null).then(
    (f) => f.jpeg,
    () => null,
  )
}

// ---------------------------------------------------------------- 生成一项

interface ItemCtx {
  course: Outline
  item: CourseItem
  week: number
  index: number
  signal: AbortSignal
  step(i: number): void
  made: CourseMade
}

const abortIf = (s: AbortSignal) => {
  if (s.aborted) throw Object.assign(new Error('已停止'), { name: 'AbortError' })
}

/** 一篇写进库：没有就新建，有（重新生成）就照库里现在的改；附件一起提交 */
async function save(c: ItemCtx, text: string, files: string[], review: number): Promise<Made> {
  const v = host.vault()
  const folder = `${courseDir(c.course)}/Week ${c.week}`
  const name = `${String(c.index).padStart(2, '0')} ${safeTitle(c.item.title)}`
  const had = c.made[c.item.id]?.path
  let path: string
  if (had) {
    const cur = await readFile(v.abs(had), 'utf8').catch(() => null)
    path = had
    if (cur === null) path = await v.create(folder, name, text)
    else {
      const r = await v.write(had, text, cur)
      if (!r.ok) throw new Error(`《${name}》已在外部修改，没有覆盖`)
      host.noteChanged(had, text)
    }
  } else path = await v.create(folder, name, text)
  await commitPaths(v.root, [path, ...files], `课程笔记：${c.item.title.slice(0, 60)}`)
  host.filesChanged()
  return { path, review }
}

/** 做好的一项：写在哪一篇、待核对几处 */
interface Made {
  path: string
  review: number
}

function meta(c: ItemCtx, duration?: number): NoteMeta {
  return { course: c.course.title, courseUrl: c.course.url, week: c.week, item: c.item, id: itemKey(c.course, c.item.id), ...(duration ? { duration } : {}), model: fake() ? '假 AI' : noteModels().find((m) => m.id === host.settings().model)?.label ?? '' }
}

/** 写、核对，不合格重写一次；回最后那一版和还没过的几处 */
async function writeChecked(c: ItemCtx, first: () => Promise<string>, again: (prev: string, problems: Problem[]) => Promise<string>, check: (out: string) => Promise<Problem[]>): Promise<{ out: string; problems: Problem[] }> {
  c.step(c.item.kind === 'video' ? 2 : 1)
  let out = await first()
  abortIf(c.signal)
  c.step(c.item.kind === 'video' ? 3 : 2)
  let problems = await check(out)
  if (problems.length) {
    abortIf(c.signal)
    c.step(c.item.kind === 'video' ? 2 : 1)
    out = await again(out, problems)
    abortIf(c.signal)
    c.step(c.item.kind === 'video' ? 3 : 2)
    problems = await check(out)
  }
  return { out, problems }
}

async function genVideo(c: ItemCtx): Promise<Made> {
  const ref = webVideoRef(c.item.url)
  const mat = videoMaterial()
  c.step(0)
  const w = await openHidden(c.item.url, c.signal)
  try {
    // 字幕：共享的视频资料里有就用（视频插件看过、上次生成过），没有才去网页里取
    const got = await mat.cuesOr(ref.key, undefined, async () => {
      const r = await coursera.lectureCues(w.webContents, c.course.courseId, c.item.id)
      return r ? { track: r.lang, lang: r.lang, source: 'manual' as const, cues: r.cues } : null
    })
    abortIf(c.signal)
    if (!got) throw new Error('这一集没有字幕')
    const cues: Cue[] = got.cues
    // 画面：每 15 秒截一张（存进视频资料），每段挑课件写得最满的那一张（图最大的那张）
    c.step(1)
    const duration = (await videoReady(w.webContents)) || mat.info(ref.key)?.duration || cues.at(-1)!.end
    mat.putInfo(ref.key, { title: c.item.title, duration })
    if (duration > 0)
      for (let t = 2; t < duration; t += 15) {
        abortIf(c.signal)
        await mat.frameOr(ref.key, t, () => grabAt(w.webContents, t))
      }
    const spec = host.settings().spec || DEFAULT_SPEC
    const sys = systemPrompt(spec)
    const glossary = await glossaryOf(c.course, c.made)
    const check = async (out: string): Promise<Problem[]> => {
      const p = parseNote(out)
      if (!p) return [{ t: null, what: '没有照格式写成一段一段' }]
      const first = checkNote(p, { cues, duration, glossary: [...glossary, ...termsOf(p)] })
      if (first.length || !host.settings().check) return first
      const judged = fake() ? fakeJudge(p.segs.length) : await askFast('只输出 JSON。', judgePrompt(p, cues), c.signal, () => undefined)
      return parseJudge(judged, p)
    }
    const { out, problems } = await writeChecked(
      c,
      () => (fake() ? fakeWait(c.signal).then(() => fakeVideoNote(c.item.title, cues)) : write(sys, videoPrompt(c.course.title, c.item, cues), c.signal)),
      (prev, pr) => (fake() ? Promise.resolve(fakeVideoNote(c.item.title, cues)) : write(sys, rewritePrompt(prev, pr), c.signal)),
      check,
    )
    const p = parseNote(out)
    if (!p) throw new Error('AI 没有照格式写')
    // 每段一张：这一段里图最大的那张拷进库里的附件；这一段里一张都没截到（段短于 15 秒）就在这一段开头截一张
    const v = host.vault()
    for (const [i, s] of p.segs.entries()) {
      const end = p.segs[i + 1]?.t ?? Infinity
      if (!mat.frames(ref.key).some((f) => f.t >= s.t && f.t < end) && s.t < duration) await mat.frameOr(ref.key, s.t + 1, () => grabAt(w.webContents, s.t + 1))
    }
    const frames = mat.frames(ref.key)
    const files: string[] = []
    const pick = new Map<number, string>()
    p.segs.forEach((s, i) => {
      const end = p.segs[i + 1]?.t ?? Infinity
      const best = frames.filter((f) => f.t >= s.t && f.t < end).sort((a, b) => b.bytes - a.bytes)[0] ?? frames.filter((f) => f.t >= s.t)[0]
      if (!best) return
      const rel = `${attachDir(ref)}/${timeSlug(best.t)}.jpg`
      if (mat.copyFrame(ref.key, best.t, v.abs(rel))) {
        files.push(rel)
        pick.set(s.t, rel)
      }
    })
    const notePath = `${courseDir(c.course)}/Week ${c.week}/${String(c.index).padStart(2, '0')} ${safeTitle(c.item.title)}.md`
    // 视频卡的封面：第一段那张画面
    const first = p.segs.map((s) => pick.get(s.t)).find(Boolean)
    const card = videoCardMd(ref, { title: c.item.title, channel: c.course.title, duration }, first ? relLink(c.made[c.item.id]?.path ?? notePath, first) : null, { comment: true })
    const text = renderVideoNote(meta(c, duration), p, { at: (t) => timeUrl(ref, t), frame: (t) => (pick.get(t) ? relLink(c.made[c.item.id]?.path ?? notePath, pick.get(t)!) : null), problems, card })
    return save(c, text, files, problems.length)
  } finally {
    if (!w.isDestroyed()) w.destroy()
  }
}

async function genDoc(c: ItemCtx): Promise<Made> {
  const v = host.vault()
  c.step(0)
  const w = await openHidden(c.item.url, c.signal)
  let secs: DocSection[] | null
  try {
    if (c.item.kind === 'lab') {
      secs = notebookSections(await coursera.labNotebook(w.webContents), c.item.title)
      // 网页里读不到：课程文件夹里有同名的 .ipynb（用户下载下来放进去的）就读它
      if (!secs) secs = await localNotebook(c)
      if (!secs) throw new Error('未读取到 Notebook：从课程网页下载 .ipynb 添加到课程文件夹后再生成')
    } else {
      const html = await coursera.readingHtml(w.webContents, c.course.courseId, c.item.id)
      secs = html ? htmlSections(html, c.item.title) : null
      if (!secs?.length) throw new Error('未读取到这一篇的正文')
    }
  } finally {
    if (!w.isDestroyed()) w.destroy()
  }
  abortIf(c.signal)
  const kind = c.item.kind === 'lab' ? 'lab' : 'reading'
  const spec = host.settings().spec || DEFAULT_SPEC
  const prompt = docPrompt(c.course.title, c.item.title, kind, secs)
  const check = async (out: string): Promise<Problem[]> => {
    const d = parseDoc(out)
    if (!d) return [{ t: null, what: '没有照格式写' }]
    const n = new Set(d.sections.map((s) => s.n))
    const miss = secs!.map((s, i) => (n.has(i + 1) ? null : s.title)).filter(Boolean)
    return miss.length ? [{ t: null, what: `有 ${miss.length} 节没写：${miss.slice(0, 3).join('、')}` }] : []
  }
  const { out, problems } = await writeChecked(
    c,
    () => (fake() ? fakeWait(c.signal).then(() => fakeDocNote(c.item.title, secs!)) : write(systemPrompt(spec), prompt, c.signal)),
    (prev, pr) => (fake() ? Promise.resolve(fakeDocNote(c.item.title, secs!)) : write(systemPrompt(spec), rewritePrompt(prev, pr), c.signal)),
    check,
  )
  const d = parseDoc(out)!
  // 运行出来的图存进附件，放在对应那一节
  const files: string[] = []
  const dir = `附件/课程/${safeTitle(c.course.title)}`
  const notePath = c.made[c.item.id]?.path ?? `${courseDir(c.course)}/Week ${c.week}/${String(c.index).padStart(2, '0')} ${safeTitle(c.item.title)}.md`
  const sections: Section[] = []
  for (const [i, s] of secs.entries()) {
    const w = d.sections.find((x) => x.n === i + 1)
    const images: string[] = []
    for (const [k, png] of (s.images ?? []).entries()) {
      const rel = `${dir}/${c.item.id}-${i + 1}-${k + 1}.png`
      await mkdir(v.abs(dir), { recursive: true })
      await atomicWrite(v.abs(rel), Buffer.from(png, 'base64'))
      files.push(rel)
      images.push(relLink(notePath, rel))
    }
    sections.push({ title: s.title, say: w?.say ?? '', terms: w?.terms ?? [], ...(s.code ? { code: keyLines(s.code, w?.lines ?? null), ran: !!s.ran } : {}), images })
  }
  return save(c, renderDocNote(meta(c), d.summary, sections, { problems }), files, problems.length)
}

/** 课程文件夹里用户放的 .ipynb（名字里有这一项的名字） */
async function localNotebook(c: ItemCtx): Promise<DocSection[] | null> {
  const v = host.vault()
  const want = c.item.title.toLowerCase().replace(/[^a-z0-9]+/g, '')
  const found: string[] = []
  const walk = async (dir: string): Promise<void> => {
    const list = await readdir(dir, { withFileTypes: true }).catch(() => [])
    for (const d of list) {
      if (d.isDirectory()) await walk(join(dir, d.name))
      else if (d.name.endsWith('.ipynb') && d.name.toLowerCase().replace(/[^a-z0-9]+/g, '').includes(want.slice(0, 24))) found.push(join(dir, d.name))
    }
  }
  await walk(v.abs(courseDir(c.course)))
  if (!found[0]) return null
  try {
    return notebookSections(JSON.parse(await readFile(found[0], 'utf8')), c.item.title)
  } catch {
    return null
  }
}

// ---------------------------------------------------------------- 后台活

function pump() {
  if (!job || !jobCourse || job.status !== 'running' || job.pausing) return
  const parallel = host.settings().parallel
  const todo = leftOf(job).filter((id) => !running.has(id))
  while (running.size < parallel && todo.length) void runItem(todo.shift()!)
}

async function runItem(id: string) {
  const c = jobCourse!
  const ac = new AbortController()
  running.set(id, ac)
  setJob({ running: [...job!.running, { id, step: 0 }] })
  const week = c.weeks.find((w) => w.items.some((x) => x.id === id))!
  const item = week.items.find((x) => x.id === id)!
  const ctx: ItemCtx = {
    course: c,
    item,
    week: week.n,
    index: week.items.indexOf(item) + 1,
    signal: ac.signal,
    made: await madeOf(c).catch(() => ({})),
    step: (i) => job && running.get(id) === ac && setJob({ running: job.running.map((r) => (r.id === id ? { id, step: i } : r)) }),
  }
  let failed: string | null = null
  let made: Made | null = null
  try {
    made = await (item.kind === 'video' ? genVideo(ctx) : genDoc(ctx))
  } catch (e) {
    if (ac.signal.aborted || (e as Error).name === 'AbortError') return
    failed = (e as Error).message
    console.warn('[course-notes]', item.title, failed)
  } finally {
    if (running.get(id) === ac) running.delete(id)
  }
  if (!job || ac.signal.aborted) return
  const done = failed ? job.done : [...job.done, id]
  const failedMap = failed ? { ...job.failed, [id]: failed } : job.failed
  const still = job.running.filter((r) => r.id !== id)
  const left = job.queue.filter((x) => !done.includes(x) && !failedMap[x])
  let status = job.status
  if (!left.length && !still.length) status = 'done'
  else if (job.pausing && !still.length) status = 'paused'
  setJob({
    done,
    failed: failedMap,
    running: still,
    status,
    pausing: status === 'paused' ? false : job.pausing,
    ...(made ? { paths: { ...job.paths, [id]: made.path }, review: { ...job.review, [id]: made.review } } : {}),
  })
  pump()
}

/** 认出来的课记下（view、start 按 key 找回来），交给小窗的不带课程编号 */
function remember(o: Outline | null): CourseOutline | null {
  if (!o) return null
  outlines.set(o.key, o)
  const { courseId: _id, ...pub } = o
  return pub
}

function checkOutline(raw: unknown): Outline {
  const key = (raw as { key?: unknown })?.key
  const o = typeof key === 'string' ? outlines.get(key) : undefined
  if (!o) throw new Error('先在课程网页上打开小窗')
  return o
}

export const courseNotesPlugin: MainPlugin<CourseSettings> = {
  manifest: COURSE_NOTES,
  normalizeSettings: normalize,
  fileKeys: ['spec'],
  setup(h) {
    host = h
    // 这一页是哪门课（网页栏里那个网页）
    h.handle('outline', async (_ctx, wcId: unknown) => {
      const wc = typeof wcId === 'number' ? webContents.fromId(wcId) : undefined
      if (!wc || !isOurWebview(wc)) throw new Error('右栏没有这个网页')
      return remember(await coursera.readOutline(wc, wc.getURL()))
    })
    // Chrome 扩展程序的小窗（renderer/plugins/course-notes/chrome.ts 转来）：先问要在 Chrome 那一页里取哪几个网址，取好交回来认
    h.handle('chromeUrls', (_ctx, url: unknown) => (typeof url === 'string' && /^https?:\/\//i.test(url) ? (coursera.outlineUrls(url) ?? []) : []))
    h.handle('chromeOutline', async (_ctx, raw: unknown) => {
      const r = (raw && typeof raw === 'object' ? raw : {}) as { url?: unknown; fetched?: unknown }
      const url = typeof r.url === 'string' && /^https?:\/\//i.test(r.url) ? r.url : null
      if (!url) return null
      const want = coursera.outlineUrls(url) ?? []
      const fetched = (r.fetched && typeof r.fetched === 'object' ? r.fetched : {}) as Record<string, unknown>
      // 只认自己要的那几个网址
      return remember(await coursera.outlineFrom(url, async (u) => (want.includes(u) && typeof fetched[u] === 'string' ? (fetched[u] as string) : '')))
    })
    h.handle('view', async (_ctx, raw: unknown): Promise<CourseView> => {
      const o = checkOutline(raw)
      const s = h.settings()
      return { made: await madeOf(o), job, folder: courseDir(o), kinds: s.kinds, model: s.model, parallel: s.parallel, check: s.check }
    })
    h.handle('models', () => noteModels())
    h.handle('setModel', (_ctx, id: unknown) => {
      if (typeof id !== 'string' || !noteModels().some((m) => m.id === id && m.state === 'ok')) throw new Error('这个模型现在用不了')
      return setSettings({ model: id })
    })
    h.handle('start', async (_ctx, raw: unknown, ids: unknown, kinds: unknown) => {
      const o = checkOutline(raw)
      if (job && (job.status === 'running' || job.status === 'paused') && running.size) throw new Error(`「${job.title}」还在生成`)
      if (!Array.isArray(ids) || !ids.every((x) => typeof x === 'string')) throw new Error('参数不对')
      const all = o.weeks.flatMap((w) => w.items)
      const queue = all.map((x) => x.id).filter((id) => (ids as string[]).includes(id))
      if (!queue.length) throw new Error('未选择任何项')
      setSettings({ kinds: normalize({ kinds }).kinds })
      jobCourse = o
      job = { course: o.key, title: o.title, status: 'running', queue, items: Object.fromEntries(all.filter((x) => queue.includes(x.id)).map((x) => [x.id, { title: x.title, kind: x.kind }])), running: [], done: [], failed: {}, pausing: false }
      changed()
      pump()
    })
    h.handle('pause', () => {
      if (job?.status !== 'running') return
      if (!running.size) setJob({ status: 'paused', pausing: false })
      else setJob({ pausing: true })
    })
    h.handle('resume', () => {
      if (!job) return
      if (job.status === 'running' && job.pausing) setJob({ pausing: false })
      else if (job.status === 'paused') setJob({ status: leftOf(job).length ? 'running' : 'done', pausing: false })
      pump()
    })
    h.handle('stop', () => {
      if (!job || (job.status !== 'running' && job.status !== 'paused')) return
      for (const ac of running.values()) ac.abort()
      running.clear()
      setJob({ status: 'stopped', running: [], pausing: false })
    })
    h.handle('job', () => job)
  },
}

let setSettings: (patch: Partial<CourseSettings>) => void = () => {
  throw new Error('课程笔记还没准备好')
}
/** index.ts（插件表）开好以后接上：插件自己改自己的设置（小窗里换模型、记下这次勾的三类） */
export function bindCourseSettings(f: (patch: Partial<CourseSettings>) => void) {
  setSettings = f
}
