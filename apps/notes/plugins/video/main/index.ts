/**
 * 视频插件主进程这半：只登记开关（插件页、设置 › 插件里那一行）。视频那一行、字幕、记下这一刻、框一块问的主进程代码是软件的视频那一层（剪藏、课程笔记、
 * 别的插件经公开接口的视频资料共用），设置存在 <userData>/video/state.json；界面那半在 app/。
 */
import { defineMain } from '@cn/plugin-api/main'
import { ID } from '../shared'

export const videoMain = defineMain<Record<string, never>>({
  id: ID,
  normalizeSettings: () => ({}),
  activate() {},
})
