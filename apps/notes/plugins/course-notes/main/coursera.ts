/**
 * 课程笔记读 Coursera 的那一小段（task-29yit，设计页「Coursera 摸底」）：认网址、读课程目录、读一集的字幕、一篇阅读的正文、
 * 一个 Notebook。换一个课程网站只换这一个文件（照这里导出的几样写一份，index.ts 的 SITES 里加一行）。
 *
 * 都在网页栏里用户已经登录的那份网页里问（软件的 ctx.tabs.fetch：带着网页栏这个网站的登录，和网页自己发的请求一样），
 * 不读用户 Chrome、不另外登录。Chrome 扩展程序的课程笔记小窗：目录由扩展程序在 Chrome 那一页里取（outlineUrls 那几个网址，带着 Chrome 里的登录），
 * 交来以后照样用 outlineFrom 认；生成照旧在画布笔记里做（网页栏的登录）。目录用 Coursera 自己网页用的接口 onDemandCourseMaterials.v2（不登录也能拿到视频和阅读；
 * 登录以后才有 Notebook、测验）；字幕用 onDemandLectureVideos.v1 给的 VTT，拿不到再读网页里 <video> 挂的 <track>。
 * 测试时 CN_COURSERA_TEST_ORIGIN 指向本机假网站（同样的路径和接口）。
 */
import type { WebContents } from 'electron'
import type { Cue } from '@cn/plugin-api'
import type { CourseItem, CourseKind, CourseOutline, CourseWeek } from '../shared'
import { ctx } from './ctx'

/** 在课程网页里取一个网址（带着网页栏这个网站的登录）、字幕文件读成一句一句：软件的（ctx.tabs、ctx.video） */
const pageFetch = (wc: WebContents, url: string) => ctx().tabs.fetch(wc, url)
const parseVtt = (text: string) => ctx().video.parseVtt(text)

export const SITE = 'coursera'
export const origin = () => process.env.CN_COURSERA_TEST_ORIGIN || 'https://www.coursera.org'

/** 网址是不是 Coursera 某门课的页（目录、某一周、某一项）：课程的 slug、第几周、哪一项 */
export function courseOfUrl(raw: string): { slug: string; week?: number; itemId?: string } | null {
  let u: URL
  try {
    u = new URL(raw)
  } catch {
    return null
  }
  const o = new URL(origin())
  const host = u.hostname.replace(/^www\./, '')
  if (!(u.origin === o.origin || host === 'coursera.org')) return null
  const m = /^\/learn\/([\w-]+)(?:\/(.*))?$/.exec(u.pathname)
  if (!m) return null
  const rest = m[2] ?? ''
  const wk = /^home\/week\/(\d+)/.exec(rest)
  const item = /^(?:lecture|supplement|ungradedLab|gradedLab|notebook|programming|gradedLti|ungradedLti|quiz|exam|discussionPrompt|ungradedWidget)\/(\w+)/.exec(rest)
  return { slug: m[1]!, ...(wk ? { week: Number(wk[1]) } : {}), ...(item ? { itemId: item[1]! } : {}) }
}

/** Coursera 的一项是哪一类：视频、阅读、Notebook；测验和别的（讨论、调查）是 quiz / null（不生成） */
export function kindOf(typeName: string): { kind: CourseKind; graded?: boolean } | 'quiz' | null {
  if (typeName === 'lecture') return { kind: 'video' }
  if (typeName === 'supplement') return { kind: 'reading' }
  if (/^ungraded(Lab|Lti)$|^notebook$/.test(typeName)) return { kind: 'lab' }
  if (/^graded(Lab|Lti)$|^programming$/.test(typeName)) return { kind: 'lab', graded: true }
  if (/quiz|exam|staffGraded|peer|assessment/i.test(typeName)) return 'quiz'
  return null
}

