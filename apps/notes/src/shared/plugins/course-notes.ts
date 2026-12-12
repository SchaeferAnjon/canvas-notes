/**
 * 课程笔记插件（task-29yit，2026-12-12 用户定「课程笔记单独插件」）：在课程网页上按周勾选视频、阅读、Jupyter Notebook，
 * 每一项生成一篇按时间分段的笔记，写完照写作规范自检。主进程那半 main/plugins/course-notes/，界面那半 renderer/plugins/course-notes/。
 */
import type { PluginManifest } from '../plugins'

export const COURSE_NOTES: PluginManifest = {
  id: 'course-notes',
  name: '课程笔记',
  description: '在课程网页上按周勾选视频、阅读、Jupyter Notebook，每一项生成一篇按时间分段的笔记，写完照写作规范自检。',
  permissions: ['notes:read', 'notes:write', 'net', 'page'],
}
