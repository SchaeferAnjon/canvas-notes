/** 书签管家设置整页「关于」里权限拿来做什么（中文原句，在 scripts/i18n.mjs 登记，画的时候翻；照剪藏、微信读书的 PERM_DESC） */
import type { PluginPermission } from '../../../shared/plugins'

export const PERM_DESC: Partial<Record<PluginPermission, string>> = {
  'notes:write': '选中的书签保存到库：收件箱里每个书签一篇，一次提交',
  net: 'AI 整理、测试连接、失效链接检测、书签的网站图标',
}
