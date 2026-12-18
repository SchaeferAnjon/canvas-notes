/**
 * MeetCaption 写进上课记录的待办 `- [ ] … [▶ 09:43](meetcaption://open?session=…&t=…)`：认出「来自哪节课、哪一刻」（TaskView.mc）。
 * 从画布今日 shared/mc.ts 挪来（task-4wcw1），索引建 TaskView 时用；纯函数，主进程和界面都用，不碰 Electron、Node。
 */
import { clockLabel, parseMcOpen, sessionClock, sessionDate } from '@cn/format'

/** 一条待办来自哪节课、哪一刻（TaskView.mc） */
export interface McSrc {
  /** 属性「课程」（项目 id）；没写是 null，界面拿笔记名 */
  course: string | null
  session: string
  /** 那一场开始后第几秒 */
  t: number
  /** 那一刻的钟点「09:43」 */
  clock: string
  /** 记录的日子（属性「日期」，没写用那一场的） */
  date: string | null
  /** 去掉 ▶ 时间以后的标题（界面、通知上显示；文件里那一行不动） */
  title: string
}

const LINK = /\[▶[^\]]*\]\((meetcaption:\/\/open\?[^)\s]+)\)/
const LINK_ALL = /\s*\[▶[^\]]*\]\(meetcaption:\/\/open\?[^)\s]+\)/g

/** 标题里去掉 ▶ 时间链接 */
export const stripMcLinks = (title: string) => title.replace(LINK_ALL, '').replace(/\s{2,}/g, ' ').trim()

/** 详情里改了标题（改的是不带 ▶ 的那串）：原标题里的 ▶ 时间接回去，文件里那一行不丢「来自哪一刻」 */
export function withMcLinks(title: string, old: string): string {
  const links = old.match(LINK_ALL)?.map((x) => x.trim()) ?? []
  return [title, ...links].join(' ')
}

/** 上课记录里一行待办的来处；这一行没有 ▶ 时间是 null。course、date 是这一篇的属性 */
export function mcSrcOf(raw: string, title: string, meta: { course: string | null; date: string | null }): McSrc | null {
  const m = LINK.exec(raw)
  const o = m ? parseMcOpen(m[1]!) : null
  if (!o) return null
  const c = sessionClock(o.session)
  return {
    course: meta.course,
    session: o.session,
    t: o.t,
    clock: c === null ? (/\[▶\s*([^\]]*)\]/.exec(m![0])?.[1]?.trim() ?? '') : clockLabel(c + o.t),
    date: meta.date ?? sessionDate(o.session),
    title: stripMcLinks(title) || title,
  }
}
