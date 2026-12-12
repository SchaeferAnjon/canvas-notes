/**
 * 视频插件（task-0cdg7，2026-12-12 用户定「自带插件各自独立」，从「视频和翻译」拆出来）：视频页上的视频条（记下这一刻、框一块问、时间轴和时刻）、
 * 字幕（双语字幕、字幕翻译、没有字幕时听写）。网页文字的双语翻译是另一颗「翻译」，字幕翻译和它用同一家翻译服务、同一个目标语言（翻译插件的设置）。
 * 视频自己的设置存在 <userData>/video/state.json（主进程 main/video），不在插件设置里；这一份只有说明。
 */
import type { PluginManifest } from '../plugins'

export const VIDEO: PluginManifest = {
  id: 'video',
  name: '视频',
  description: '视频页上的视频条：记下这一刻、框一块问、时间轴和时刻；双语字幕和字幕翻译，没有字幕的视频把声音转成文字。',
  permissions: ['page', 'net', 'notes:write'],
}