interface Materials {
  elements: { id: string; moduleIds: string[] }[]
  linked: {
    'onDemandCourseMaterialModules.v1': { id: string; name: string; lessonIds: string[] }[]
    'onDemandCourseMaterialLessons.v1': { id: string; itemIds: string[] }[]
    'onDemandCourseMaterialItems.v2': { id: string; slug: string; name: string; timeCommitment?: number; contentSummary?: { typeName?: string; definition?: { duration?: number } } }[]
  }
}

export const materialsUrl = (slug: string) =>
  `${origin()}/api/onDemandCourseMaterials.v2/?q=slug&slug=${encodeURIComponent(slug)}&includes=modules%2Clessons%2Citems&fields=moduleIds%2ConDemandCourseMaterialModules.v1(name%2Cslug%2ClessonIds)%2ConDemandCourseMaterialLessons.v1(name%2CitemIds)%2ConDemandCourseMaterialItems.v2(name%2Cslug%2CtimeCommitment%2CcontentSummary)`
export const courseUrl = (slug: string) => `${origin()}/api/onDemandCourses.v1?q=slug&slug=${encodeURIComponent(slug)}&fields=name%2Cdescription`

/** 两个接口的回答 → 一门课（周、每一项）。courseId 是课程的编号（读字幕、正文要用） */
export function outlineOf(slug: string, mat: Materials, course: { name?: string } | null, at: { week?: number; itemId?: string }): CourseOutline & { courseId: string } {
  const L = mat.linked
  const lessons = new Map(L['onDemandCourseMaterialLessons.v1'].map((l) => [l.id, l]))
  const items = new Map(L['onDemandCourseMaterialItems.v2'].map((i) => [i.id, i]))
  const mods = new Map(L['onDemandCourseMaterialModules.v1'].map((m) => [m.id, m]))
  const root = mat.elements[0]!
  const weeks: CourseWeek[] = root.moduleIds.map((mid, wi) => {
    const mod = mods.get(mid)!
    const out: CourseItem[] = []
    let quizzes = 0
    for (const lid of mod.lessonIds)
      for (const iid of lessons.get(lid)?.itemIds ?? []) {
        const it = items.get(iid)
        if (!it) continue
        const type = it.contentSummary?.typeName ?? ''
        const k = kindOf(type)
        if (k === 'quiz') quizzes++
        if (!k || k === 'quiz') continue
        const ms = it.contentSummary?.definition?.duration ?? it.timeCommitment ?? 0
        out.push({ id: it.id, kind: k.kind, title: it.name, min: Math.max(1, Math.round(ms / 60_000)), url: `${origin()}/learn/${slug}/${type}/${it.id}/${it.slug}`, ...(k.graded ? { graded: true } : {}) })
      }
    return { n: wi + 1, title: mod.name, items: out, quizzes }
  })
  const week = at.week ?? (at.itemId ? weeks.find((w) => w.items.some((x) => x.id === at.itemId))?.n : undefined)
  return {
    site: SITE,
    key: `${SITE}:${slug}`,
    courseId: root.id,
    title: course?.name || slug,
    host: new URL(origin()).hostname.replace(/^www\./, ''),
    url: `${origin()}/learn/${slug}`,
    weeks,
    ...(week ? { week } : {}),
  }
}

const json = <T>(s: string): T | null => {
  try {
    return JSON.parse(s) as T
  } catch {
    return null
  }
}

/**
 * 读目录要在课程网页里取的几个网址；不是课程页是 null。Chrome 扩展程序在 Chrome 那一页里取（带着用户在 Chrome 里的登录，
 * 和网页自己发的请求一样），取好交给 outlineFrom
 */
export function outlineUrls(url: string): string[] | null {
  const at = courseOfUrl(url)
  return at ? [materialsUrl(at.slug), courseUrl(at.slug)] : null
}

