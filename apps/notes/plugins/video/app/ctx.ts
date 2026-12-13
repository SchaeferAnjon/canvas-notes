/**
 * 软件交给视频插件的环境（@cn/plugin-api/app 的 AppContext）：activate 时交进来，小窗、设置整页都从这里取。
 * 视频插件只经它和 @cn/plugin-api 用软件的本事（视频那一层：ctx.video），不引软件里面的代码。
 */
import type { AppContext } from '@cn/plugin-api/app'

let c: AppContext | null = null

export function bind(x: AppContext) {
  c = x
}

export function ctx(): AppContext {
  if (!c) throw new Error('视频插件还没启动')
  return c
}
