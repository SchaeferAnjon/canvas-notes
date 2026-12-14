/**
 * 提示弹在哪一栏（偏好「提示按四类放」，task-vv9nd）：@cn/design 的 ToastHost 问「这一栏在哪」时这里量。
 * 'center' 是中间栏（底部正中）；别的是右栏一组的名字（工作区里一组、一个浮窗，同 App 的当前栏）：那一组底部，
 * 前面是 AI 对话时在输入框上面。量不到（那一组关了、收起了）给 null，提示照旧弹在左栏。
 */
import type { ToastPaneOf } from '@cn/design/toast'

const box = (el: Element | null) => {
  if (!(el instanceof HTMLElement)) return null
  const r = el.getBoundingClientRect()
  return r.width > 0 && r.height > 0 ? r : null
}

export const toastPane: ToastPaneOf = (at) => {
  if (at === 'center') {
    const r = box(document.querySelector('.win > main.center'))
    return r && { left: r.left, top: r.top, width: r.width, bottom: r.bottom, center: true }
  }
  const g = box(document.querySelector(`.win section[data-group="${CSS.escape(at)}"]`))
  if (!g) return null
  // 这一组前面那一样（组身 .dbody 的 data-active；内容 .dview 摆在组身上）里有输入框（AI 对话）：让到它上面
  const active = document.querySelector<HTMLElement>(`.win .dbody[data-group="${CSS.escape(at)}"]`)?.dataset.active
  const view = active ? document.querySelector(`.win > .dview[data-view="${CSS.escape(active)}"]`) : null
  const input = view ? box(view.querySelector('.aiin')) : null
  return { left: g.left, top: g.top, width: g.width, bottom: g.bottom, floorTop: input?.top ?? null }
}
