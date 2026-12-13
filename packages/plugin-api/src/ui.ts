/**
 * 插件设置页、小窗用的界面部件：和软件自己的设置页同一套（@cn/design），插件只从这里拿，长得和软件一模一样。
 * - Group / Row / Sel / Seg / Toggle / Lnk / useSaid：设置页的一组、一行、下拉、两段选择、开关、一行右边的文字链接、「已保存 · 撤销」那句；
 * - Codicon：单色图标（VS Code Codicons）；
 * - showToast：左栏底下的提示（「已 + 动词」，能带撤销）；
 * - composing：输入法还在组字时的回车不算「好了」（处理回车的输入框第一句先问它）；
 * - badgeCount：图标角标的数（0 不写、过千写 999+）；
 * - Lnk：设置页里一行右边的文字链接（「在设置 › AI 中修改」）；
 * - useDismiss / dismissable：自己画的弹层点外面（网页里也算）、Esc、窗口失焦收起，和软件别处同一套。
 */
export { Codicon, type CodiconName } from '@cn/design'
export { Group, Lnk, Row, Sel, Seg, Toggle, useSaid } from '@cn/design/settings'
export { showToast } from '@cn/design/toast'
export { composing } from '@cn/design/ime'

export { badgeCount } from './app'
export { AboutGroup, type AboutGroupProps, type AppUi, bindAppUi, PermGroup, type PermGroupProps, PromptPane, SitesRow, useKeyRows } from './ui-more'
export { dismissable, useDismiss } from '@cn/design/dismiss'
