/**
 * 课程笔记的设置（存在插件表里，界面那半的设置整页改它）：读出来一项一项查，不对的用默认值。
 */
import { type CourseKind, FOLLOW, KINDS } from '../shared'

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
