/** 主进程交给合成引擎那个进程（worker.ts）的活和它交回来的（两边共用的类型） */

export interface BuildJob {
  /** 要合的规则列表：存在哪个文件、命中了算广告还是跟踪 */
  lists: { key: string; file: string; kind: 'ads' | 'tracking' }[]
  /** 自定义规则（一起合进去） */
  custom: string
  /** 重定向、脚本片段用的资源（没有也行） */
  resources: string
  /** 合好写到哪 */
  engineFile: string
  trackFile: string
}

export type BuildResult =
  | { ok: true; missing: string }
  | { ok: true; missing?: undefined; bin: Uint8Array; track: Float64Array; rules: Record<string, number>; customRules: number }
  | { ok: false; error: string }
