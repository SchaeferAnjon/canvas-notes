/**
 * 视频插件主进程这半：只登记说明和开关（插件面板、设置 › 插件里那一行）。视频条、字幕、记下这一刻、框一块问的主进程代码在 main/video/，
 * 设置存在 <userData>/video/state.json；界面那半在 renderer/plugins/video/。
 */
import { VIDEO } from '../../../shared/plugins/video'
import type { MainPlugin } from '../host'

export const videoPlugin: MainPlugin<Record<string, never>> = {
  manifest: VIDEO,
  normalizeSettings: () => ({}),
  setup() {},
}
