/**
 * 扩展程序里三处（小窗、后台、网页脚本）之间说的话。小窗一点网页就关，所以剪藏、截图、记下这一刻都交给后台做，小窗只问结果。
 */
import type { ChromeDest, ChromeDests, ChromePageInfo, ChromeSel } from '../shared/chrome-ext'

/** 连上没有：connected 已连接；unpaired 软件开着、还没配对；offline 画布笔记没开（或没装） */
export type ConnState = 'connected' | 'unpaired' | 'offline'

export interface Conn {
  state: ConnState
  /** 软件的版本 */
  app?: string
  /** 软件那边有课程笔记（小窗里画课程那一块） */
  course?: boolean
}

/** 小窗打开时要的：连接、这一页对应哪几篇、能选的去处、选着的字、是不是视频页、待保存几条 */
export interface PopupInfo {
  conn: Conn
  tab: { id: number; url: string; title: string } | null
  page: ChromePageInfo | null
  dests: ChromeDests | null
  sel: (ChromeSel & { preview: string }) | null
  video: boolean
  pending: number
}

/** 小窗交给后台做的 */
export type Job =
  | { what: 'page'; dest: ChromeDest }
  | { what: 'sel'; dest: ChromeDest }
  | { what: 'line'; dest: ChromeDest; note: string }
  | { what: 'shot'; range: 'visible' | 'box'; dest: ChromeDest }
  | { what: 'moment'; dest: ChromeDest }

/** 做完：saved 已保存到那一篇；queued 画布笔记没开，先暂存；error 没做成 */
export type JobResult = { saved: { path: string; title: string } } | { queued: true; why: string } | { error: string }

export type ToSw =
  | { op: 'info'; tabId?: number }
  | { op: 'pair' }
  | { op: 'job'; tabId: number; job: Job }
  | { op: 'open'; path: string }
  | { op: 'openApp' }
  | { op: 'settings' }
  | { op: 'course'; method: string; args: unknown[]; tabId: number }
  | { op: 'mark'; ids: string[] }

/** 后台交给网页脚本的 */
export type ToPage =
  | { op: 'extract'; opt: { math: boolean; code: boolean; whole: boolean } }
  | { op: 'sel' }
  | { op: 'box' }
  | { op: 'video' }
  | { op: 'marks'; marks: ChromePageInfo['marks']; color: string }
  | { op: 'fetch'; url: string }
  | { op: 'toast'; text: string }

/** 网页里的视频：第几秒、多长、标题、在窗口里的位置；画得到就带一帧（JPEG 的 data URL） */
export interface VideoInfo {
  t: number
  duration: number
  title: string
  rect: { x: number; y: number; w: number; h: number }
  dpr: number
  frame: string | null
}
