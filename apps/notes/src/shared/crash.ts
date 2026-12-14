/** 出错兜底和日志（task-pyb39）：界面 ↔ 主进程 */
import type { FlickerKind } from './flicker'

/** 界面报给主进程的那一条和它的类别：和 ParaRead 共用 @cn/design/crash-report */
export { REPORT_KINDS, type RendererReport } from '@cn/design/crash-report'
import type { RendererReport } from '@cn/design/crash-report'

export interface CnCrashApi {
  /** 测试模式（CN_E2E=1）：只在这时能往面板里注入渲染错误 */
  e2e: boolean
  report(r: RendererReport): void
  /** 重新载入整个窗口（webContents.reload） */
  reload(): Promise<void>
  /** 日志在哪个文件夹 */
  logDir(): Promise<string>
  /** 在访达里打开日志文件夹 */
  revealLogs(): Promise<void>
  /** 闪烁记录（task-47ku6，shared/flicker.ts）：记一行 [flicker] 进 main.log */
  flicker?(kind: FlickerKind, detail: string): void
}