/** 读目录：get 在课程网页里取一个网址（网页栏是 pageFetch；Chrome 是扩展程序取好交来的）。不是 Coursera 的课程页、接口不给是 null */
export async function outlineFrom(url: string, get: (u: string) => Promise<string>): Promise<(CourseOutline & { courseId: string }) | null> {
  const at = courseOfUrl(url)
  if (!at) return null
  const mat = json<Materials>(await get(materialsUrl(at.slug)))
  if (!mat?.elements?.[0] || !mat.linked) return null
  const course = json<{ elements?: { name?: string }[] }>(await get(courseUrl(at.slug)))
  return outlineOf(at.slug, mat, course?.elements?.[0] ?? null, at)
}

/** 在网页栏这个网页里读目录 */
export const readOutline = (wc: WebContents, url: string) => outlineFrom(url, (u) => pageFetch(wc, u))

/**
 * 一集的字幕：先问 onDemandLectureVideos.v1 要 VTT（英文在前，没有就第一种），没有再读网页里 <video> 挂的 <track>；
 * 都没有是 null。lang 是字幕的语言
 */
export async function lectureCues(wc: WebContents, courseId: string, itemId: string): Promise<{ lang: string; cues: Cue[] } | null> {
  const api = json<{ linked?: { 'onDemandVideos.v1'?: { subtitlesVtt?: Record<string, string> }[] } }>(
    await pageFetch(wc, `${origin()}/api/onDemandLectureVideos.v1/${courseId}~${itemId}?includes=video&fields=onDemandVideos.v1(sources%2Csubtitles%2CsubtitlesVtt)`),
  )
  const vtts = api?.linked?.['onDemandVideos.v1']?.[0]?.subtitlesVtt ?? {}
  const lang = 'en' in vtts ? 'en' : Object.keys(vtts)[0]
  if (lang) {
    const src = vtts[lang]!
    const got = parseVtt(await pageFetch(wc, new URL(src, origin()).toString()))
    if (got.cues.length) return { lang, cues: got.cues }
  }
  // 网页里的 <track>（播放器挂的字幕文件）
  const tracks = (await wc.executeJavaScript(`[...document.querySelectorAll('video track')].map((t) => ({ src: t.src, lang: t.srclang || '' }))`).catch(() => [])) as { src: string; lang: string }[]
  const t = tracks.find((x) => x.lang.startsWith('en')) ?? tracks[0]
  if (!t?.src) return null
  const got = parseVtt(await pageFetch(wc, t.src))
  return got.cues.length ? { lang: t.lang || got.lang || 'und', cues: got.cues } : null
}

/** 一篇阅读的正文（网页里的 HTML）：onDemandSupplements.v1 给的；拿不到读网页里正文那一块 */
export async function readingHtml(wc: WebContents, courseId: string, itemId: string): Promise<string | null> {
  const api = json<{ linked?: { 'openCourseAssets.v1'?: { definition?: { renderableHtmlWithMetadata?: { renderableHtml?: string } } }[] } }>(
    await pageFetch(wc, `${origin()}/api/onDemandSupplements.v1/${courseId}~${itemId}?includes=asset&fields=openCourseAssets.v1(typeName)%2CopenCourseAssets.v1(definition)`),
  )
  const html = api?.linked?.['openCourseAssets.v1']?.[0]?.definition?.renderableHtmlWithMetadata?.renderableHtml
  if (html) return html
  const page = (await wc.executeJavaScript(`(document.querySelector('[data-e2e="reading"], .rc-CML, main') || document.body).innerHTML`).catch(() => null)) as string | null
  return page || null
}

/**
 * 一个 Notebook（.ipynb 的 JSON）：网页里有 .ipynb 的下载链接就取它；没有是 null（Coursera 的 lab 开在单独的环境里，
 * 读不到时让用户把 .ipynb 下载下来放进课程文件夹，index.ts 从库里找）
 */
export async function labNotebook(wc: WebContents): Promise<unknown | null> {
  const href = (await wc.executeJavaScript(`(() => { const a = [...document.querySelectorAll('a[href]')].find((x) => /\\.ipynb(\\?|$)/.test(x.getAttribute('href'))); return a ? a.href : null })()`).catch(() => null)) as string | null
  if (!href) return null
  return json(await pageFetch(wc, href))
}
